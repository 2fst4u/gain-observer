const DEG = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Full ground arc for one specular reflection from a spherical shell: the
 * thin-layer limit of the ray tracer, used as its reference in tests.
 * The half-hop central angle is π/2 − ε − asin(R cos ε / (R + h)).
 * Vertical incidence returns exactly zero; a horizontal ray has the finite
 * horizon-to-horizon range 2R acos(R / (R + h)). No range is inferred from
 * antenna gain, mismatch, or the existence of a real ionospheric path.
 */
export function hopRangeKm(takeoffElevationDeg: number, shellHeightKm: number): number {
  const elevation = clamp(takeoffElevationDeg, 0, 90);
  if (elevation === 90) return 0;
  const eps = elevation * DEG;
  const height = clamp(shellHeightKm, 50, 1000);
  const gamma = Math.asin(EARTH_RADIUS_KM * Math.cos(eps) / (EARTH_RADIUS_KM + height));
  const halfAngle = Math.PI / 2 - eps - gamma;
  return Math.max(0, 2 * EARTH_RADIUS_KM * halfAngle);
}
