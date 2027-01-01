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
| Terminated-delta choked feed fails convergence | Rejected at first; modelled since the January 2027 engine change (below). Stale results are cleared after a failure | `averageGainTest.integration.test.ts`, `usePhysicsEngine.test.tsx` |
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

Two limitations were recorded at the time: the choked terminated-delta feed did
not converge, and the source of the shipped NEC-2 binary was unknown. The
January 2027 engine change (below) resolved both.

At the time, a clean install passed 108 test files / 1,194 tests with no
skips, ESLint, TypeScript checks and the production build.

## SWR curve, lobe elevation and solve latency (November 2026)

| Finding | Implemented repair | Regression evidence |
|---|---|---|
| SWR chart joined 15 NEC samples with straight lines in SWR, misreading the minimum by up to 0.12 SWR / 42 kHz and 2:1 edges by up to 4 kHz against a 281-point NEC reference | Cubic Hermite spline through the complex reflection coefficient between samples (`swrInterpolation.ts`); same NEC solves, errors ≤ 0.006 SWR and ≤ 1.8 kHz | `swrInterpolation.test.ts`, `swrChartUtils.test.ts` |
| Hop range used the nearest 2° pattern row; at low take-off angles 1° moves a 300 km shell hop by 150–200 km | Parabolic peak fit through the lobe's three rows (elevation only; gain stays the solved sample) | `propagation.test.ts` |
| Real-ground sweeps cost ~23 ms per frequency (Sommerfeld tables) and ran serially behind the pattern on one worker | Pattern and sweep slices run on a worker pool (one per core, capped per device tier); superseded queued requests are skipped | `usePhysicsEngine.test.tsx`; Chromium, 4 cores: ~590 ms → ~280 ms per re-solve |

## Engine change: NEC-2 to momwire (January 2027)

The NEC-2 (nec2c) binary was replaced by momwire, a method-of-moments solver
with B-spline currents that reads the same card decks. It is built from pinned
sources (`engine-build/`).

Impedance from both engines at 7.1 MHz, 12 m high, over pastoral ground,
without a feedline, is below.

| Antenna | NEC-2 (Ω) | momwire (Ω) | Peak gain, NEC-2 → momwire (dBi) |
|---|---|---|---|
| Dipole | 82.7 − j28.9 | 82.7 − j28.6 | 5.86 → 5.86 |
| Inverted-V | 69.1 − j3.1 | 69.6 − j2.8 | 5.35 → 5.32 |
| Folded dipole | 354.0 + j35.3 | 354.1 + j34.9 | 5.90 → 5.90 |
| 3-element Yagi | 37.1 − j0.1 | 36.9 + j0.3 | 10.58 → 10.59 |
| Delta loop | 181.1 − j65.9 | 174.4 − j70.7 | −0.70 → −0.56 |
| Inverted-L | 35.1 − j34.4 | 34.7 − j32.8 | −0.45 → −0.40 |
| Vertical whip | 17.0 − j71.4 | 16.4 − j67.4 | −0.11 → 0.04 |
| Terminated delta | 900.6 − j244.1 | 853.0 − j264.8 | −4.95 → −4.89 |
| Sloping-V (different termination, below) | 664.8 − j334.4 | 667.5 − j79.3 | −1.48 → −1.22 |

The engines agree closely on straight, evenly divided wires and differ most
where wires meet at an angle or change segment length abruptly.
In free space, integrating the pattern should give back the radiated
efficiency. NEC-2 missed by 0.11 to 0.17 dB for the delta loop, whip and
inverted-L, and by 0.85 dB for the terminated delta. momwire is within 0.01 dB
for all four.

The choked terminated-delta feed now passes the same power check within 0.05 dB,
and tripling every wire's segments moves its impedance by under 2 Ω and its gain
by under 0.1 dB (`averageGainTest.integration.test.ts`). The rejection was
removed and that antenna's choke is on by default.

The sloping-V's resistors now connect to earth through a ground wire at each tip.
NEC-2 could not connect a wire to real soil, so eight elevated radials under each
tip stood in for the earth; they are gone. momwire can also model a buried stake,
but declines two stakes as far apart as these tips. Where it did solve them,
peak gain was within 0.1 dB of the bonded wire.

momwire is slower. In the built app, a height change typically shows its result
in 0.3 to 0.7 s, against 0.3 to 0.45 s with NEC-2; the folded dipole takes 4.3 s
against 1.6 s. A new antenna or band over real ground first needs ground tables
for every frequency in the SWR sweep: about 1 to 2.4 s over average soil, against
about 0.4 s. Sea water is the worst case, at 7 to 8 s for the vertical whip and
sloping-V; later height changes there take about 1 s or less. These are single
runs on a 4-core machine.

Sea water was far slower at first: 18 to 28 s for each frequency. Near |x| = 12
the solver's Hankel functions carry fewer digits than its ground integrals ask
for, so those integrals subdivided to their depth limit without getting any
closer. `engine-build/patches/sommerfeld-section-floor.patch` stops them once the
error left is negligible, which changes the integrals by about one part in 10¹².
