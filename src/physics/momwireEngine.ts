// momwire WebAssembly engine wrapper.
//
// momwire is a method-of-moments wire-antenna solver. We use its B-spline
// basis behind a NEC-4.2 card deck: cards in, printout out. How the module is
// built, and from which commits, is in engine-build/.
//
// It is loaded from `/momwire.js` at runtime (served from public/). We
// deliberately do NOT import it statically so Vite leaves it alone, and so the
// solver is fetched only when it is first used.
//
// One module instance serves every solve. Its only state between decks is
// caches (ground tables, geometry plans) that make the next solve faster.

import { buildNecCards } from './necCard';
import { parseNecError, parseNecImpedanceSweep, parseNecOutput } from './necParser';
import { computeTerminationDiagnostics } from './terminationDiagnostics';
import { averageGainLinear, directivityDbi } from './patternIntegral';
import { swr, mismatchLossFactor } from './impedance';
import type { Engine, GainPattern, ImpedanceResult, SimulationInput, SimulationResult, SweepPoint } from './types';
import { SWEEP_F_MIN_MHZ, SWEEP_F_MAX_MHZ } from './constants';
import { clampSpan, runScan, adaptiveSweep } from './sweep';

/** The module's exports (engine-build/engine.cpp). */
interface MomwireModule {
  ccall(name: 'solve', returnType: 'number', argTypes: ['string'], args: [string]): number;
  ccall(name: 'output' | 'error', returnType: 'string', argTypes: [], args: []): string;
}

type MomwireFactory = (opts: {
  locateFile: (path: string) => string;
  print: (line: string) => void;
  printErr: (line: string) => void;
}) => Promise<MomwireModule>;

/** Origin of the page or worker; a stand-in where there is none (Node, file://). */
function siteOrigin(): string {
  const origin = typeof self !== 'undefined' ? self.location?.origin : undefined;
  return origin && origin !== 'null' ? origin : 'http://localhost';
}

/** Engine code may only come from this site (or a file, in tests). */
export function validateUrlOrigin(parsedUrl: URL): void {
  if (!['http:', 'https:', 'file:'].includes(parsedUrl.protocol)) {
    throw new Error(`Untrusted protocol: ${parsedUrl.protocol}`);
  }

  if (parsedUrl.protocol === 'file:') return;

  if (parsedUrl.origin !== siteOrigin() && parsedUrl.hostname !== 'localhost' && parsedUrl.hostname !== '127.0.0.1') {
    throw new Error(`Untrusted origin: ${parsedUrl.origin}`);
  }
}

/**
 * Absolute, origin-checked URL of an engine file. It has to be absolute: given
 * a bare "/momwire.js", Vite's dev server treats the import as a source module
 * and rejects it because the file is in /public.
 */
function resolveAsset(baseUrl: string, path: string): string {
  const url = new URL(path, new URL(baseUrl, siteOrigin()));
  validateUrlOrigin(url);
  return url.href;
}

export interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}

export interface MomwireEngineOptions {
  /** Base URL to fetch momwire.js / momwire.wasm from. Defaults to "/". */
  baseUrl?: string;
  /** Receives anything the module prints, and why a module was discarded. */
  logger?: Logger;
}

// NEC prints gains to 0.01 dB, so tied directions arrive as bit-identical
// Float32s. This epsilon only absorbs float noise — it deliberately does not
// merge directions NEC itself distinguishes.
const TIE_EPSILON_DB = 1e-6;

function findPeakGain(data: ArrayLike<number>): number {
  let maxGain = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = data[i]!;
    if (v > maxGain) maxGain = v;
  }
  return maxGain;
}

function findFirstPeakInThetaRow(pattern: GainPattern, ti: number, threshold: number): number {
  const row = ti * pattern.phiSteps;
  for (let pi = 0; pi < pattern.phiSteps; pi++) {
    if (pattern.data[row + pi]! >= threshold) return pi;
  }
  return -1;
}

function findBestPeakGridIndex(pattern: GainPattern, threshold: number): { bestTi: number; bestPi: number } {
  const horizonTi = Math.min(pattern.thetaSteps - 1, Math.round(90 / pattern.dTheta));

  // Walk theta rows from the horizon back up to the zenith so the first row
  // holding a tied peak is the lowest-elevation one.
  for (let ti = horizonTi; ti >= 0; ti--) {
    const pi = findFirstPeakInThetaRow(pattern, ti, threshold);
    if (pi >= 0) return { bestTi: ti, bestPi: pi };
  }

  // Peak lies below the horizon (θ > 90°, only reachable in free space).
  for (let ti = horizonTi + 1; ti < pattern.thetaSteps; ti++) {
    const pi = findFirstPeakInThetaRow(pattern, ti, threshold);
    if (pi >= 0) return { bestTi: ti, bestPi: pi };
  }

  return { bestTi: 0, bestPi: 0 };
}

function gridIndicesToAngles(
  bestTi: number,
  bestPi: number,
  dTheta: number,
  dPhi: number,
): { elevationDeg: number; phiDeg: number } {
  const thetaDeg = bestTi * dTheta;
  const phiDeg = bestPi * dPhi;
  // Convert NEC theta (0 = +z zenith) to elevation (0 = horizon).
  const elevationDeg = 90 - thetaDeg;
  return { elevationDeg, phiDeg };
}

/**
 * Locate the maximum-gain direction and report it as an elevation angle and a
 * NEC azimuth φ, both in degrees.
 *
 * Ties matter. A pattern is frequently flat to within NEC's 0.01 dB print
 * resolution over a whole span of directions — a free-space dipole is exactly
 * as strong straight up as it is broadside, and a lobe over ground is often
 * equal-valued across several elevation rows. Scanning the flat grid and
 * keeping the first strict maximum resolves every one of those ties toward
 * θ = 0 (the zenith), because row 0 is visited first. That produced a
 * take-off elevation of 90° for free-space patterns, and made the azimuth cut
 * a featureless circle: at the zenith every φ holds the same value.
 *
 * So among directions tied at the peak we keep the *lowest* elevation, which
 * is both the useful HF take-off angle and the direction whose azimuth cut
 * actually carries the pattern's shape. Remaining ties keep the lowest φ.
 */
export function findMaxGainDirection(pattern: GainPattern): { maxGain: number; elevationDeg: number; phiDeg: number } {
  const maxGain = findPeakGain(pattern.data);
  const threshold = maxGain - TIE_EPSILON_DB;
  const { bestTi, bestPi } = findBestPeakGridIndex(pattern, threshold);
  const { elevationDeg, phiDeg } = gridIndicesToAngles(bestTi, bestPi, pattern.dTheta, pattern.dPhi);

  return { maxGain, elevationDeg, phiDeg };
}

export interface SweepOptions {
  /**
   * Total span centred on the operating frequency. When provided, the sweep
   * uses this fixed span (single pass). When omitted, the sweep is adaptive:
   * it auto-frames the window around the antenna's 2:1 bandwidth so the curve
   * fills the chart for both narrowband and broadband antennas.
   */
  spanFraction?: number;
  /**
   * Explicit absolute frequency window [startMHz, endMHz]. Takes precedence
   * over `spanFraction` and the adaptive framing. Used by the interactive
   * zoom/pan SWR view: the sweep samples exactly this window so zooming in
   * resamples a narrower span at full point density (efficient recompute).
   * Clamped to the engine's HF sweep limits.
   */
  window?: { startMHz: number; endMHz: number };
  /** Number of sample points across the (final) sweep. Default 15. */
  points?: number;
  /**
   * Display-side impedance transformer ratio used only for adaptive framing.
   * For antennas whose balun is modelled in the display layer (not in NEC),
   * the swept R/X are raw; dividing by this ratio yields the SWR the user
   * actually sees, so framing matches the displayed curve. Defaults to 1 (no
   * display transform — raw SWR is already what's shown).
   */
  displayRatio?: number;
  /**
   * Points per characterisation scan in the adaptive expansion phase. Each
   * scan is a separate solve, so fewer points here mainly reduces
   * text-parse cost — the matrix solve dominates. Default 11.
   */
  charPoints?: number;
  /**
   * Maximum number of adaptive expansion iterations before giving up and
   * using the widest explored window. Reducing this caps the number of
   * serial solves on the expansion path. Default 5.
   */
  maxIter?: number;
  /**
   * Skip the secondary broad HF-range scan that detects ≤2:1 bands outside
   * the primary window (e.g. harmonic resonances). Saves one scan.
   * Safe to enable on low-power devices where the multi-band edge case is
   * less important than total latency. Default false.
   */
  skipBroadScan?: boolean;
}

export class MomwireEngine implements Engine {
  public readonly name = 'momwire (WebAssembly)';
  private readonly baseUrl: string;
  private readonly logger?: Logger;
  private module: Promise<MomwireModule> | null = null;

  constructor(opts: MomwireEngineOptions = {}) {
    this.baseUrl = opts.baseUrl ?? '/';
    this.logger = opts.logger;
  }

  async init(): Promise<void> {
    await this.loadModule();
  }

  private loadModule(): Promise<MomwireModule> {
    this.module ??= this.instantiate().catch((err: unknown) => {
      // Let the next call retry, e.g. after a dropped connection.
      this.module = null;
      throw err;
    });
    return this.module;
  }

  private async instantiate(): Promise<MomwireModule> {
    const url = resolveAsset(this.baseUrl, 'momwire.js');
    const { default: factory } = (await import(/* @vite-ignore */ url)) as { default: MomwireFactory };
    return factory({
      locateFile: (path) => resolveAsset(this.baseUrl, path),
      print: (line) => this.logger?.info('[momwire]', line),
      printErr: (line) => this.logger?.warn('[momwire]', line),
    });
  }

  /** Solve one card deck and return its printout. */
  private async runDeck(cards: string): Promise<string> {
    const module = await this.loadModule();
    let solved: number;
    try {
      solved = module.ccall('solve', 'number', ['string'], [cards]);
    } catch (err) {
      // A trap (out of memory, say) leaves the instance in an unknown state.
      this.logger?.warn('[momwire] discarding the module after a crash', err);
      this.module = null;
      throw new Error(`The antenna solver crashed: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
    if (!solved) {
      throw new Error(`The antenna solver could not solve this model: ${module.ccall('error', 'string', [], [])}`);
    }
    const output = module.ccall('output', 'string', [], []);
    const rejection = parseNecError(output);
    if (rejection) throw new Error(`The antenna solver rejected this model: ${rejection}`);
    return output;
  }

  async simulate(input: SimulationInput): Promise<SimulationResult> {
    const t0 = performance.now();
    const output = await this.runDeck(buildNecCards(input));

    const parsed = parseNecOutput(
      output,
      input.patternResolution.thetaSteps,
      input.patternResolution.phiSteps,
      input.ground.type === 'free' ? 180 : 90,
    );

    if (!parsed.pattern) {
      throw new Error(
        `The antenna solver did not produce a radiation pattern. Notices: ${parsed.notices.join('; ') || '(none)'}`,
      );
    }
    if (!parsed.impedance) {
      throw new Error('The antenna solver did not produce an impedance result.');
    }

    // Locate max gain direction.
    const { maxGain, elevationDeg, phiDeg } = findMaxGainDirection(parsed.pattern);

    const computeTimeMs = performance.now() - t0;

    const terminationDiagnostics = computeTerminationDiagnostics(
      parsed.currents,
      parsed.powerBudget,
      parsed.pattern,
      elevationDeg,
      phiDeg,
      input.loads,
    );

    const efficiency = parsed.powerBudget ? parsed.powerBudget.efficiencyPct / 100 : undefined;
    const escapingEfficiency = averageGainLinear(parsed.pattern);
    const budget = parsed.powerBudget;
    const networkLossDb = budget && budget.inputW > 0 && budget.networkLossW < budget.inputW
      ? -10 * Math.log10(1 - Math.max(0, budget.networkLossW) / budget.inputW)
      : undefined;

    // Directivity: D = 4π·U_max / P_rad = G_max / ⟨G⟩, with ⟨G⟩ the whole-
    // sphere average of the power gain. Integrating the pattern is the
    // definition; the shortcut D = G / η only matches it in free space,
    // because NEC's power budget cannot see the power a lossy ground
    // absorbs and so reports η = 100 % over soil.
    const maxDirectivityDbi = directivityDbi(parsed.pattern, maxGain);

    // Realized gain: deducts feedpoint mismatch loss vs 50 Ω source.
    // G_r(dBi) = G(dBi) + 10·log10(1 − |Γ|²)
    const mlf = mismatchLossFactor(parsed.impedance);
    const maxRealizedGainDbi = mlf > 0 ? maxGain + 10 * Math.log10(mlf) : undefined;

    return {
      pattern: parsed.pattern,
      maxGainDbi: maxGain,
      maxDirectivityDbi,
      maxRealizedGainDbi,
      takeoffElevationDeg: elevationDeg,
      takeoffAzimuthDeg: phiDeg,
      impedance: parsed.impedance,
      swr: swr(parsed.impedance),
      efficiency,
      escapingEfficiency,
      networkLossDb,
      computeTimeMs,
      terminationDiagnostics,
    };
  }

  /**
   * Single-frequency feedpoint impedance with no radiation pattern — far
   * cheaper than a full simulate(). Used to obtain a *transformer-independent*
   * antenna feedpoint (caller passes the bare antenna, no feedline/transformer)
   * for the Match suggestion, so the suggested ratio is one stable value
   * regardless of which transformer is currently fitted.
   */
  async feedpointImpedance(input: SimulationInput): Promise<ImpedanceResult> {
    const results = await this.solveImpedanceSweep(input, 1, input.frequencyMHz, 0);
    const z = results[0]?.impedance;
    if (!z) {
      throw new Error('The antenna solver did not produce a feedpoint impedance result.');
    }
    return z;
  }

  async sweepImpedance(input: SimulationInput, opts: SweepOptions = {}): Promise<SweepPoint[]> {
    const points = Math.max(3, Math.round(opts.points ?? 15));
    const solveCb = this.solveImpedanceSweep.bind(this);
    // Explicit window → fixed single-pass sweep over exactly that range. This
    // is the interactive zoom/pan path: the caller owns the framing, so no
    // auto-zoom is applied.
    if (opts.window) {
      const lo = Math.min(opts.window.startMHz, opts.window.endMHz);
      const hi = Math.max(opts.window.startMHz, opts.window.endMHz);
      const start = Math.max(SWEEP_F_MIN_MHZ, lo);
      const end = Math.min(SWEEP_F_MAX_MHZ, hi);
      return runScan(solveCb, input, start, end, points);
    }
    // Explicit spanFraction → fixed single-pass sweep (back-compat for tests
    // and callers that want a specific window).
    if (opts.spanFraction !== undefined) {
      const { start, end } = clampSpan(input.frequencyMHz, opts.spanFraction);
      return runScan(solveCb, input, start, end, points);
    }
    // Otherwise auto-frame the window around the antenna's 2:1 bandwidth.
    return adaptiveSweep(solveCb, input, points, Math.max(1, opts.displayRatio ?? 1), opts);
  }

  private async solveImpedanceSweep(
    input: SimulationInput,
    points: number,
    startFreq: number,
    step: number,
  ): Promise<{ impedance: ImpedanceResult | null; power: number | null }[]> {
    // NT admittances for a lossy cable depend on frequency. A single FR sweep
    // would incorrectly reuse the first frequency's cable network.
    if (input.transmissionLines?.some(tl => tl.lossModel || (tl.impedanceRatio ?? 1) !== 1)) {
      const results: { impedance: ImpedanceResult | null; power: number | null }[] = [];
      for (let i = 0; i < points; i++) {
        const cards = buildNecCards({ ...input, frequencyMHz: startFreq + step * i }, { includePattern: false });
        results.push(...parseNecImpedanceSweep(await this.runDeck(cards)));
      }
      return results;
    }
    const cards = buildNecCards(input, {
      includePattern: false,
      sweepPoints: points,
      sweepStartFreq: startFreq,
      sweepStep: step,
    });
    return parseNecImpedanceSweep(await this.runDeck(cards));
  }
}
