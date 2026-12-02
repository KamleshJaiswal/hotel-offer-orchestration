import { Context } from '@temporalio/activity';
import { config } from '../config';
import { logger } from '../logger';
import { findHotelsByPrice, saveHotels } from '../redis';
import { ApplicationFailure } from '@temporalio/activity';

import {
  fetchWithCircuitBreaker
} from '../resilience/supplier-breakers';

import {
  isCircuitOpenError
} from '../resilience/circuit-breaker';

import type {
  FetchSupplierInput,
  HotelOffer,
  SupplierHotel,
  SaveHotelsInput,
  FilterHotelsInput
} from '../types';

export async function fetchSupplierHotels(
  { supplier, city }: FetchSupplierInput
): Promise<HotelOffer[]> {

  const attempt = Context.current().info.attempt;

  const started = Date.now();

  try {
    const offers = await fetchWithCircuitBreaker(
      supplier,
      city
    );

    logger.info(
      {
        supplier,
        city,
        attempt,
        count: offers.length,
        ms: Date.now() - started
      },
      'supplier fetch ok'
    );

    return offers;

  } catch (error) {

    if (isCircuitOpenError(error)) {

      logger.warn(
        {
          supplier,
          city,
          attempt
        },
        'supplier skipped because circuit is open'
      );

      throw ApplicationFailure.nonRetryable(
        `Supplier ${supplier} circuit is open`,
        'SUPPLIER_CIRCUIT_OPEN'
      );
    }

    logger.error(
      {
        supplier,
        city,
        attempt,
        err: (error as Error).message,
        ms: Date.now() - started
      },
      'supplier fetch failed'
    );

    throw error;
  }
}


export async function saveHotelsToRedis(
  input: SaveHotelsInput
): Promise<void> {

  const { city, hotels, snapshotId } = input;

  try {
    await saveHotels(
      city,
      hotels,
      snapshotId
    );

    logger.info({
      city,
      snapshotId,
      count: hotels.length
    }, 'saved hotels to redis');

  } catch (err) {
    logger.error({
      city,
      snapshotId,
      err: (err as Error).message
    }, 'redis save failed');

    throw err;
  }
}

export async function filterHotelsInRedis(
  input: FilterHotelsInput
): Promise<HotelOffer[]> {

  const {
    city,
    minPrice,
    maxPrice,
    snapshotId
  } = input;

  try {
    const hotels = await findHotelsByPrice(
      city,
      minPrice,
      maxPrice,
      snapshotId
    );

    logger.info({
      ...input,
      count: hotels.length
    }, 'redis price filter ok');

    return hotels;

  } catch (err) {
    logger.error({
      ...input,
      err: (err as Error).message
    }, 'redis price filter failed');

    throw err;
  }
}

