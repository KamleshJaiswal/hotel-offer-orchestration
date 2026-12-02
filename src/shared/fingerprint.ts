
import { createHash } from 'node:crypto';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

function canonicalize(value: JsonValue): string {
  if (value === null) {
    return 'null';
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Invalid JSON number');
    }

    return JSON.stringify(value);
  }

  if (typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return '[' +
      value.map(canonicalize).join(',') +
      ']';
  }

  const keys = Object.keys(value).sort();

  return '{' +
    keys.map(key =>
      JSON.stringify(key) +
      ':' +
      canonicalize(value[key])
    ).join(',') +
    '}';
}

export function fingerprint(
  payload: JsonValue
): string {
  return createHash('sha256')
    .update(canonicalize(payload))
    .digest('hex');
}
