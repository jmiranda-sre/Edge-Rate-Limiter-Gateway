export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfter: number;
  resetAt: number;
  algorithm: string;
  key: string;
}

export interface RateLimitAlgorithm {
  readonly name: string;
  check(key: string, capacity: number, refillRate: number, windowMs: number): Promise<RateLimitResult>;
}
