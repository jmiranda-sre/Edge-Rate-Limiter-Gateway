-- Token Bucket Algorithm (atomic Redis Lua script)
-- KEYS[1] = bucket key
-- ARGV[1] = capacity (max tokens)
-- ARGV[2] = refill_rate (tokens per second)
-- ARGV[3] = now (current timestamp in ms)
-- ARGV[4] = cost (tokens to consume, always 1 per request)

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

return { allowed, remaining, capacity, retry_after, math.floor(reset_at) }
