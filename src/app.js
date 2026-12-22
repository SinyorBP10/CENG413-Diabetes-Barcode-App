import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

import { securityHeaders } from './middleware/securityHeaders.js';
import { createProductsRouter } from './routes/products.js';
import { createScanRouter } from './routes/scan.js';
import { createStatusRouter } from './routes/status.js';
import * as defaultDb from './db/pool.js';
import * as defaultOpenFoodFacts from './services/openFoodFacts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const ZXING_UMD_PATH = path.resolve(
  __dirname,
  '../node_modules/@zxing/library/umd/index.min.js'
);

/**
 * Express uygulamasını oluşturur (bağımlılık enjeksiyonu ile test edilebilir fabrika).
 */
export function createApp({
  db = defaultDb,
  externalLookup = defaultOpenFoodFacts,
  appVersion = '1.0.0',
} = {}) {
  const app = express();
  app.disable('x-powered-by');

  // -------------------------------------------------------------------------
  // 1. VibeHub Sağlık Uç Noktaları — TÜM ara katmanlardan ÖNCE kayıt edilir
  // -------------------------------------------------------------------------
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/readyz', async (_req, res) => {
    const healthy = await db.checkDatabaseHealth();
    if (healthy) {
      return res.status(200).json({ status: 'ready' });
    }
    return res.status(503).json({ status: 'not_ready' });
  });

  // -------------------------------------------------------------------------
  // 2. Güvenlik başlıkları ve sınırlı gövde ayrıştırıcı
  // -------------------------------------------------------------------------
  app.use(securityHeaders);
  app.use(express.json({ limit: '100kb' }));

  // -------------------------------------------------------------------------
  // 3. API Rotaları
  // -------------------------------------------------------------------------
  app.use('/api/status', createStatusRouter(db, appVersion));
  app.use('/api/products', createProductsRouter(db));
  app.use('/api', createScanRouter(db, externalLookup));

  // Bilinmeyen /api/* istekleri için tutarlı 404 JSON yanıtı
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API uç noktası bulunamadı.' });
  });

  // -------------------------------------------------------------------------
  // 4. Statik Ön Yüz Dosyaları (Sıfır CDN, Vanilla HTML/CSS/JS + Yerel ZXing)
  // -------------------------------------------------------------------------
  app.get('/vendor/zxing.min.js', (_req, res, next) => {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type('application/javascript; charset=utf-8');
    res.sendFile(ZXING_UMD_PATH, (err) => {
      if (err) next(err);
    });
  });

  app.use(express.static(PUBLIC_DIR));

  // Merkezi hata yakalayıcı — iç yığın izini (stack trace) kullanıcıya sızdırmaz
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'İstek boyutu 100 KB sınırını aşıyor.' });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Geçersiz JSON formatı.' });
    }
    if (err && err.code === 'DB_NOT_CONFIGURED') {
      return res.status(503).json({ error: 'Veritabanı bağlantısı şu an hazır değil.' });
    }

    console.error('[http] Beklenmeyen sunucu hatası:', err?.message || err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen daha sonra tekrar deneyin.' });
  });

  return app;
}
