/**
 * BarkoSağlık — Çekirdek Besin Değerlendirme Motoru (Saf Fonksiyonlar)
 *
 * Bu modül dış sistemlere (DB, HTTP, disk) hiçbir bağımlılığı olmayan,
 * yan etkisiz (side-effect-free) iş kurallarını barındırır.
 * Tüm eşikler 100g ürün değerleri üzerinden değerlendirilir.
 */

export const VERDICTS = Object.freeze({
  UNSUITABLE: 'UNSUITABLE',
  CAUTION: 'CAUTION',
  SUITABLE: 'SUITABLE',
});

export const VERDICT_LABELS_TR = Object.freeze({
  [VERDICTS.UNSUITABLE]: 'Uygun Değil',
  [VERDICTS.CAUTION]: 'Dikkatli Tüketilmeli',
  [VERDICTS.SUITABLE]: 'Uygun',
});

const VERDICT_RANK = Object.freeze({
  [VERDICTS.SUITABLE]: 1,
  [VERDICTS.CAUTION]: 2,
  [VERDICTS.UNSUITABLE]: 3,
});

export const PROFILE_KEYS = Object.freeze([
  'diabetes',
  'hypertension',
  'cholesterol',
  'celiac',
]);

export const PROFILE_LABELS_TR = Object.freeze({
  diabetes: 'Diyabet',
  hypertension: 'Hipertansiyon',
  cholesterol: 'Yüksek Kolesterol',
  celiac: 'Çölyak',
});

export const THRESHOLDS = Object.freeze({
  diabetes: Object.freeze({ caution: 5, unsuitable: 15 }),
  hypertension: Object.freeze({ caution: 0.3, unsuitable: 1.5 }),
  cholesterol: Object.freeze({ caution: 1.5, unsuitable: 5 }),
});

/**
 * Geçersiz besin değeri veya profil seçimi için yapılandırılmış doğrulama hatası.
 */
export class ValidationError extends Error {
  /**
   * @param {string} message - Ana hata mesajı
   * @param {string[]} details - Alan bazlı ayrıntılar
   */
  constructor(message, details = []) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
    this.details = details;
  }
}

/**
 * Sayısal değerleri gereksiz sıfırlar olmadan biçimlendirir (örn: 30.0 -> "30", 2.5 -> "2.5").
 * @param {number} value
 * @returns {string}
 */
function formatNumber(value) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

/**
 * 100g başına besin değerlerini doğrular; eksik, NaN, negatif veya yanlış tipli alanlarda hata fırlatır.
 * @param {object} product
 * @returns {{ sugar_g: number, salt_g: number, saturated_fat_g: number, contains_gluten: boolean }}
 */
export function validateProductNutrition(product) {
  if (!product || typeof product !== 'object' || Array.isArray(product)) {
    throw new ValidationError('Ürün besin değerleri nesne formatında olmalıdır.', [
      'product alanı geçerli bir nesne olmalıdır.',
    ]);
  }

  const details = [];
  const numericFields = [
    { key: 'sugar_g', label: 'Şeker (sugar_g)' },
    { key: 'salt_g', label: 'Tuz (salt_g)' },
    { key: 'saturated_fat_g', label: 'Doymuş yağ (saturated_fat_g)' },
  ];

  for (const field of numericFields) {
    const val = product[field.key];
    if (val === undefined || val === null) {
      details.push(`${field.label} alanı zorunludur.`);
    } else if (typeof val !== 'number' || Number.isNaN(val) || !Number.isFinite(val)) {
      details.push(`${field.label} geçerli bir sayı olmalıdır.`);
    } else if (val < 0) {
      details.push(`${field.label} negatif olamaz.`);
    } else if (val > 100) {
      details.push(`${field.label} 100g değerini aşamaz.`);
    }
  }

  if (typeof product.contains_gluten !== 'boolean') {
    details.push('Gluten bilgisi (contains_gluten) boolean (true/false) olmalıdır.');
  }

  if (details.length > 0) {
    throw new ValidationError('Besin değerleri doğrulaması başarısız oldu.', details);
  }

  return {
    sugar_g: product.sugar_g,
    salt_g: product.salt_g,
    saturated_fat_g: product.saturated_fat_g,
    contains_gluten: product.contains_gluten,
  };
}

/**
 * Seçilen sağlık profillerini doğrular ve tekilleştirir.
 * Profil verilmezse veya boş dizi gönderilirse varsayılan olarak ['diabetes'] kullanılır.
 * @param {string[] | undefined | null} selectedProfiles
 * @returns {string[]}
 */
export function normalizeProfiles(selectedProfiles) {
  if (selectedProfiles === undefined || selectedProfiles === null) {
    return ['diabetes'];
  }

  if (!Array.isArray(selectedProfiles)) {
    throw new ValidationError('Sağlık profilleri bir dizi olmalıdır.', [
      'selectedProfiles dizi formatında olmalıdır.',
    ]);
  }

  if (selectedProfiles.length === 0) {
    return ['diabetes'];
  }

  const unique = [];
  const invalid = [];

  for (const profile of selectedProfiles) {
    if (typeof profile !== 'string' || !PROFILE_KEYS.includes(profile)) {
      invalid.push(String(profile));
    } else if (!unique.includes(profile)) {
      unique.push(profile);
    }
  }

  if (invalid.length > 0) {
    throw new ValidationError('Geçersiz sağlık profili seçildi.', [
      `Tanınmayan profil(ler): ${invalid.join(', ')}. Geçerli değerler: ${PROFILE_KEYS.join(', ')}`,
    ]);
  }

  return unique;
}

/**
 * Tek bir sağlık profili için karar ve Türkçe açıklama üretir.
 */
function evaluateSingleProfile(profile, nutrition) {
  if (profile === 'diabetes') {
    const val = nutrition.sugar_g;
    const { caution, unsuitable } = THRESHOLDS.diabetes;
    let verdict = VERDICTS.SUITABLE;
    let message = `Şeker hastası için uygundur (100g'da ${formatNumber(val)}g şeker — sınır: ${caution}g altı)`;

    if (val >= unsuitable) {
      verdict = VERDICTS.UNSUITABLE;
      message = `Şeker hastası için uygun değildir (100g'da ${formatNumber(val)}g şeker — sınır: ${unsuitable}g)`;
    } else if (val >= caution) {
      verdict = VERDICTS.CAUTION;
      message = `Şeker hastası dikkatli tüketmelidir (100g'da ${formatNumber(val)}g şeker — dikkat aralığı: ${caution}g–${unsuitable}g)`;
    }

    return {
      profile,
      profileLabel: PROFILE_LABELS_TR[profile],
      verdict,
      verdictLabel: VERDICT_LABELS_TR[verdict],
      metric: 'sugar_g',
      metricLabel: 'Şeker (100g)',
      value: val,
      unit: 'g',
      thresholds: THRESHOLDS.diabetes,
      message,
    };
  }

  if (profile === 'hypertension') {
    const val = nutrition.salt_g;
    const { caution, unsuitable } = THRESHOLDS.hypertension;
    let verdict = VERDICTS.SUITABLE;
    let message = `Hipertansiyon hastası için uygundur (100g'da ${formatNumber(val)}g tuz — sınır: ${caution}g altı)`;

    if (val >= unsuitable) {
      verdict = VERDICTS.UNSUITABLE;
      message = `Hipertansiyon hastası için uygun değildir (100g'da ${formatNumber(val)}g tuz — sınır: ${unsuitable}g)`;
    } else if (val >= caution) {
      verdict = VERDICTS.CAUTION;
      message = `Hipertansiyon hastası dikkatli tüketmelidir (100g'da ${formatNumber(val)}g tuz — dikkat aralığı: ${caution}g–${unsuitable}g)`;
    }

    return {
      profile,
      profileLabel: PROFILE_LABELS_TR[profile],
      verdict,
      verdictLabel: VERDICT_LABELS_TR[verdict],
      metric: 'salt_g',
      metricLabel: 'Tuz (100g)',
      value: val,
      unit: 'g',
      thresholds: THRESHOLDS.hypertension,
      message,
    };
  }

  if (profile === 'cholesterol') {
    const val = nutrition.saturated_fat_g;
    const { caution, unsuitable } = THRESHOLDS.cholesterol;
    let verdict = VERDICTS.SUITABLE;
    let message = `Yüksek kolesterol hastası için uygundur (100g'da ${formatNumber(val)}g doymuş yağ — sınır: ${caution}g altı)`;

    if (val >= unsuitable) {
      verdict = VERDICTS.UNSUITABLE;
      message = `Yüksek kolesterol hastası için uygun değildir (100g'da ${formatNumber(val)}g doymuş yağ — sınır: ${unsuitable}g)`;
    } else if (val >= caution) {
      verdict = VERDICTS.CAUTION;
      message = `Yüksek kolesterol hastası dikkatli tüketmelidir (100g'da ${formatNumber(val)}g doymuş yağ — dikkat aralığı: ${caution}g–${unsuitable}g)`;
    }

    return {
      profile,
      profileLabel: PROFILE_LABELS_TR[profile],
      verdict,
      verdictLabel: VERDICT_LABELS_TR[verdict],
      metric: 'saturated_fat_g',
      metricLabel: 'Doymuş Yağ (100g)',
      value: val,
      unit: 'g',
      thresholds: THRESHOLDS.cholesterol,
      message,
    };
  }

  // celiac
  const hasGluten = nutrition.contains_gluten;
  const verdict = hasGluten ? VERDICTS.UNSUITABLE : VERDICTS.SUITABLE;
  const message = hasGluten
    ? 'Çölyak hastası için uygun değildir (ürün gluten içerir)'
    : 'Çölyak hastası için uygundur (gluten içermez)';

  return {
    profile,
    profileLabel: PROFILE_LABELS_TR[profile],
    verdict,
    verdictLabel: VERDICT_LABELS_TR[verdict],
    metric: 'contains_gluten',
    metricLabel: 'Gluten Durumu',
    value: hasGluten,
    unit: 'boolean',
    thresholds: { unsuitable: true },
    message,
  };
}

/**
 * Bir ürünü seçilen tüm sağlık profillerine göre değerlendirir.
 * Genel karar önceliği: UNSUITABLE > CAUTION > SUITABLE.
 *
 * @param {object} product - 100g başına besin değerlerini içeren ürün nesnesi
 * @param {string[]} [selectedProfiles] - Değerlendirilecek sağlık profilleri (varsayılan: ['diabetes'])
 */
export function evaluateProduct(product, selectedProfiles) {
  const nutrition = validateProductNutrition(product);
  const profiles = normalizeProfiles(selectedProfiles);

  const results = profiles.map((profile) => evaluateSingleProfile(profile, nutrition));

  let overallVerdict = VERDICTS.SUITABLE;
  for (const item of results) {
    if (VERDICT_RANK[item.verdict] > VERDICT_RANK[overallVerdict]) {
      overallVerdict = item.verdict;
    }
  }

  let summary;
  if (overallVerdict === VERDICTS.UNSUITABLE) {
    summary = results
      .filter((r) => r.verdict === VERDICTS.UNSUITABLE)
      .map((r) => r.message)
      .join(' | ');
  } else if (overallVerdict === VERDICTS.CAUTION) {
    summary = results
      .filter((r) => r.verdict === VERDICTS.CAUTION)
      .map((r) => r.message)
      .join(' | ');
  } else {
    summary =
      results.length === 1
        ? results[0].message
        : 'Seçili tüm sağlık profilleri için uygundur.';
  }

  return {
    overallVerdict,
    overallLabel: VERDICT_LABELS_TR[overallVerdict],
    summary,
    selectedProfiles: profiles,
    results,
  };
}
