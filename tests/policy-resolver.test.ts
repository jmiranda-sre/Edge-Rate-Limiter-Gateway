import { describe, it, expect } from 'vitest';
import { resolveKey, resolvePolicy } from '../src/gateway/policy-resolver.js';
import type { RateLimitPolicy } from '../src/config/schema.js';

// Mock getConfig for policy resolver
vi.mock('../src/config/index.js', () => ({
  getConfig: () => ({
    gateway: { targetUrl: 'http://localhost:8080', timeout: 30000 },
    rateLimit: {
      default: {
        capacity: 100, refillRate: 10, leakRate: 10,
        algorithm: 'token_bucket', keyType: 'ip', windowMs: 60000,
      },
      routes: [
        {
          path: '/api/v1/auth/login',
          methods: ['POST'],
          rateLimit: { capacity: 5, refillRate: 1, leakRate: 1, algorithm: 'leaky_bucket', keyType: 'ip', windowMs: 900000 },
        },
        {
          path: '/api/v1/public/*',
          methods: ['GET'],
          rateLimit: { capacity: 200, refillRate: 20, leakRate: 20, algorithm: 'token_bucket', keyType: 'ip', windowMs: 60000 },
        },
      ],
    },
    security: { corsOrigin: '*', maxBodySize: '1mb' },
  }),
  loadConfig: vi.fn(),
}));

import { vi } from 'vitest';

describe('Policy Resolver', () => {
  describe('resolveKey', () => {
    const ipPolicy: RateLimitPolicy = {
      capacity: 100, refillRate: 10, leakRate: 10,
      algorithm: 'token_bucket', keyType: 'ip', windowMs: 60000,
    };

    it('resolves IP-based key', () => {
      const key = resolveKey(ipPolicy, { ip: '192.168.1.1', headers: {} });
      expect(key).toBe('ip:192.168.1.1');
    });

    it('resolves API key from X-API-Key header', () => {
      const apiKeyPolicy: RateLimitPolicy = { ...ipPolicy, keyType: 'api_key' };
      const key = resolveKey(apiKeyPolicy, { ip: '1.2.3.4', headers: { 'x-api-key': 'sk-12345' } });
      expect(key).toBe('api_key:sk-12345');
    });

    it('resolves API key from Authorization header fallback', () => {
      const apiKeyPolicy: RateLimitPolicy = { ...ipPolicy, keyType: 'api_key' };
      const key = resolveKey(apiKeyPolicy, { ip: '1.2.3.4', headers: { authorization: 'Bearer abc' } });
      expect(key).toBe('api_key:Bearer abc');
    });

    it('resolves user key from X-User-ID header', () => {
      const userPolicy: RateLimitPolicy = { ...ipPolicy, keyType: 'user' };
      const key = resolveKey(userPolicy, { ip: '1.2.3.4', headers: { 'x-user-id': 'usr_123' } });
      expect(key).toBe('user:usr_123');
    });

    it('resolves route-based key', () => {
      const routePolicy: RateLimitPolicy = { ...ipPolicy, keyType: 'route' };
      const key = resolveKey(routePolicy, { ip: '10.0.0.1', headers: {} });
      expect(key).toBe('route:10.0.0.1');
    });

    it('falls back to anonymous for missing headers', () => {
      const apiKeyPolicy: RateLimitPolicy = { ...ipPolicy, keyType: 'api_key' };
      const key = resolveKey(apiKeyPolicy, { ip: '1.2.3.4', headers: {} });
      expect(key).toBe('api_key:anonymous');
    });
  });

  describe('resolvePolicy', () => {
    it('returns default policy for unmatched route', () => {
      const policy = resolvePolicy('/unknown/path', 'GET');
      expect(policy.capacity).toBe(100);
      expect(policy.algorithm).toBe('token_bucket');
    });

    it('returns route-specific policy for matching path', () => {
      const policy = resolvePolicy('/api/v1/auth/login', 'POST');
      expect(policy.capacity).toBe(5);
      expect(policy.algorithm).toBe('leaky_bucket');
    });

    it('returns default policy when method does not match', () => {
      const policy = resolvePolicy('/api/v1/auth/login', 'GET');
      expect(policy.capacity).toBe(100); // default, not the route's 5
    });

    it('matches wildcard route patterns', () => {
      const policy = resolvePolicy('/api/v1/public/users', 'GET');
      expect(policy.capacity).toBe(200);
    });
  });
});
