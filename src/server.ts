import { randomUUID } from 'node:crypto';
import express, { NextFunction, Request, Response } from 'express';
import { ApplicationFailure, Client, Connection, WorkflowFailedError } from '@temporalio/client';
import { config } from './config';
import { logger } from './logger';
import { mockSupplierRouter } from './mock/suppliers';
import { closeRedis, getRedis } from './redis';
import { retry } from './retry';
import type { HotelWorkflowInput } from './types';
import type { hotelOffersWorkflow } from './workflows';
import { paymentRouter } from './demo/payment-router';
import {
  createCorsMiddleware
} from './middleware/cors';

import {
  createSecurityMiddleware
} from './middleware/security';

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function parsePrice(value: unknown, name: string): number | undefined {
  if (value === undefined || value === '') return undefined;
  const n = Number(value);
  if (typeof value !== 'string' || !Number.isFinite(n) || n < 0) {
    throw new HttpError(400, `${name} must be a non-negative number`);
  }
  return n;
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timed out after ${ms}ms`)), ms))]);

async function probe(fn: () => Promise<unknown>) {
  const started = Date.now();
  try {
    await withTimeout(fn(), 2000);
    return { status: 'up' as const, latencyMs: Date.now() - started };
  } catch (err) {
    return { status: 'down' as const, latencyMs: Date.now() - started, error: (err as Error).message };
  }
}

const probeSupplier = (id: 'A' | 'B') =>
  probe(async () => {
    const res = await fetch(new URL(`/supplier${id}/health`, config.supplierBaseUrl), {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  });

function buildApp(client: Client, connection: Connection) {
  const app = express();
  
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () =>
      logger.info({ method: req.method, url: req.originalUrl, status: res.statusCode, ms: Date.now() - started }, 'request'),
  );
  next();
});

app.use(mockSupplierRouter);
app.use(express.json({ limit: '16kb' }));
app.disable('x-powered-by');
app.use(createSecurityMiddleware(config.enableHsts));
app.use('/api', (_req, res, next) => {
  res.vary('Origin');
  next();
});

app.use(
  '/api',
  createCorsMiddleware({
    allowedOrigins: config.corsAllowedOrigins,
    allowCredentials: config.corsAllowCredentials
  })
);
app.use(
  '/api',
  createCorsMiddleware({
    allowedOrigins: config.corsAllowedOrigins,
    allowCredentials: config.corsAllowCredentials
  })
);



  app.get('/api/hotels', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
      if (!city) throw new HttpError(400, 'city query parameter is required');

      const minPrice = parsePrice(req.query.minPrice, 'minPrice');
      const maxPrice = parsePrice(req.query.maxPrice, 'maxPrice');
      if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
        throw new HttpError(400, 'minPrice cannot be greater than maxPrice');
      }

      const result = await client.workflow.execute<typeof hotelOffersWorkflow>('hotelOffersWorkflow', {
        taskQueue: config.taskQueue,
        workflowId: `hotels-${city}-${randomUUID()}`,
        workflowExecutionTimeout: '30 seconds',
        args: [{ city, minPrice, maxPrice } satisfies HotelWorkflowInput],
      });

      if (result.degradedSuppliers.length) {
        res.set('X-Degraded-Suppliers', result.degradedSuppliers.join(','));
      }
      res.json(result.hotels);
    } catch (err) {
      next(err);
    }
  });

  // Hard dependencies (Redis, Temporal) -> 503 when down. Suppliers down -> 200 "degraded".
  app.get('/health', async (_req, res) => {
    const [supplierA, supplierB, redis, temporal] = await Promise.all([
      probeSupplier('A'),
      probeSupplier('B'),
      probe(() => getRedis().ping()),
      probe(() => connection.workflowService.getSystemInfo({})),
    ]);
    const hardDown = redis.status === 'down' || temporal.status === 'down';
    const degraded = supplierA.status === 'down' || supplierB.status === 'down';
    res.status(hardDown ? 503 : 200).json({
      status: hardDown ? 'down' : degraded ? 'degraded' : 'ok',
      suppliers: { 'Supplier A': supplierA, 'Supplier B': supplierB },
      dependencies: { redis, temporal },
    });
  });

  
  if (process.env.ENABLE_PAYMENT_DEMO === 'true') {
  app.use('/api/demo', paymentRouter);
}

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });

    if (err instanceof WorkflowFailedError) {
      const cause = err.cause;
      if (cause instanceof ApplicationFailure && cause.type === 'ALL_SUPPLIERS_DOWN') {
        logger.error('all suppliers unavailable');
        return res.status(502).json({ error: 'All hotel suppliers are currently unavailable' });
      }
    }
    logger.error({ err: (err as Error).message }, 'unhandled error');
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

async function main() {
  const connection = await retry('temporal', () => Connection.connect({ address: config.temporalAddress }));
  const client = new Client({ connection, namespace: config.temporalNamespace });
  const server = buildApp(client, connection).listen(config.port, () =>
    logger.info({ port: config.port }, 'api listening'),
  );

  const shutdown = async () => {
    server.close();
    await closeRedis();
    await connection.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.error({ err: err.message }, 'api crashed');
  process.exit(1);
});
