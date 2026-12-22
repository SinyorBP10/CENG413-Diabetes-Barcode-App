import pg from 'pg';

const { Pool } = pg;

let pool = null;

/**
 * DATABASE_URL ortam değişkeninin tanımlı olup olmadığını döner.
 * Değerin kendisini asla dışarıya açmaz.
 */
export function isDatabaseConfigured() {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

/**
 * Yeniden bağlanmaya dayanıklı PostgreSQL bağlantı havuzunu döner.
 * VibeHub kuralı: Pod/bileşen yeniden başladığında IP değişebileceği için
 * her zaman kararlı Service DNS adını içeren DATABASE_URL üzerinden yeni bağlantı açılır.
 */
export function getPool() {
  if (!isDatabaseConfigured()) {
    return null;
  }

  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    // Boştaki bir bağlantı koptuğunda (örn. PostgreSQL yeniden başlatıldığında)
    // uygulamanın çökmesini engeller; sonraki sorgu havuzdan yeni bağlantı açar.
    pool.on('error', (err) => {
      console.error('[db] Beklenmeyen bağlantı havuzu hatası:', err.message);
    });
  }

  return pool;
}

/**
 * Parametreli SQL sorgusu çalıştırır.
 * @param {string} text - $1, $2 ... yer tutucuları içeren SQL sorgusu
 * @param {unknown[]} [params] - Parametre listesi
 */
export async function query(text, params = []) {
  const activePool = getPool();
  if (!activePool) {
    const err = new Error('Veritabanı bağlantısı yapılandırılmamış (DATABASE_URL eksik).');
    err.code = 'DB_NOT_CONFIGURED';
    throw err;
  }
  return activePool.query(text, params);
}

/**
 * /readyz ve /api/status için hızlı bağlantı kontrolü (SELECT 1).
 * @returns {Promise<boolean>}
 */
export async function checkDatabaseHealth() {
  const activePool = getPool();
  if (!activePool) {
    return false;
  }

  try {
    await activePool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

/**
 * SIGTERM/SIGINT sırasında bağlantı havuzunu temiz biçimde kapatır.
 */
export async function closePool() {
  if (pool) {
    const closing = pool;
    pool = null;
    await closing.end();
  }
}
