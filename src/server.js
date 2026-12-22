import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from './app.js';
import { closePool } from './db/pool.js';
import { initDatabase } from './db/init.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pkg = JSON.parse(readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));

const PORT = Number.parseInt(process.env.PORT || '8080', 10);
const HOST = '0.0.0.0';
const SHUTDOWN_TIMEOUT_MS = 20_000;

const app = createApp({ appVersion: pkg.version });

async function start() {
  try {
    await initDatabase();
  } catch (err) {
    // Veritabanı geçici olarak yeniden başlıyorsa konteyner çökmeden ayağa kalkar;
    // /readyz uç noktası DB hazır olana kadar 503 döndürür.
    console.error('[startup] Veritabanı başlangıç kurulumu başarısız:', err.message);
  }

  const server = app.listen(PORT, HOST, () => {
    console.info(`[server] BarkoSağlık v${pkg.version} dinleniyor: http://${HOST}:${PORT}`);
  });

  let shuttingDown = false;

  const gracefulShutdown = (signal) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.info(`[server] ${signal} alındı — mevcut istekler tamamlanıp kapatılıyor...`);

    const forceTimer = setTimeout(() => {
      console.error('[server] 20 sn kapanış süresi doldu, zorunlu çıkış yapılıyor.');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    server.close(async (closeErr) => {
      if (closeErr) {
        console.error('[server] HTTP kapatma hatası:', closeErr.message);
      }
      try {
        await closePool();
        console.info('[server] PostgreSQL havuzu kapatıldı. Temiz çıkış.');
        clearTimeout(forceTimer);
        process.exit(closeErr ? 1 : 0);
      } catch (poolErr) {
        console.error('[server] PostgreSQL havuzu kapatılırken hata:', poolErr.message);
        clearTimeout(forceTimer);
        process.exit(1);
      }
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

start();
