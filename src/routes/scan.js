import { Router } from 'express';
import {
  evaluateProduct,
  normalizeProfiles,
  ValidationError,
  VERDICTS,
} from '../rules/nutritionEvaluator.js';

const BARCODE_REGEX = /^[0-9A-Za-z-]{4,32}$/;

/**
 * Barkod sorgulama, Open Food Facts yedeği ve tarama geçmişi uç noktaları.
 * @param {{ query: Function }} db
 * @param {{ lookupOpenFoodFacts: Function }} externalLookup
 */
export function createScanRouter(db, externalLookup) {
  const router = Router();

  // POST /api/scan
  router.post('/scan', async (req, res, next) => {
    try {
      const body = req.body || {};
      const barcode = typeof body.barcode === 'string' ? body.barcode.trim() : '';

      if (!BARCODE_REGEX.test(barcode)) {
        return res.status(400).json({
          error: 'Geçerli bir barkod numarası giriniz (4–32 karakter, rakam/harf/tire).',
        });
      }

      const selectedProfiles = normalizeProfiles(body.selectedProfiles);

      // 1) Önce PostgreSQL'de ara
      const found = await db.query(
        `SELECT id, barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source
         FROM products
         WHERE barcode = $1`,
        [barcode]
      );

      let product = found.rows[0] || null;
      let lookupSource = 'database';

      // 2) Yerelde yoksa Open Food Facts API (3 sn zaman aşımı) ile yedek sorgu yap
      if (!product && externalLookup && typeof externalLookup.lookupOpenFoodFacts === 'function') {
        const externalProduct = await externalLookup.lookupOpenFoodFacts(barcode);
        if (externalProduct) {
          const inserted = await db.query(
            `INSERT INTO products (barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'openfoodfacts')
             ON CONFLICT (barcode) DO UPDATE SET updated_at = NOW()
             RETURNING id, barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source`,
            [
              externalProduct.barcode,
              externalProduct.name,
              externalProduct.brand,
              externalProduct.sugar_g,
              externalProduct.salt_g,
              externalProduct.saturated_fat_g,
              externalProduct.contains_gluten,
            ]
          );
          product = inserted.rows[0];
          lookupSource = 'openfoodfacts';
        }
      }

      if (!product) {
        return res.status(404).json({
          code: 'PRODUCT_NOT_FOUND',
          barcode,
          error:
            'Ürün veritabanında ve Open Food Facts üzerinde bulunamadı. Ürünü "Ürün Yönetimi" sekmesinden manuel olarak ekleyebilirsiniz.',
        });
      }

      // 3) Saf değerlendirme motoru ile sağlık uygunluk analizi
      const evaluation = evaluateProduct(
        {
          sugar_g: Number(product.sugar_g),
          salt_g: Number(product.salt_g),
          saturated_fat_g: Number(product.saturated_fat_g),
          contains_gluten: Boolean(product.contains_gluten),
        },
        selectedProfiles
      );

      // 4) Kalıcılık kanıtı: taramayı PostgreSQL scan_history tablosuna kaydet
      const historyInsert = await db.query(
        `INSERT INTO scan_history (barcode, product_name, selected_profiles, overall_verdict, summary)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, barcode, product_name, selected_profiles, overall_verdict, summary, created_at`,
        [
          product.barcode,
          product.name,
          evaluation.selectedProfiles,
          evaluation.overallVerdict,
          evaluation.summary,
        ]
      );

      return res.json({
        lookupSource,
        product,
        evaluation,
        historyEntry: historyInsert.rows[0],
      });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(400).json({ error: err.message, details: err.details });
      }
      return next(err);
    }
  });

  // GET /api/history?verdict=UNSUITABLE|CAUTION|SUITABLE
  router.get('/history', async (req, res, next) => {
    try {
      const verdict = typeof req.query.verdict === 'string' ? req.query.verdict.trim().toUpperCase() : '';
      const validVerdicts = Object.values(VERDICTS);

      if (verdict && !validVerdicts.includes(verdict)) {
        return res.status(400).json({
          error: `Geçersiz karar filtresi. Geçerli değerler: ${validVerdicts.join(', ')}`,
        });
      }

      let result;
      if (verdict) {
        result = await db.query(
          `SELECT id, barcode, product_name, selected_profiles, overall_verdict, summary, created_at
           FROM scan_history
           WHERE overall_verdict = $1
           ORDER BY created_at DESC
           LIMIT 100`,
          [verdict]
        );
      } else {
        result = await db.query(
          `SELECT id, barcode, product_name, selected_profiles, overall_verdict, summary, created_at
           FROM scan_history
           ORDER BY created_at DESC
           LIMIT 100`
        );
      }

      return res.json({ history: result.rows });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
