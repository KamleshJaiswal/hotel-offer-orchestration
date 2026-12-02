
import {
  afterEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import CircuitBreaker from 'opossum';

import {
  createCircuitBreaker,
  isCircuitOpenError
} from './circuit-breaker';

vi.mock('../logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn()
  }
}));

const breakers: CircuitBreaker<[], string>[] = [];

function setup(
  action: () => Promise<string>
) {
  const breaker = createCircuitBreaker(
    'test-supplier',
    action,
    {
      timeout: 500,
      resetTimeout: 100,
      volumeThreshold: 3,
      errorThresholdPercentage: 50,
      rollingCountTimeout: 10000,
      rollingCountBuckets: 10
    }
  );

  breakers.push(breaker);

  return breaker;
}

afterEach(() => {
  for (const breaker of breakers) {
    breaker.shutdown();
  }

  breakers.length = 0;
});

describe('Circuit breaker', () => {

  it('starts in the closed state', () => {
    const breaker = setup(
      async () => 'success'
    );

    expect(breaker.closed).toBe(true);
    expect(breaker.opened).toBe(false);
  });

  it('allows successful requests', async () => {
    const action = vi.fn()
      .mockResolvedValue('success');

    const breaker = setup(action);

    await expect(
      breaker.fire()
    ).resolves.toBe('success');

    expect(action).toHaveBeenCalledTimes(1);
  });

  it('opens after the failure threshold is exceeded', async () => {
    const action = vi.fn()
      .mockRejectedValue(new Error('Supplier down'));

    const breaker = setup(action);

    for (let i = 0; i < 3; i++) {
      await expect(
        breaker.fire()
      ).rejects.toThrow('Supplier down');
    }

    expect(breaker.opened).toBe(true);
  });

  it('rejects calls without executing the action when open', async () => {
    const action = vi.fn()
      .mockResolvedValue('success');

    const breaker = setup(action);

    breaker.open();

    await expect(
      breaker.fire()
    ).rejects.toMatchObject({
      code: 'EOPENBREAKER'
    });

    expect(action).not.toHaveBeenCalled();
  });

  it('closes after a successful recovery trial', async () => {
    const action = vi.fn()
      .mockResolvedValue('recovered');

    const breaker = setup(action);

    const halfOpen = new Promise<void>(resolve => {
      breaker.once('halfOpen', resolve);
    });

    breaker.open();

    await halfOpen;

    expect(breaker.halfOpen).toBe(true);

    await expect(
      breaker.fire()
    ).resolves.toBe('recovered');

    expect(breaker.closed).toBe(true);
  });

  it('reopens after a failed recovery trial', async () => {
    const action = vi.fn()
      .mockRejectedValue(new Error('Still down'));

    const breaker = setup(action);

    const halfOpen = new Promise<void>(resolve => {
      breaker.once('halfOpen', resolve);
    });

    breaker.open();

    await halfOpen;

    await expect(
      breaker.fire()
    ).rejects.toThrow('Still down');

    expect(breaker.opened).toBe(true);
  });

  it('isolates independent circuit breakers', async () => {
    const actionA = vi.fn()
      .mockResolvedValue('A');

    const actionB = vi.fn()
      .mockResolvedValue('B');

    const breakerA = setup(actionA);
    const breakerB = setup(actionB);

    breakerA.open();

    await expect(
      breakerA.fire()
    ).rejects.toMatchObject({
      code: 'EOPENBREAKER'
    });

    await expect(
      breakerB.fire()
    ).resolves.toBe('B');

    expect(actionA).not.toHaveBeenCalled();
    expect(actionB).toHaveBeenCalledTimes(1);
    expect(breakerB.closed).toBe(true);
  });

  it('recognizes circuit-open errors', () => {
    expect(
      isCircuitOpenError({
        code: 'EOPENBREAKER'
      })
    ).toBe(true);

    expect(
      isCircuitOpenError(
        new Error('Network failure')
      )
    ).toBe(false);

    expect(
      isCircuitOpenError(null)
    ).toBe(false);
  });
});
