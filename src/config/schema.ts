import { z } from 'zod';

const rateLimitPolicySchema = z.object({
  capacity: z.number().positive().default(100),
  refillRate: z.number().positive().default(10),
  leakRate: z.number().positive().default(10),
  algorithm: z.enum(['token_bucket', 'leaky_bucket']).default('token_bucket'),
  keyType: z.enum(['ip', 'api_key', 'user', 'route']).default('ip'),
  windowMs: z.number().positive().default(60000),
});

export type RateLimitPolicy = z.infer<typeof rateLimitPolicySchema>;

const routePolicySchema = z.object({
  path: z.string(),
  methods: z.array(z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])).default(['GET']),
  target: z.string().optional(),
  rateLimit: rateLimitPolicySchema.optional(),
});

export type RoutePolicy = z.infer<typeof routePolicySchema>;

const gatewayConfigSchema = z.object({
  gateway: z.object({
    port: z.number().default(3000),
    targetUrl: z.string().url(),
    timeout: z.number().default(30000),
  }),
  rateLimit: z.object({
    default: rateLimitPolicySchema,
    routes: z.array(routePolicySchema).default([]),
  }),
  security: z.object({
    corsOrigin: z.string().default('*'),
    maxBodySize: z.string().default('1mb'),
  }).default({}),
});

export type GatewayConfig = z.infer<typeof gatewayConfigSchema>;

export function validateConfig(raw: unknown): GatewayConfig {
  return gatewayConfigSchema.parse(raw);
}

export function defaultConfig(targetUrl: string): GatewayConfig {
  return gatewayConfigSchema.parse({
    gateway: { targetUrl },
    rateLimit: {
      default: {
        capacity: 100,
        refillRate: 10,
        leakRate: 10,
        algorithm: 'token_bucket',
        keyType: 'ip',
        windowMs: 60000,
      },
      routes: [],
    },
  });
}
