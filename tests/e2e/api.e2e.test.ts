
import {
  describe,
  it,
  expect,
  beforeAll,
  afterEach,
  afterAll
} from 'vitest';

import type { HotelOffer } from '../../src/types';

const BASE_URL = 'http://127.0.0.1:3000';

type SupplierId = 'A' | 'B';

type SupplierState = 'up' | 'down';

// Send an actual HTTP request.
async function request(path: string) {
  const response = await fetch(`${BASE_URL}${path}`, {
    signal: AbortSignal.timeout(35000)
  });

  const body = await response.json();

  return { response, body };
}

// Control the mock supplier availability.
async function setSupplier(
  supplier: SupplierId,
  state: SupplierState
) {
  const response = await fetch(
    `${BASE_URL}/admin/suppliers/${supplier}/${state}`,
    {
      method: 'POST',
      signal: AbortSignal.timeout(5000)
    }
  );

  if (!response.ok) {
    throw new Error(
      `Could not set Supplier ${supplier} to ${state}`
    );
  }
}

// Restore the application to a healthy state.
async function restoreSuppliers() {
  await Promise.all([
    setSupplier('A', 'up'),
    setSupplier('B', 'up')
  ]);
}

// E2E tests are opt-in to avoid accidentally
// changing supplier availability during unit tests.
describe.skipIf(
  process.env.RUN_E2E !== '1'
)('Hotel API end-to-end tests', () => {

  beforeAll(async () => {
    await restoreSuppliers();

    const { response, body } =
      await request('/health');

    expect(response.status).toBe(200);
    expect(body.status).toBe('ok');
  }, 15000);

  afterEach(async () => {
    await restoreSuppliers();
  }, 15000);

  afterAll(async () => {
    await restoreSuppliers();
  }, 15000);

  // Test 1
  it('reports a healthy application', async () => {
    const { response, body } =
      await request('/health');

    expect(response.status).toBe(200);
    expect(body.status).toBe('ok');

    expect(body.suppliers['Supplier A'].status)
      .toBe('up');

    expect(body.suppliers['Supplier B'].status)
      .toBe('up');

    expect(body.dependencies.redis.status)
      .toBe('up');

    expect(body.dependencies.temporal.status)
      .toBe('up');
  });

  // Test 2
  it('returns hotels for a valid Delhi request', async () => {
    const { response, body } =
      await request('/api/hotels?city=delhi');

    expect(response.status).toBe(200);

    expect(response.headers.get('content-type'))
      .toContain('application/json');

    expect(Array.isArray(body)).toBe(true);

    expect(body).toHaveLength(8);
  }, 40000);

  // Test 3
  it('returns unique hotel names', async () => {
    const { body } =
      await request('/api/hotels?city=delhi');

    const hotels = body as HotelOffer[];

    const names = hotels.map(hotel =>
      hotel.name.trim().replace(/\s+/g, ' ').toLowerCase()
    );

    expect(new Set(names).size).toBe(8);
    expect(names).toHaveLength(8);
  }, 40000);

  // Test 4
  it('selects the cheapest overlapping hotel offer', async () => {
    const { body } =
      await request('/api/hotels?city=delhi');

    const hotels = body as HotelOffer[];

    const holtin = hotels.find(
      hotel => hotel.name === 'Holtin'
    );

    expect(holtin).toEqual({
      name: 'Holtin',
      price: 5340,
      supplier: 'Supplier B',
      commissionPct: 20
    });
  }, 40000);

  // Test 5
  it('sorts hotels by ascending price', async () => {
    const { body } =
      await request('/api/hotels?city=delhi');

    const prices = (body as HotelOffer[])
      .map(hotel => hotel.price);

    expect(prices).toEqual([
      3900,
      4800,
      5340,
      5900,
      11000,
      12500,
      13800,
      15500
    ]);
  }, 40000);

  // Test 6
  it('filters by minimum price', async () => {
    const { response, body } = await request(
      '/api/hotels?city=delhi&minPrice=10000'
    );

    expect(response.status).toBe(200);

    expect(
      (body as HotelOffer[]).map(h => h.price)
    ).toEqual([
      11000, 12500, 13800, 15500
    ]);
  }, 40000);

  // Test 7
  it('filters by maximum price', async () => {
    const { response, body } = await request(
      '/api/hotels?city=delhi&maxPrice=6000'
    );

    expect(response.status).toBe(200);

    expect(
      (body as HotelOffer[]).map(h => h.price)
    ).toEqual([
      3900, 4800, 5340, 5900
    ]);
  }, 40000);

  // Test 8
  it('filters using both price bounds', async () => {
    const { response, body } = await request(
      '/api/hotels?city=delhi&minPrice=5000&maxPrice=12000'
    );

    expect(response.status).toBe(200);

    expect(
      (body as HotelOffer[]).map(h => h.name)
    ).toEqual([
      'Holtin',
      'Radison',
      'Imperial'
    ]);
  }, 40000);

  // Test 9
  it('includes exact price boundaries', async () => {
    const { response, body } = await request(
      '/api/hotels?city=delhi&minPrice=5900&maxPrice=5900'
    );

    expect(response.status).toBe(200);

    expect(body).toHaveLength(1);

    expect(body[0].name).toBe('Radison');
    expect(body[0].price).toBe(5900);
  }, 40000);

  // Test 10
  it('rejects a missing city', async () => {
    const { response, body } =
      await request('/api/hotels');

    expect(response.status).toBe(400);

    expect(body.error)
      .toBe('city query parameter is required');
  });

  // Test 11
  it('rejects an empty city', async () => {
    const { response, body } =
      await request('/api/hotels?city=');

    expect(response.status).toBe(400);

    expect(body.error)
      .toBe('city query parameter is required');
  });

  // Test 12
  it('rejects an invalid minimum price', async () => {
    const { response, body } = await request(
      '/api/hotels?city=delhi&minPrice=abc'
    );

    expect(response.status).toBe(400);

    expect(body.error)
      .toBe('minPrice must be a non-negative number');
  });

  // Test 13
  it('rejects a negative maximum price', async () => {
    const { response, body } = await request(
      '/api/hotels?city=delhi&maxPrice=-100'
    );

    expect(response.status).toBe(400);

    expect(body.error)
      .toBe('maxPrice must be a non-negative number');
  });

  // Test 14
  it('rejects an invalid price range', async () => {
    const { response, body } = await request(
      '/api/hotels?city=delhi&minPrice=10000&maxPrice=5000'
    );

    expect(response.status).toBe(400);

    expect(body.error)
      .toBe('minPrice cannot be greater than maxPrice');
  });

  // Test 15
  it('normalizes uppercase city names and spaces', async () => {
    const { response, body } = await request(
      '/api/hotels?city=%20DELHI%20'
    );

    expect(response.status).toBe(200);
    expect(body).toHaveLength(8);
  }, 40000);

  // Test 16
  it('returns an empty array for an unknown city', async () => {
    const { response, body } = await request(
      '/api/hotels?city=unknown-test-city'
    );

    expect(response.status).toBe(200);
    expect(body).toEqual([]);
  }, 40000);

  // Test 17
  it('returns Supplier B offers when Supplier A is down', async () => {
    await setSupplier('A', 'down');

    const { response, body } =
      await request('/api/hotels?city=delhi');

    expect(response.status).toBe(200);

    expect(
      response.headers.get('X-Degraded-Suppliers')
    ).toBe('A');

    const hotels = body as HotelOffer[];

    expect(hotels).toHaveLength(6);

    expect(
      hotels.every(h => h.supplier === 'Supplier B')
    ).toBe(true);
  }, 40000);

  // Test 18
  it('returns Supplier A offers when Supplier B is down', async () => {
    await setSupplier('B', 'down');

    const { response, body } =
      await request('/api/hotels?city=delhi');

    expect(response.status).toBe(200);

    expect(
      response.headers.get('X-Degraded-Suppliers')
    ).toBe('B');

    const hotels = body as HotelOffer[];

    expect(hotels).toHaveLength(6);

    expect(
      hotels.every(h => h.supplier === 'Supplier A')
    ).toBe(true);
  }, 40000);

  // Test 19
  it('returns HTTP 502 when both suppliers are down', async () => {
    await Promise.all([
      setSupplier('A', 'down'),
      setSupplier('B', 'down')
    ]);

    const { response, body } =
      await request('/api/hotels?city=delhi');

    expect(response.status).toBe(502);

    expect(body.error).toBe(
      'All hotel suppliers are currently unavailable'
    );
  }, 40000);

  // Test 20
  it('recovers after supplier availability is restored', async () => {
    await setSupplier('A', 'down');

    const degraded = await request(
      '/api/hotels?city=delhi'
    );

    expect(degraded.response.status).toBe(200);

    expect(
      degraded.response.headers.get(
        'X-Degraded-Suppliers'
      )
    ).toBe('A');

    await setSupplier('A', 'up');

    const recovered = await request(
      '/api/hotels?city=delhi'
    );

    expect(recovered.response.status).toBe(200);

    expect(
      recovered.response.headers.get(
        'X-Degraded-Suppliers'
      )
    ).toBeNull();

    expect(recovered.body).toHaveLength(8);
  }, 80000);
});
