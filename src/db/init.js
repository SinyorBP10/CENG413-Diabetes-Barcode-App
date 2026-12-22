import { getPool, isDatabaseConfigured } from './pool.js';
import { SEED_PRODUCTS } from './seedData.js';

// Birden fazla replica aynı anda başlasa bile şema + seed işlemini tekilleştirmek için sabit kilit anahtarı
const INIT_ADVISORY_LOCK_KEY = 413001;

/**
 * Uygulama başlangıcında `products` ve `scan_history` tablolarını oluşturur
 * ve `products` tablosu tamamen boşsa 8 örnek Türkçe ürünü tek seferlik (idempotent) ekler.
 */
export async function initDatabase() {
  if (!isDatabaseConfigured()) {
    console.warn('[db] DATABASE_URL tanımlı değil; başlangıç şema kurulumu atlandı.');
    return { initialized: false, seededCount: 0 };
  }

  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [INIT_ADVISORY_LOCK_KEY]);

    await client.query(`
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        barcode VARCHAR(64) UNIQUE NOT NULL,
        name VARCHAR(200) NOT NULL,
        brand VARCHAR(120) NOT NULL DEFAULT '',
        sugar_g DOUBLE PRECISION NOT NULL CHECK (sugar_g >= 0),
        salt_g DOUBLE PRECISION NOT NULL CHECK (salt_g >= 0),
        saturated_fat_g DOUBLE PRECISION NOT NULL CHECK (saturated_fat_g >= 0),
        contains_gluten BOOLEAN NOT NULL DEFAULT FALSE,
        source VARCHAR(32) NOT NULL DEFAULT 'manual',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS scan_history (
        id SERIAL PRIMARY KEY,
        barcode VARCHAR(64) NOT NULL,
        product_name VARCHAR(200) NOT NULL,
        selected_profiles TEXT[] NOT NULL,
        overall_verdict VARCHAR(20) NOT NULL,
        summary TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_scan_history_created_at
      ON scan_history (created_at DESC);
    `);

    const countResult = await client.query('SELECT COUNT(*)::int AS count FROM products');
    const existingCount = countResult.rows[0]?.count ?? 0;

    let seededCount = 0;
    if (existingCount === 0) {
      for (const item of SEED_PRODUCTS) {
        await client.query(
          `INSERT INTO products (
            barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (barcode) DO NOTHING`,
          [
            item.barcode,
            item.name,
            item.brand,
            item.sugar_g,
            item.salt_g,
            item.saturated_fat_g,
            item.contains_gluten,
            item.source,
          ]
        );
        seededCount += 1;
      }
      console.info(`[db] Başlangıç verisi yüklendi: ${seededCount} örnek ürün eklendi.`);
    }

    await client.query('COMMIT');
    return { initialized: true, seededCount };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
