
import Redis from 'ioredis';
import { config } from './config';
import { logger } from './logger';
import { normalizeName } from './shared/dedupe';
import type { HotelOffer } from './types';

let client: Redis | undefined;

export function getRedis(): Redis {
  if (!client) {
    client = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 3
    });

    client.on('error', (err) =>
      logger.error(
        { err: err.message },
        'redis error'
      )
    );
  }

  return client;
}

export async function closeRedis(): Promise<void> {
  await client?.quit();
  client = undefined;
}

/**
 * Legacy keys:
 * hotels:<city>:prices
 * hotels:<city>:data
 *
 * Isolated snapshot keys:
 * hotels:<city>:<snapshotId>:prices
 * hotels:<city>:<snapshotId>:data
 */

function keyPrefix(
  city: string,
  snapshotId?: string
): string {
  if (snapshotId === undefined) {
    return `hotels:${city}`;
  }

  return `hotels:${encodeURIComponent(city)}:${encodeURIComponent(snapshotId)}`;
}

const pricesKey = (
  city: string,
  snapshotId?: string
) => `${keyPrefix(city, snapshotId)}:prices`;

const dataKey = (
  city: string,
  snapshotId?: string
) => `${keyPrefix(city, snapshotId)}:data`;

/**
 * Atomically replaces a hotel dataset.
 *
 * When snapshotId is provided, the dataset
 * is isolated from other workflow executions.
 */
export async function saveHotels(
  city: string,
  hotels: HotelOffer[],
  snapshotId?: string
): Promise<void> {

  const priceIndex = pricesKey(city, snapshotId);
  const hotelData = dataKey(city, snapshotId);

  const tx = getRedis().multi();

  tx.del(priceIndex, hotelData);

  for (const hotel of hotels) {
    const member = normalizeName(hotel.name);

    tx.zadd(
      priceIndex,
      hotel.price,
      member
    );

    tx.hset(
      hotelData,
      member,
      JSON.stringify(hotel)
    );
  }

  if (hotels.length > 0) {
    tx.expire(
      priceIndex,
      config.cacheTtlSeconds
    );

    tx.expire(
      hotelData,
      config.cacheTtlSeconds
    );
  }

  const results = await tx.exec();

  if (results === null) {
    throw new Error(
      'Redis transaction was aborted'
    );
  }

  const failed = results.find(([err]) => err);

  if (failed) {
    throw failed[0];
  }
}

/**
 * Filters hotels from a specific snapshot.
 * Price bounds are inclusive.
 */
export async function findHotelsByPrice(
  city: string,
  min?: number,
  max?: number,
  snapshotId?: string
): Promise<HotelOffer[]> {

  const redis = getRedis();

  const priceIndex = pricesKey(city, snapshotId);
  const hotelData = dataKey(city, snapshotId);

  const members = await redis.zrangebyscore(
    priceIndex,
    min ?? '-inf',
    max ?? '+inf'
  );

  if (members.length === 0) {
    return [];
  }

  const raw = await redis.hmget(
    hotelData,
    ...members
  );

  return raw
    .filter((v): v is string => v !== null)
    .map((v) => JSON.parse(v) as HotelOffer);
}
