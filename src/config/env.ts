import { z } from 'zod';

const envSchema = z.object({
  APP_NAME: z.string().default('edge-rate-limiter-gateway'),
  APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  APP_PORT: z.coerce.number().default(3000),
  APP_VERSION: z.string().default('1.0.0'),
  GATEWAY_PORT: z.coerce.number().default(3000),
  DASHBOARD_PORT: z.coerce.number().default(4000),
  TARGET_URL: z.string().url(),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().default(''),
  REDIS_DB: z.coerce.number().default(0),
  REDIS_TIMEOUT: z.coerce.number().default(5000),
  RATE_LIMIT_ALGORITHM: z.enum(['token_bucket', 'leaky_bucket']).default('token_bucket'),
  RATE_LIMIT_CAPACITY: z.coerce.number().default(100),
  RATE_LIMIT_REFILL_RATE: z.coerce.number().default(10),
  RATE_LIMIT_LEAK_RATE: z.coerce.number().default(10),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  CORS_ORIGIN: z.string().default('http://localhost:4000'),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

export function loadEnv(): Env {
  if (cachedEnv) return cachedEnv;
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const errors = result.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Environment validation failed:\n${errors}`);
  }
  cachedEnv = result.data;
  return cachedEnv;
}

export function getEnv(): Env {
  if (!cachedEnv) return loadEnv();
  return cachedEnv;
}
