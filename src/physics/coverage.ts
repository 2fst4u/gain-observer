// Skywave power density over the ground around the station.
//
// Each traced ray carries the power the antenna radiates into its elevation
// band (gain × cos ε × Δε × Δφ / 4π for unit input power). For 1–3 hops the
// band lands across a stretch of ground [n·D(ε), n·D(ε+Δε)], and its power is
// spread over the area of that stretch on a spherical Earth. This is the ray
// tube: where neighbouring rays land close together (near the skip distance)
// the power concentrates, where they spread apart it thins. Each extra hop
// loses power to ground reflection, from Fresnel coefficients of the
// configured ground, averaged over horizontal and vertical polarisation
// because the ionosphere rotates and splits the wave's polarisation.
//
// With link inputs (transmitter power, date and place), each hop also loses
// D-layer absorption from Rawer's formula in Davies, NBS Monograph 80 (see
// ./absorption.ts), evaluated at the hop's midpoint along the bearing, and the
// result is converted to the power an isotropic receiving antenna would
// deliver, less 3 dB for a linearly polarised antenna receiving the
// circularly polarised ordinary wave (Davies §5.3.5). These are monthly-median
// values with no fading allowance. Without link inputs the map is relative:
// dB below its strongest cell.

import type { RayResult } from './ionosphere/raytrace';
import type { GainPattern } from './types';
import { phiToBearingDeg } from './angles';
import { dRegionIncidenceCos, solarAbsorptionFactor, winterAnomalyFactor } from './absorption';
import { decimalYear, dipoleLatitudeDeg, geomagneticField, gyrofrequencyMHz } from './ionosphere/igrf';
import { solarZenithAtDeg } from './ionosphere/iri';

const EARTH_RADIUS_KM = 6371;
const DEG = Math.PI / 180;
/** Speed of light, m/s, for the ground's complex permittivity. */
const C = 299_792_458;
/** Range bins across the plot radius. */
export const COVERAGE_BINS = 64;
/** Cells weaker than this, relative to the strongest, are not drawn. */
export const COVERAGE_FLOOR_DB = -30;
/** S-meter reference: S9 is −73 dBm at the receiver input, 6 dB per S-unit. */
const S9_DBM = -73;
/** Absolute maps are drawn down to S1 (−121 dBm). */
const S1_DBM = S9_DBM - 8 * 6;
/** Power fraction a linearly polarised antenna takes from a circular wave. */
const POLARISATION_FACTOR = 0.5;

/** What turns relative power density into received power. */
export interface LinkInputs {
  /** Transmitter output power, W. */
  readonly txPowerW: number;
  /** Feed-system offset from NEC gain to realized gain, dB (≤ 0). */
  readonly realizedGainOffsetDb?: number;
  /** UTC instant: solar zenith along each path. */
  readonly date: Date;
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  /** 12-month smoothed sunspot number. */
  readonly sunspotNumber: number;
}

export interface GroundConstants {
  /** Conductivity, S/m (Infinity for a perfect conductor). */
  readonly sigma: number;
  /** Relative permittivity. */
  readonly epsilon: number;
}

/** Ground used for path reflections when the antenna is in free space. */
export const AVERAGE_GROUND: GroundConstants = { sigma: 0.005, epsilon: 13 };

export interface CoverageMap {
  readonly maxRangeKm: number;
  readonly binKm: number;
  /** Compass bearing at the centre of each sector, degrees. */
  readonly bearingsDeg: readonly number[];
  readonly sectorWidthDeg: number;
  /** dB relative to the strongest cell, [sector × COVERAGE_BINS + bin];
   * -Infinity where nothing lands. */
  readonly relativeDb: Float64Array;
  /** How many hops reach each cell's strongest contribution (1–3; 0 = none). */
  readonly dominantHops: Uint8Array;
  /** Power density of the strongest cell per unit radiated power, km⁻². */
  readonly peakDensity: number;
  /** With link inputs: received power, dBm, into an isotropic antenna
   * (−Infinity where nothing lands). */
  readonly receivedDbm?: Float64Array;
}

// ---- complex arithmetic for the Fresnel coefficients ----

type Complex = readonly [number, number];
const sub = (a: Complex, b: Complex): Complex => [a[0] - b[0], a[1] - b[1]];
const add = (a: Complex, b: Complex): Complex => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const abs2 = (a: Complex) => a[0] * a[0] + a[1] * a[1];
function csqrt(a: Complex): Complex {
  const r = Math.hypot(a[0], a[1]);
  const re = Math.sqrt((r + a[0]) / 2);
  const im = Math.sign(a[1] || 1) * Math.sqrt(Math.max(0, (r - a[0]) / 2));
  return [re, im];
}

/**
 * Fraction of power reflected by the ground at a grazing angle, the mean of
 * the horizontal and vertical Fresnel power coefficients.
 */
export function groundReflectionPower(ground: GroundConstants, frequencyMHz: number, grazingDeg: number): number {
  if (!Number.isFinite(ground.sigma)) return 1; // perfect conductor
  const psi = Math.max(0, Math.min(90, grazingDeg)) * DEG;
  const lambda = C / (frequencyMHz * 1e6);
  const eps: Complex = [ground.epsilon, -60 * lambda * ground.sigma];
  const sin: Complex = [Math.sin(psi), 0];
  const root = csqrt(sub(eps, [Math.cos(psi) ** 2, 0]));
  const rh = abs2(sub(sin, root)) / abs2(add(sin, root));
  const epsSin = mul(eps, sin);
  const rv = abs2(sub(epsSin, root)) / abs2(add(epsSin, root));
  return (rh + rv) / 2;
}

/** Linear gain at an elevation in one pattern column (dB interpolation). */
function gainAt(pattern: GainPattern, phiIndex: number, elevationDeg: number): number {
  const x = (90 - elevationDeg) / pattern.dTheta;
  const i = Math.max(0, Math.min(pattern.thetaSteps - 2, Math.floor(x)));
  const t = x - i;
  const a = pattern.data[i * pattern.phiSteps + phiIndex];
  const b = pattern.data[(i + 1) * pattern.phiSteps + phiIndex];
  if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return 10 ** ((a + t * (b - a)) / 10);
}

/** Ground area, km², of a ring sector between two surface distances. */
function ringArea(r1: number, r2: number, widthRad: number): number {
  return widthRad * EARTH_RADIUS_KM ** 2 * (Math.cos(r1 / EARTH_RADIUS_KM) - Math.cos(r2 / EARTH_RADIUS_KM));
}

/**
 * Map relative power density over bearings and ground range.
 * `fan` is the ray fan at the operating frequency, evenly spaced from 0° to 90°.
 */
export function computeCoverage(
  pattern: GainPattern,
  fan: readonly RayResult[],
  frequencyMHz: number,
  ground: GroundConstants,
  maxHops = 3,
  link?: LinkInputs,
): CoverageMap | undefined {
  // First pass over the widest possible range finds the farthest cell that
  // will be drawn; the second recomputes at that radius for finer bins.
  // Both passes sample the same bearings, so their path samples are shared,
  // and the antenna gains along the fan do not depend on the radius.
  const paths = pathCacheFor(link, pattern.dPhi);
  const gains = fanGains(pattern, fan);
  const wide = mapCoverage(pattern, fan, frequencyMHz, ground, maxHops, undefined, link, paths, gains);
  if (!wide) return undefined;
  let lastBin = -1;
  for (let cell = 0; cell < wide.relativeDb.length; cell++) {
    const drawn = wide.receivedDbm ? wide.receivedDbm[cell]! >= S1_DBM : wide.relativeDb[cell]! >= COVERAGE_FLOOR_DB;
    if (drawn) lastBin = Math.max(lastBin, cell % COVERAGE_BINS);
  }
  if (lastBin < 0) return wide;
  const radius = Math.min(wide.maxRangeKm, (lastBin + 1) * wide.binKm * 1.05);
  return mapCoverage(pattern, fan, frequencyMHz, ground, maxHops, radius, link, paths, gains) ?? wide;
}

/** Point at a distance and compass bearing along a great circle. */
function destination(latDeg: number, lonDeg: number, bearingDeg: number, distanceKm: number) {
  const d = distanceKm / EARTH_RADIUS_KM, b = bearingDeg * DEG;
  const lat1 = latDeg * DEG, lon1 = lonDeg * DEG;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 = lon1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: lat2 / DEG, lon: ((lon2 / DEG + 540) % 360) - 180 };
}

const PATH_STEP_KM = 100;
const FIELD_EVERY = 4; // field samples every 400 km, interpolated between

/** Raw samples along one bearing, every 100 km from the station: solar
 * zenith at every point, field-derived values at every FIELD_EVERY-th. */
interface PathSamples {
  readonly chi: number[];
  readonly fL: number[];
  readonly winter: number[];
}

/** Path samples by bearing, for one link. */
type PathCache = Map<number, PathSamples>;

// The propagation panel redraws the map for every new pattern, transmitter
// power or ground at the same link, and the path samples depend only on the
// link's instant and station and on the bearing. The last link's samples are
// kept; keying on the sector width bounds the map to one set of bearings.
let lastPaths: { time: number; latitudeDeg: number; longitudeDeg: number; dPhi: number; paths: PathCache } | undefined;

function pathCacheFor(link: LinkInputs | undefined, dPhi: number): PathCache {
  if (!link) return new Map();
  const time = link.date.getTime();
  if (!lastPaths || !Object.is(lastPaths.time, time) || !Object.is(lastPaths.latitudeDeg, link.latitudeDeg) ||
    !Object.is(lastPaths.longitudeDeg, link.longitudeDeg) || !Object.is(lastPaths.dPhi, dPhi)) {
    lastPaths = { time, latitudeDeg: link.latitudeDeg, longitudeDeg: link.longitudeDeg, dPhi, paths: new Map() };
  }
  return lastPaths.paths;
}

/**
 * Absorption inputs sampled along one bearing: solar zenith, longitudinal
 * gyrofrequency at 100 km and the winter-anomaly factor, every 100 km.
 * Samples already in `cache` (same link and bearing) are reused, since each
 * one depends only on its distance along the path. The sample for a distance
 * km is index max(0, min(n − 1, round(km / PATH_STEP_KM))).
 */
function samplePath(link: LinkInputs, bearingDeg: number, maxKm: number, cache?: PathCache) {
  const n = Math.ceil(maxKm / PATH_STEP_KM) + 1;
  const chi = new Float64Array(n), fL = new Float64Array(n), winter = new Float64Array(n);
  const date = link.date;
  const month = date.getUTCMonth() + 1;
  const decimal = decimalYear(date.getUTCFullYear(), month, date.getUTCDate());
  let raw = cache?.get(bearingDeg);
  if (!raw) {
    raw = { chi: [], fL: [], winter: [] };
    cache?.set(bearingDeg, raw);
  }
  for (let i = raw.chi.length; i < n; i++) {
    const p = destination(link.latitudeDeg, link.longitudeDeg, bearingDeg, i * PATH_STEP_KM);
    raw.chi.push(solarZenithAtDeg(date, p.lat, p.lon));
    if (i % FIELD_EVERY === 0) {
      const field = geomagneticField(decimal, p.lon, p.lat, 100);
      raw.fL.push(gyrofrequencyMHz(field.totalNt) * Math.abs(Math.sin(field.inclinationDeg * DEG)));
      raw.winter.push(winterAnomalyFactor(month, dipoleLatitudeDeg(decimal, p.lat, p.lon)));
    }
  }
  for (let i = 0; i < n; i++) chi[i] = raw.chi[i]!;
  for (let i = 0; i < n; i += FIELD_EVERY) {
    fL[i] = raw.fL[i / FIELD_EVERY]!;
    winter[i] = raw.winter[i / FIELD_EVERY]!;
  }
  for (let i = 0; i < n; i++) {
    if (i % FIELD_EVERY === 0) continue;
    const lo = i - (i % FIELD_EVERY), hi = Math.min(n - 1, lo + FIELD_EVERY);
    const last = hi % FIELD_EVERY === 0 ? hi : lo;
    const t = last === lo ? 0 : (i - lo) / (last - lo);
    fL[i] = fL[lo]! + t * (fL[last]! - fL[lo]!);
    winter[i] = t < 0.5 ? winter[lo]! : winter[last]!;
  }
  return { n, chi, fL, winter };
}

/** Antenna gains along the fan, per sector; independent of the map radius. */
interface FanGains {
  /** Linear gain of each ray, [sector × fan.length + ray]. */
  readonly rayGain: Float64Array;
  readonly peakGain: number;
  /** Power radiated into each band between returning rays, per unit input,
   * [sector × (fan.length − 1) + band]; 0 where either ray escapes. */
  readonly radiated: Float64Array;
}

function fanGains(pattern: GainPattern, fan: readonly RayResult[]): FanGains {
  const sectors = pattern.phiSteps;
  const bands = Math.max(0, fan.length - 1);
  const step = fan.length > 1 ? fan[1]!.elevationDeg - fan[0]!.elevationDeg : 0;
  const widthRad = Math.min(360, pattern.dPhi) * DEG;
  const rayGain = new Float64Array(sectors * fan.length);
  const radiated = new Float64Array(sectors * bands);
  let peakGain = 0;
  for (let pi = 0; pi < sectors; pi++) {
    for (let k = 0; k < fan.length; k++) {
      const gain = gainAt(pattern, pi, fan[k]!.elevationDeg);
      rayGain[pi * fan.length + k] = gain;
      peakGain = Math.max(peakGain, gain);
    }
    for (let k = 0; k < bands; k++) {
      const a = fan[k]!, b = fan[k + 1]!;
      if (!a.returns || !b.returns) continue;
      const mid = (a.elevationDeg + b.elevationDeg) / 2;
      radiated[pi * bands + k] = gainAt(pattern, pi, mid) * Math.cos(mid * DEG) * step * DEG * widthRad / (4 * Math.PI);
    }
  }
  return { rayGain, peakGain, radiated };
}

/** The map out to a fixed radius (or the farthest significant landing). */
export function mapCoverage(
  pattern: GainPattern,
  fan: readonly RayResult[],
  frequencyMHz: number,
  ground: GroundConstants,
  maxHops: number,
  radiusKm?: number,
  link?: LinkInputs,
  paths?: PathCache,
  gains?: FanGains,
): CoverageMap | undefined {
  if (fan.length < 2 || pattern.phiSteps < 1) return undefined;
  const sectors = pattern.phiSteps;
  const bands = fan.length - 1;
  const widthRad = Math.min(360, pattern.dPhi) * DEG;

  // Plot radius: the farthest landing of any ray within the floor of the
  // pattern's peak, after the last hop.
  const { rayGain, peakGain, radiated: radiatedByBand } = gains ?? fanGains(pattern, fan);
  if (!(peakGain > 0)) return undefined;
  const significant = peakGain * 10 ** (COVERAGE_FLOOR_DB / 10);
  let farthest = 0;
  for (let pi = 0; pi < sectors; pi++) {
    for (let k = 0; k < fan.length; k++) {
      const ray = fan[k]!;
      if (ray.returns && rayGain[pi * fan.length + k]! >= significant) {
        farthest = Math.max(farthest, ray.rangeKm! * maxHops);
      }
    }
  }
  if (!(farthest > 0)) return undefined;
  const maxRangeKm = Math.min(radiusKm ?? farthest, Math.PI * EARTH_RADIUS_KM * 0.999);
  const binKm = maxRangeKm / COVERAGE_BINS;

  const power = new Float64Array(sectors * COVERAGE_BINS);
  const hopPower = new Float64Array(sectors * COVERAGE_BINS * maxHops);

  // Ground reflection and the D-region incidence depend only on the band's
  // elevation, not its bearing.
  const reflectByBand = new Float64Array(bands);
  const incidenceCosByBand = new Float64Array(bands);
  for (let k = 0; k < bands; k++) {
    const a = fan[k]!, b = fan[k + 1]!;
    if (a.returns && b.returns) {
      const mid = (a.elevationDeg + b.elevationDeg) / 2;
      reflectByBand[k] = groundReflectionPower(ground, frequencyMHz, mid);
      if (link) incidenceCosByBand[k] = dRegionIncidenceCos(mid);
    }
  }

  // Per path sample, the parts of each hop's absorption (hopAbsorptionDb)
  // that depend only on the sample: the solar factor and (f + fL)².
  const sunspots = link ? Math.max(0, link.sunspotNumber) : 0;
  const pathSamples = Math.ceil(maxRangeKm / PATH_STEP_KM) + 1;
  const sunFactor = new Float64Array(link ? pathSamples : 0);
  const effective2 = new Float64Array(link ? pathSamples : 0);
  for (let pi = 0; pi < sectors; pi++) {
    const along = link ? samplePath(link, phiToBearingDeg(pi * pattern.dPhi), maxRangeKm, paths) : undefined;
    if (along) {
      for (let i = 0; i < along.n; i++) {
        const chi = along.chi[i]!;
        sunFactor[i] = chi < 90 ? solarAbsorptionFactor(sunspots, chi) : 0;
        effective2[i] = (frequencyMHz + Math.max(0, along.fL[i]!)) ** 2;
      }
    }
    for (let k = 0; k < bands; k++) {
      const a = fan[k]!, b = fan[k + 1]!;
      if (!a.returns || !b.returns) continue;
      const radiated = radiatedByBand[pi * bands + k]!;
      if (!(radiated > 0)) continue;
      const reflect = reflectByBand[k]!;
      const hopKm = (a.rangeKm! + b.rangeKm!) / 2;
      let carried = radiated;
      for (let n = 1; n <= maxHops; n++) {
        if (n > 1) carried *= reflect;
        if (along) {
          // This hop's absorption, at its midpoint along the path: the
          // sample's hopAbsorptionDb, zero with the sun below the horizon.
          const i = Math.max(0, Math.min(along.n - 1, Math.round((n - 0.5) * hopKm / PATH_STEP_KM)));
          const absorptionDb = along.chi[i]! < 90
            ? sunFactor[i]! / incidenceCosByBand[k]! / effective2[i]! * along.winter[i]!
            : 0;
          carried *= 10 ** (-absorptionDb / 10);
        }
        const lo = Math.min(a.rangeKm!, b.rangeKm!) * n;
        const hi = Math.max(a.rangeKm!, b.rangeKm!) * n;
        if (lo >= maxRangeKm) continue;
        // Spread the band's power evenly along its ground stretch, then
        // into the bins it crosses.
        const span = Math.max(hi - lo, 1e-6);
        const first = Math.floor(lo / binKm);
        const last = Math.min(COVERAGE_BINS - 1, Math.floor(hi / binKm));
        for (let bin = first; bin <= last; bin++) {
          const overlap = Math.min(hi, (bin + 1) * binKm) - Math.max(lo, bin * binKm);
          if (overlap <= 0 && span > 1e-6) continue;
          const share = span > 1e-6 ? overlap / span : 1;
          const cell = pi * COVERAGE_BINS + bin;
          power[cell] += carried * share;
          hopPower[cell * maxHops + n - 1] += carried * share;
        }
      }
    }
  }

  const density = new Float64Array(power.length);
  let maxDensity = 0;
  for (let pi = 0; pi < sectors; pi++) {
    for (let bin = 0; bin < COVERAGE_BINS; bin++) {
      const cell = pi * COVERAGE_BINS + bin;
      density[cell] = power[cell]! / ringArea(bin * binKm, (bin + 1) * binKm, widthRad);
      maxDensity = Math.max(maxDensity, density[cell]!);
    }
  }
  const relativeDb = new Float64Array(power.length);
  const dominantHops = new Uint8Array(power.length);
  for (let cell = 0; cell < power.length; cell++) {
    relativeDb[cell] = density[cell]! > 0 ? 10 * Math.log10(density[cell]! / maxDensity) : -Infinity;
    let best = 0;
    for (let n = 0; n < maxHops; n++) {
      if (hopPower[cell * maxHops + n]! > (best ? hopPower[cell * maxHops + best - 1]! : 0)) best = n + 1;
    }
    dominantHops[cell] = best;
  }
  let receivedDbm: Float64Array | undefined;
  if (link) {
    // W per km² of ground for the radiated power, then the power an
    // isotropic antenna (effective area λ²/4π) collects.
    const watts = Math.max(0, link.txPowerW) * 10 ** ((link.realizedGainOffsetDb ?? 0) / 10);
    const lambda = C / (frequencyMHz * 1e6);
    const aperture = lambda * lambda / (4 * Math.PI) * POLARISATION_FACTOR;
    receivedDbm = new Float64Array(power.length);
    for (let cell = 0; cell < power.length; cell++) {
      const perM2 = density[cell]! * watts / 1e6;
      receivedDbm[cell] = perM2 > 0 ? 10 * Math.log10(perM2 * aperture) + 30 : -Infinity;
    }
  }
  return {
    maxRangeKm,
    binKm,
    bearingsDeg: Array.from({ length: sectors }, (_, pi) => phiToBearingDeg(pi * pattern.dPhi)),
    sectorWidthDeg: Math.min(360, pattern.dPhi),
    relativeDb,
    dominantHops,
    peakDensity: maxDensity,
    receivedDbm,
  };
}
