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
  ].join(' ').toLowerCase();

  if (tags.includes('gluten') || tags.includes('wheat') || tags.includes('barley') || tags.includes('rye')) {
    return true;
  }

  const ingredients = String(product.ingredients_text_tr || product.ingredients_text || '').toLowerCase();
  return (
    ingredients.includes('gluten') ||
    ingredients.includes('buğday') ||
    ingredients.includes('arpa') ||
    ingredients.includes('çavdar')
  );
}

/**
 * @param {string} barcode - Doğrulanmış barkod dizesi
 * @returns {Promise<object | null>}
 */
export async function lookupOpenFoodFacts(barcode) {
  if (!/^[0-9A-Za-z-]{4,32}$/.test(barcode)) {
    return null;
  }

  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_tr,brands,nutriments,allergens_tags,traces_tags,ingredients_text,ingredients_text_tr`;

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
    if (!payload || payload.status !== 1 || !payload.product) {
      return null;
    }

    const p = payload.product;
    const nutriments = p.nutriments || {};

    const name = String(p.product_name_tr || p.product_name || '').trim();
    const sugar = parseNutrient(nutriments.sugars_100g);
    const salt = parseNutrient(nutriments.salt_100g);
    const saturatedFat = parseNutrient(nutriments['saturated-fat_100g']);

    // Eksik temel besin verisi varsa kaydetmeyip kullanıcıyı manuel girişe yönlendir
    if (!name || sugar === null || salt === null || saturatedFat === null) {
      return null;
    }

    return {
      barcode,
      name: name.slice(0, 200),
      brand: String(p.brands || '').trim().slice(0, 120),
      sugar_g: sugar,
      salt_g: salt,
      saturated_fat_g: saturatedFat,
      contains_gluten: detectGluten(p),
      source: 'openfoodfacts',
    };
  } catch {
    // Ağ hatası, zaman aşımı veya geçersiz JSON durumunda uygulama kesintisiz çalışmaya devam eder
    return null;
  }
}
