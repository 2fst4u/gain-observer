// Parser for the solver's NEC-4.2 printout.
//
// We only extract what the UI needs:
//   - antenna input impedance (R + jX) from the ANTENNA INPUT PARAMETERS block
//   - radiation pattern table from the RADIATION PATTERNS block
//
// The columns are fixed-width. Where a column is exactly as wide as its number,
// a minus sign takes the place of the separating space ("6.79E+01-4.04E+01"), so
// those separators are optional below.

import type { GainPattern, ImpedanceResult, SegmentCurrent, PowerBudget } from './types';

export interface ParsedNecOutput {
  impedance: ImpedanceResult | null;
  pattern: GainPattern | null;
  /** Excitation power (watts). Needed to sanity-check gain. */
  excitationPowerW: number | null;
  /** Per-segment currents from the CURRENTS AND LOCATION block. */
  currents: SegmentCurrent[];
  /** NEC POWER BUDGET block. */
  powerBudget: PowerBudget | null;
  /** Any warnings/notes encountered (surfaced in UI). */
  notices: string[];
}

const NO_HORIZ_SENTINEL = -999.99;

/**
 * The ANTENNA INPUT PARAMETERS block. There is exactly one row per excited
 * segment. We take the first (matches our single-feed convention).
 *
 * Columns:
 *   TAG SEG  V_REAL V_IMAG   I_REAL I_IMAG   Z_REAL Z_IMAG   Y_REAL Y_IMAG   POWER
 */
const impedanceRowRe = /^\s+\d+\s+\d+\s+(-?\d\.\d+E[+-]\d+)\s*(-?\d\.\d+E[+-]\d+)\s*(-?\d\.\d+E[+-]\d+)\s*(-?\d\.\d+E[+-]\d+)\s*(-?\d\.\d+E[+-]\d+)\s*(-?\d\.\d+E[+-]\d+)\s*(-?\d\.\d+E[+-]\d+)\s*(-?\d\.\d+E[+-]\d+)\s*(-?\d\.\d+E[+-]\d+)/m;


// Intentionally written with a separate `blockEnd` cursor. A variant that seeds
// the cursor with `startIdx - 1` and returns `p + 1` is behaviourally identical
// (it only saves one assignment per line, which is unmeasurable against the NEC
// output sizes parsed here) and is harder to read. Do not "optimise" this loop.
function findBlockEndIndex(text: string, startIdx: number, lines: number): number {
  let blockEnd = startIdx;
  for (let i = 0; i < lines; i++) {
    const p = text.indexOf('\n', blockEnd);
    if (p < 0) {
      return text.length;
    }
    blockEnd = p + 1;
  }
  return blockEnd;
}

export function parseNecImpedance(text: string): { impedance: ImpedanceResult | null; power: number | null } {
  const blockStart = text.indexOf('ANTENNA INPUT PARAMETERS');
  if (blockStart < 0) return { impedance: null, power: null };

  const blockEnd = findBlockEndIndex(text, blockStart, 12);

  const blockText = text.substring(blockStart, blockEnd);
  const m = impedanceRowRe.exec(blockText);

  if (m) {
    // ⚡ Bolt: Use unary + instead of parseFloat for much faster string-to-number coercion in V8
    const zR = +(m[5]!);
    const zX = +(m[6]!);
    const power = +(m[9]!);
    return { impedance: { R: zR, X: zX }, power };
  }

  return { impedance: null, power: null };
}

/**
 * Extracts all ANTENNA INPUT PARAMETERS blocks for frequency sweeps.
 */

export function parseNecImpedanceSweep(text: string): { impedance: ImpedanceResult | null; power: number | null }[] {
  const results: { impedance: ImpedanceResult | null; power: number | null }[] = [];
  let pos = 0;

  while (true) {
    const blockStart = text.indexOf('ANTENNA INPUT PARAMETERS', pos);
    if (blockStart < 0) break;

    const blockEnd = findBlockEndIndex(text, blockStart, 12);

    if (blockEnd === blockStart) break;

    const blockText = text.substring(blockStart, blockEnd);
    const m = impedanceRowRe.exec(blockText);

    if (m) {
      // ⚡ Bolt: Use unary + instead of parseFloat for faster parsing
      const zR = +(m[5]!);
      const zX = +(m[6]!);
      const power = +(m[9]!);
      results.push({ impedance: { R: zR, X: zX }, power });
    } else {
      results.push({ impedance: null, power: null });
    }

    pos = blockStart + 24; // advance safely past the start
  }

  return results;
}

/**
 * The RADIATION PATTERNS block. Each row is:
 *   THETA  PHI  VERT_DB  HORIZ_DB  TOTAL_DB  AXIAL  TILT  SENSE  E_TH_MAG  E_TH_PHASE  E_PHI_MAG  E_PHI_PHASE
 *
 * We keep only theta, phi, and total_dB — converting -999.99 sentinels to a
 * very low number so the rest of the pipeline doesn't choke.
 *
 * The caller supplies expected theta/phi step counts; we verify and lay out
 * the flat array [ti * phiSteps + pi].
 */
// Row regex: leading whitespace, theta, phi, vert, horiz, total (we stop here).
const patternRowRe = /^\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)/gm;

function parsePattern(text: string, thetaSteps: number, phiSteps: number, integrationThetaMaxDeg: 90 | 180): GainPattern | null {
  const blockStart = text.indexOf('RADIATION PATTERNS');
  if (blockStart < 0) return null;

  const expected = thetaSteps * phiSteps;
  const data = new Float32Array(expected).fill(-100);
  let count = 0;

  const dTheta = 180 / (thetaSteps - 1);
  const dPhi = 360 / phiSteps;

  patternRowRe.lastIndex = blockStart;
  let m: RegExpExecArray | null;
  while ((m = patternRowRe.exec(text)) !== null) {
    // ⚡ Bolt: Performance Optimization - Unary + is significantly faster than parseFloat
    const theta = +(m[1]!);
    const phi = +(m[2]!);
    const totalRaw = +(m[5]!);
    const total = totalRaw <= NO_HORIZ_SENTINEL + 1 ? -100 : totalRaw;

    // Compute row index from theta and phi (both quantised by NEC's step).
    const ti = Math.round(theta / dTheta);
    const pi = Math.round(phi / dPhi) % phiSteps;
    if (ti >= 0 && ti < thetaSteps) {
      data[ti * phiSteps + pi] = total;
      count++;
      if (count >= expected) break;
    }
  }

  if (count === 0) return null;

  return {
    data,
    thetaSteps,
    phiSteps,
    dTheta,
    dPhi,
    integrationThetaMaxDeg,
  };
}

/**
 * Parses the CURRENTS AND LOCATION block.
 *
 * Each data row has the form:
 *   SEG  TAG    X      Y      Z    LEN    REAL       IMAG       MAGN      PHASE
 *     1    1  -0.215  0.000  0.237  0.043  1.69E-03  9.65E-04  1.95E-03  29.688
 *
 * Coordinates are in wavelengths (NEC normalises them).
 * We extract seg, tag, x, y, z, magnitude, and phase.
 */
// Match: seg tag x y z (length – discarded) real imag magn phase
const currentsRowRe = /^\s+(\d+)\s+(\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+\d+\.\d+\s+(-?\d+\.\d+E[+-]\d+)\s+(-?\d+\.\d+E[+-]\d+)\s+(-?\d+\.\d+E[+-]\d+)\s+(-?\d+\.\d+)/gm;

export function parseNecCurrents(text: string): SegmentCurrent[] {
  const blockStart = text.indexOf('CURRENTS AND LOCATION');
  if (blockStart < 0) return [];

  const results: SegmentCurrent[] = [];
  let blockEnd = text.indexOf('POWER BUDGET', blockStart);
  if (blockEnd < 0) blockEnd = text.length;

  // ⚡ Bolt: Slice target block and reset lastIndex to prevent unnecessary scanning of trailing content
  const block = text.substring(blockStart, blockEnd);
  currentsRowRe.lastIndex = 0;

  let m: RegExpExecArray | null;
  while ((m = currentsRowRe.exec(block)) !== null) {
    results.push({
      segNo: +(m[1]!),
      tagNo: +(m[2]!),
      // ⚡ Bolt: Unary + operator for faster parsing of float values
      x: +(m[3]!),
      y: +(m[4]!),
      z: +(m[5]!),
      magnitude: +(m[8]!),
      phase: +(m[9]!),
    });
  }
  return results;
}

/**
 * Parses the POWER BUDGET block.
 *
 * Format (NETWORK LOSS appears only when the deck has networks):
 *   INPUT POWER   = 5.4058E-03 WATTS
 *   RADIATED POWER= 5.3427E-03 WATTS
 *   WIRE LOSS     = 6.3138E-05 WATTS
 *   NETWORK LOSS  = 0.0000E+00 WATTS
 *   EFFICIENCY    =  98.83 PERCENT
 *
 * WIRE LOSS includes bulk wire conductivity and all LD segment loads,
 * including both termination resistors and common-mode chokes. NETWORK LOSS
 * covers NT two-port networks, including the lossy differential feedline.
 * Termination-only power must therefore be computed from identified loaded
 * segments and their currents rather than either aggregate budget value.
 */
export function parseNecPowerBudget(text: string): PowerBudget | null {
  const blockStart = text.indexOf('POWER BUDGET');
  if (blockStart < 0) return null;

  // Scan enough chars to capture all five data lines regardless of indentation.
  const block = text.slice(blockStart, blockStart + 500);

  const inputM = /INPUT POWER\s*=\s*(-?\d+\.\d+E[+-]\d+)/.exec(block);
  const radiatedM = /RADIATED POWER\s*=\s*(-?\d+\.\d+E[+-]\d+)/.exec(block);
  const wireM = /WIRE LOSS\s*=\s*(-?\d+\.\d+E[+-]\d+)/.exec(block);
  const netM = /NETWORK LOSS\s*=\s*(-?\d+\.\d+E[+-]\d+)/.exec(block);
  const effM = /EFFICIENCY\s*=\s*(-?\d+\.\d+)/.exec(block);

  if (!inputM || !radiatedM) return null;

  return {
    // ⚡ Bolt: Unary + instead of parseFloat to avoid function call overhead
    inputW: +(inputM[1]!),
    radiatedW: +(radiatedM[1]!),
    structureLossW: wireM ? +(wireM[1]!) : 0,
    networkLossW: netM ? +(netM[1]!) : 0,
    efficiencyPct: effM ? +(effM[1]!) : 0,
  };
}

/** The reason the solver rejected a deck (a bad card, impossible geometry), or null. */
export function parseNecError(text: string): string | null {
  return /\*{5} NEC ERROR - (.+)/.exec(text)?.[1]?.trim() ?? null;
}

export function parseNecOutput(
  text: string,
  expectedThetaSteps: number,
  expectedPhiSteps: number,
  integrationThetaMaxDeg: 90 | 180 = 180,
): ParsedNecOutput {
  const { impedance, power } = parseNecImpedance(text);
  const pattern = parsePattern(text, expectedThetaSteps, expectedPhiSteps, integrationThetaMaxDeg);
  const currents = parseNecCurrents(text);
  const powerBudget = parseNecPowerBudget(text);

  const notices: string[] = [];
  if (/RUN TIME/i.test(text) && !impedance) {
    notices.push('Impedance block not found in NEC output.');
  }
  if (/RUN TIME/i.test(text) && !pattern) {
    notices.push('Radiation pattern block not found in NEC output.');
  }
  // Look for warning banners.
  const warnMatch = text.match(/\*\*\*\*\*[^*\r\n]*WARNING[^*\r\n]*\*\*\*\*\*/g);
  if (warnMatch) {
    for (let i = 0; i < warnMatch.length; i++) {
      notices.push(warnMatch[i]!.trim());
    }
  }

  return {
    impedance,
    pattern,
    excitationPowerW: power,
    currents,
    powerBudget,
    notices,
  };
}
