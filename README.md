# Edge Rate-Limiter Gateway

High-performance reverse proxy gateway with distributed rate limiting, real-time monitoring dashboard, and production-grade security — built to sit between clients and upstream APIs as a primary defense layer against traffic abuse and denial-of-service attacks.

## How It Works

```
Client ──▶ [ Gateway :3000 ] ──▶ Upstream API
                 │
     ┌───────────┼───────────────┐
     │           │               │
  Rate Limit   Metrics        Security
  (Redis Lua)  (SSE Stream)   (Headers)
     │
  ┌──┴──┐
  │Redis│ ← Distributed state
  └─────┘
```

Every incoming request passes through a middleware pipeline: request ID assignment → security headers → rate limit evaluation → proxy to upstream. Blocked requests receive a `429` with standard `X-RateLimit-*` and `Retry-After` headers. A separate dashboard server on port 4000 streams live metrics via Server-Sent Events.

## Rate Limiting

Two proven algorithms, both executed as **atomic Redis Lua scripts** to eliminate race conditions across distributed gateway instances:

| Algorithm | Behavior | Best For |
|-----------|----------|----------|
| **Token Bucket** | Allows bursts up to capacity, refills tokens at constant rate | APIs that tolerate short traffic spikes |
| **Leaky Bucket** | Smooths traffic at constant leak rate, queues excess | Auth endpoints, strict throughput control |

Policies are configurable per route, method, and key type (`ip`, `api_key`, `user`, `route`) via YAML:

```yaml
rateLimit:
  default:
    capacity: 100
    refillRate: 10
    algorithm: token_bucket
    keyType: ip
  routes:
    - path: /api/v1/auth/login
      methods: [POST]
      rateLimit:
        capacity: 5
        refillRate: 1
        algorithm: leaky_bucket
        keyType: ip
    - path: /api/v1/admin/*
      rateLimit:
        capacity: 50
        keyType: api_key
```

## API Endpoints

**Gateway** (`:3000`) — All requests are rate-limited then proxied.

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1620000000
```

429 response when exceeded:
```json
{
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "Rate limit exceeded. Retry after 60 seconds.",
    "retry_after": 60,
    "request_id": "req_abc123"
  }
}
```

**Admin** (`:3000/__admin/`):

| Endpoint | Description |
|----------|-------------|
| `GET /health` | Redis connectivity + uptime check |
| `GET /metrics` | Current metrics snapshot (JSON) |
| `GET /metrics/stream` | SSE real-time metrics (1s interval) |

**Dashboard** (`:4000`) — Dark-themed React SPA with live charts:
- Total requests / blocked count + block rate
- Requests per second (line chart)
- Blocked per second (line chart)
- Algorithm-level allowed/blocked breakdown
- Redis status with latency
- Recent blocked requests log

## Quick Start

```bash
# Docker (gateway + redis + mock upstream)
cp .env.example .env
docker compose up -d

# Local dev (Node.js 22+ and Redis required)
cp .env.example .env
npm install && npm run dev
```

| URL | Service |
|-----|---------|
| `http://localhost:3000` | Gateway |
| `http://localhost:4000` | Dashboard |
| `http://localhost:3000/__admin/health` | Health check |

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `TARGET_URL` | — | Upstream API base URL (required) |
| `GATEWAY_PORT` | 3000 | Gateway listen port |
| `DASHBOARD_PORT` | 4000 | Dashboard listen port |
| `REDIS_HOST` | localhost | Redis hostname |
| `REDIS_PORT` | 6379 | Redis port |
| `RATE_LIMIT_ALGORITHM` | token_bucket | Default algorithm |
| `RATE_LIMIT_CAPACITY` | 100 | Default bucket capacity |
| `RATE_LIMIT_REFILL_RATE` | 10 | Tokens/sec (token bucket) |
| `RATE_LIMIT_LEAK_RATE` | 10 | Leaks/sec (leaky bucket) |
| `CORS_ORIGIN` | http://localhost:4000 | Allowed origins |
| `LOG_LEVEL` | info | debug / info / warn / error |

## Security

- Helmet headers (HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy)
- CORS restricted to explicit origins (never `*` in production)
- All input validated via Zod schemas
- No stack traces in production responses
- Correlation ID (`X-Request-ID`) on every request
- Rate limiting enforced on all routes by default
- Non-root Docker container
- 1MB body size limit

## Tech Stack

**TypeScript** · **Express 4** · **ioredis** (Lua atomic scripts) · **http-proxy-middleware** · **Zod** · **Pino** (structured JSON logs) · **React 18** · **Chart.js** · **Docker** · **Vitest** (25 tests)

## Project Structure

```
src/
├── config/              # Zod-validated env + YAML config loader
├── gateway/
│   ├── middleware/      # Rate limit, security, error handler, request ID
│   ├── rate-limiter/    # Token Bucket + Leaky Bucket Lua scripts
│   ├── routes/          # Admin API (health, metrics, SSE)
│   ├── metrics.ts       # Redis-backed metrics collection
│   └── policy-resolver  # Route → policy → key resolution
├── dashboard/           # React SPA + separate Express server
├── lib/                 # Redis client, Pino logger, AppError hierarchy
└── server.ts            # Bootstrap + graceful shutdown
config/gateway.yaml      # Route policies
tests/                   # 25 passing tests
```

## License

MIT
