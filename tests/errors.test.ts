import { describe, it, expect } from 'vitest';
import { AppError, RateLimitError, UpstreamTimeoutError, RedisConnectionError } from '../src/lib/errors.js';

describe('Error Hierarchy', () => {
  it('AppError has correct defaults', () => {
    const err = new AppError('test');
    expect(err.statusCode).toBe(500);
    expect(err.retryable).toBe(false);
    expect(err.code).toBe('SYSTEM_INTERNAL_ERROR');
    expect(err.message).toBe('test');
  });

  it('RateLimitError has 429 status and retryAfter', () => {
    const err = new RateLimitError(60, 'ip:1.2.3.4', 'token_bucket');
    expect(err.statusCode).toBe(429);
    expect(err.retryable).toBe(true);
    expect(err.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(err.retryAfter).toBe(60);
    expect(err.context).toEqual({ key: 'ip:1.2.3.4', algorithm: 'token_bucket' });
  });

  it('UpstreamTimeoutError has 504 status', () => {
    const err = new UpstreamTimeoutError('http://api.example.com');
    expect(err.statusCode).toBe(504);
    expect(err.retryable).toBe(true);
    expect(err.code).toBe('SYSTEM_TIMEOUT');
  });

  it('RedisConnectionError has 503 status', () => {
    const err = new RedisConnectionError();
    expect(err.statusCode).toBe(503);
    expect(err.retryable).toBe(true);
  });

  it('all errors inherit from AppError', () => {
    expect(new RateLimitError(60, 'k', 'a')).toBeInstanceOf(AppError);
    expect(new UpstreamTimeoutError('u')).toBeInstanceOf(AppError);
    expect(new RedisConnectionError()).toBeInstanceOf(AppError);
  });

  it('all errors inherit from Error', () => {
    expect(new AppError('x')).toBeInstanceOf(Error);
    expect(new RateLimitError(1, 'k', 'a')).toBeInstanceOf(Error);
  });
});
