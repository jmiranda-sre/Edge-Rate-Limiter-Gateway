import { Router } from 'express';
import { getRedis } from '../../lib/redis.js';
import { getMetricsSnapshot, type MetricsSnapshot } from '../metrics.js';
import { getEnv } from '../../config/env.js';
import { logger } from '../../lib/logger.js';

const router = Router();

router.get('/health', async (_req, res) => {
  const env = getEnv();
  const checks: Record<string, { status: string; latency_ms?: number; detail?: string }> = {};
  let overall = 'healthy';

  // Redis check
  try {
    const start = Date.now();
    const redis = getRedis();
    const pong = await redis.ping();
    const latency = Date.now() - start;
    checks.redis = {
      status: pong === 'PONG' ? 'healthy' : 'unhealthy',
      latency_ms: latency,
    };
    if (pong !== 'PONG') overall = 'unhealthy';
  } catch (err: any) {
    checks.redis = { status: 'unhealthy', detail: err.message };
    overall = 'unhealthy';
  }

  res.json({
    status: overall,
    timestamp: new Date().toISOString(),
    version: env.APP_VERSION,
    uptime_seconds: process.uptime(),
    checks,
  });
});

router.get('/metrics', async (_req, res) => {
  try {
    const snapshot = await getMetricsSnapshot();
    res.json({ data: snapshot });
  } catch (err: any) {
    logger.error({ err }, 'metrics.endpoint_error');
    res.status(500).json({
      error: {
        code: 'SYSTEM_INTERNAL_ERROR',
        message: 'Failed to retrieve metrics',
      },
    });
  }
});

router.get('/metrics/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  const interval = setInterval(async () => {
    try {
      const snapshot = await getMetricsSnapshot();
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    } catch { /* ignore on stale connection */ }
  }, 1000);

  req.on('close', () => clearInterval(interval));
});

export { router as adminRouter };
