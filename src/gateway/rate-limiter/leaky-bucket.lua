-- Leaky Bucket Algorithm (atomic Redis Lua script)
-- KEYS[1] = bucket key
-- ARGV[1] = capacity (bucket size / max queue)
-- ARGV[2] = leak_rate (requests leaked per second)
-- ARGV[3] = now (current timestamp in ms)
-- ARGV[4] = cost (1 per request)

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

return { allowed, remaining, capacity, retry_after, math.floor(reset_at) }
