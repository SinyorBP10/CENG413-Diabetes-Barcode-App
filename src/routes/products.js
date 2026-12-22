import { Router } from 'express';
import { validateProductNutrition, ValidationError } from '../rules/nutritionEvaluator.js';

const BARCODE_REGEX = /^[0-9A-Za-z-]{4,32}$/;

/**
 * Ürün oluşturma / güncelleme istek gövdesini doğrular ve temizler.
 */
export function parseProductPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Geçersiz istek gövdesi.', ['JSON nesnesi bekleniyor.']);
  }

  const barcode = typeof body.barcode === 'string' ? body.barcode.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const brand = typeof body.brand === 'string' ? body.brand.trim() : '';

  const errors = [];
  if (!BARCODE_REGEX.test(barcode)) {
    errors.push('Barkod 4–32 karakter uzunluğunda olmalı ve yalnızca harf, rakam veya tire içermelidir.');
  }
  if (name.length < 2 || name.length > 200) {
    errors.push('Ürün adı 2–200 karakter arasında olmalıdır.');
  }
  if (brand.length > 120) {
    errors.push('Marka adı en fazla 120 karakter olabilir.');
  }

  if (errors.length > 0) {
    throw new ValidationError('Ürün bilgileri geçersiz.', errors);
  }

  const nutrition = validateProductNutrition({
    sugar_g: body.sugar_g,
    salt_g: body.salt_g,
    saturated_fat_g: body.saturated_fat_g,
    contains_gluten: body.contains_gluten,
  });

  return {
    barcode,
    name,
    brand,
    ...nutrition,
  };
}

/**
 * Ürün CRUD uç noktaları (PostgreSQL üzerinde tamamen parametreli SQL).
 * @param {{ query: Function }} db
 */
export function createProductsRouter(db) {
  const router = Router();

  // GET /api/products?q=arama
  router.get('/', async (req, res, next) => {
    try {
      const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      let result;

      if (search.length > 0) {
        const pattern = `%${search}%`;
        result = await db.query(
          `SELECT id, barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source, created_at, updated_at
           FROM products
           WHERE LOWER(name) LIKE LOWER($1)
              OR LOWER(barcode) LIKE LOWER($1)
              OR LOWER(brand) LIKE LOWER($1)
           ORDER BY name ASC
           LIMIT 200`,
          [pattern]
        );
      } else {
        result = await db.query(
          `SELECT id, barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source, created_at, updated_at
           FROM products
           ORDER BY name ASC
           LIMIT 200`
        );
      }

      res.json({ products: result.rows });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/products/:barcode
  router.get('/:barcode', async (req, res, next) => {
    try {
      const barcode = String(req.params.barcode || '').trim();
      if (!BARCODE_REGEX.test(barcode)) {
        return res.status(400).json({ error: 'Geçersiz barkod formatı.' });
      }

      const result = await db.query(
        `SELECT id, barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source, created_at, updated_at
         FROM products
         WHERE barcode = $1`,
        [barcode]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Ürün bulunamadı.' });
      }

      return res.json({ product: result.rows[0] });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/products
  router.post('/', async (req, res, next) => {
    try {
      const data = parseProductPayload(req.body);
      const result = await db.query(
        `INSERT INTO products (barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'manual')
         RETURNING id, barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source, created_at, updated_at`,
        [
          data.barcode,
          data.name,
          data.brand,
          data.sugar_g,
          data.salt_g,
          data.saturated_fat_g,
          data.contains_gluten,
        ]
      );

      return res.status(201).json({ product: result.rows[0] });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(400).json({ error: err.message, details: err.details });
      }
      if (err && err.code === '23505') {
        return res.status(409).json({ error: 'Bu barkod numarası ile kayıtlı bir ürün zaten mevcut.' });
      }
      return next(err);
    }
  });

  // PUT /api/products/:id
  router.put('/:id', async (req, res, next) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Geçersiz ürün kimliği (id).' });
      }

      const data = parseProductPayload(req.body);
      const result = await db.query(
        `UPDATE products
         SET barcode = $1,
             name = $2,
             brand = $3,
             sugar_g = $4,
             salt_g = $5,
             saturated_fat_g = $6,
             contains_gluten = $7,
             updated_at = NOW()
         WHERE id = $8
         RETURNING id, barcode, name, brand, sugar_g, salt_g, saturated_fat_g, contains_gluten, source, created_at, updated_at`,
        [
          data.barcode,
          data.name,
          data.brand,
          data.sugar_g,
          data.salt_g,
          data.saturated_fat_g,
          data.contains_gluten,
          id,
        ]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Güncellenecek ürün bulunamadı.' });
      }

      return res.json({ product: result.rows[0] });
    } catch (err) {
      if (err instanceof ValidationError) {
        return res.status(400).json({ error: err.message, details: err.details });
      }
      if (err && err.code === '23505') {
        return res.status(409).json({ error: 'Bu barkod numarası başka bir ürüne ait.' });
      }
      return next(err);
    }
  });

  // DELETE /api/products/:id
  router.delete('/:id', async (req, res, next) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Geçersiz ürün kimliği (id).' });
      }

      const result = await db.query(
        'DELETE FROM products WHERE id = $1 RETURNING id, barcode, name',
        [id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Silinecek ürün bulunamadı.' });
      }

      return res.json({ deleted: result.rows[0] });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
