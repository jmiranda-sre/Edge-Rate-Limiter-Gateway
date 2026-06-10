import { getConfig } from '../config/index.js';
import type { RateLimitPolicy, RoutePolicy } from '../config/schema.js';
import { getAlgorithm } from './rate-limiter/algorithms.js';
import type { RateLimitResult } from './rate-limiter/types.js';
import { logger } from '../lib/logger.js';

function matchPath(pattern: string, path: string): boolean {
  const regexStr = pattern
    .replace(/\//g, '\\/')
    .replace(/\*/g, '.*');
  return new RegExp(`^${regexStr}$`).test(path);
}

function findRoutePolicy(path: string, method: string): RoutePolicy | undefined {
  const config = getConfig();
  return config.rateLimit.routes.find(r =>
    matchPath(r.path, path) && r.methods.includes(method as any),
  );
}

export function resolvePolicy(path: string, method: string): RateLimitPolicy {
  const config = getConfig();
  const route = findRoutePolicy(path, method);
  return route?.rateLimit ?? config.rateLimit.default;
}

export function resolveKey(policy: RateLimitPolicy, req: { ip: string; headers: Record<string, string | undefined> }): string {
  switch (policy.keyType) {
    case 'api_key': {
      const apiKey = req.headers['x-api-key'] || req.headers['authorization'] || 'anonymous';
      return `api_key:${apiKey}`;
    }
    case 'user': {
      const userId = req.headers['x-user-id'] || 'anonymous';
      return `user:${userId}`;
    }
    case 'route':
      return `route:${req.ip}`;
    case 'ip':
    default:
      return `ip:${req.ip}`;
  }
}

export async function enforceRateLimit(
  policy: RateLimitPolicy,
  key: string,
): Promise<RateLimitResult> {
  const algorithm = getAlgorithm(policy.algorithm);
  const result = await algorithm.check(key, policy.capacity, policy.algorithm === 'leaky_bucket' ? policy.leakRate : policy.refillRate, policy.windowMs);

  if (!result.allowed) {
    logger.warn({
      key,
      algorithm: policy.algorithm,
      remaining: result.remaining,
      limit: result.limit,
      retryAfter: result.retryAfter,
    }, 'rate_limit.blocked');
  }

  return result;
}
