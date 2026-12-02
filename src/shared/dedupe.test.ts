
import { describe, expect, it } from 'vitest';
import { pickBestOffers } from './dedupe';

const o = (
  name: string,
  price: number,
  supplier: string,
  commissionPct = 10
) => ({
  name,
  price,
  supplier,
  commissionPct,
});

describe('pickBestOffers', () => {

  // Test 1: Cheapest offer
  it('keeps the cheaper offer for overlapping hotels', () => {
    const res = pickBestOffers([
      o('Holtin', 6000, 'Supplier A'),
      o('Holtin', 5340, 'Supplier B', 20)
    ]);

    expect(res).toEqual([
      o('Holtin', 5340, 'Supplier B', 20)
    ]);
  });

  // Test 2: Unique hotels and price sorting
  it('keeps hotels returned by only one supplier', () => {
    const res = pickBestOffers([
      o('Leela', 12500, 'Supplier A'),
      o('Ibis', 3900, 'Supplier B')
    ]);

    expect(res.map(h => h.name)).toEqual([
      'Ibis',
      'Leela'
    ]);
  });

  // Test 3: Name normalization
  it('matches names case/whitespace-insensitively', () => {
    const res = pickBestOffers([
      o('Taj  Palace', 14200, 'Supplier A'),
      o('taj palace', 13800, 'Supplier B')
    ]);

    expect(res).toHaveLength(1);
    expect(res[0].supplier).toBe('Supplier B');
  });

  // Test 4: Commission tie-break
  it('breaks price ties by higher commission', () => {
    const res = pickBestOffers([
      o('Lemon Tree', 4800, 'Supplier A', 15),
      o('Lemon Tree', 4800, 'Supplier B', 18)
    ]);

    expect(res[0].supplier).toBe('Supplier B');
  });

  // Test 5: Empty input
  it('returns [] for no offers', () => {
    expect(pickBestOffers([])).toEqual([]);
  });

  // Test 6: Supplier-name tie-break
  it('breaks equal price and commission ties by supplier name', () => {
    const res = pickBestOffers([
      o('Holtin', 6000, 'Supplier B', 10),
      o('Holtin', 6000, 'Supplier A', 10)
    ]);

    expect(res).toEqual([
      o('Holtin', 6000, 'Supplier A', 10)
    ]);
  });

  // Test 7: Reverse supplier order
  it('retains the smaller supplier name when offers are tied', () => {
    const res = pickBestOffers([
      o('Holtin', 6000, 'Supplier A', 10),
      o('Holtin', 6000, 'Supplier B', 10)
    ]);

    expect(res).toEqual([
      o('Holtin', 6000, 'Supplier A', 10)
    ]);
  });

  // Test 8: Alphabetical sorting
  it('sorts different hotels alphabetically when prices are equal', () => {
    const res = pickBestOffers([
      o('Radison', 5000, 'Supplier A'),
      o('Ibis', 5000, 'Supplier B'),
      o('Holtin', 5000, 'Supplier A')
    ]);

    expect(res.map(h => h.name)).toEqual([
      'Holtin',
      'Ibis',
      'Radison'
    ]);
  });
});
