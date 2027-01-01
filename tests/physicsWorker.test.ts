import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// We mock MomwireEngine and export a mock instance so we can change its behavior per test
const mockEngineInstance = {
  init: vi.fn(),
  simulate: vi.fn(),
  sweepImpedance: vi.fn()
};

vi.mock('../src/physics/momwireEngine', () => {
  return {
    MomwireEngine: class MockMomwireEngine {
      init = mockEngineInstance.init;
      simulate = mockEngineInstance.simulate;
      sweepImpedance = mockEngineInstance.sweepImpedance;
    }
  };
});

describe('physicsWorker error path test', () => {
  let postMessageSpy: ReturnType<typeof vi.fn>;
  let addEventListenerSpy: ReturnType<typeof vi.fn>;
  let consoleErrorSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    postMessageSpy = vi.fn();
    addEventListenerSpy = vi.fn();
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Mock global scope for DedicatedWorkerGlobalScope
    vi.stubGlobal('postMessage', postMessageSpy);
    vi.stubGlobal('addEventListener', addEventListenerSpy);

    // Reset mock implementation for each test
    mockEngineInstance.init.mockReset();
    mockEngineInstance.simulate.mockReset();
    mockEngineInstance.sweepImpedance.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    consoleErrorSpy.mockRestore();
  });

  it('posts error message when initialization fails with an Error', async () => {
    // Set up the mock rejection before importing the worker
    mockEngineInstance.init.mockRejectedValue(new Error('Mock initialization failure'));

    // Dynamically import to ensure mock globals and mock MomwireEngine are picked up
    await import('../src/workers/physicsWorker');

    // Wait for the promise chain in physicsWorker.ts to resolve/reject
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(postMessageSpy).toHaveBeenCalledWith({
      id: -1,
      type: 'error',
      message: 'Engine init failed: Mock initialization failure',
    });

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[worker] engine init failed',
      expect.any(Error)
    );
  });

  it('posts error message when initialization fails with a non-Error', async () => {
    mockEngineInstance.init.mockRejectedValue('String error');

    await import('../src/workers/physicsWorker');

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(postMessageSpy).toHaveBeenCalledWith({
      id: -1,
      type: 'error',
      message: 'Engine init failed: String error',
    });
  });

  it('posts ready message when initialization succeeds', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(postMessageSpy).toHaveBeenCalledWith({ type: 'ready' });
  });

  it('posts result message when simulate succeeds', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    let messageHandler!: (msg: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'message') messageHandler = handler;
    });

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    mockEngineInstance.simulate.mockResolvedValue({ some: 'result' });
    mockEngineInstance.sweepImpedance.mockResolvedValue([{ f: 1 }]);

    messageHandler({ data: { id: 123, type: 'simulate', input: { frequency: 14 } } });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(postMessageSpy).toHaveBeenCalledWith({
      id: 123,
      type: 'result',
      result: { some: 'result' },
      sweep: [{ f: 1 }]
    });
  });

  it('posts error message when simulate fails', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    let messageHandler!: (msg: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'message') messageHandler = handler;
    });

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    mockEngineInstance.simulate.mockRejectedValue(new Error('Simulate failed'));
    mockEngineInstance.sweepImpedance.mockResolvedValue([]);

    messageHandler({ data: { id: 124, type: 'simulate', input: { frequency: 14 } } });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(postMessageSpy).toHaveBeenCalledWith({
      id: 124,
      type: 'error',
      message: 'Simulate failed'
    });
  });

  it('handles worker error events', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);
    let errorHandler!: (ev: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'error') errorHandler = handler;
    });

    await import('../src/workers/physicsWorker');

    // Simulate an error event
    errorHandler({ message: 'worker error', error: new Error('test') });

    expect(consoleErrorSpy).toHaveBeenCalledWith('[worker error]', 'worker error', expect.any(Error));
  });

  it('handles worker unhandledrejection events', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);
    let rejectionHandler!: (ev: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'unhandledrejection') rejectionHandler = handler;
    });

    await import('../src/workers/physicsWorker');

    // Simulate an unhandledrejection event
    rejectionHandler({ reason: 'promise rejected' });

    expect(consoleErrorSpy).toHaveBeenCalledWith('[worker unhandledrejection]', 'promise rejected');
  });

  it('ignores messages with unknown types', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    let messageHandler!: (msg: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'message') messageHandler = handler;
    });

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    // Reset postMessageSpy to ensure we only catch calls from the message handler
    postMessageSpy.mockClear();

    // Send a message with an unknown type
    messageHandler({ data: { id: 125, type: 'unknown_type', input: { frequency: 14 } } });

    await new Promise(resolve => setTimeout(resolve, 0));

    // verify simulate was not called
    expect(mockEngineInstance.simulate).not.toHaveBeenCalled();
    // verify postMessage was not called
    expect(postMessageSpy).not.toHaveBeenCalled();
  });

  it('posts error message when simulate fails with a non-Error object', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    let messageHandler!: (msg: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'message') messageHandler = handler;
    });

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    mockEngineInstance.simulate.mockRejectedValue('String Error');
    mockEngineInstance.sweepImpedance.mockResolvedValue([]);

    messageHandler({ data: { id: 124, type: 'simulate', input: { frequency: 14 } } });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(postMessageSpy).toHaveBeenCalledWith({
      id: 124,
      type: 'error',
      message: 'String Error'
    });
  });

  it('ignores messages from unauthorized origins', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    let messageHandler!: (msg: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'message') messageHandler = handler;
    });

    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    postMessageSpy.mockClear();

    messageHandler({
      origin: 'https://evil.com',
      data: { id: 126, type: 'simulate', input: { frequency: 14 } }
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(consoleWarnSpy).toHaveBeenCalledWith('[worker] dropping cross-origin message from', 'https://evil.com');
    expect(mockEngineInstance.simulate).not.toHaveBeenCalled();
    expect(postMessageSpy).not.toHaveBeenCalled();

    consoleWarnSpy.mockRestore();
  });

  it('posts sweep message when sweep succeeds', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    let messageHandler!: (msg: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'message') messageHandler = handler;
    });

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    const mockSweepData = [{ frequencyMHz: 14, swr: 1.2, r: 50, x: 0 }];
    mockEngineInstance.sweepImpedance.mockResolvedValue(mockSweepData);

    messageHandler({
      data: {
        id: 200,
        type: 'sweep',
        input: { frequency: 14 },
        window: { startMHz: 13, endMHz: 15 }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(mockEngineInstance.sweepImpedance).toHaveBeenCalledWith(
      { frequency: 14 },
      { points: undefined, displayRatio: undefined, window: { startMHz: 13, endMHz: 15 } }
    );
    expect(postMessageSpy).toHaveBeenCalledWith({
      id: 200,
      type: 'sweep',
      sweep: mockSweepData
    });
  });

  it('posts error message when sweep fails with an Error', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    let messageHandler!: (msg: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'message') messageHandler = handler;
    });

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    mockEngineInstance.sweepImpedance.mockRejectedValue(new Error('Sweep computation failed'));

    messageHandler({
      data: {
        id: 201,
        type: 'sweep',
        input: { frequency: 14 },
        window: { startMHz: 13, endMHz: 15 }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(postMessageSpy).toHaveBeenCalledWith({
      id: 201,
      type: 'error',
      message: 'Sweep computation failed'
    });
  });

  it('posts error message when sweep fails with a non-Error object', async () => {
    mockEngineInstance.init.mockResolvedValue(undefined);

    let messageHandler!: (msg: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
    addEventListenerSpy.mockImplementation((type, handler) => {
      if (type === 'message') messageHandler = handler;
    });

    await import('../src/workers/physicsWorker');
    await new Promise(resolve => setTimeout(resolve, 0));

    mockEngineInstance.sweepImpedance.mockRejectedValue('String Sweep Error');

    messageHandler({
      data: {
        id: 202,
        type: 'sweep',
        input: { frequency: 14 },
        window: { startMHz: 13, endMHz: 15 }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(postMessageSpy).toHaveBeenCalledWith({
      id: 202,
      type: 'error',
      message: 'String Sweep Error'
    });
  });
});
