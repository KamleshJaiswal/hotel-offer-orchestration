
import {
  ApplicationFailure,
  log,
  proxyActivities,
  workflowInfo
} from '@temporalio/workflow';

import type * as activities from '../activities';

import { pickBestOffers } from '../shared/dedupe';

import type {
  HotelOffer,
  HotelWorkflowInput,
  HotelWorkflowResult,
  SupplierId
} from '../types';

const {
  fetchSupplierHotels,
  saveHotelsToRedis,
  filterHotelsInRedis
} = proxyActivities<typeof activities>({
  startToCloseTimeout: '10 seconds',
  retry: {
    maximumAttempts: 3,
    initialInterval: '500 milliseconds',
    backoffCoefficient: 2
  }
});

export async function hotelOffersWorkflow(
  input: HotelWorkflowInput
): Promise<HotelWorkflowResult> {

  const { city, minPrice, maxPrice } = input;

  // Unique identifier for this workflow run.
  const snapshotId = workflowInfo().runId;

  log.info('workflow started', {
    city,
    minPrice,
    maxPrice,
    snapshotId
  });

  // 1. Fetch both suppliers in parallel.
  const suppliers: SupplierId[] = ['A', 'B'];

  const settled = await Promise.allSettled(
    suppliers.map((supplier) =>
      fetchSupplierHotels({
        supplier,
        city
      })
    )
  );

  const offers: HotelOffer[] = [];

  const degradedSuppliers: SupplierId[] = [];

  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      offers.push(...result.value);
    } else {
      degradedSuppliers.push(suppliers[i]);

      log.warn(
        'supplier failed after retries',
        {
          supplier: suppliers[i],
          error: String(result.reason),
          snapshotId
        }
      );
    }
  });

  // 2. Fail when both suppliers are unavailable.
  if (
    degradedSuppliers.length === suppliers.length
  ) {
    throw ApplicationFailure.nonRetryable(
      'All suppliers are unavailable',
      'ALL_SUPPLIERS_DOWN'
    );
  }

  // 3. Deduplicate the offers.
  const hotels = pickBestOffers(offers);

  // 4. Save the isolated Redis snapshot.
  await saveHotelsToRedis({
    city,
    hotels,
    snapshotId
  });

  // 5. Filter the same snapshot when requested.
  const result =
    minPrice === undefined &&
    maxPrice === undefined
      ? hotels
      : await filterHotelsInRedis({
          city,
          minPrice,
          maxPrice,
          snapshotId
        });

  log.info('workflow completed', {
    city,
    snapshotId,
    total: hotels.length,
    returned: result.length,
    degradedSuppliers
  });

  return {
    hotels: result,
    degradedSuppliers
  };
}
