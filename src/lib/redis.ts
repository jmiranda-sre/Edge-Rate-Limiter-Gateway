import Redis from 'ioredis';
import { getEnv } from '../config/env.js';
import { logger } from './logger.js';

let redisClient: Redis | null = null;

export function createRedisClient(): Redis {
  if (redisClient) return redisClient;
  const env = getEnv();

  redisClient = new Redis({
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    db: env.REDIS_DB,
    commandTimeout: env.REDIS_TIMEOUT,
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
      const delay = Math.min(times * 200, 5000);
      logger.warn({ attempt: times, delay }, 'redis.reconnecting');
      return delay;
    },
  });

  redisClient.on('connect', () => logger.info('redis.connected'));
  redisClient.on('error', (err) => logger.error({ err }, 'redis.error'));
  redisClient.on('close', () => logger.warn('redis.connection_closed'));

  return redisClient;
}

export function getRedis(): Redis {
  if (!redisClient) return createRedisClient();
  return redisClient;
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
}
