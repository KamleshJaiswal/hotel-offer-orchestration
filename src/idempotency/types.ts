
import type { JsonValue } from '../shared/fingerprint';

export interface StoredResponse {
  statusCode: number;
  body: JsonValue;
}

export interface ProcessingRecord {
  status: 'PROCESSING';
  fingerprint: string;
  owner: string;
  createdAt: number;
}

export interface CompletedRecord {
  status: 'COMPLETED';
  fingerprint: string;
  response: StoredResponse;
  completedAt: number;
}

export interface UncertainRecord {
  status: 'UNCERTAIN';
  fingerprint: string;
  failedAt: number;
}

export type IdempotencyRecord =
  | ProcessingRecord
  | CompletedRecord
  | UncertainRecord;

export type ReservationResult =
  | {
      type: 'ACQUIRED';
      owner: string;
    }
  | {
      type: 'REPLAY';
      response: StoredResponse;
    }
  | {
      type: 'CONFLICT';
    }
  | {
      type: 'IN_PROGRESS';
    }
  | {
      type: 'UNCERTAIN';
    };
