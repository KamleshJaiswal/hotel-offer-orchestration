
import express from 'express';
import request from 'supertest';

import {
  describe,
  it,
  expect
} from 'vitest';

import {
  createCorsMiddleware
} from './cors';

const ANGULAR_ORIGIN =
  'http://localhost:4200';

const REACT_ORIGIN =
  'http://localhost:5173';

const UNTRUSTED_ORIGIN =
  'https://untrusted.example';

function createTestApp(
  allowCredentials = false
) {

  const app = express();

  app.use(
    '/api',
    createCorsMiddleware({
      allowedOrigins: [
        ANGULAR_ORIGIN,
        REACT_ORIGIN
      ],
      allowCredentials
    })
  );

  app.use(express.json());

  app.get('/api/hotels', (_req, res) => {

    res.set('X-Degraded-Suppliers', 'A');

    res.json([
      {
        name: 'Ibis',
        price: 3900
      }
    ]);
  });

  app.post('/api/demo/payments', (_req, res) => {

    res.set('Idempotency-Replayed', 'false');

    res.status(201).json({
      status: 'success'
    });
  });

  app.get('/api/failure', (_req, res) => {

    res.status(400).json({
      error: 'Invalid request'
    });
  });

  app.get('/health', (_req, res) => {

    res.json({
      status: 'ok'
    });
  });

  return app;
}

describe('CORS middleware', () => {

  it('allows the Angular origin', async () => {

    const response = await request(
      createTestApp()
    )
      .get('/api/hotels')
      .set('Origin', ANGULAR_ORIGIN);

    expect(response.status).toBe(200);

    expect(
      response.headers['access-control-allow-origin']
    ).toBe(ANGULAR_ORIGIN);
  });

  it('allows the React origin', async () => {

    const response = await request(
      createTestApp()
    )
      .get('/api/hotels')
      .set('Origin', REACT_ORIGIN);

    expect(
      response.headers['access-control-allow-origin']
    ).toBe(REACT_ORIGIN);
  });

  it('does not grant access to an untrusted origin',
    async () => {

      const response = await request(
        createTestApp()
      )
        .get('/api/hotels')
        .set('Origin', UNTRUSTED_ORIGIN);

      expect(response.status).toBe(200);

      expect(
        response.headers['access-control-allow-origin']
      ).toBeUndefined();
    }
  );

  it('allows requests without an Origin header',
    async () => {

      const response = await request(
        createTestApp()
      ).get('/api/hotels');

      expect(response.status).toBe(200);

      expect(
        response.headers['access-control-allow-origin']
      ).toBeUndefined();
    }
  );

  it('does not allow a null origin', async () => {

    const response = await request(
      createTestApp()
    )
      .get('/api/hotels')
      .set('Origin', 'null');

    expect(
      response.headers['access-control-allow-origin']
    ).toBeUndefined();
  });

  it('requires an exact origin match', async () => {

    const response = await request(
      createTestApp()
    )
      .get('/api/hotels')
      .set('Origin', 'https://localhost:4200');

    expect(
      response.headers['access-control-allow-origin']
    ).toBeUndefined();
  });

  it('handles permitted preflight requests',
    async () => {

      const response = await request(
        createTestApp()
      )
        .options('/api/demo/payments')
        .set('Origin', ANGULAR_ORIGIN)
        .set('Access-Control-Request-Method', 'POST')
        .set(
          'Access-Control-Request-Headers',
          'authorization,content-type,idempotency-key'
        );

      expect(response.status).toBe(204);

      expect(
        response.headers['access-control-allow-origin']
      ).toBe(ANGULAR_ORIGIN);
    }
  );

  it('does not grant untrusted preflight requests',
    async () => {

      const response = await request(
        createTestApp()
      )
        .options('/api/demo/payments')
        .set('Origin', UNTRUSTED_ORIGIN)
        .set('Access-Control-Request-Method', 'POST');

      expect(
        response.headers['access-control-allow-origin']
      ).toBeUndefined();
    }
  );

  it('advertises the configured methods',
    async () => {

      const response = await request(
        createTestApp()
      )
        .options('/api/hotels')
        .set('Origin', ANGULAR_ORIGIN)
        .set('Access-Control-Request-Method', 'GET');

      const methods =
        response.headers['access-control-allow-methods']
          .split(',')
          .map((method: string) => method.trim());

      expect(methods).toEqual([
        'GET',
        'HEAD',
        'POST'
      ]);

      expect(methods).not.toContain('DELETE');
    }
  );

  it('advertises the configured request headers',
    async () => {

      const response = await request(
        createTestApp()
      )
        .options('/api/demo/payments')
        .set('Origin', ANGULAR_ORIGIN)
        .set('Access-Control-Request-Method', 'POST');

      const headers =
        response.headers['access-control-allow-headers']
          .toLowerCase()
          .split(',')
          .map((header: string) => header.trim());

      expect(headers).toEqual(
        expect.arrayContaining([
          'content-type',
          'authorization',
          'idempotency-key'
        ])
      );
    }
  );

  it('exposes custom response headers',
    async () => {

      const response = await request(
        createTestApp()
      )
        .get('/api/hotels')
        .set('Origin', ANGULAR_ORIGIN);

      const headers =
        response.headers['access-control-expose-headers']
          .toLowerCase();

      expect(headers).toContain(
        'x-degraded-suppliers'
      );

      expect(headers).toContain(
        'idempotency-replayed'
      );
    }
  );

  it('disables credentials by default', async () => {

    const response = await request(
      createTestApp()
    )
      .get('/api/hotels')
      .set('Origin', ANGULAR_ORIGIN);

    expect(
      response.headers['access-control-allow-credentials']
    ).toBeUndefined();
  });

  it('supports credentials when explicitly enabled',
    async () => {

      const response = await request(
        createTestApp(true)
      )
        .get('/api/hotels')
        .set('Origin', ANGULAR_ORIGIN);

      expect(
        response.headers['access-control-allow-credentials']
      ).toBe('true');

      expect(
        response.headers['access-control-allow-origin']
      ).toBe(ANGULAR_ORIGIN);
    }
  );

  it('sets preflight cache duration', async () => {

    const response = await request(
      createTestApp()
    )
      .options('/api/hotels')
      .set('Origin', ANGULAR_ORIGIN)
      .set('Access-Control-Request-Method', 'GET');

    expect(
      response.headers['access-control-max-age']
    ).toBe('600');
  });

  it('adds CORS headers to API error responses',
    async () => {

      const response = await request(
        createTestApp()
      )
        .get('/api/failure')
        .set('Origin', ANGULAR_ORIGIN);

      expect(response.status).toBe(400);

      expect(
        response.headers['access-control-allow-origin']
      ).toBe(ANGULAR_ORIGIN);
    }
  );

  it('rejects invalid configured origins', () => {

    expect(() =>
      createCorsMiddleware({
        allowedOrigins: ['*']
      })
    ).toThrow();

    expect(() =>
      createCorsMiddleware({
        allowedOrigins: [
          'https://example.com/dashboard'
        ]
      })
    ).toThrow();
  });

});
