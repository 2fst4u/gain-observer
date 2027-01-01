import { afterEach, describe, expect, it, vi } from 'vitest';
import { MomwireEngine } from '../src/physics/momwireEngine';
import type { SimulationInput } from '../src/physics/types';

const INPUT: SimulationInput = {
  wires: [{ start: [0, 0, 1], end: [0, 0, 2], radius: 0.001, segments: 11, tag: 1 }],
  frequencyMHz: 14,
  ground: { type: 'free' },
  excitation: { wireTag: 1, segment: 6 },
  patternResolution: { thetaSteps: 2, phiSteps: 1 },
};
const ONE_POINT = { points: 1, window: { startMHz: 14, endMHz: 14 } };

const PATTERN = `
 - - - RADIATION PATTERNS - - -
  THETA    PHI    VERT    HORIZ    TOTAL
    0.00    0.00   -1.00   -2.00   10.00
`;
const IMPEDANCE = `
 - - - ANTENNA INPUT PARAMETERS - - -
     1     6 1.00000E+00 0.00000E+00 1.00000E-02 2.00000E-02 5.00000E+01-1.00000E+01 1.00000E-03 2.00000E-03 1.00000E+00
`;

/** A stand-in for the Wasm module whose solve() runs `solve`. */
function fakeModule(solve: () => { output?: string; error?: string }) {
  let last: { output?: string; error?: string } = {};
  return {
    ccall: vi.fn((name: string) => {
      if (name === 'solve') {
        last = solve();
        return last.error === undefined ? 1 : 0;
      }
      return (name === 'output' ? last.output : last.error) ?? '';
    }),
  };
}

function engineWith(...modules: ReturnType<typeof fakeModule>[]) {
  const engine = new MomwireEngine();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const instantiate = vi.spyOn(engine as any, 'instantiate');
  for (const module of modules) instantiate.mockResolvedValueOnce(module);
  return { engine, instantiate };
}

describe('MomwireEngine error handling', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports why the solver declined a model', async () => {
    const { engine } = engineWith(fakeModule(() => ({ error: 'an allocation failed' })));
    await expect(engine.simulate(INPUT)).rejects.toThrow('could not solve this model: an allocation failed');
  });

  it('reports the NEC ERROR line of a rejected deck, in both solve paths', async () => {
    const { engine } = engineWith(
      fakeModule(() => ({ output: '\n ***** NEC ERROR - segment 33 is out of range for tag 1\n' })),
    );
    const message = 'rejected this model: segment 33 is out of range for tag 1';
    await expect(engine.simulate(INPUT)).rejects.toThrow(message);
    await expect(engine.sweepImpedance(INPUT, ONE_POINT)).rejects.toThrow(message);
  });

  it('throws when the printout has no radiation pattern', async () => {
    const { engine } = engineWith(fakeModule(() => ({ output: `${IMPEDANCE}\n RUN TIME = 0.001` })));
    await expect(engine.simulate(INPUT)).rejects.toThrow(
      'did not produce a radiation pattern. Notices: Radiation pattern block not found in NEC output.',
    );
  });

  it('throws when the printout has no impedance', async () => {
    const { engine } = engineWith(fakeModule(() => ({ output: PATTERN })));
    await expect(engine.simulate(INPUT)).rejects.toThrow('did not produce an impedance result');
    await expect(engine.feedpointImpedance(INPUT)).rejects.toThrow('did not produce a feedpoint impedance');
    await expect(engine.sweepImpedance(INPUT, ONE_POINT)).rejects.toThrow('returned no impedance at 14 MHz');
  });

  it('reuses one module, and replaces it after a crash', async () => {
    let calls = 0;
    const crashing = fakeModule(() => {
      calls += 1;
      if (calls === 3) throw new WebAssembly.RuntimeError('memory access out of bounds');
      return { output: PATTERN + IMPEDANCE };
    });
    const healthy = fakeModule(() => ({ output: PATTERN + IMPEDANCE }));
    const { engine, instantiate } = engineWith(crashing, healthy);

    await engine.simulate(INPUT);
    await engine.simulate(INPUT);
    expect(instantiate).toHaveBeenCalledTimes(1);

    await expect(engine.simulate(INPUT)).rejects.toThrow('solver crashed: memory access out of bounds');
    await expect(engine.simulate(INPUT)).resolves.toMatchObject({ impedance: { R: 50, X: -10 } });
    expect(instantiate).toHaveBeenCalledTimes(2);
  });

  it('retries loading after a failed load', async () => {
    const { engine, instantiate } = engineWith();
    instantiate.mockRejectedValueOnce(new Error('network down'));
    instantiate.mockResolvedValueOnce(fakeModule(() => ({ output: PATTERN + IMPEDANCE })));

    await expect(engine.init()).rejects.toThrow('network down');
    await expect(engine.init()).resolves.toBeUndefined();
  });
});
