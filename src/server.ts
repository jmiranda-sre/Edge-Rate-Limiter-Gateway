import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { createProxyMiddleware } from 'http-proxy-middleware';
import type { Request, Response } from 'express';
import { loadEnv } from './config/env.js';
import { loadConfig } from './config/index.js';
import { createRedisClient, closeRedis } from './lib/redis.js';
import { createLogger, logger } from './lib/logger.js';
import {
  rateLimitMiddleware,
  requestIdMiddleware,
  loggingMiddleware,
  errorHandler,
  securityHeaders,
  adminRouter,
} from './gateway/index.js';
import { recordProxied } from './gateway/metrics.js';
import { createDashboardServer } from './dashboard/server.js';

async function bootstrap() {
  const env = loadEnv();
  createLogger();
  loadConfig();
  createRedisClient();

  // ── Dashboard (separate port) ──
  createDashboardServer();

  const app = express();

  // ── Global Middleware ──
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: false,
    hsts: env.APP_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
  }));
  app.use(cors({
    origin: env.CORS_ORIGIN.split(','),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Request-ID', 'X-User-ID'],
    credentials: true,
  }));
  app.use(compression());
  app.use(securityHeaders);
  app.use(requestIdMiddleware);
  app.use(loggingMiddleware);
  app.use(express.json({ limit: '1mb' }));

  // ── Admin Routes (bypass proxy) ──
  app.use('/__admin', adminRouter);

  // ── Rate Limiting + Proxy ──
  const config = loadConfig();
  const targetUrl = config.gateway.targetUrl;

  app.use(rateLimitMiddleware);

  const proxy = createProxyMiddleware({
    target: targetUrl,
    changeOrigin: true,
    timeout: config.gateway.timeout,
    proxyTimeout: config.gateway.timeout,
    on: {
      proxyReq(proxyReq, req: Request) {
        const exprReq = req as any;
        proxyReq.setHeader('X-Request-ID', exprReq.id || '');
        proxyReq.setHeader('X-Forwarded-For', req.ip || '');
        proxyReq.setHeader('X-Rate-Limit-Remaining', exprReq.rateLimitResult?.remaining?.toString() || '');
      },
      proxyRes(_proxyRes, req: Request) {
        recordProxied(req.ip || 'unknown').catch(() => {});
      },
      error(err, req: Request, res: any) {
        logger.error({ err, requestId: (req as any).id, path: req.path }, 'proxy.error');
        if (res?.status && res?.json) {
          res.status(502).json({
            error: {
              code: 'SYSTEM_EXTERNAL_ERROR',
              message: 'Upstream service unavailable',
              request_id: (req as any).id,
            },
          });
        }
      },
    },
  });

  app.use(proxy);

  // ── Error Handler (must be last) ──
  app.use(errorHandler);

  // ── Start Server ──
  const server = app.listen(env.GATEWAY_PORT, () => {
    logger.info(
      { port: env.GATEWAY_PORT, target: targetUrl, env: env.APP_ENV },
      'gateway.started',
    );
  });

  // ── Graceful Shutdown ──
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'gateway.shutting_down');
    server.close();
    await closeRedis();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return server;
}

bootstrap().catch((err) => {
  console.error('Fatal error during bootstrap:', err);
  process.exit(1);
});
