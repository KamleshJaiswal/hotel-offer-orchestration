
import { config } from '../config';

import type {
  HotelOffer,
  SupplierHotel,
  SupplierId
} from '../types';

import {
  createCircuitBreaker
} from './circuit-breaker';

async function requestSupplier(
  supplier: SupplierId,
  city: string
): Promise<HotelOffer[]> {

  const url = new URL(
    `/supplier${supplier}/hotels`,
    config.supplierBaseUrl
  );

  url.searchParams.set('city', city);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(
      config.supplierTimeoutMs
    )
  });

  if (!response.ok) {
    throw new Error(
      `Supplier ${supplier} responded with HTTP ${response.status}`
    );
  }

  const body: unknown = await response.json();

  if (!Array.isArray(body)) {
    throw new Error(
      `Supplier ${supplier} returned a non-array payload`
    );
  }

  return (body as SupplierHotel[])
    .filter(
      hotel =>
        hotel &&
        typeof hotel.name === 'string' &&
        Number.isFinite(hotel.price)
    )
    .map<HotelOffer>(hotel => ({
      name: hotel.name,
      price: hotel.price,
      supplier: `Supplier ${supplier}`,
      commissionPct: hotel.commissionPct
    }));
}

const options = {
  timeout: config.circuitBreakerTimeoutMs,
  resetTimeout: config.circuitBreakerResetMs,
  errorThresholdPercentage:
    config.circuitBreakerErrorThreshold,
  volumeThreshold:
    config.circuitBreakerVolumeThreshold
};

export const supplierBreakers = {
  A: createCircuitBreaker(
    'supplier-A',
    (city: string) => requestSupplier('A', city),
    options
  ),

  B: createCircuitBreaker(
    'supplier-B',
    (city: string) => requestSupplier('B', city),
    options
  )
};

export function fetchWithCircuitBreaker(
  supplier: SupplierId,
  city: string
): Promise<HotelOffer[]> {
  return supplierBreakers[supplier].fire(city);
}

export function shutdownSupplierBreakers(): void {
  supplierBreakers.A.shutdown();
  supplierBreakers.B.shutdown();
}
