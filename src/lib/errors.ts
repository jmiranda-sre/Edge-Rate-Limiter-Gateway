export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 500,
    public readonly retryable: boolean = false,
    public readonly code: string = 'SYSTEM_INTERNAL_ERROR',
    public readonly details: Array<{ field: string; message: string }> = [],
    public readonly context: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfter: number;
  constructor(retryAfter: number, key: string, algorithm: string) {
    super(
      `Rate limit exceeded. Retry after ${retryAfter} seconds.`,
      429,
      true,
      'RATE_LIMIT_EXCEEDED',
      [],
      { key, algorithm },
    );
    this.retryAfter = retryAfter;
  }
}

export class UpstreamTimeoutError extends AppError {
  constructor(url: string) {
    super(`Upstream service timeout: ${url}`, 504, true, 'SYSTEM_TIMEOUT', [], { url });
  }
}

export class UpstreamError extends AppError {
  constructor(url: string, statusCode: number) {
    super(`Upstream service error: ${url}`, statusCode, true, 'SYSTEM_EXTERNAL_ERROR', [], { url });
  }
}

export class RedisConnectionError extends AppError {
  constructor() {
    super('Redis connection unavailable', 503, true, 'SYSTEM_EXTERNAL_ERROR');
  }
}

export class ConfigValidationError extends AppError {
  constructor(message: string, details: Array<{ field: string; message: string }>) {
    super(message, 400, false, 'VALIDATION_ERROR', details);
  }
}
