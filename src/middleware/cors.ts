
import cors from 'cors';

export interface CorsConfig {
  allowedOrigins: string[];
  allowCredentials?: boolean;
}

export function createCorsMiddleware(
  config: CorsConfig
) {

  const allowedOrigins = new Set(
    config.allowedOrigins
  );

  for (const origin of allowedOrigins) {

    const parsed = new URL(origin);

    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.origin !== origin
    ) {
      throw new Error(
        `Invalid CORS origin: ${origin}`
      );
    }
  }

  return cors({

    origin: (origin, callback) => {

      // Server-to-server requests and curl
      // may not contain an Origin header.
      if (origin === undefined) {
        return callback(null, false);
      }

      // Exact origin matching.
      if (allowedOrigins.has(origin)) {
        return callback(null, true);
      }

      // Do not grant cross-origin access.
      return callback(null, false);
    },

    methods: [
      'GET',
      'HEAD',
      'POST'
    ],

    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key'
    ],

    exposedHeaders: [
      'X-Degraded-Suppliers',
      'Idempotency-Replayed'
    ],

    credentials:
      config.allowCredentials ?? false,

    maxAge: 600,

    optionsSuccessStatus: 204,

    preflightContinue: false

  });
}
