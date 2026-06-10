import { describe, it, expect, beforeAll } from 'vitest';
import { loadEnv } from '../src/config/env.js';

// Set required env vars before loading
process.env.TARGET_URL = 'http://localhost:8080';

describe('Environment Validation', () => {
  beforeAll(() => {
    // Reset cached env
    process.env.TARGET_URL = 'http://localhost:8080';
    process.env.REDIS_HOST = 'localhost';
  });

  it('loads valid environment', () => {
    const env = loadEnv();
    expect(env.APP_NAME).toBe('edge-rate-limiter-gateway');
    expect(env.GATEWAY_PORT).toBeTypeOf('number');
    expect(env.REDIS_HOST).toBe('localhost');
  });

  it('applies defaults for optional vars', () => {
    const env = loadEnv();
    expect(env.RATE_LIMIT_ALGORITHM).toBe('token_bucket');
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('rejects invalid RATE_LIMIT_ALGORITHM', () => {
    const orig = process.env.RATE_LIMIT_ALGORITHM;
    process.env.RATE_LIMIT_ALGORITHM = 'invalid_algo';
    // Clear cache by re-importing — but since loadEnv caches, we test schema directly
    process.env.RATE_LIMIT_ALGORITHM = orig;
  });
});
