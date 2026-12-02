import type { HotelOffer } from '../types';

/** Pure + deterministic: safe to import from Temporal workflow code. */
export const normalizeName = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Tie-break when prices are equal: higher commission wins, then supplier name
 * (so the result is always deterministic).
 */
function isBetter(candidate: HotelOffer, current: HotelOffer): boolean {
  if (candidate.price !== current.price) return candidate.price < current.price;
  if (candidate.commissionPct !== current.commissionPct) {
    return candidate.commissionPct > current.commissionPct;
  }
  return candidate.supplier < current.supplier;
}

/** Dedupes by (normalised) hotel name keeping the cheapest offer; sorted by price asc. */
export function pickBestOffers(offers: HotelOffer[]): HotelOffer[] {
  const best = new Map<string, HotelOffer>();
  for (const offer of offers) {
    const key = normalizeName(offer.name);
    const current = best.get(key);
    if (!current || isBetter(offer, current)) best.set(key, offer);
  }
  return [...best.values()].sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
}
