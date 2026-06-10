import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';
import { getRedis } from '../../lib/redis.js';
import { logger } from '../../lib/logger.js';
import type { RateLimitAlgorithm, RateLimitResult } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TOKEN_BUCKET_SHA_KEY = 'rl:lua:token_bucket';
const LEAKY_BUCKET_SHA_KEY = 'rl:lua:leaky_bucket';

// Embedded Lua scripts as fallback when file system read fails (compiled JS)
const TOKEN_BUCKET_LUA = `-- Token Bucket Algorithm (atomic Redis Lua script)
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])

local bucket = redis.call('HMGET', key, 'tokens', 'last_refill')
local tokens = tonumber(bucket[1])
local last_refill = tonumber(bucket[2])

if tokens == nil then
  tokens = capacity
  last_refill = now
end

local elapsed = math.max(0, now - last_refill) / 1000
local refilled = elapsed * refill_rate
tokens = math.min(capacity, tokens + refilled)

local allowed = 0
local remaining = 0
local retry_after = 0

if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
  remaining = math.floor(tokens)
else
  local deficit = cost - tokens
  retry_after = math.ceil(deficit / refill_rate)
  remaining = 0
end

local window = math.ceil(capacity / refill_rate) * 1000
local reset_at = now + (capacity - tokens) / refill_rate * 1000

redis.call('HMSET', key, 'tokens', tokens, 'last_refill', now)
redis.call('PEXPIRE', key, window)

return { allowed, remaining, capacity, retry_after, math.floor(reset_at) }`;

const LEAKY_BUCKET_LUA = `-- Leaky Bucket Algorithm (atomic Redis Lua script)
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local leak_rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])

local bucket = redis.call('HMGET', key, 'water', 'last_leak')
local water = tonumber(bucket[1])
local last_leak = tonumber(bucket[2])

if water == nil then
  water = 0
  last_leak = now
end

local elapsed = math.max(0, now - last_leak) / 1000
local leaked = elapsed * leak_rate
water = math.max(0, water - leaked)

local allowed = 0
local remaining = 0
local retry_after = 0

if water + cost <= capacity then
  water = water + cost
  allowed = 1
  remaining = math.floor(capacity - water)
else
  local overflow = (water + cost) - capacity
  retry_after = math.ceil(overflow / leak_rate)
  remaining = 0
end

local reset_at = now + water / leak_rate * 1000

redis.call('HMSET', key, 'water', water, 'last_leak', now)
redis.call('PEXPIRE', key, math.ceil(capacity / leak_rate) * 1000 * 2)

return { allowed, remaining, capacity, retry_after, math.floor(reset_at) }`;

function loadScript(filename: string): string {
  try {
    return readFileSync(join(__dirname, filename), 'utf-8');
  } catch {
    // Fallback to embedded scripts (works in compiled/dist mode)
    if (filename === 'token-bucket.lua') return TOKEN_BUCKET_LUA;
    if (filename === 'leaky-bucket.lua') return LEAKY_BUCKET_LUA;
    throw new Error(`Lua script not found: ${filename}`);
  }
}

let scriptsLoaded = false;

async function ensureScripts(): Promise<void> {
  if (scriptsLoaded) return;
  const redis = getRedis();
  const tokenBucketScript = loadScript('token-bucket.lua');
  const leakyBucketScript = loadScript('leaky-bucket.lua');

  const [tbSha, lbSha] = await Promise.all([
    redis.script('LOAD', tokenBucketScript),
    redis.script('LOAD', leakyBucketScript),
  ]);

  await redis.set(TOKEN_BUCKET_SHA_KEY, tbSha as string);
  await redis.set(LEAKY_BUCKET_SHA_KEY, lbSha as string);
  scriptsLoaded = true;
  logger.info('rate_limiter.scripts_loaded');
}

async function evalSha(shaKey: string, keys: string[], args: (string | number)[]): Promise<number[]> {
  const redis = getRedis();
  await ensureScripts();

  const sha = await redis.get(shaKey);
  if (!sha) throw new Error(`Lua script SHA not found for key: ${shaKey}`);

  try {
    const result = await redis.evalsha(sha, keys.length, ...keys, ...args.map(String) as string[]);
    return result as unknown as number[];
  } catch (err: any) {
    if (err.message?.includes('NOSCRIPT')) {
      scriptsLoaded = false;
      await ensureScripts();
      const newSha = await redis.get(shaKey);
      const result = await redis.evalsha(newSha!, keys.length, ...keys, ...args.map(String) as string[]);
      return result as unknown as number[];
    }
    throw err;
  }
}

export class TokenBucketAlgorithm implements RateLimitAlgorithm {
  readonly name = 'token_bucket';

  async check(key: string, capacity: number, refillRate: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const redisKey = `rl:tb:${key}`;
    const result = await evalSha(TOKEN_BUCKET_SHA_KEY, [redisKey], [capacity, refillRate, now, 1]);

    const [allowed, remaining, limit, retryAfter, resetAt] = result;
    return {
      allowed: allowed === 1,
      remaining,
      limit,
      retryAfter,
      resetAt,
      algorithm: this.name,
      key,
    };
  }
}

export class LeakyBucketAlgorithm implements RateLimitAlgorithm {
  readonly name = 'leaky_bucket';

  async check(key: string, capacity: number, leakRate: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const redisKey = `rl:lb:${key}`;
    const result = await evalSha(LEAKY_BUCKET_SHA_KEY, [redisKey], [capacity, leakRate, now, 1]);

    const [allowed, remaining, limit, retryAfter, resetAt] = result;
    return {
      allowed: allowed === 1,
      remaining,
      limit,
      retryAfter,
      resetAt,
      algorithm: this.name,
      key,
    };
  }
}

const algorithms: Record<string, RateLimitAlgorithm> = {
  token_bucket: new TokenBucketAlgorithm(),
  leaky_bucket: new LeakyBucketAlgorithm(),
};

export function getAlgorithm(name: string): RateLimitAlgorithm {
  const algo = algorithms[name];
  if (!algo) throw new Error(`Unknown rate limit algorithm: ${name}`);
  return algo;
}
