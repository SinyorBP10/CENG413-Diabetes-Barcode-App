/**
 * Open Food Facts Harici Yedek Sorgu Servisi
 *
 * Yerel PostgreSQL veritabanında bulunmayan barkodlar için 3 saniyelik
 * sıkı zaman aşımıyla Open Food Facts API v2'yi sorgular.
 * Erişim sağlanamazsa veya besin verisi eksikse asla hata fırlatmaz; null döner.
 */

const OPEN_FOOD_FACTS_TIMEOUT_MS = 3000;

/**
 * Sayısal değer geçerliyse [0, 100] aralığında sayı olarak döner, aksi halde null.
 */
function parseNutrient(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return null;
  }
  return Number(num.toFixed(2));
}

/**
 * Alerjen/etiket/içindekiler alanlarından gluten varlığını tespit eder.
 */
function detectGluten(product) {
  const tags = [
    ...(Array.isArray(product.allergens_tags) ? product.allergens_tags : []),
    ...(Array.isArray(product.traces_tags) ? product.traces_tags : []),
  ]
    .join(' ')
    .toLowerCase();

  if (
    tags.includes('gluten') ||
    tags.includes('wheat') ||
    tags.includes('barley') ||
    tags.includes('rye')
  ) {
    return true;
  }

  const ingredients = String(
    product.ingredients_text_tr || product.ingredients_text || ''
  ).toLowerCase();
  return (
    ingredients.includes('gluten') ||
    ingredients.includes('buğday') ||
    ingredients.includes('arpa') ||
    ingredients.includes('çavdar')
  );
}

/**
 * Open Food Facts API v2 yanıtını BarkoSağlık ürün modeline dönüştürür (birim test için saf fonksiyon).
 * - İsim için TR -> genel -> EN -> generic_name yedek zincirini izler.
 * - Tuz bilgisi yoksa sodyum (sodium_100g * 2.5) üzerinden hesaplar.
 * - En az bir geçerli besin alanı mevcutsa eksik alt alanları 0 kabul eder.
 *
 * @param {string} barcode
 * @param {object} payload
 * @returns {object | null}
 */
export function parseOpenFoodFactsProduct(barcode, payload) {
  if (!payload || payload.status !== 1 || !payload.product) {
    return null;
  }

  const p = payload.product;
  const nutriments = p.nutriments || {};

  const name = String(
    p.product_name_tr ||
      p.product_name ||
      p.product_name_en ||
      p.generic_name_tr ||
      p.generic_name ||
      ''
  ).trim();

  if (!name) {
    return null;
  }

  const sugar = parseNutrient(nutriments.sugars_100g) ?? parseNutrient(nutriments.sugars);

  let salt = parseNutrient(nutriments.salt_100g) ?? parseNutrient(nutriments.salt);
  if (salt === null) {
    const sodium = parseNutrient(nutriments.sodium_100g) ?? parseNutrient(nutriments.sodium);
    if (sodium !== null) {
      salt = Number(Math.min(100, sodium * 2.5).toFixed(2));
    }
  }

  const saturatedFat =
    parseNutrient(nutriments['saturated-fat_100g']) ?? parseNutrient(nutriments['saturated-fat']);

  // En az bir besin değeri yoksa (tamamen boş besin tablosu) kullanıcıyı manuel girişe yönlendir
  if (sugar === null && salt === null && saturatedFat === null) {
    return null;
  }

  return {
    barcode,
    name: name.slice(0, 200),
    brand: String(p.brands || '').trim().slice(0, 120),
    sugar_g: sugar ?? 0,
    salt_g: salt ?? 0,
    saturated_fat_g: saturatedFat ?? 0,
    contains_gluten: detectGluten(p),
    source: 'openfoodfacts',
  };
}

/**
 * @param {string} barcode - Doğrulanmış barkod dizesi
 * @returns {Promise<object | null>}
 */
export async function lookupOpenFoodFacts(barcode) {
  if (!/^[0-9A-Za-z-]{4,32}$/.test(barcode)) {
    return null;
  }

  const fields = [
    'product_name',
    'product_name_tr',
    'product_name_en',
    'generic_name',
    'generic_name_tr',
    'brands',
    'nutriments',
    'allergens_tags',
    'traces_tags',
    'ingredients_text',
    'ingredients_text_tr',
  ].join(',');

  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${fields}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'BarkoSaglik/1.0 (CENG413 Educational Project)',
      },
      signal: AbortSignal.timeout(OPEN_FOOD_FACTS_TIMEOUT_MS),
    });

    if (!response.ok) {
      return null;
    }

    const payload = await response.json();
    return parseOpenFoodFactsProduct(barcode, payload);
  } catch {
    // Ağ hatası, zaman aşımı veya geçersiz JSON durumunda uygulama kesintisiz çalışmaya devam eder
    return null;
  }
}
