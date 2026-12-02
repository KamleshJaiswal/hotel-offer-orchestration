const port = Number(process.env.PORT ?? 3000);

export const config = {
  port,
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  temporalAddress: process.env.TEMPORAL_ADDRESS ?? 'localhost:7233',
  temporalNamespace: process.env.TEMPORAL_NAMESPACE ?? 'default',
  taskQueue: process.env.TASK_QUEUE ?? 'hotel-offers',
  supplierBaseUrl: process.env.SUPPLIER_BASE_URL ?? `http://localhost:${port}`,
  supplierTimeoutMs: Number(process.env.SUPPLIER_TIMEOUT_MS ?? 3000),
  cacheTtlSeconds: Number(process.env.CACHE_TTL_SECONDS ?? 300),
  enableHsts: process.env.ENABLE_HSTS === 'true',
  corsAllowedOrigins: (
    process.env.CORS_ALLOWED_ORIGINS ??
    'http://localhost:4200,http://localhost:5173'
  )
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean),
  
  corsAllowCredentials:
    process.env.CORS_ALLOW_CREDENTIALS === 'true',
  

  circuitBreakerTimeoutMs: Number(
  process.env.CIRCUIT_BREAKER_TIMEOUT_MS ?? 4000
),

circuitBreakerResetMs: Number(
  process.env.CIRCUIT_BREAKER_RESET_MS ?? 15000
),

circuitBreakerErrorThreshold: Number(
  process.env.CIRCUIT_BREAKER_ERROR_THRESHOLD ?? 50
),

circuitBreakerVolumeThreshold: Number(
  process.env.CIRCUIT_BREAKER_VOLUME_THRESHOLD ?? 5
),
};

