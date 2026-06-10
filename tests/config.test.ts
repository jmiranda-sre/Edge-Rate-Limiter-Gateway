import { describe, it, expect, beforeEach, vi } from 'vitest';
import { validateConfig, defaultConfig, type GatewayConfig } from '../src/config/schema.js';

describe('Config Schema Validation', () => {
  it('accepts valid config', () => {
    const config = validateConfig({
      gateway: { targetUrl: 'http://localhost:8080' },
      rateLimit: {
        default: { capacity: 100, refillRate: 10, algorithm: 'token_bucket', keyType: 'ip' },
        routes: [],
      },
    });
    expect(config.gateway.targetUrl).toBe('http://localhost:8080');
    expect(config.rateLimit.default.capacity).toBe(100);
  });

  it('applies defaults for missing optional fields', () => {
    const config = validateConfig({
      gateway: { targetUrl: 'http://localhost:8080' },
      rateLimit: {
        default: { capacity: 50, refillRate: 5, algorithm: 'token_bucket', keyType: 'ip' },
      },
    });
    expect(config.rateLimit.routes).toEqual([]);
    expect(config.security.corsOrigin).toBe('*');
  });

  it('rejects invalid targetUrl', () => {
    expect(() =>
      validateConfig({
        gateway: { targetUrl: 'not-a-url' },
        rateLimit: { default: { capacity: 100 } },
      })
    ).toThrow();
  });

  it('rejects negative capacity', () => {
    expect(() =>
      validateConfig({
        gateway: { targetUrl: 'http://localhost:8080' },
        rateLimit: {
          default: { capacity: -10, refillRate: 10, algorithm: 'token_bucket' },
        },
      })
    ).toThrow();
  });

  it('defaultConfig produces valid config', () => {
    const config = defaultConfig('http://example.com');
    expect(config.gateway.targetUrl).toBe('http://example.com');
    expect(config.rateLimit.default.algorithm).toBe('token_bucket');
  });

  it('validates route policies with rate limit overrides', () => {
    const config = validateConfig({
      gateway: { targetUrl: 'http://localhost:8080' },
      rateLimit: {
        default: { capacity: 100, refillRate: 10, algorithm: 'token_bucket', keyType: 'ip' },
        routes: [
          {
            path: '/api/v1/auth/login',
            methods: ['POST'],
            rateLimit: { capacity: 5, refillRate: 1, algorithm: 'leaky_bucket', keyType: 'ip' },
          },
        ],
      },
    });
    expect(config.rateLimit.routes).toHaveLength(1);
    expect(config.rateLimit.routes[0].rateLimit?.algorithm).toBe('leaky_bucket');
  });
});
