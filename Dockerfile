# ── Stage 1: Build ──
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts

COPY tsconfig.json ./
COPY src/ ./src/
COPY config/ ./config/

RUN npm run build

RUN npm prune --production

# ── Stage 2: Production ──
FROM node:22-alpine AS production

RUN addgroup -g 1001 -S appgroup && adduser -u 1001 -S appuser -G appgroup

WORKDIR /app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./
COPY --from=builder /app/config ./config
COPY --from=builder /app/src/dashboard/index.html ./dist/dashboard/index.html
COPY --from=builder /app/src/gateway/rate-limiter/token-bucket.lua ./dist/gateway/rate-limiter/token-bucket.lua
COPY --from=builder /app/src/gateway/rate-limiter/leaky-bucket.lua ./dist/gateway/rate-limiter/leaky-bucket.lua

USER appuser

EXPOSE 3000 4000

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/__admin/health || exit 1

CMD ["node", "dist/server.js"]
