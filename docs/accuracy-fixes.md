# Accuracy repair status

Fixes made after an accuracy review of the model. Tests use the real committed
NEC Wasm where solver behaviour matters; analytic circuit checks verify the
feed-network calculations independently.

| Finding | Implemented repair | Regression evidence |
|---|---|---|
| Folded mesh creates artificial power | Align parallel longitudinal cells and source/load cells; reject invalid or excessive meshes rather than silently capping them | `geometryAccuracy.integration.test.ts`: nine frequency/aperture cases and independent mesh refinement |
| Ordinary cable attenuation absent | Distributed complex line two-port and exact ideal-transformer cascade; rebuild networks at each frequency | `transmissionLine.test.ts`, `physicalMetrics.integration.test.ts` |
| Horizon integral invents power below ground | Explicit sphere/hemisphere support and correct endpoint weights; fixed scientific 2° sampling | `patternIntegral.test.ts`, `averageGainTest.integration.test.ts` |
| Tuning changes installed counterpoises | Persist design frequency separately; preserve wire endpoints while tuning | `antennaStateAccuracy.test.ts`, `counterpoiseGeometry.test.ts`, `modelAccuracyMapping.test.ts` |
| Terminated-delta choked feed fails convergence | Reject that configuration with an actionable explanation; clear stale results after failure | `averageGainTest.integration.test.ts`, `usePhysicsEngine.test.tsx` |
| Match ignores reactance | Use complex impedance and compare allowed ratios around the continuous SWR optimum | `impedance.test.ts`, `TransformerControl.test.tsx` |
| ATU assumes a matched 450 Ω main line | Explicit finite-Q L circuit feeding separate 50 Ω RG-213 main coax; no double subtraction of NEC cable loss | `atu.test.ts`, `modelAccuracyMapping.test.ts` |
| Propagation disagrees with realized gain | Share feed-system metrics; remove uncalibrated availability and signal-quality predictions | `propagation.test.ts`, `PropagationControl.test.tsx` |
| Manual longitude silently zero | Add manual longitude and disclose solar context's location | `PropagationInputs.test.tsx`, `propagation.test.ts` |
| Reference comparisons lose hardware settings | Snapshot matching, design and termination state; same metrics and geometry in both views | `StatsReadout.test.tsx`, `swrChartUtils.test.ts`, `AntennaScene.test.tsx` |
| Termination power includes choke heat | Attribute resistor heat from identified loads; show conductor/network losses separately | `terminationDiagnostics.test.ts`, `StatsReadout.test.tsx` |

Additional repairs model copper conductivity, use fixed near-ground clearance
over real soil, distinguish escaping efficiency from the NEC budget, avoid
interpreting current-envelope range as reflection, and route the full cable
outside the loop plane so it cannot accidentally connect to the base.

The ray view was reduced to an ideal-shell geometry illustration at the time.
In November 2026 the shell was replaced by rays traced through the IRI
monthly-median ionosphere (see "Skywave propagation" in `antenna-spec.md`).
Received SNR and availability are still not calculated.

Two limitations remain explicit: the choked terminated-delta feed has not been
numerically repaired, and the original native engine source/toolchain has not
been recovered. The first is unresolved, so the engine rejects that
configuration. The second is documented, with the artifact hashes and the
source checks required for future builds, in
[`nec2-build/PROVENANCE.md`](../nec2-build/PROVENANCE.md).

At the time, a clean install passed 108 test files / 1,194 tests with no
skips, ESLint, TypeScript checks and the production build.

## SWR curve, lobe elevation and solve latency (November 2026)

| Finding | Implemented repair | Regression evidence |
|---|---|---|
| SWR chart joined 15 NEC samples with straight lines in SWR, misreading the minimum by up to 0.12 SWR / 42 kHz and 2:1 edges by up to 4 kHz against a 281-point NEC reference | Cubic Hermite spline through the complex reflection coefficient between samples (`swrInterpolation.ts`); same NEC solves, errors ≤ 0.006 SWR and ≤ 1.8 kHz | `swrInterpolation.test.ts`, `swrChartUtils.test.ts` |
| Hop range used the nearest 2° pattern row; at low take-off angles 1° moves a 300 km shell hop by 150–200 km | Parabolic peak fit through the lobe's three rows (elevation only; gain stays the solved sample) | `propagation.test.ts` |
| Real-ground sweeps cost ~23 ms per frequency (Sommerfeld tables) and ran serially behind the pattern on one worker | Pattern and sweep slices run on a worker pool (one per core, capped per device tier); superseded queued requests are skipped | `usePhysicsEngine.test.tsx`; Chromium, 4 cores: ~590 ms → ~280 ms per re-solve |
