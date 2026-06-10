import { loadEnv } from './env.js';
import { defaultConfig, validateConfig, type GatewayConfig } from './schema.js';
import { readFileSync, existsSync } from 'fs';
import yaml from 'js-yaml';

let cachedConfig: GatewayConfig | null = null;

export function loadConfig(): GatewayConfig {
  if (cachedConfig) return cachedConfig;
  const env = loadEnv();

  const configPath = process.env.CONFIG_PATH || 'config/gateway.yaml';
  if (existsSync(configPath)) {
    const raw = yaml.load(readFileSync(configPath, 'utf-8'));
    cachedConfig = validateConfig(raw);
  } else {
    cachedConfig = defaultConfig(env.TARGET_URL);
  }
  return cachedConfig!;
}

export function getConfig(): GatewayConfig {
  if (!cachedConfig) return loadConfig();
  return cachedConfig;
}
