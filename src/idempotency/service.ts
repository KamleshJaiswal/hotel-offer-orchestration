
import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';

import {
  fingerprint,
  type JsonValue
} from '../shared/fingerprint';

import {
  RESERVE_SCRIPT,
  UPDATE_IF_OWNER_SCRIPT
} from './scripts';

import type {
  IdempotencyRecord,
  ProcessingRecord,
  CompletedRecord,
  UncertainRecord,
  ReservationResult,
  StoredResponse
} from './types';

export class IdempotencyService {
  constructor(
    private readonly redis: Redis,
    private readonly processingTtl = 60,
    private readonly completedTtl = 86400
  ) {
    if (
      !Number.isInteger(processingTtl) ||
      processingTtl <= 0 ||
      !Number.isInteger(completedTtl) ||
      completedTtl <= 0
    ) {
      throw new Error('Invalid idempotency TTL');
    }
  }

  private buildKey(
    scope: string,
    key: string
  ): string {
    return [
      'idempotency',
      'v1',
      encodeURIComponent(scope),
      encodeURIComponent(key)
    ].join(':');
  }

  async reserve(
    scope: string,
    key: string,
    payload: JsonValue
  ): Promise<ReservationResult> {
    const redisKey = this.buildKey(scope, key);

    const requestHash = fingerprint(payload);

    const owner = randomUUID();

    const record: ProcessingRecord = {
      status: 'PROCESSING',
      fingerprint: requestHash,
      owner,
      createdAt: Date.now()
    };

    const result = await this.redis.eval(
      RESERVE_SCRIPT,
      1,
      redisKey,
      JSON.stringify(record),
      String(this.processingTtl)
    ) as [number, string];

    const [acquired, rawRecord] = result;

    if (acquired === 1) {
      return {
        type: 'ACQUIRED',
        owner
      };
    }

    const existing =
      JSON.parse(rawRecord) as IdempotencyRecord;

    if (existing.fingerprint !== requestHash) {
      return {
        type: 'CONFLICT'
      };
    }

    switch (existing.status) {
      case 'COMPLETED':
        return {
          type: 'REPLAY',
          response: existing.response
        };

      case 'PROCESSING':
        return {
          type: 'IN_PROGRESS'
        };

      case 'UNCERTAIN':
        return {
          type: 'UNCERTAIN'
        };

      default:
        throw new Error(
          'Invalid idempotency record'
        );
    }
  }

  async complete(
    scope: string,
    key: string,
    owner: string,
    payload: JsonValue,
    response: StoredResponse
  ): Promise<void> {
    const record: CompletedRecord = {
      status: 'COMPLETED',
      fingerprint: fingerprint(payload),
      response,
      completedAt: Date.now()
    };

    await this.updateOwnedRecord(
      scope,
      key,
      owner,
      record
    );
  }

  async markUncertain(
    scope: string,
    key: string,
    owner: string,
    payload: JsonValue
  ): Promise<void> {
    const record: UncertainRecord = {
      status: 'UNCERTAIN',
      fingerprint: fingerprint(payload),
      failedAt: Date.now()
    };

    await this.updateOwnedRecord(
      scope,
      key,
      owner,
      record
    );
  }

  private async updateOwnedRecord(
    scope: string,
    key: string,
    owner: string,
    record: CompletedRecord | UncertainRecord
  ): Promise<void> {
    const result = await this.redis.eval(
      UPDATE_IF_OWNER_SCRIPT,
      1,
      this.buildKey(scope, key),
      owner,
      JSON.stringify(record),
      String(this.completedTtl)
    );

    if (result !== 1) {
      throw new Error(
        'Idempotency reservation lost'
      );
    }
  }
}
