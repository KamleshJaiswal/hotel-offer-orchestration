# Hotel Offer Orchestrator

Aggregates overlapping hotel offers from two mock suppliers, de-duplicates by hotel name, keeps the cheapest offer per hotel, caches the result in Redis and supports price-range filtering **inside Redis**. The whole flow is orchestrated by a **Temporal** workflow.

**Stack:** Node.js 20 · TypeScript · Express · Temporal · Redis · Docker Compose

## Architecture

```
Client ──GET /api/hotels──▶ API (Express) ──start workflow──▶ Temporal ──▶ Worker
                                                                          │
                          ┌───────────────────────────────────────────────┤
                          ▼ (parallel activities)                         │
                 GET /supplierA/hotels   GET /supplierB/hotels            │
                          └──────────────┬────────────────────────────────┘
                                         ▼
                      dedupe by name (cheapest wins) ─▶ activity: save to Redis
                                         ▼
                    (optional) activity: ZRANGEBYSCORE price filter in Redis
```

**Workflow (`src/workflows/index.ts`)**
1. Fetch Supplier A and B **in parallel** (`Promise.allSettled`, each activity retried 3× with exponential backoff, 10 s timeout).
2. De-duplicate by normalised name (case / whitespace-insensitive) and keep the cheaper offer. If only one supplier has the hotel, it is used as is.
3. Save the de-duplicated list to Redis (atomic `MULTI`, TTL `CACHE_TTL_SECONDS`, default 300 s).
4. If `minPrice` / `maxPrice` were given, query Redis for the matching hotels.

**Redis model (per city)**
- `hotels:<city>:prices` – ZSET, member = normalised name, score = price → range queries via `ZRANGEBYSCORE` (bounds inclusive)
- `hotels:<city>:data` – HASH, field = normalised name, value = JSON offer

**Design decisions**
- *Price tie* → higher `commissionPct` wins, then supplier name (deterministic).
- *One supplier down* → request still succeeds with the other supplier's data and an `X-Degraded-Suppliers` response header. *Both down* → `502`.
- Results are sorted by price ascending.
- The mock suppliers live in the same service (as the brief asks); the worker reaches them over HTTP, so they behave like real external calls.

## Run with Docker (recommended)

Requires Docker + Docker Compose v2.

```bash
docker compose up --build -d
docker compose ps          # wait until api is "healthy"
curl "http://localhost:3000/api/hotels?city=delhi"
curl "http://localhost:3000/health"
```

| Service      | URL / port              |
|--------------|-------------------------|
| API          | http://localhost:3000   |
| Temporal UI  | http://localhost:8080 (inspect workflow runs) |
| Temporal     | localhost:7233          |
| Redis        | localhost:6379          |

Stop: `docker compose down` (add `-v` to wipe Temporal's Postgres volume).

## Run locally (without building the app image)

```bash
docker compose up -d postgres temporal redis temporal-ui
npm install && npm run build
npm run start:worker &     # terminal 1
npm run start:api          # terminal 2
npm test                   # unit tests for the dedupe logic
```
Config is via env vars – see `.env.example`.

## API

### `GET /api/hotels?city=delhi[&minPrice=5000][&maxPrice=12000]`
`city` is required; `minPrice` / `maxPrice` are optional, inclusive, and may be used alone or together.

```json
[
  { "name": "Holtin",  "price": 5340, "supplier": "Supplier B", "commissionPct": 20 },
  { "name": "Radison", "price": 5900, "supplier": "Supplier A", "commissionPct": 13 }
]
```
| Status | When |
|--------|------|
| 200 | OK (unknown city → `[]`) |
| 400 | missing `city`, non-numeric / negative price, `minPrice > maxPrice` |
| 502 | both suppliers failed |

### Mock suppliers
`GET /supplierA/hotels?city=delhi`, `GET /supplierB/hotels?city=delhi` (static data for `delhi` and `mumbai`; `city` filter optional).
Test helper to simulate outages: `POST /admin/suppliers/{A|B}/{down|up}`.

### `GET /health` (bonus)
Probes both suppliers, Redis and Temporal with latency. `200` + `status: "ok"` or `"degraded"` (a supplier is down – the API can still serve from the other); `503` if Redis or Temporal is down.

```json
{ "status": "degraded",
  "suppliers": { "Supplier A": { "status": "down", "latencyMs": 4, "error": "HTTP 503" },
                 "Supplier B": { "status": "up", "latencyMs": 3 } },
  "dependencies": { "redis": { "status": "up", "latencyMs": 1 }, "temporal": { "status": "up", "latencyMs": 5 } } }
```

## Postman
Import `postman/hotel-offer-orchestrator.postman_collection.json` (variable `baseUrl` defaults to `http://localhost:3000`). It contains assertions for:
- Delhi with overlaps (Holtin → B @ 5340, Radison → A @ 5900, 8 unique hotels)
- Price range, `minPrice` only, `maxPrice` only
- City with no results, validation errors
- *Supplier down* folder (run in order): A down → degraded response, health, both down → 502, restore

Or via CLI: `npx newman run postman/hotel-offer-orchestrator.postman_collection.json`

## Logging & error handling
- Structured JSON logs (pino) for requests, every activity attempt (supplier, city, attempt number, latency) and failures; workflow logs via Temporal's `log`.
- Activities rethrow errors so Temporal's retry policy applies; the workflow degrades gracefully; the API maps failures to proper HTTP codes.

## Project layout
```
src/server.ts            Express API, health, error mapping
src/worker.ts            Temporal worker
src/workflows/index.ts   Orchestration
src/activities/index.ts  Supplier fetch, Redis save/filter
src/shared/dedupe.ts     Pure best-offer selection (unit tested)
src/redis.ts             Redis data access
src/mock/suppliers.ts    Mock supplier endpoints
```
##Failure Handling

When one supplier becomes unavailable, the application returns results from the remaining supplier and identifies the unavailable supplier through the X-Degraded-Suppliers response header.

When all suppliers are unavailable, the application is designed to return HTTP 502.

Testing

docker start hotel-test-redis
npm test

The integration test suite requires a dedicated Redis instance on port 6380.

Local Services

Hotel API: http://localhost:3000

Temporal UI: http://localhost:8080

Future Improvements

Authentication and role-based authorization

Distributed rate limiting

Persistent business transaction storage

Prometheus and Grafana monitoring

OpenTelemetry distributed tracing

Independent supplier service deployment

Kubernetes and cloud deployment

Project Scope

This is a backend engineering portfolio project using synthetic hotel data and simulated supplier integrations. It is intended for local development and architectural experimentation rather than public production deployment.