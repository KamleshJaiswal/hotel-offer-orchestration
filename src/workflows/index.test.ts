
import {
  describe,
  expect,
  it,
  vi,
  beforeAll,
  beforeEach,
  afterAll
} from 'vitest';
import { resolve } from 'node:path';

import { randomUUID } from 'node:crypto';

import {
  TestWorkflowEnvironment
} from '@temporalio/testing';

import {
  ApplicationFailure,
  WorkflowFailedError
} from '@temporalio/client';

import {
  Worker,
  bundleWorkflowCode
} from '@temporalio/worker';

import type {
  HotelOffer,
  HotelWorkflowInput
} from '../types';

import type {
  fetchSupplierHotels,
  saveHotelsToRedis,
  filterHotelsInRedis
} from '../activities';

import type {
  hotelOffersWorkflow
} from './index';

// Supplier A fixtures
const supplierA: HotelOffer[] = [
  {
    name: 'Holtin',
    price: 6000,
    supplier: 'Supplier A',
    commissionPct: 10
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
  }
];

// Supplier B fixtures
const supplierB: HotelOffer[] = [
  {
    name: 'Holtin',
    price: 5340,
    supplier: 'Supplier B',
    commissionPct: 20
  },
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
  }
];

// Expected deduplicated and sorted result
const expectedHotels: HotelOffer[] = [
  supplierB[1],
  supplierB[2],
  supplierB[0],
  supplierA[1],
  supplierA[2]
];

// Mock activity implementations
const fetchMock = vi.fn<typeof fetchSupplierHotels>();

const saveMock = vi.fn<typeof saveHotelsToRedis>();

const filterMock = vi.fn<typeof filterHotelsInRedis>();

let env: TestWorkflowEnvironment;

let workflowBundle: Awaited<
  ReturnType<typeof bundleWorkflowCode>
>;

beforeAll(async () => {
  // Start an isolated Temporal test server.
  env = await TestWorkflowEnvironment.createTimeSkipping();

  // Bundle the real workflow once for the entire suite.
  workflowBundle = await bundleWorkflowCode({
    workflowsPath: resolve(__dirname, 'index.ts')
  });
}, 120000);

beforeEach(() => {
  vi.resetAllMocks();

  // Default behaviour: both suppliers available.
  fetchMock.mockImplementation(async ({ supplier }) => {
    return supplier === 'A'
      ? supplierA
      : supplierB;
  });

  saveMock.mockResolvedValue(undefined);

  filterMock.mockResolvedValue([]);
});

afterAll(async () => {
  if (env) {
    await env.teardown();
  }
}, 30000);

// Reusable workflow execution helper
async function executeWorkflow(
  input: HotelWorkflowInput
) {
  const taskQueue = `test-hotels-${randomUUID()}`;

  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowBundle,
    activities: {
      fetchSupplierHotels: fetchMock,
      saveHotelsToRedis: saveMock,
      filterHotelsInRedis: filterMock
    }
  });

  return worker.runUntil(async () => {
    return env.client.workflow.execute<
      typeof hotelOffersWorkflow
    >('hotelOffersWorkflow', {
      taskQueue,
      workflowId: `test-${randomUUID()}`,
      workflowExecutionTimeout: '30 seconds',
      args: [input]
    });
  });
}

describe('hotelOffersWorkflow', () => {

  // Test 1: Both suppliers succeed
  it('aggregates hotels from both suppliers', async () => {
    const result = await executeWorkflow({
      city: 'delhi'
    });

    expect(result.hotels).toEqual(expectedHotels);

    expect(result.degradedSuppliers).toEqual([]);

    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect(saveMock).toHaveBeenCalledWith({
      city: 'delhi',
      hotels: expectedHotels,
      snapshotId: expect.any(String)
    });
  }, 60000);

  // Test 2: Deduplication
  it('keeps the cheapest overlapping hotel offer', async () => {
    const result = await executeWorkflow({
      city: 'delhi'
    });

    const holtin = result.hotels.filter(
      hotel => hotel.name === 'Holtin'
    );

    expect(holtin).toHaveLength(1);

    expect(holtin[0]).toEqual(supplierB[0]);

    expect(result.hotels).toHaveLength(5);
  }, 60000);

  // Test 3: Supplier A unavailable
  it('returns Supplier B offers when Supplier A fails', async () => {
    fetchMock.mockImplementation(async ({ supplier }) => {
      if (supplier === 'A') {
        throw new Error('Supplier A unavailable');
      }

      return supplierB;
    });

    const result = await executeWorkflow({
      city: 'delhi'
    });

    expect(result.degradedSuppliers).toEqual(['A']);

    expect(result.hotels).toEqual([
      supplierB[1],
      supplierB[2],
      supplierB[0]
    ]);

    expect(saveMock).toHaveBeenCalledTimes(1);
  }, 60000);

  // Test 4: Supplier B unavailable
  it('returns Supplier A offers when Supplier B fails', async () => {
    fetchMock.mockImplementation(async ({ supplier }) => {
      if (supplier === 'B') {
        throw new Error('Supplier B unavailable');
      }

      return supplierA;
    });

    const result = await executeWorkflow({
      city: 'delhi'
    });

    expect(result.degradedSuppliers).toEqual(['B']);

    expect(result.hotels).toEqual([
      supplierA[1],
      supplierA[0],
      supplierA[2]
    ]);

    expect(saveMock).toHaveBeenCalledTimes(1);
  }, 60000);

  // Test 5: Both suppliers unavailable
  it('fails when both suppliers are unavailable', async () => {
    fetchMock.mockRejectedValue(
      new Error('Supplier unavailable')
    );

    const execution = executeWorkflow({
      city: 'delhi'
    });

    await expect(execution).rejects.toBeInstanceOf(
      WorkflowFailedError
    );

    await expect(execution).rejects.toMatchObject({
      cause: expect.objectContaining({
        type: 'ALL_SUPPLIERS_DOWN',
        nonRetryable: true,
        message: 'All suppliers are unavailable'
      })
    });

    expect(fetchMock).toHaveBeenCalledTimes(6);

    expect(saveMock).not.toHaveBeenCalled();

    expect(filterMock).not.toHaveBeenCalled();
  }, 60000);

  // Test 6: Temporary failure and recovery
  it('retries a temporary supplier failure and recovers', async () => {
    let attemptsA = 0;

    fetchMock.mockImplementation(async ({ supplier }) => {
      if (supplier === 'A') {
        attemptsA++;

        if (attemptsA < 3) {
          throw new Error('Temporary supplier failure');
        }

        return supplierA;
      }

      return supplierB;
    });

    const result = await executeWorkflow({
      city: 'delhi'
    });

    expect(attemptsA).toBe(3);

    expect(fetchMock).toHaveBeenCalledTimes(4);

    expect(result.hotels).toEqual(expectedHotels);

    expect(result.degradedSuppliers).toEqual([]);
  }, 60000);

  // Test 7: Maximum retry attempts
  it('stops retrying a permanently failing supplier after three attempts', async () => {
    fetchMock.mockImplementation(async ({ supplier }) => {
      if (supplier === 'A') {
        throw new Error('Permanent supplier failure');
      }

      return supplierB;
    });

    const result = await executeWorkflow({
      city: 'delhi'
    });

    const attemptsA = fetchMock.mock.calls.filter(
      ([input]) => input.supplier === 'A'
    );

    const attemptsB = fetchMock.mock.calls.filter(
      ([input]) => input.supplier === 'B'
    );

    expect(attemptsA).toHaveLength(3);

    expect(attemptsB).toHaveLength(1);

    expect(result.degradedSuppliers).toEqual(['A']);
  }, 60000);

  // Test 8: Price range filtering
 
it('invokes the filtering activity when price bounds are provided', async () => {

  const filteredHotels = [
    supplierB[0],
    supplierA[1]
  ];

  filterMock.mockResolvedValue(filteredHotels);

  const result = await executeWorkflow({
    city: 'delhi',
    minPrice: 5000,
    maxPrice: 6000
  });

  // Verify the workflow result.
  expect(result.hotels).toEqual(filteredHotels);

  expect(result.degradedSuppliers).toEqual([]);

  // Verify activity execution counts.
  expect(saveMock).toHaveBeenCalledTimes(1);

  expect(filterMock).toHaveBeenCalledTimes(1);

  // Verify save activity arguments.
  expect(saveMock).toHaveBeenCalledWith({
    city: 'delhi',
    hotels: expectedHotels,
    snapshotId: expect.any(String)
  });

  // Verify filter activity arguments.
  expect(filterMock).toHaveBeenCalledWith({
    city: 'delhi',
    minPrice: 5000,
    maxPrice: 6000,
    snapshotId: expect.any(String)
  });

  // Extract snapshot identifiers.
  const savedSnapshotId =
    saveMock.mock.calls[0][0].snapshotId;

  const filteredSnapshotId =
    filterMock.mock.calls[0][0].snapshotId;

  // Verify snapshot consistency.
  expect(savedSnapshotId).toEqual(
    expect.any(String)
  );

  expect(savedSnapshotId).not.toBe('');

  expect(filteredSnapshotId).toBe(
    savedSnapshotId
  );

  // Verify that saving happens before filtering.
  expect(
    saveMock.mock.invocationCallOrder[0]
  ).toBeLessThan(
    filterMock.mock.invocationCallOrder[0]
  );

}, 60000);


  // Test 9: No price filtering
  it('skips the filtering activity when no price bounds are provided', async () => {
    const result = await executeWorkflow({
      city: 'delhi'
    });

    expect(filterMock).not.toHaveBeenCalled();

    expect(saveMock).toHaveBeenCalledTimes(1);

    expect(result.hotels).toEqual(expectedHotels);
  }, 60000);

  // Test 10: Redis failure
  it('retries Redis save failures and eventually fails the workflow', async () => {
    saveMock.mockRejectedValue(
      new Error('Redis unavailable')
    );

    await expect(
      executeWorkflow({
        city: 'delhi'
      })
    ).rejects.toBeInstanceOf(WorkflowFailedError);

    expect(saveMock).toHaveBeenCalledTimes(3);

    expect(filterMock).not.toHaveBeenCalled();
  }, 60000);

  // Test 11: Empty supplier results
  it('returns an empty result when both suppliers return no hotels', async () => {
    fetchMock.mockResolvedValue([]);

    const result = await executeWorkflow({
      city: 'unknown-city'
    });

    expect(result).toEqual({
      hotels: [],
      degradedSuppliers: []
    });

    expect(saveMock).toHaveBeenCalledWith({
      city: 'unknown-city',
      hotels: [],
      snapshotId: expect.any(String)
    });
  }, 60000);

  // Test 12: Parallel execution
  it('executes supplier activities concurrently', async () => {
    let activeActivities = 0;
    let maxConcurrent = 0;

    let release!: () => void;

    const bothStarted = new Promise<void>(resolve => {
      release = resolve;
    });

    fetchMock.mockImplementation(async ({ supplier }) => {
      activeActivities++;

      maxConcurrent = Math.max(
        maxConcurrent,
        activeActivities
      );

      if (activeActivities === 2) {
        release();
      }

      let timer: ReturnType<typeof setTimeout> | undefined;

      try {
        // Neither supplier can finish until both start.
        await Promise.race([
          bothStarted,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(
                ApplicationFailure.nonRetryable(
                  'Supplier activities did not overlap'
                )
              );
            }, 3000);
          })
        ]);

        return supplier === 'A'
          ? supplierA
          : supplierB;

      } finally {
        if (timer) clearTimeout(timer);

        activeActivities--;
      }
    });

    const result = await executeWorkflow({
      city: 'delhi'
    });

    expect(maxConcurrent).toBe(2);

    expect(result.degradedSuppliers).toEqual([]);

    expect(result.hotels).toEqual(expectedHotels);
  }, 60000);
});
