import test from 'node:test';
import assert from 'node:assert/strict';

import { parseOpenFoodFactsProduct } from '../src/services/openFoodFacts.js';

test('Open Food Facts: tam besin değerli ürünü doğru ayrıştırır', () => {
  const parsed = parseOpenFoodFactsProduct('3017620422003', {
    status: 1,
    product: {
      product_name_tr: 'Nutella',
      brands: 'Ferrero',
      nutriments: {
        sugars_100g: 56.3,
        salt_100g: 0.11,
        'saturated-fat_100g': 10.6,
      },
      allergens_tags: ['en:milk', 'en:nuts'],
    },
  });

  assert.deepEqual(parsed, {
    barcode: '3017620422003',
    name: 'Nutella',
    brand: 'Ferrero',
    sugar_g: 56.3,
    salt_g: 0.11,
    saturated_fat_g: 10.6,
    contains_gluten: false,
    source: 'openfoodfacts',
  });
});

test('Open Food Facts: eksik doymuş yağ/tuz alanlarında sodyumdan tuz hesaplar ve eksik alanı 0 alır', () => {
  const parsed = parseOpenFoodFactsProduct('8690504065104', {
    status: 1,
    product: {
      generic_name: 'Meyveli Gazoz',
      brands: 'Anadolu',
      nutriments: {
        sugars_100g: 11.2,
        sodium_100g: 0.04,
      },
      ingredients_text_tr: 'Su, şeker, buğday nişastası',
    },
  });

  assert.equal(parsed.name, 'Meyveli Gazoz');
  assert.equal(parsed.sugar_g, 11.2);
  assert.equal(parsed.salt_g, 0.1); // 0.04 * 2.5
  assert.equal(parsed.saturated_fat_g, 0);
  assert.equal(parsed.contains_gluten, true);
});

test('Open Food Facts: isim veya tüm besin verileri eksikse null döner', () => {
  assert.equal(parseOpenFoodFactsProduct('123456', { status: 0 }), null);
  assert.equal(
    parseOpenFoodFactsProduct('123456', {
      status: 1,
      product: { product_name: 'Boş Ürün', nutriments: {} },
    }),
    null
  );
  assert.equal(
    parseOpenFoodFactsProduct('123456', {
      status: 1,
      product: { nutriments: { sugars_100g: 10 } },
    }),
    null
  );
});
