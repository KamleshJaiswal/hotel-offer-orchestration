
import { describe, expect, it } from 'vitest';
import { fingerprint } from './fingerprint';

describe('fingerprint', () => {
  it('returns the same hash for identical payloads', () => {
    expect(
      fingerprint({ amount: 5000 })
    ).toBe(
      fingerprint({ amount: 5000 })
    );
  });

  it('ignores object property order', () => {
    expect(
      fingerprint({
        amount: 5000,
        loanId: 'LOAN-101'
      })
    ).toBe(
      fingerprint({
        loanId: 'LOAN-101',
        amount: 5000
      })
    );
  });

  it('detects different amounts', () => {
    expect(
      fingerprint({ amount: 5000 })
    ).not.toBe(
      fingerprint({ amount: 9000 })
    );
  });

  it('handles nested object ordering', () => {
    expect(
      fingerprint({
        payment: { amount: 5000, currency: 'INR' }
      })
    ).toBe(
      fingerprint({
        payment: { currency: 'INR', amount: 5000 }
      })
    );
  });

  it('preserves array ordering', () => {
    expect(
      fingerprint([1, 2, 3])
    ).not.toBe(
      fingerprint([3, 2, 1])
    );
  });

  it('returns a 64-character hexadecimal hash', () => {
    expect(
      fingerprint({ amount: 5000 })
    ).toMatch(/^[a-f0-9]{64}$/);
  });

  it('distinguishes numbers from strings', () => {
    expect(
      fingerprint({ amount: 5000 })
    ).not.toBe(
      fingerprint({ amount: '5000' })
    );
  });

  it('rejects non-finite numbers', () => {
    expect(() =>
      fingerprint({ amount: Infinity })
    ).toThrow('Invalid JSON number');
  });
});
