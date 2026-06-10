import { getRedis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';
import type { RateLimitResult } from './rate-limiter/types.js';

export interface MetricsSnapshot {
  totalRequests: number;
  totalBlocked: number;
  requestsPerSecond: number;
  blockedPerSecond: number;
  uptimeSeconds: number;
  redisConnected: boolean;
  algorithmStats: Record<string, { allowed: number; blocked: number }>;
  topBlockedIps: Array<{ ip: string; count: number }>;
  recentBlocked: Array<{ key: string; algorithm: string; timestamp: number }>;
}

const METRICS_KEY = 'metrics:gateway';
const BLOCKED_STREAM = 'metrics:blocked_stream';

function timeKey(ts: number): string {
  return `metrics:ts:${Math.floor(ts / 1000)}`;
}

export async function recordRequest(result: RateLimitResult, ip: string): Promise<void> {
  const redis = getRedis();
  const now = Date.now();
  const tsKey = timeKey(now);
  const pipeline = redis.pipeline();

  // Global counters
  pipeline.hincrby(METRICS_KEY, 'totalRequests', 1);
  if (!result.allowed) {
    pipeline.hincrby(METRICS_KEY, 'totalBlocked', 1);
    pipeline.hincrby(METRICS_KEY, `blocked:${result.algorithm}`, 1);
    pipeline.zincrby('metrics:blocked_ips', 1, ip);

    // Stream for recent blocked
    pipeline.xadd(BLOCKED_STREAM, '*', 'key', result.key, 'algorithm', result.algorithm, 'ip', ip, 'timestamp', String(now));
  } else {
    pipeline.hincrby(METRICS_KEY, `allowed:${result.algorithm}`, 1);
  }

  // Per-second counter
  pipeline.incr(tsKey);
  pipeline.pexpire(tsKey, 120_000); // Keep for 2 min

  await pipeline.exec();
}

export async function recordProxied(ip: string): Promise<void> {
  const redis = getRedis();
  await redis.hincrby(METRICS_KEY, 'totalProxied', 1);
}

const startTime = Date.now();

export async function getMetricsSnapshot(): Promise<MetricsSnapshot> {
  const redis = getRedis();
  let redisConnected = false;

  try {
    redisConnected = await redis.ping().then(r => r === 'PONG');
  } catch {
    redisConnected = false;
  }

  const data = await redis.hgetall(METRICS_KEY);

  const totalRequests = Number(data.totalRequests || 0);
  const totalBlocked = Number(data.totalBlocked || 0);

  // Calculate RPS from last 60 seconds of per-second keys
  const now = Date.now();
  const rpsKeys: string[] = [];
  for (let i = 0; i < 60; i++) {
    rpsKeys.push(timeKey(now - i * 1000));
  }
  const rpsValues: (string | null)[] = await redis.mget(rpsKeys);
  const recentTotal = rpsValues.reduce((sum: number, v: string | null) => sum + Number(v || 0), 0);
  const secondsWithData = rpsValues.filter((v: string | null) => v !== null).length || 1;

  // Algorithm stats
  const algorithmStats: Record<string, { allowed: number; blocked: number }> = {};
  for (const [k, v] of Object.entries(data)) {
    const allowedMatch = k.match(/^allowed:(.+)$/);
    if (allowedMatch) {
      const algo = allowedMatch[1];
      algorithmStats[algo] ??= { allowed: 0, blocked: 0 };
      algorithmStats[algo].allowed = Number(v);
    }
    const blockedMatch = k.match(/^blocked:(.+)$/);
    if (blockedMatch) {
      const algo = blockedMatch[1];
      algorithmStats[algo] ??= { allowed: 0, blocked: 0 };
      algorithmStats[algo].blocked = Number(v);
    }
  }

  // Top blocked IPs
  const topBlockedRaw: string[] = await redis.zrevrange('metrics:blocked_ips', 0, 9, 'WITHSCORES');
  const topBlockedIps: Array<{ ip: string; count: number }> = [];
  for (let i = 0; i < topBlockedRaw.length; i += 2) {
    topBlockedIps.push({ ip: topBlockedRaw[i], count: Number(topBlockedRaw[i + 1]) });
  }

  // Recent blocked events
  let recentBlocked: Array<{ key: string; algorithm: string; timestamp: number }> = [];
  try {
    const streamData = await redis.xrevrange(BLOCKED_STREAM, '+', '-', 'COUNT', 20);
    recentBlocked = streamData.map((entry: any) => ({
      key: entry.fields?.key || String(entry.id || entry.name || ''),
      algorithm: entry.fields?.algorithm || 'unknown',
      timestamp: Number(entry.fields?.timestamp || 0),
    }));
  } catch { /* stream might not exist yet */ }

  return {
    totalRequests,
    totalBlocked,
    requestsPerSecond: Math.round(recentTotal / secondsWithData * 100) / 100,
    blockedPerSecond: Math.round((totalBlocked / (secondsWithData || 1)) * 100) / 100,
    uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
    redisConnected,
    algorithmStats,
    topBlockedIps,
    recentBlocked,
  };
}
