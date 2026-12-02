
import {
  describe,
  expect,
  it,
  vi,
  beforeEach,
  afterEach
} from 'vitest';

import { Context } from '@temporalio/activity';

import {
  fetchSupplierHotels,
  saveHotelsToRedis,
  filterHotelsInRedis
} from './index';

import {
  saveHotels,
  findHotelsByPrice
} from '../redis';

import { logger } from '../logger';

import type { HotelOffer } from '../types';

// Mock Temporal activity context

vi.mock('@temporalio/activity', async importOriginal => {
  const actual =
    await importOriginal<
      typeof import('@temporalio/activity')
    >();

  return {
    ...actual,
    Context: {
      current: vi.fn(() => ({
        info: {
          attempt: 1
        }
      }))
    }
  };
});



vi.mock('../resilience/circuit-breaker', () => ({
  createCircuitBreaker: vi.fn(
    (
      _name: string,
      action: (...args: any[]) => Promise<any>
    ) => ({
      fire: (...args: any[]) => action(...args),
      shutdown: vi.fn()
    })
  ),

  isCircuitOpenError: (error: unknown) =>
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'EOPENBREAKER'
}));

// Mock application configuration
vi.mock('../config', () => ({
  config: {
    supplierBaseUrl: 'http://localhost:3000',
    supplierTimeoutMs: 5000
  }
}));

// Mock Redis functions
vi.mock('../redis', () => ({
  saveHotels: vi.fn(),
  findHotelsByPrice: vi.fn()
}));

// Mock application logger
vi.mock('../logger', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn()
  }
}));

const fetchMock = vi.fn();

const supplierHotel = {
  hotelId: 'a1',
  name: 'Holtin',
  price: 6000,
  city: 'delhi',
  commissionPct: 10
};

const hotel: HotelOffer = {
  name: 'Holtin',
  price: 6000,
  supplier: 'Supplier A',
  commissionPct: 10
};

function jsonResponse(
  body: unknown,
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json'
    }
  });
}

beforeEach(() => {
  vi.clearAllMocks();

  fetchMock.mockReset();
  vi.mocked(saveHotels).mockReset();
  vi.mocked(findHotelsByPrice).mockReset();

  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchSupplierHotels', () => {

  // Test 1: Successful supplier response
  it('fetches and transforms supplier hotels', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse([supplierHotel])
    );

    const result = await fetchSupplierHotels({
      supplier: 'A',
      city: 'delhi'
    });

    expect(result).toEqual([hotel]);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Context.current).toHaveBeenCalledTimes(1);

    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        supplier: 'A',
        city: 'delhi',
        attempt: 1,
        count: 1
      }),
      'supplier fetch ok'
    );
  });

  // Test 2: Correct supplier URL
  it('constructs the correct supplier URL', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));

    await fetchSupplierHotels({
      supplier: 'B',
      city: 'mumbai'
    });

    expect(fetchMock).toHaveBeenCalledWith(
      new URL(
        'http://localhost:3000/supplierB/hotels?city=mumbai'
      ),
      expect.objectContaining({
        signal: expect.any(AbortSignal)
      })
    );
  });

  // Test 3: HTTP 503 failure
  it('throws an error when supplier returns HTTP 503', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { error: 'Supplier unavailable' },
        503
      )
    );

    await expect(
      fetchSupplierHotels({
        supplier: 'A',
        city: 'delhi'
      })
    ).rejects.toThrow(
      'Supplier A responded with HTTP 503'
    );

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        supplier: 'A',
        city: 'delhi',
        attempt: 1
      }),
      'supplier fetch failed'
    );
  });

  // Test 4: Network failure
  it('propagates network failures', async () => {
    const error = new Error('Network connection failed');

    fetchMock.mockRejectedValue(error);

    await expect(
      fetchSupplierHotels({
        supplier: 'B',
        city: 'delhi'
      })
    ).rejects.toBe(error);

    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  // Test 5: Invalid supplier payload
  it('rejects non-array supplier payloads', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        hotels: [supplierHotel]
      })
    );

    await expect(
      fetchSupplierHotels({
        supplier: 'A',
        city: 'delhi'
      })
    ).rejects.toThrow(
      'Supplier A returned a non-array payload'
    );
  });

  // Test 6: Filter invalid hotel records
  it('filters out invalid hotel records', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse([
        supplierHotel,
        null,
        {
          name: 123,
          price: 5000
        },
        {
          name: 'Invalid Hotel',
          price: '5000'
        },
        {
          name: 'Missing Price'
        }
      ])
    );

    const result = await fetchSupplierHotels({
      supplier: 'A',
      city: 'delhi'
    });

    expect(result).toEqual([hotel]);
    expect(result).toHaveLength(1);
  });

  // Test 7: Empty supplier response
  it('returns an empty array when supplier has no hotels', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));

    const result = await fetchSupplierHotels({
      supplier: 'A',
      city: 'unknown-city'
    });

    expect(result).toEqual([]);
  });

  it('marks circuit-open errors as non-retryable', async () => {

  const circuitError = Object.assign(
    new Error('Breaker is open'),
    { code: 'EOPENBREAKER' }
  );

  vi.mocked(globalThis.fetch)
    .mockRejectedValueOnce(circuitError);

  await expect(
    fetchSupplierHotels({
      supplier: 'A',
      city: 'delhi'
    })
  ).rejects.toMatchObject({
    type: 'SUPPLIER_CIRCUIT_OPEN',
    nonRetryable: true
  });
});
});

describe('saveHotelsToRedis', () => {

  // Test 8: Successful Redis write
  it('saves hotels using the Redis function', async () => {
    vi.mocked(saveHotels).mockResolvedValue(undefined);

    await saveHotelsToRedis({
      city: 'delhi',
      hotels: [hotel]
    });

    expect(saveHotels).toHaveBeenCalledTimes(1);

    expect(saveHotels).toHaveBeenCalledWith(
      'delhi',
      [hotel],
      undefined
    );

    expect(logger.info).toHaveBeenCalledWith(
      {
        city: 'delhi',
        count: 1
      },
      'saved hotels to redis'
    );
  });

  // Test 9: Redis write failure
  it('propagates Redis write failures', async () => {
    const error = new Error('Redis unavailable');

    vi.mocked(saveHotels).mockRejectedValue(error);

    await expect(
      saveHotelsToRedis({
        city: 'delhi',
        hotels: [hotel]
      })
    ).rejects.toBe(error);

    expect(logger.error).toHaveBeenCalledWith(
      {
        city: 'delhi',
        err: 'Redis unavailable'
      },
      'redis save failed'
    );
  });
});

describe('filterHotelsInRedis', () => {

  // Test 10: Successful price filtering
  it('passes price bounds to the Redis function', async () => {
    vi.mocked(findHotelsByPrice).mockResolvedValue(
      [hotel]
    );

    const result = await filterHotelsInRedis({
      city: 'delhi',
      minPrice: 5000,
      maxPrice: 10000
    });

    expect(findHotelsByPrice).toHaveBeenCalledWith(
      'delhi',
      5000,
      10000,
      undefined
    );

    expect(result).toEqual([hotel]);
  });

  // Test 11: No matching hotels
  it('returns an empty array when no hotels match', async () => {
    vi.mocked(findHotelsByPrice).mockResolvedValue([]);

    const result = await filterHotelsInRedis({
      city: 'delhi',
      minPrice: 50000
    });

    expect(findHotelsByPrice).toHaveBeenCalledWith(
      'delhi',
      50000,
      undefined,
      undefined
    );

    expect(result).toEqual([]);
  });

  // Test 12: Redis query failure
  it('propagates Redis query failures', async () => {
    const error = new Error('Redis query failed');

    vi.mocked(findHotelsByPrice).mockRejectedValue(error);

    await expect(
      filterHotelsInRedis({
        city: 'delhi',
        minPrice: 5000
      })
    ).rejects.toBe(error);

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        city: 'delhi',
        err: 'Redis query failed'
      }),
      'redis price filter failed'
    );
  });
});
