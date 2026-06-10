import pino from 'pino';
import { getEnv } from '../config/env.js';

let loggerInstance: pino.Logger | null = null;

export function createLogger(): pino.Logger {
  if (loggerInstance) return loggerInstance;
  const env = getEnv();

  const isDev = env.APP_ENV === 'development';
  loggerInstance = pino({
    level: env.LOG_LEVEL,
    name: env.APP_NAME,
    transport: isDev
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } }
      : undefined,
    formatters: {
      level(label) { return { level: label }; },
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });

  return loggerInstance;
}

export const logger = new Proxy({} as pino.Logger, {
  get(_target, prop) {
    const l = loggerInstance ?? createLogger();
    return (l as any)[prop];
  },
});

export { type Logger } from 'pino';
