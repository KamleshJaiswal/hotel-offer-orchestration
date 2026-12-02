
import express from 'express';
import request from 'supertest';
import { describe, it, expect } from 'vitest';

import {
  createSecurityMiddleware
} from './security';

function createTestApp(enableHsts = false) {

  const app = express();

  app.use(
    createSecurityMiddleware(enableHsts)
  );

  app.get('/test', (_req, res) => {
    res.json({
      status: 'ok'
    });
  });

  app.get('/bad-request', (_req, res) => {
    res.status(400).json({
      error: 'Invalid request'
    });
  });

  app.get('/failure', (_req, res) => {
    res.status(500).json({
      error: 'Internal server error'
    });
  });

  return app;
}

describe('Security middleware', () => {

  it('preserves normal JSON responses', async () => {

    const response = await request(
      createTestApp()
    ).get('/test');

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      status: 'ok'
    });
  });

  it('removes X-Powered-By header', async () => {

    const response = await request(
      createTestApp()
    ).get('/test');

    expect(
      response.headers['x-powered-by']
    ).toBeUndefined();
  });

  it('sets Content-Security-Policy', async () => {

    const response = await request(
      createTestApp()
    ).get('/test');

    const csp =
      response.headers['content-security-policy'];

    expect(csp).toContain("default-src 'none'");

    expect(csp).toContain(
      "frame-ancestors 'none'"
    );

    expect(csp).toContain("base-uri 'none'");
  });

  it('prevents framing', async () => {

    const response = await request(
      createTestApp()
    ).get('/test');

    expect(
      response.headers['x-frame-options']
    ).toBe('DENY');
  });

  it('prevents MIME sniffing', async () => {

    const response = await request(
      createTestApp()
    ).get('/test');

    expect(
      response.headers['x-content-type-options']
    ).toBe('nosniff');
  });

  it('sets restrictive referrer policy', async () => {

    const response = await request(
      createTestApp()
    ).get('/test');

    expect(
      response.headers['referrer-policy']
    ).toBe('no-referrer');
  });

  it('sets cross-origin resource policy', async () => {

    const response = await request(
      createTestApp()
    ).get('/test');

    expect(
      response.headers['cross-origin-resource-policy']
    ).toBe('same-origin');
  });

  it('sets cross-origin opener policy', async () => {

    const response = await request(
      createTestApp()
    ).get('/test');

    expect(
      response.headers['cross-origin-opener-policy']
    ).toBe('same-origin');
  });

  it('disables HSTS during local development', async () => {

    const response = await request(
      createTestApp(false)
    ).get('/test');

    expect(
      response.headers['strict-transport-security']
    ).toBeUndefined();
  });

  it('enables HSTS when configured', async () => {

    const response = await request(
      createTestApp(true)
    ).get('/test');

    expect(
      response.headers['strict-transport-security']
    ).toBe('max-age=31536000');
  });

  it('adds security headers to 400 responses', async () => {

    const response = await request(
      createTestApp()
    ).get('/bad-request');

    expect(response.status).toBe(400);

    expect(
      response.headers['x-content-type-options']
    ).toBe('nosniff');

    expect(
      response.headers['content-security-policy']
    ).toBeDefined();
  });

  it('adds security headers to 500 responses', async () => {

    const response = await request(
      createTestApp()
    ).get('/failure');

    expect(response.status).toBe(500);

    expect(
      response.headers['x-frame-options']
    ).toBe('DENY');

    expect(
      response.headers['x-powered-by']
    ).toBeUndefined();
  });

});
