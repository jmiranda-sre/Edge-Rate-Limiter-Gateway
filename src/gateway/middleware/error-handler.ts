import type { Request, Response, NextFunction } from 'express';
import { AppError, RateLimitError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { getEnv } from '../../config/env.js';

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  const env = getEnv();

  if (err instanceof RateLimitError) {
    res.status(429).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        request_id: req.id,
        retry_after: err.retryAfter,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        request_id: req.id,
      },
    });
    return;
  }

  // Unexpected error
  logger.error({
    err: { message: err.message, stack: err.stack },
    requestId: req.id,
    path: req.path,
    method: req.method,
  }, 'gateway.unhandled_error');

  res.status(500).json({
    error: {
      code: 'SYSTEM_INTERNAL_ERROR',
      message: env.APP_ENV === 'production' ? 'An unexpected error occurred' : err.message,
      request_id: req.id,
    },
  });
}
