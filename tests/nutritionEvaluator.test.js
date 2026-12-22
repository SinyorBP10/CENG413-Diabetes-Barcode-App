import test from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluateProduct,
  normalizeProfiles,
  validateProductNutrition,
  ValidationError,
  VERDICTS,
} from '../src/rules/nutritionEvaluator.js';

const baseSafeProduct = {
  sugar_g: 1.0,
  salt_g: 0.1,
  saturated_fat_g: 0.5,
  contains_gluten: false,
};

test('Ana Demo Senaryosu: Meyveli Bar (30g şeker) + Diyabet tam kırmızı uyarı verir', () => {
  const meyveliBar = {
    sugar_g: 30,
    salt_g: 0.2,
    saturated_fat_g: 2.0,
    contains_gluten: true,
  };

  const res = evaluateProduct(meyveliBar, ['diabetes']);
  assert.equal(res.overallVerdict, VERDICTS.UNSUITABLE);
  assert.equal(res.overallLabel, 'Uygun Değil');
  assert.equal(
    res.summary,
    "Şeker hastası için uygun değildir (100g'da 30g şeker — sınır: 15g)"
  );
  assert.equal(res.results.length, 1);
  assert.equal(res.results[0].value, 30);
});

test('Diyabet sınır değerleri: 4.99 Uygun, 5.0 Dikkatli, 14.99 Dikkatli, 15.0 Uygun Değil', () => {
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, sugar_g: 0 }, ['diabetes']).overallVerdict,
    VERDICTS.SUITABLE
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, sugar_g: 4.99 }, ['diabetes']).overallVerdict,
    VERDICTS.SUITABLE
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, sugar_g: 5.0 }, ['diabetes']).overallVerdict,
    VERDICTS.CAUTION
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, sugar_g: 14.99 }, ['diabetes']).overallVerdict,
    VERDICTS.CAUTION
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, sugar_g: 15.0 }, ['diabetes']).overallVerdict,
    VERDICTS.UNSUITABLE
  );
});

test('Hipertansiyon sınır değerleri: 0.29 Uygun, 0.3 Dikkatli, 1.49 Dikkatli, 1.5 Uygun Değil', () => {
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, salt_g: 0.29 }, ['hypertension']).overallVerdict,
    VERDICTS.SUITABLE
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, salt_g: 0.3 }, ['hypertension']).overallVerdict,
    VERDICTS.CAUTION
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, salt_g: 1.49 }, ['hypertension']).overallVerdict,
    VERDICTS.CAUTION
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, salt_g: 1.5 }, ['hypertension']).overallVerdict,
    VERDICTS.UNSUITABLE
  );
});

test('Yüksek Kolesterol sınır değerleri: 1.49 Uygun, 1.5 Dikkatli, 4.99 Dikkatli, 5.0 Uygun Değil', () => {
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, saturated_fat_g: 1.49 }, ['cholesterol']).overallVerdict,
    VERDICTS.SUITABLE
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, saturated_fat_g: 1.5 }, ['cholesterol']).overallVerdict,
    VERDICTS.CAUTION
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, saturated_fat_g: 4.99 }, ['cholesterol']).overallVerdict,
    VERDICTS.CAUTION
  );
  assert.equal(
    evaluateProduct({ ...baseSafeProduct, saturated_fat_g: 5.0 }, ['cholesterol']).overallVerdict,
    VERDICTS.UNSUITABLE
  );
});

test('Çölyak kuralları: contains_gluten true -> Uygun Değil, false -> Uygun', () => {
  const withGluten = evaluateProduct({ ...baseSafeProduct, contains_gluten: true }, ['celiac']);
  assert.equal(withGluten.overallVerdict, VERDICTS.UNSUITABLE);

  const glutenFree = evaluateProduct({ ...baseSafeProduct, contains_gluten: false }, ['celiac']);
  assert.equal(glutenFree.overallVerdict, VERDICTS.SUITABLE);
});

test('Varsayılan profil davranışı ve tekilleştirme', () => {
  assert.deepEqual(normalizeProfiles(undefined), ['diabetes']);
  assert.deepEqual(normalizeProfiles([]), ['diabetes']);
  assert.deepEqual(normalizeProfiles(['diabetes', 'celiac', 'diabetes']), ['diabetes', 'celiac']);

  const res = evaluateProduct({ ...baseSafeProduct, sugar_g: 20 });
  assert.deepEqual(res.selectedProfiles, ['diabetes']);
  assert.equal(res.overallVerdict, VERDICTS.UNSUITABLE);
});

test('Çoklu profil öncelik sırası: UNSUITABLE > CAUTION > SUITABLE', () => {
  // Şeker: CAUTION (10g), Tuz: UNSUITABLE (2.4g), Doymuş Yağ: SUITABLE (0.5g), Çölyak: SUITABLE
  const unsuitableWins = evaluateProduct(
    { sugar_g: 10, salt_g: 2.4, saturated_fat_g: 0.5, contains_gluten: false },
    ['diabetes', 'hypertension', 'cholesterol', 'celiac']
  );
  assert.equal(unsuitableWins.overallVerdict, VERDICTS.UNSUITABLE);
  assert.equal(unsuitableWins.results.length, 4);

  // Şeker: CAUTION (10g), Tuz: SUITABLE (0.1g), Doymuş Yağ: SUITABLE (0.5g)
  const cautionWins = evaluateProduct(
    { sugar_g: 10, salt_g: 0.1, saturated_fat_g: 0.5, contains_gluten: false },
    ['diabetes', 'hypertension', 'cholesterol']
  );
  assert.equal(cautionWins.overallVerdict, VERDICTS.CAUTION);

  // Tümü SUITABLE
  const allSuitable = evaluateProduct(baseSafeProduct, [
    'diabetes',
    'hypertension',
    'cholesterol',
    'celiac',
  ]);
  assert.equal(allSuitable.overallVerdict, VERDICTS.SUITABLE);
  assert.equal(allSuitable.summary, 'Seçili tüm sağlık profilleri için uygundur.');
});

test('Geçersiz girdiler yapılandırılmış ValidationError fırlatır', () => {
  assert.throws(
    () => validateProductNutrition(null),
    (err) => err instanceof ValidationError && err.code === 'VALIDATION_ERROR'
  );

  assert.throws(
    () => evaluateProduct({ ...baseSafeProduct, sugar_g: -1 }, ['diabetes']),
    (err) => err instanceof ValidationError && err.details.some((d) => d.includes('negatif'))
  );

  assert.throws(
    () => evaluateProduct({ ...baseSafeProduct, salt_g: Number.NaN }, ['hypertension']),
    (err) => err instanceof ValidationError
  );

  assert.throws(
    () => evaluateProduct({ ...baseSafeProduct, saturated_fat_g: Number.POSITIVE_INFINITY }, ['cholesterol']),
    (err) => err instanceof ValidationError
  );

  assert.throws(
    () => evaluateProduct({ sugar_g: 5, salt_g: 0.1 }, ['diabetes']),
    (err) => err instanceof ValidationError && err.details.length >= 2
  );

  assert.throws(
    () => evaluateProduct({ ...baseSafeProduct, contains_gluten: 'evet' }, ['celiac']),
    (err) => err instanceof ValidationError
  );

  assert.throws(
    () => evaluateProduct(baseSafeProduct, ['unknown_profile']),
    (err) => err instanceof ValidationError
  );

  assert.throws(
    () => normalizeProfiles('diabetes'),
    (err) => err instanceof ValidationError
  );
});
