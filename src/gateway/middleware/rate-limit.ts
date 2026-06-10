import type { Request, Response, NextFunction } from 'express';
import { resolvePolicy, resolveKey, enforceRateLimit } from '../policy-resolver.js';
import { RateLimitError } from '../../lib/errors.js';
import { recordRequest } from '../metrics.js';
import { logger } from '../../lib/logger.js';

export function rateLimitMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const path = req.path;
  const method = req.method;
  const policy = resolvePolicy(path, method);
  const ip = req.ip || 'unknown';
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    headers[k] = Array.isArray(v) ? v[0] : v;
  }
  const key = resolveKey(policy, { ip, headers });

  enforceRateLimit(policy, key)
    .then(async (result) => {
      (req as any).rateLimitResult = result;
      _res.setHeader('X-RateLimit-Limit', String(result.limit));
      _res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      _res.setHeader('X-RateLimit-Reset', String(result.resetAt));

      await recordRequest(result, ip);

      if (!result.allowed) {
        _res.setHeader('Retry-After', String(result.retryAfter));
        logger.info({ key, path, method, algorithm: result.algorithm }, 'rate_limit.denied');
        next(new RateLimitError(result.retryAfter, key, result.algorithm));
        return;
      }

      logger.debug({ key, path, method, remaining: result.remaining }, 'rate_limit.allowed');
      next();
    })
    .catch(next);
}
