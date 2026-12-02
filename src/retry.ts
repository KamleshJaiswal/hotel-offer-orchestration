import { logger } from './logger';

/** Retries an async startup task (e.g. waiting for Temporal to boot in Docker Compose). */
export async function retry<T>(
  label: string,
  fn: () => Promise<T>,
  attempts = 30,
  delayMs = 2000,
): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts) throw err;
      logger.warn({ err: (err as Error).message, attempt: i }, `${label} not ready, retrying`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}
