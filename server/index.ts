import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, getEffectiveTelegramToken } from './db.js';
import { createApiRouter } from './routes.js';
import { startAutoRatesScheduler } from './rates.js';
import { telegramBot } from './telegram.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.basename(path.dirname(__dirname)) === 'dist'
  ? path.resolve(__dirname, '../..')
  : path.resolve(__dirname, '..');
dotenv.config({ path: path.join(projectRoot, '.env') });

const PORT = Number(process.env.PORT) || 4000;

async function bootstrap() {
  // Initialize SQLite database & seed defaults
  getDb();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(express.text({ type: 'text/*', limit: '2mb' }));

  app.use('/api', createApiRouter());

  // Serve built React frontend in production
  const clientDistDir = path.resolve(__dirname, '../client');
  if (fs.existsSync(path.join(clientDistDir, 'index.html'))) {
    app.use(express.static(clientDistDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`\n🚀 HesabYar server running on http://localhost:${PORT}`);
  });

  // Start automatic live exchange rates scheduler (USDT/USD, TON, TRX every 15 mins)
  startAutoRatesScheduler();

  // Auto-start Telegram Bot if token is configured
  if (getEffectiveTelegramToken()) {
    const res = await telegramBot.start();
    if (!res.ok) {
      console.warn(`[Telegram] Auto-start skipped/failed: ${res.error}`);
    }
  }
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
