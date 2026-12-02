
import CircuitBreaker from 'opossum';

import { logger } from '../logger';

export interface BreakerOptions {
  timeout: number;
  errorThresholdPercentage: number;
  resetTimeout: number;
  rollingCountTimeout: number;
  rollingCountBuckets: number;
  volumeThreshold: number;
}

export function createCircuitBreaker<
  TArgs extends unknown[],
  TResult
>(
  name: string,
  action: (...args: TArgs) => Promise<TResult>,
  overrides: Partial<BreakerOptions> = {}
): CircuitBreaker<TArgs, TResult> {

  const breaker = new CircuitBreaker<TArgs, TResult>(
    action,
    {
      timeout: 4000,
      errorThresholdPercentage: 50,
      resetTimeout: 15000,
      rollingCountTimeout: 10000,
      rollingCountBuckets: 10,
      volumeThreshold: 5,
      ...overrides
    }
  );

  breaker.on('open', () => {
    logger.warn(
      { breaker: name },
      'circuit opened'
    );
  });

  breaker.on('halfOpen', () => {
    logger.info(
      { breaker: name },
      'circuit half-open'
    );
  });

  breaker.on('close', () => {
    logger.info(
      { breaker: name },
      'circuit closed'
    );
  });

  breaker.on('reject', () => {
    logger.warn(
      { breaker: name },
      'request rejected by circuit breaker'
    );
  });

  breaker.on('timeout', () => {
    logger.warn(
      { breaker: name },
      'circuit breaker timeout'
    );
  });

  return breaker;
}

export function isCircuitOpenError(
  error: unknown
): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'EOPENBREAKER'
  );
}
