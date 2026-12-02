
import {
  describe,
  expect,
  it,
  vi,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll
} from 'vitest';

import { randomUUID } from 'node:crypto';

import {
  getRedis,
  closeRedis,
  saveHotels,
  findHotelsByPrice
} from './redis';

import { config } from './config';
import type { HotelOffer } from './types';

// Override configuration for testing only.
// Redis itself is NOT mocked.
vi.mock('./config', () => ({
  config: {
    redisUrl: 'redis://127.0.0.1:6380',
    cacheTtlSeconds: 60
  }
}));

const hotels: HotelOffer[] = [
  {
    name: 'Ibis',
    price: 3900,
    supplier: 'Supplier B',
    commissionPct: 16
  },
  {
    name: 'Lemon Tree',
    price: 4800,
    supplier: 'Supplier B',
    commissionPct: 18
  },
  {
    name: 'Holtin',
    price: 5340,
    supplier: 'Supplier B',
    commissionPct: 20
  },
  {
    name: 'Radison',
    price: 5900,
    supplier: 'Supplier A',
    commissionPct: 13
  },
  {
    name: 'Imperial',
    price: 11000,
    supplier: 'Supplier A',
    commissionPct: 9
  },
  {
    name: 'The Leela',
    price: 12500,
    supplier: 'Supplier A',
    commissionPct: 11
  },
  {
    name: 'Taj Palace',
    price: 13800,
    supplier: 'Supplier B',
    commissionPct: 14
  },
  {
    name: 'The Oberoi',
    price: 15500,
    supplier: 'Supplier B',
    commissionPct: 10
  }
];

let city: string;
let anotherCity: string;

const pricesKey = (city: string) =>
  `hotels:${city}:prices`;

const dataKey = (city: string) =>
  `hotels:${city}:data`;

// Establish a real Redis connection.
beforeAll(async () => {
  expect(await getRedis().ping()).toBe('PONG');
});

// Give each test unique Redis keys.
beforeEach(() => {
  city = `test-${randomUUID()}`;
  anotherCity = `${city}-other`;

  config.cacheTtlSeconds = 60;
});

// Delete only keys created by the current test.
afterEach(async () => {
  await getRedis().del(
    pricesKey(city),
    dataKey(city),
    pricesKey(anotherCity),
    dataKey(anotherCity)
  );
});

// Release the Redis connection.
afterAll(async () => {
  await closeRedis();
});

describe('Redis integration tests', () => {

  // Test 1: Real Redis connectivity
  it('connects to the dedicated Redis instance', async () => {
    expect(await getRedis().ping()).toBe('PONG');
  });

  // Test 2: Singleton connection
  it('reuses the same Redis client', () => {
    expect(getRedis()).toBe(getRedis());
  });

  // Test 3: Actual HASH and ZSET storage
  it('stores hotels in a hash and sorted set', async () => {
    await saveHotels(city, hotels);

    const redis = getRedis();

    expect(await redis.type(pricesKey(city)))
      .toBe('zset');

    expect(await redis.type(dataKey(city)))
      .toBe('hash');

    expect(await redis.zcard(pricesKey(city)))
      .toBe(8);

    expect(await redis.hlen(dataKey(city)))
      .toBe(8);

    expect(await redis.zscore(
      pricesKey(city),
      'holtin'
    )).toBe('5340');

    const raw = await redis.hget(
      dataKey(city),
      'holtin'
    );

    expect(raw).not.toBeNull();

    expect(JSON.parse(raw!))
      .toEqual(hotels[2]);
  });

  // Test 4: Retrieve all hotels in price order
  it('retrieves all hotels sorted by price', async () => {
    await saveHotels(city, [...hotels].reverse());

    const result = await findHotelsByPrice(city);

    expect(result).toEqual(hotels);
  });

  // Test 5: Minimum price filtering
  it('filters hotels by minimum price', async () => {
    await saveHotels(city, hotels);

    const result = await findHotelsByPrice(
      city,
      10000
    );

    expect(result).toEqual(hotels.slice(4));
  });

  // Test 6: Maximum price filtering
  it('filters hotels by maximum price', async () => {
    await saveHotels(city, hotels);

    const result = await findHotelsByPrice(
      city,
      undefined,
      6000
    );

    expect(result).toEqual(hotels.slice(0, 4));
  });

  // Test 7: Both price bounds
  it('filters hotels between minimum and maximum prices', async () => {
    await saveHotels(city, hotels);

    const result = await findHotelsByPrice(
      city,
      5000,
      12000
    );

    expect(result.map(h => h.name)).toEqual([
      'Holtin',
      'Radison',
      'Imperial'
    ]);
  });

  // Test 8: Inclusive boundaries
  it('includes hotels matching exact price boundaries', async () => {
    await saveHotels(city, hotels);

    const result = await findHotelsByPrice(
      city,
      5900,
      5900
    );

    expect(result).toEqual([hotels[3]]);
  });

  // Test 9: No matching hotels
  it('returns an empty array when no prices match', async () => {
    await saveHotels(city, hotels);

    const result = await findHotelsByPrice(
      city,
      50000,
      60000
    );

    expect(result).toEqual([]);
  });

  // Test 10: Nonexistent city
  it('returns an empty array for an unknown city', async () => {
    const result = await findHotelsByPrice(city);

    expect(result).toEqual([]);
  });

  // Test 11: Replace existing data
  it('replaces old hotel data with new hotel data', async () => {
    await saveHotels(city, hotels);

    const replacement: HotelOffer[] = [
      {
        ...hotels[2],
        price: 5100
      },
      hotels[4]
    ];

    await saveHotels(city, replacement);

    const redis = getRedis();

    expect(await redis.zcard(pricesKey(city)))
      .toBe(2);

    expect(await redis.hlen(dataKey(city)))
      .toBe(2);

    expect(await redis.zscore(
      pricesKey(city),
      'ibis'
    )).toBeNull();

    expect(await redis.hget(
      dataKey(city),
      'ibis'
    )).toBeNull();

    expect(await redis.zscore(
      pricesKey(city),
      'holtin'
    )).toBe('5100');

    expect(await findHotelsByPrice(city))
      .toEqual(replacement);
  });

  // Test 12: Empty list removes old keys
  it('deletes existing hotel keys when saving an empty list', async () => {
    await saveHotels(city, hotels);

    await saveHotels(city, []);

    const redis = getRedis();

    expect(await redis.exists(pricesKey(city)))
      .toBe(0);

    expect(await redis.exists(dataKey(city)))
      .toBe(0);

    expect(await findHotelsByPrice(city))
      .toEqual([]);
  });

  // Test 13: City-level data isolation
  it('keeps hotel data isolated between cities', async () => {
    await saveHotels(city, hotels);

    await saveHotels(
      anotherCity,
      [hotels[0]]
    );

    expect(await findHotelsByPrice(city))
      .toEqual(hotels);

    expect(await findHotelsByPrice(anotherCity))
      .toEqual([hotels[0]]);

    await saveHotels(city, []);

    expect(await findHotelsByPrice(anotherCity))
      .toEqual([hotels[0]]);
  });

  // Test 14: Expiration configured on both keys
  it('sets TTL on both the hash and sorted set', async () => {
    await saveHotels(city, hotels);

    const redis = getRedis();

    const pricesTtl = await redis.ttl(
      pricesKey(city)
    );

    const dataTtl = await redis.ttl(
      dataKey(city)
    );

    expect(pricesTtl).toBeGreaterThan(0);
    expect(pricesTtl).toBeLessThanOrEqual(60);

    expect(dataTtl).toBeGreaterThan(0);
    expect(dataTtl).toBeLessThanOrEqual(60);
  });

  // Test 15: Actual Redis expiration
  it('automatically expires both Redis keys', async () => {
    config.cacheTtlSeconds = 2;

    await saveHotels(city, hotels);

    const redis = getRedis();

    expect(await redis.exists(
      pricesKey(city),
      dataKey(city)
    )).toBe(2);

    await vi.waitFor(async () => {
      expect(await redis.exists(
        pricesKey(city),
        dataKey(city)
      )).toBe(0);
    }, {
      timeout: 5000,
      interval: 100
    });

    expect(await findHotelsByPrice(city))
      .toEqual([]);
  }, 10000);
  it('ignores sorted-set members with missing hash records', async () => {
  await saveHotels(city, hotels);

  const redis = getRedis();

  // Simulate inconsistent Redis data.
  await redis.hdel(dataKey(city), 'holtin');

  // Confirm that the sorted-set member still exists.
  expect(
    await redis.zscore(pricesKey(city), 'holtin')
  ).toBe('5340');

  const result = await findHotelsByPrice(city);

  expect(result).toHaveLength(7);

  expect(result).toEqual(
    hotels.filter(h => h.name !== 'Holtin')
  );
});


it('preserves isolated workflow snapshots for the same city', async () => {

  const workflowA = 'workflow-a';
  const workflowB = 'workflow-b';

  const workflowAHotels = hotels;

  const workflowBHotels = hotels.filter(
    hotel => hotel.supplier === 'Supplier B'
  );

  const redis = getRedis();

  try {
    // Workflow A saves its own snapshot.
    await saveHotels(
      city,
      workflowAHotels,
      workflowA
    );

    // Workflow B saves another snapshot.
    await saveHotels(
      city,
      workflowBHotels,
      workflowB
    );

    // Workflow A filters its own snapshot.
    const resultA = await findHotelsByPrice(
      city,
      5000,
      12000,
      workflowA
    );

    // Workflow B filters its own snapshot.
    const resultB = await findHotelsByPrice(
      city,
      5000,
      12000,
      workflowB
    );

    expect(
      resultA.map(hotel => hotel.name)
    ).toEqual([
      'Holtin',
      'Radison',
      'Imperial'
    ]);

    expect(
      resultB.map(hotel => hotel.name)
    ).toEqual([
      'Holtin'
    ]);

    // Verify both snapshots still exist.
    expect(
      await redis.zcard(
        `hotels:${city}:${workflowA}:prices`
      )
    ).toBe(workflowAHotels.length);

    expect(
      await redis.zcard(
        `hotels:${city}:${workflowB}:prices`
      )
    ).toBe(workflowBHotels.length);

  } finally {
    // Remove snapshot keys created by this test.
    await redis.del(
      `hotels:${city}:${workflowA}:prices`,
      `hotels:${city}:${workflowA}:data`,
      `hotels:${city}:${workflowB}:prices`,
      `hotels:${city}:${workflowB}:data`
    );
  }
});


it('isolates concurrent writes to different workflow snapshots', async () => {

  const redis = getRedis();

  const snapshotA = 'concurrent-a';
  const snapshotB = 'concurrent-b';

  const offersA = [
    {
      name: 'Holtin',
      price: 5340,
      supplier: 'Supplier B',
      commissionPct: 20
    }
  ];

  const offersB = [
    {
      name: 'Holtin',
      price: 6000,
      supplier: 'Supplier A',
      commissionPct: 10
    }
  ];

  try {
    await Promise.all([
      saveHotels(city, offersA, snapshotA),
      saveHotels(city, offersB, snapshotB)
    ]);

    const [resultA, resultB] =
      await Promise.all([
        findHotelsByPrice(
          city,
          undefined,
          undefined,
          snapshotA
        ),
        findHotelsByPrice(
          city,
          undefined,
          undefined,
          snapshotB
        )
      ]);

    expect(resultA).toEqual(offersA);

    expect(resultB).toEqual(offersB);

    expect(resultA[0].price).toBe(5340);

    expect(resultB[0].price).toBe(6000);

  } finally {
    await redis.del(
      `hotels:${city}:${snapshotA}:prices`,
      `hotels:${city}:${snapshotA}:data`,
      `hotels:${city}:${snapshotB}:prices`,
      `hotels:${city}:${snapshotB}:data`
    );
  }
});

});
