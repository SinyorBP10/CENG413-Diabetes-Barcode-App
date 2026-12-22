import test from 'node:test';
import assert from 'node:assert/strict';

import { createApp } from '../src/app.js';
import { SEED_PRODUCTS } from '../src/db/seedData.js';

function createMockDb({ healthy = true, configured = true } = {}) {
  const products = SEED_PRODUCTS.map((p, idx) => ({
    id: idx + 1,
    ...p,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }));
  const history = [];

  return {
    isDatabaseConfigured: () => configured,
    checkDatabaseHealth: async () => healthy,
    query: async (sql, params = []) => {
      if (sql.includes('FROM products') && sql.includes('WHERE barcode = $1')) {
        const match = products.find((p) => p.barcode === params[0]);
        return { rows: match ? [match] : [] };
      }
      if (sql.includes('INSERT INTO scan_history')) {
        const row = {
          id: history.length + 1,
          barcode: params[0],
          product_name: params[1],
          selected_profiles: params[2],
          overall_verdict: params[3],
          summary: params[4],
          created_at: new Date().toISOString(),
        };
        history.unshift(row);
        return { rows: [row] };
      }
      if (sql.includes('FROM scan_history')) {
        const filtered = params[0]
          ? history.filter((h) => h.overall_verdict === params[0])
          : history;
        return { rows: filtered };
      }
      if (sql.includes('INSERT INTO products')) {
        const row = {
          id: products.length + 1,
          barcode: params[0],
          name: params[1],
          brand: params[2],
          sugar_g: params[3],
          salt_g: params[4],
          saturated_fat_g: params[5],
          contains_gluten: params[6],
          source: 'manual',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        products.push(row);
        return { rows: [row] };
      }
      if (sql.includes('FROM products')) {
        return { rows: products };
      }
      return { rows: [] };
    },
  };
}

async function withServer(app, fn) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('GET /healthz ve /readyz doğru HTTP kodlarını döner', async () => {
  const healthyApp = createApp({ db: createMockDb({ healthy: true }) });
  await withServer(healthyApp, async (baseUrl) => {
    const h = await fetch(`${baseUrl}/healthz`);
    assert.equal(h.status, 200);
    assert.deepEqual(await h.json(), { status: 'ok' });

    const r = await fetch(`${baseUrl}/readyz`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { status: 'ready' });
  });

  const unhealthyApp = createApp({ db: createMockDb({ healthy: false }) });
  await withServer(unhealthyApp, async (baseUrl) => {
    const r = await fetch(`${baseUrl}/readyz`);
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { status: 'not_ready' });
  });
});

test('Güvenlik başlıkları ve sır sızdırmayan /api/status doğrulaması', async () => {
  const app = createApp({ db: createMockDb({ healthy: true, configured: true }), appVersion: '1.0.0' });
  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/status`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.ok((res.headers.get('content-security-policy') || '').includes("default-src 'self'"));

    const bodyText = await res.text();
    assert.ok(!bodyText.includes('postgres://'));
    assert.ok(!bodyText.includes('DATABASE_URL'));

    const body = JSON.parse(bodyText);
    assert.equal(body.version, '1.0.0');
    assert.equal(body.databaseConfigured, true);
    assert.equal(body.databaseConnected, true);
  });
});

test('POST /api/scan demo ürünü değerlendirir ve geçmişe yazar', async () => {
  const app = createApp({
    db: createMockDb({ healthy: true }),
    externalLookup: { lookupOpenFoodFacts: async () => null },
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ barcode: '8690000000011', selectedProfiles: ['diabetes'] }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.evaluation.overallVerdict, 'UNSUITABLE');
    assert.equal(
      data.evaluation.summary,
      "Şeker hastası için uygun değildir (100g'da 30g şeker — sınır: 15g)"
    );

    const hist = await fetch(`${baseUrl}/api/history?verdict=UNSUITABLE`);
    assert.equal(hist.status, 200);
    const histData = await hist.json();
    assert.equal(histData.history.length, 1);
    assert.equal(histData.history[0].barcode, '8690000000011');

    // Bulunamayan barkod 404 döner
    const missing = await fetch(`${baseUrl}/api/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ barcode: '9999999999999', selectedProfiles: ['diabetes'] }),
    });
    assert.equal(missing.status, 404);
  });
});

test('POST /api/products geçersiz besin değerlerini 400 ile reddeder', async () => {
  const app = createApp({ db: createMockDb({ healthy: true }) });
  await withServer(app, async (baseUrl) => {
    const bad = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        barcode: '8690000000099',
        name: 'Test Ürün',
        sugar_g: -5,
        salt_g: 0.2,
        saturated_fat_g: 1,
        contains_gluten: false,
      }),
    });
    assert.equal(bad.status, 400);
  });
});

test('GET /vendor/zxing.min.js harici CDN olmadan yerel olarak servis edilir', async () => {
  const app = createApp({ db: createMockDb({ healthy: true }) });
  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/vendor/zxing.min.js`);
    assert.equal(res.status, 200);
    assert.ok((res.headers.get('content-type') || '').includes('javascript'));
    const body = await res.text();
    assert.ok(body.length > 10000);
  });
});
