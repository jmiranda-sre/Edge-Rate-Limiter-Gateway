import express from 'express';
import { loadEnv } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export function createDashboardServer() {
  const env = loadEnv();
  const app = express();

  // Dashboard HTML with injected admin API base URL
  app.get('/', async (_req, res) => {
    try {
      const { readFileSync } = await import('fs');
      let html = readFileSync(join(__dirname, 'index.html'), 'utf-8');
      // Inject the gateway admin API base so SSE fetches hit the gateway port
      const adminBase = `http://localhost:${env.GATEWAY_PORT}/__admin`;
      html = html.replace(
        'window.__ADMIN_BASE__ || \'\'',
        `'${adminBase}'`
      );
      res.setHeader('Content-Type', 'text/html');
      res.send(html);
    } catch {
      res.status(500).send('Dashboard not found');
    }
  });

  const server = app.listen(env.DASHBOARD_PORT, () => {
    logger.info({ port: env.DASHBOARD_PORT }, 'dashboard.started');
  });

  return server;
}
