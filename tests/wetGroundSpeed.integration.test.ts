// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MomwireEngine } from '../src/physics/momwireEngine';
import { useAntennaStore, selectSimulationInput } from '../src/store/antennaStore';

// Wires close to sea water once took 18-28 s per frequency, because the ground
// integrals chased a tolerance that rounding put out of reach
// (engine-build/patches/sommerfeld-section-floor.patch). They take about 2 s
// now. The limit is far above that, so it fails only if the problem returns.
const LIMIT_MS = 12_000;

describe('solve time over sea water', () => {
  beforeEach(() => useAntennaStore.setState(useAntennaStore.getInitialState(), true));

  // Impedances from before the patch: it must not change the answer.
  it.each([
    ['vertical-whip', 32.0243, -52.5688],
    ['sloping-v', 692.29, -125.835],
  ] as const)('%s solves in seconds, with an unchanged result', async (type, r, x) => {
    const store = useAntennaStore.getState();
    store.setAntennaType(type);
    store.setFrequency(7.1);
    store.setGround('sea');
    store.setFeedline('none');
    const engine = new MomwireEngine({ baseUrl: pathToFileURL(resolve(__dirname, '../public') + '/').href });
    await engine.init();
    const start = performance.now();
    const { impedance } = await engine.simulate(selectSimulationInput(useAntennaStore.getState()));
    expect(performance.now() - start).toBeLessThan(LIMIT_MS);
    expect(impedance.R).toBeCloseTo(r, 2);
    expect(impedance.X).toBeCloseTo(x, 2);
  }, 60_000);
});
