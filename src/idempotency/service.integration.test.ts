
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';

import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

import { IdempotencyService } from './service';

const redis = new Redis(
  'redis://127.0.0.1:6380'
);

const service = new IdempotencyService(
  redis,
  60,
  300
);

const payload = {
  loanId: 'LOAN-101',
  amount: 5000
};

const response = {
  statusCode: 201,
  body: {
    paymentId: 'PAY-001',
    amount: 5000,
    status: 'SUCCESS'
  }
};

let scope: string;
const key = 'payment-101';

function redisKey() {
  return [
    'idempotency',
    'v1',
    encodeURIComponent(scope),
    encodeURIComponent(key)
  ].join(':');
}

beforeEach(() => {
  scope = `test-${randomUUID()}`;
});

afterEach(async () => {
  await redis.del(redisKey());
});

afterAll(async () => {
  await redis.quit();
});

describe('IdempotencyService', () => {

  it('reserves a new request', async () => {
    const result = await service.reserve(
      scope,
      key,
      payload
    );

    expect(result).toEqual({
      type: 'ACQUIRED',
      owner: expect.any(String)
    });
  });

  it('rejects duplicate in-progress requests', async () => {
    await service.reserve(scope, key, payload);

    const result = await service.reserve(
      scope,
      key,
      payload
    );

    expect(result).toEqual({
      type: 'IN_PROGRESS'
    });
  });

  it('detects changed payloads', async () => {
    await service.reserve(scope, key, payload);

    const result = await service.reserve(
      scope,
      key,
      { ...payload, amount: 9000 }
    );

    expect(result).toEqual({
      type: 'CONFLICT'
    });
  });

  it('replays a completed response', async () => {
    const reservation = await service.reserve(
      scope,
      key,
      payload
    );

    if (reservation.type !== 'ACQUIRED') {
      throw new Error('Expected reservation');
    }

    await service.complete(
      scope,
      key,
      reservation.owner,
      payload,
      response
    );

    const result = await service.reserve(
      scope,
      key,
      payload
    );

    expect(result).toEqual({
      type: 'REPLAY',
      response
    });
  });

  it('rejects changed payload after completion', async () => {
    const reservation = await service.reserve(
      scope,
      key,
      payload
    );

    if (reservation.type !== 'ACQUIRED') {
      throw new Error('Expected reservation');
    }

    await service.complete(
      scope,
      key,
      reservation.owner,
      payload,
      response
    );

    const result = await service.reserve(
      scope,
      key,
      { ...payload, amount: 9000 }
    );

    expect(result.type).toBe('CONFLICT');
  });

  it('allows only one concurrent reservation', async () => {
    const results = await Promise.all(
      Array.from(
        { length: 20 },
        () => service.reserve(scope, key, payload)
      )
    );

    const acquired = results.filter(
      result => result.type === 'ACQUIRED'
    );

    const duplicates = results.filter(
      result => result.type === 'IN_PROGRESS'
    );

    expect(acquired).toHaveLength(1);
    expect(duplicates).toHaveLength(19);
  });

  it('rejects an incorrect owner', async () => {
    await service.reserve(scope, key, payload);

    await expect(
      service.complete(
        scope,
        key,
        'incorrect-owner',
        payload,
        response
      )
    ).rejects.toThrow(
      'Idempotency reservation lost'
    );
  });

  it('stores uncertain outcomes', async () => {
    const reservation = await service.reserve(
      scope,
      key,
      payload
    );

    if (reservation.type !== 'ACQUIRED') {
      throw new Error('Expected reservation');
    }

    await service.markUncertain(
      scope,
      key,
      reservation.owner,
      payload
    );

    const result = await service.reserve(
      scope,
      key,
      payload
    );

    expect(result.type).toBe('UNCERTAIN');
  });

  it('sets a processing TTL', async () => {
    await service.reserve(scope, key, payload);

    const ttl = await redis.ttl(redisKey());

    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it('rejects a stale owner after reservation replacement', async () => {
    const first = await service.reserve(
      scope,
      key,
      payload
    );

    if (first.type !== 'ACQUIRED') {
      throw new Error('Expected reservation');
    }

    // Simulate expiration or removal.
    await redis.del(redisKey());

    const second = await service.reserve(
      scope,
      key,
      payload
    );

    if (second.type !== 'ACQUIRED') {
      throw new Error('Expected reservation');
    }

    expect(second.owner).not.toBe(first.owner);

    await expect(
      service.complete(
        scope,
        key,
        first.owner,
        payload,
        response
      )
    ).rejects.toThrow(
      'Idempotency reservation lost'
    );

    await service.complete(
      scope,
      key,
      second.owner,
      payload,
      response
    );

    const result = await service.reserve(
      scope,
      key,
      payload
    );

    expect(result.type).toBe('REPLAY');
  });
});
