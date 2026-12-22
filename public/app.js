'use strict';

/**
 * BarkoSağlık — Ön Yüz Uygulama Mantığı (Vanilla JS, Sıfır CDN)
 *
 * Güvenlik notu: Tüm kullanıcı/sunucu metinleri XSS riskini sıfırlamak için
 * yalnızca `textContent` ve güvenli DOM düğümü oluşturucuları ile eklenir.
 */

const PROFILE_LABELS = {
  diabetes: 'Diyabet',
  hypertension: 'Hipertansiyon',
  cholesterol: 'Yüksek Kolesterol',
  celiac: 'Çölyak',
};

const VERDICT_LABELS = {
  UNSUITABLE: 'Uygun Değil',
  CAUTION: 'Dikkatli Tüketilmeli',
  SUITABLE: 'Uygun',
};

const state = {
  activeTab: 'scan',
  products: [],
  historyFilter: '',
  cameraStream: null,
  cameraLoopId: null,
  zxingReader: null,
  scanningLocked: false,
};

// DOM yardımcı oluşturucu — ham HTML enjeksiyonu yerine güvenli düğüm üretir
function el(tag, options = {}, children = []) {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text !== undefined) node.textContent = String(options.text);
  if (options.attrs) {
    for (const [k, v] of Object.entries(options.attrs)) {
      node.setAttribute(k, String(v));
    }
  }
  if (options.onClick) {
    node.addEventListener('click', options.onClick);
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function formatNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

function formatDateTR(isoString) {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(isoString));
  } catch {
    return String(isoString || '');
  }
}

// ---------------------------------------------------------------------------
// Sekme Yönetimi
// ---------------------------------------------------------------------------
function switchTab(tabName) {
  state.activeTab = tabName;

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const isSelected = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isSelected);
    btn.setAttribute('aria-selected', String(isSelected));
  });

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    const match = panel.id === `panel-${tabName}`;
    panel.classList.toggle('active', match);
    panel.hidden = !match;
  });

  if (tabName !== 'scan') {
    stopCamera();
  }
  if (tabName === 'products') {
    loadProducts(document.getElementById('product-search').value);
  }
  if (tabName === 'history') {
    loadHistory(state.historyFilter);
  }
}

// ---------------------------------------------------------------------------
// Sistem Durumu Rozeti (/api/status)
// ---------------------------------------------------------------------------
async function refreshStatus() {
  const badge = document.getElementById('status-badge');
  const text = document.getElementById('status-text');
  const footerUptime = document.getElementById('footer-uptime');

  try {
    const res = await fetch('/api/status');
    const data = await res.json();

    badge.classList.remove('status-loading', 'status-ok', 'status-warn');
    if (res.ok && data.databaseConnected) {
      badge.classList.add('status-ok');
      text.textContent = `v${data.version} · PostgreSQL Bağlı`;
    } else {
      badge.classList.add('status-warn');
      text.textContent = data.databaseConfigured
        ? `v${data.version || '?'} · Veritabanı Bağlantı Bekliyor`
        : `v${data.version || '?'} · DB Yapılandırılmadı`;
    }

    if (typeof data.uptimeSeconds === 'number') {
      footerUptime.textContent = `Çalışma süresi: ${data.uptimeSeconds} sn`;
    }
  } catch {
    badge.classList.remove('status-loading', 'status-ok');
    badge.classList.add('status-warn');
    text.textContent = 'Sunucu durumu alınamadı';
  }
}

// ---------------------------------------------------------------------------
// Barkod Sorgulama & Sonuç Kartı
// ---------------------------------------------------------------------------
function getSelectedProfiles() {
  const checked = Array.from(document.querySelectorAll('input[name="profile"]:checked')).map(
    (input) => input.value
  );
  return checked.length > 0 ? checked : ['diabetes'];
}

function renderScanError(message, notFoundBarcode = null) {
  const area = document.getElementById('scan-result-area');
  clearNode(area);

  const children = [
    el('strong', { text: notFoundBarcode ? 'Ürün Bulunamadı' : 'Sorgu Hatası' }),
    el('p', { text: message }),
  ];

  if (notFoundBarcode) {
    children.push(
      el('button', {
        className: 'btn btn-primary',
        text: `${notFoundBarcode} Barkodunu Manuel Ekle`,
        attrs: { type: 'button' },
        onClick: () => {
          resetProductForm();
          document.getElementById('prod-barcode').value = notFoundBarcode;
          switchTab('products');
          document.getElementById('prod-name').focus();
        },
      })
    );
  }

  area.appendChild(el('div', { className: 'not-found-card' }, children));
}

function renderScanResult(data) {
  const area = document.getElementById('scan-result-area');
  clearNode(area);

  const { product, evaluation, lookupSource } = data;
  const verdict = evaluation.overallVerdict;

  const sourceLabel =
    lookupSource === 'openfoodfacts'
      ? 'Kaynak: Open Food Facts (veritabanına kaydedildi)'
      : 'Kaynak: PostgreSQL Veritabanı';

  const headerRow = el('div', { className: 'verdict-header' }, [
    el('span', {
      className: `verdict-pill pill-${verdict}`,
      text: evaluation.overallLabel,
    }),
    el('span', { className: 'muted-text', text: sourceLabel }),
  ]);

  const headline = el('h3', {
    className: 'verdict-headline',
    text: evaluation.summary,
  });

  const brandPart = product.brand ? ` · ${product.brand}` : '';
  const meta = el('p', {
    className: 'verdict-product-meta',
    text: `${product.name}${brandPart} — Barkod: ${product.barcode}`,
  });

  const nutritionGrid = el('div', { className: 'nutrition-grid' }, [
    el('div', { className: 'nutrition-tile' }, [
      el('span', { text: 'Şeker (100g)' }),
      el('strong', { text: `${formatNumber(product.sugar_g)} g` }),
    ]),
    el('div', { className: 'nutrition-tile' }, [
      el('span', { text: 'Tuz (100g)' }),
      el('strong', { text: `${formatNumber(product.salt_g)} g` }),
    ]),
    el('div', { className: 'nutrition-tile' }, [
      el('span', { text: 'Doymuş Yağ (100g)' }),
      el('strong', { text: `${formatNumber(product.saturated_fat_g)} g` }),
    ]),
    el('div', { className: 'nutrition-tile' }, [
      el('span', { text: 'Gluten' }),
      el('strong', { text: product.contains_gluten ? 'İçerir' : 'İçermez' }),
    ]),
  ]);

  const listItems = evaluation.results.map((item) =>
    el('li', { className: 'profile-result-item' }, [
      el('div', {}, [
        el('strong', { text: `${item.profileLabel}: ` }),
        el('span', { text: item.message }),
      ]),
      el('span', {
        className: `verdict-pill pill-${item.verdict}`,
        text: item.verdictLabel,
      }),
    ])
  );

  const card = el('article', { className: `verdict-card verdict-${verdict}` }, [
    headerRow,
    headline,
    meta,
    nutritionGrid,
    el('ul', { className: 'profile-results' }, listItems),
  ]);

  area.appendChild(card);
}

async function performScan(barcode) {
  const cleaned = String(barcode || '').trim();
  const input = document.getElementById('barcode-input');
  input.value = cleaned;

  if (!cleaned) {
    renderScanError('Lütfen bir barkod numarası girin veya hızlı demo butonlarından birini seçin.');
    return;
  }

  const submitBtn = document.getElementById('scan-submit-btn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Sorgulanıyor…';

  try {
    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        barcode: cleaned,
        selectedProfiles: getSelectedProfiles(),
      }),
    });

    const payload = await res.json();
    if (!res.ok) {
      if (res.status === 404 && payload.code === 'PRODUCT_NOT_FOUND') {
        renderScanError(payload.error, payload.barcode || cleaned);
      } else {
        renderScanError(payload.error || 'Sorgulama sırasında bir hata oluştu.');
      }
      return;
    }

    renderScanResult(payload);
  } catch {
    renderScanError('Sunucuya bağlanılamadı. Lütfen bağlantınızı kontrol edip tekrar deneyin.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Sorgula';
  }
}

// ---------------------------------------------------------------------------
// Canlı Kamera & Fotoğraf Barkod Tarayıcı (BarcodeDetector + Yerel ZXing Yedeği)
// ---------------------------------------------------------------------------
function setCameraStatus(message) {
  document.getElementById('camera-status').textContent = message;
}

function createZxingReader() {
  if (!window.ZXing || !window.ZXing.BrowserMultiFormatReader) {
    return null;
  }
  const hints = new Map();
  if (window.ZXing.DecodeHintType && window.ZXing.BarcodeFormat) {
    const BF = window.ZXing.BarcodeFormat;
    hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [
      BF.EAN_13,
      BF.EAN_8,
      BF.UPC_A,
      BF.UPC_E,
      BF.CODE_128,
      BF.CODE_39,
      BF.ITF,
    ]);
  }
  return new window.ZXing.BrowserMultiFormatReader(hints, 250);
}

function stopCamera() {
  if (state.cameraLoopId) {
    cancelAnimationFrame(state.cameraLoopId);
    state.cameraLoopId = null;
  }
  if (state.zxingReader) {
    try {
      state.zxingReader.reset();
    } catch {
      // Kapatma sırasında hata oluşsa bile akışı temizle
    }
    state.zxingReader = null;
  }
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((track) => track.stop());
    state.cameraStream = null;
  }
  const video = document.getElementById('camera-video');
  if (video.srcObject && typeof video.srcObject.getTracks === 'function') {
    video.srcObject.getTracks().forEach((track) => track.stop());
  }
  video.srcObject = null;
  document.getElementById('camera-viewport').classList.add('hidden');
  document.getElementById('start-camera-btn').disabled = false;
  document.getElementById('stop-camera-btn').disabled = true;
  state.scanningLocked = false;
}

async function onBarcodeDetected(rawCode) {
  const detected = String(rawCode || '').trim();
  if (!detected || state.scanningLocked) return;
  state.scanningLocked = true;
  setCameraStatus(`Barkod algılandı: ${detected}`);
  stopCamera();
  await performScan(detected);
}

async function startCamera() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    setCameraStatus(
      'Canlı kamera erişimi kullanılamıyor (HTTPS veya kamera izni gereklidir). "Fotoğraftan Oku" butonunu veya manuel girişi kullanabilirsiniz.'
    );
    return;
  }

  const video = document.getElementById('camera-video');
  const hasNativeDetector = 'BarcodeDetector' in window;
  const hasZxing = Boolean(window.ZXing && window.ZXing.BrowserMultiFormatReader);

  if (!hasNativeDetector && !hasZxing) {
    setCameraStatus(
      'Bu tarayıcı barkod tarayıcıyı başlatamadı. Barkodu manuel girebilir veya hızlı demo butonlarını kullanabilirsiniz.'
    );
    return;
  }

  try {
    setCameraStatus('Kamera başlatılıyor…');

    if (hasNativeDetector) {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });

      state.cameraStream = stream;
      video.srcObject = stream;
      await video.play();

      document.getElementById('camera-viewport').classList.remove('hidden');
      document.getElementById('start-camera-btn').disabled = true;
      document.getElementById('stop-camera-btn').disabled = false;
      setCameraStatus('Kamera aktif (yerleşik tarayıcı). Barkodu kesikli çerçeveye hizalayın.');

      const detector = new window.BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
      });

      const detectFrame = async () => {
        if (!state.cameraStream) return;
        try {
          if (!state.scanningLocked && video.readyState >= 2) {
            const barcodes = await detector.detect(video);
            if (barcodes.length > 0 && barcodes[0].rawValue) {
              await onBarcodeDetected(barcodes[0].rawValue);
              return;
            }
          }
        } catch {
          // Tek kare okuma hatasında tarama döngüsünü sürdür
        }
        state.cameraLoopId = requestAnimationFrame(detectFrame);
      };

      state.cameraLoopId = requestAnimationFrame(detectFrame);
      return;
    }

    // Evrensel yedek: iPhone Safari, Windows Chrome/Edge, Firefox için yerel ZXing tarayıcı
    const reader = createZxingReader();
    state.zxingReader = reader;

    document.getElementById('camera-viewport').classList.remove('hidden');
    document.getElementById('start-camera-btn').disabled = true;
    document.getElementById('stop-camera-btn').disabled = false;
    setCameraStatus('Kamera aktif (evrensel tarayıcı). Barkodu kesikli çerçeveye yatay ve net hizalayın.');

    await reader.decodeFromConstraints(
      {
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      },
      video,
      (result, _err) => {
        if (result && typeof result.getText === 'function') {
          onBarcodeDetected(result.getText());
        }
      }
    );
  } catch {
    stopCamera();
    setCameraStatus(
      'Kamera izni verilmedi veya cihazda kamera bulunamadı. "Fotoğraftan Oku" veya manuel barkod girişini kullanabilirsiniz.'
    );
  }
}

async function handlePhotoScan(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  if (!file) return;

  stopCamera();
  setCameraStatus('Fotoğraftaki barkod okunuyor…');

  const objectUrl = URL.createObjectURL(file);
  try {
    let detected = '';

    if ('BarcodeDetector' in window && typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        const detector = new window.BarcodeDetector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
        });
        const barcodes = await detector.detect(bitmap);
        if (typeof bitmap.close === 'function') bitmap.close();
        if (barcodes.length > 0 && barcodes[0].rawValue) {
          detected = barcodes[0].rawValue;
        }
      } catch {
        // Yerleşik okuyucu başarısız olursa ZXing ile tekrar dene
      }
    }

    if (!detected) {
      const reader = createZxingReader();
      if (reader) {
        const result = await reader.decodeFromImageUrl(objectUrl);
        if (result && typeof result.getText === 'function') {
          detected = result.getText();
        }
      }
    }

    if (detected) {
      setCameraStatus(`Fotoğraftan barkod okundu: ${detected}`);
      await performScan(detected);
    } else {
      setCameraStatus(
        'Fotoğrafta net bir barkod tespit edilemedi. Daha yakından ve aydınlık bir fotoğraf deneyebilir veya barkodu elle girebilirsiniz.'
      );
    }
  } catch {
    setCameraStatus(
      'Fotoğrafta barkod okunamadı. Barkodun yatay ve net göründüğünden emin olun veya elle girin.'
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
    input.value = '';
  }
}

// ---------------------------------------------------------------------------
// Ürün Yönetimi (CRUD)
// ---------------------------------------------------------------------------
function setProductFeedback(message, type = '') {
  const box = document.getElementById('product-form-feedback');
  box.textContent = message;
  box.className = `form-feedback ${type}`.trim();
}

function resetProductForm() {
  document.getElementById('prod-id').value = '';
  document.getElementById('prod-barcode').value = '';
  document.getElementById('prod-name').value = '';
  document.getElementById('prod-brand').value = '';
  document.getElementById('prod-sugar').value = '';
  document.getElementById('prod-salt').value = '';
  document.getElementById('prod-fat').value = '';
  document.getElementById('prod-gluten').checked = false;
  document.getElementById('product-form-title').textContent = 'Yeni Ürün Ekle';
  document.getElementById('product-save-btn').textContent = 'Kaydet';
  document.getElementById('product-cancel-btn').classList.add('hidden');
  setProductFeedback('');
}

function fillProductForm(product) {
  document.getElementById('prod-id').value = String(product.id);
  document.getElementById('prod-barcode').value = product.barcode;
  document.getElementById('prod-name').value = product.name;
  document.getElementById('prod-brand').value = product.brand || '';
  document.getElementById('prod-sugar').value = String(product.sugar_g);
  document.getElementById('prod-salt').value = String(product.salt_g);
  document.getElementById('prod-fat').value = String(product.saturated_fat_g);
  document.getElementById('prod-gluten').checked = Boolean(product.contains_gluten);
  document.getElementById('product-form-title').textContent = 'Ürünü Düzenle';
  document.getElementById('product-save-btn').textContent = 'Güncelle';
  document.getElementById('product-cancel-btn').classList.remove('hidden');
  setProductFeedback('');
}

function renderProductsTable(products) {
  const tbody = document.getElementById('products-tbody');
  clearNode(tbody);

  if (!products || products.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          className: 'empty-cell',
          text: 'Eşleşen ürün bulunamadı.',
          attrs: { colspan: 7 },
        }),
      ])
    );
    return;
  }

  for (const product of products) {
    const nameCell = el('td', {}, [
      el('strong', { text: product.name }),
      product.brand ? el('div', { className: 'muted-text', text: product.brand }) : null,
    ]);

    const actions = el('div', { className: 'action-group' }, [
      el('button', {
        className: 'btn btn-ghost btn-sm',
        text: 'Sorgula',
        attrs: { type: 'button' },
        onClick: () => {
          switchTab('scan');
          performScan(product.barcode);
        },
      }),
      el('button', {
        className: 'btn btn-ghost btn-sm',
        text: 'Düzenle',
        attrs: { type: 'button' },
        onClick: () => fillProductForm(product),
      }),
      el('button', {
        className: 'btn btn-danger btn-sm',
        text: 'Sil',
        attrs: { type: 'button' },
        onClick: () => deleteProduct(product),
      }),
    ]);

    tbody.appendChild(
      el('tr', {}, [
        nameCell,
        el('td', { text: product.barcode }),
        el('td', { text: `${formatNumber(product.sugar_g)}g` }),
        el('td', { text: `${formatNumber(product.salt_g)}g` }),
        el('td', { text: `${formatNumber(product.saturated_fat_g)}g` }),
        el('td', { text: product.contains_gluten ? 'Evet' : 'Hayır' }),
        el('td', {}, [actions]),
      ])
    );
  }
}

async function loadProducts(searchTerm = '') {
  try {
    const qs = searchTerm.trim() ? `?q=${encodeURIComponent(searchTerm.trim())}` : '';
    const res = await fetch(`/api/products${qs}`);
    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload.error || 'Ürünler yüklenemedi.');
    }
    state.products = payload.products || [];
    renderProductsTable(state.products);
  } catch (err) {
    const tbody = document.getElementById('products-tbody');
    clearNode(tbody);
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          className: 'empty-cell',
          text: err.message || 'Ürün listesi alınamadı.',
          attrs: { colspan: 7 },
        }),
      ])
    );
  }
}

async function handleProductSubmit(event) {
  event.preventDefault();
  setProductFeedback('');

  const id = document.getElementById('prod-id').value.trim();
  const payload = {
    barcode: document.getElementById('prod-barcode').value.trim(),
    name: document.getElementById('prod-name').value.trim(),
    brand: document.getElementById('prod-brand').value.trim(),
    sugar_g: Number(document.getElementById('prod-sugar').value),
    salt_g: Number(document.getElementById('prod-salt').value),
    saturated_fat_g: Number(document.getElementById('prod-fat').value),
    contains_gluten: document.getElementById('prod-gluten').checked,
  };

  const url = id ? `/api/products/${encodeURIComponent(id)}` : '/api/products';
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (!res.ok) {
      const detailText = Array.isArray(data.details) && data.details.length > 0
        ? ` (${data.details.join(' ')})`
        : '';
      setProductFeedback(`${data.error || 'Kayıt başarısız.'}${detailText}`, 'error');
      return;
    }

    resetProductForm();
    setProductFeedback(id ? 'Ürün başarıyla güncellendi.' : 'Yeni ürün başarıyla eklendi.', 'success');
    await loadProducts(document.getElementById('product-search').value);
  } catch {
    setProductFeedback('Sunucuya bağlanılamadı.', 'error');
  }
}

async function deleteProduct(product) {
  const confirmed = window.confirm(`"${product.name}" (${product.barcode}) ürününü silmek istiyor musunuz?`);
  if (!confirmed) return;

  try {
    const res = await fetch(`/api/products/${encodeURIComponent(product.id)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok) {
      setProductFeedback(data.error || 'Ürün silinemedi.', 'error');
      return;
    }
    if (document.getElementById('prod-id').value === String(product.id)) {
      resetProductForm();
    }
    setProductFeedback(`"${product.name}" silindi.`, 'success');
    await loadProducts(document.getElementById('product-search').value);
  } catch {
    setProductFeedback('Silme işlemi sırasında bağlantı hatası oluştu.', 'error');
  }
}

// ---------------------------------------------------------------------------
// Tarama Geçmişi
// ---------------------------------------------------------------------------
function renderHistoryTable(entries) {
  const tbody = document.getElementById('history-tbody');
  clearNode(tbody);

  if (!entries || entries.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          className: 'empty-cell',
          text: 'Henüz kayıtlı tarama geçmişi bulunmuyor.',
          attrs: { colspan: 5 },
        }),
      ])
    );
    return;
  }

  for (const row of entries) {
    const profileNames = (Array.isArray(row.selected_profiles) ? row.selected_profiles : [])
      .map((p) => PROFILE_LABELS[p] || p)
      .join(', ');

    const verdict = row.overall_verdict;

    tbody.appendChild(
      el('tr', {}, [
        el('td', { text: formatDateTR(row.created_at) }),
        el('td', {}, [
          el('strong', { text: row.product_name }),
          el('div', { className: 'muted-text', text: row.barcode }),
        ]),
        el('td', { text: profileNames || 'Diyabet' }),
        el('td', {}, [
          el('span', {
            className: `verdict-pill pill-${verdict}`,
            text: VERDICT_LABELS[verdict] || verdict,
          }),
        ]),
        el('td', { text: row.summary }),
      ])
    );
  }
}

async function loadHistory(verdict = '') {
  state.historyFilter = verdict;

  document.querySelectorAll('.btn-filter').forEach((btn) => {
    btn.classList.toggle('active', (btn.dataset.verdict || '') === verdict);
  });

  try {
    const qs = verdict ? `?verdict=${encodeURIComponent(verdict)}` : '';
    const res = await fetch(`/api/history${qs}`);
    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload.error || 'Tarama geçmişi alınamadı.');
    }
    renderHistoryTable(payload.history || []);
  } catch (err) {
    const tbody = document.getElementById('history-tbody');
    clearNode(tbody);
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          className: 'empty-cell',
          text: err.message || 'Geçmiş yüklenirken hata oluştu.',
          attrs: { colspan: 5 },
        }),
      ])
    );
  }
}

// ---------------------------------------------------------------------------
// Başlatma
// ---------------------------------------------------------------------------
function init() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('scan-form').addEventListener('submit', (e) => {
    e.preventDefault();
    performScan(document.getElementById('barcode-input').value);
  });

  document.querySelectorAll('[data-demo-barcode]').forEach((btn) => {
    btn.addEventListener('click', () => performScan(btn.dataset.demoBarcode));
  });

  document.getElementById('start-camera-btn').addEventListener('click', startCamera);
  document.getElementById('stop-camera-btn').addEventListener('click', () => {
    stopCamera();
    setCameraStatus('Kamera durduruldu.');
  });
  document.getElementById('barcode-photo-input').addEventListener('change', handlePhotoScan);

  document.getElementById('product-form').addEventListener('submit', handleProductSubmit);
  document.getElementById('product-cancel-btn').addEventListener('click', resetProductForm);

  let searchTimer = null;
  document.getElementById('product-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadProducts(e.target.value), 200);
  });

  document.querySelectorAll('.btn-filter').forEach((btn) => {
    btn.addEventListener('click', () => loadHistory(btn.dataset.verdict || ''));
  });
  document.getElementById('history-refresh-btn').addEventListener('click', () => {
    loadHistory(state.historyFilter);
  });

  refreshStatus();
  setInterval(refreshStatus, 30_000);
}

document.addEventListener('DOMContentLoaded', init);
