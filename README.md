# BarkoSağlık — Barkod Tabanlı Besin & Sağlık Uygunluk Uygulaması

CENG413 Yazılım Kalite Standartları dersi dönem projesi kapsamında geliştirilen, **VibeHub** bulut platformu standartlarına tam uyumlu, güvenlik odaklı web uygulaması.

## Mimari Diyagram

```text
+-----------------------------------------------------------------------+
|  Tarayıcı (public/index.html, styles.css, app.js — Sıfır CDN)        |
|  - BarcodeDetector Kamera  - Sağlık Profilleri  - CRUD & Geçmiş UI   |
+-----------------------------------+-----------------------------------+
                                    | HTTP / JSON (100 KB limit)
                                    v
+-----------------------------------------------------------------------+
|  Node.js 22 + Express (src/app.js, src/server.js :8080)               |
|  ├── GET /healthz & /readyz   (Tüm ara katmanlardan önce)             |
|  ├── Security Headers Middleware (CSP, nosniff, DENY, no-referrer)    |
|  ├── src/rules/nutritionEvaluator.js  (Saf birim test çekirdeği)      |
|  ├── src/routes/scan.js       (POST /api/scan, GET /api/history)      |
|  ├── src/routes/products.js   (Ürün CRUD + arama)                     |
|  └── src/routes/status.js     (GET /api/status — sır sızdırmaz)       |
+-----------------+-------------------------------------+---------------+
                  | Parametreli SQL ($1, $2...)         | İsteğe bağlı (3 sn timeout)
                  v                                     v
      +-----------------------+            +----------------------------+
      |  PostgreSQL 16.6      |            |  Open Food Facts API v2    |
      |  (DATABASE_URL)       |            |  (Yerelde yoksa yedek)     |
      |  - products (8 seed)  |            +----------------------------+
      |  - scan_history       |
      +-----------------------+
```

## Sağlık Değerlendirme Eşikleri (100g Başına)

| Sağlık Profili | Ölçüt | Uygun | Dikkatli Tüketilmeli | Uygun Değil |
|---|---|---|---|---|
| **Diyabet** (`diabetes`) | Şeker (`sugar_g`) | `< 5g` | `5g – 14.99g` | `>= 15g` |
| **Hipertansiyon** (`hypertension`) | Tuz (`salt_g`) | `< 0.3g` | `0.3g – 1.49g` | `>= 1.5g` |
| **Yüksek Kolesterol** (`cholesterol`) | Doymuş Yağ (`saturated_fat_g`) | `< 1.5g` | `1.5g – 4.99g` | `>= 5g` |
| **Çölyak** (`celiac`) | Gluten (`contains_gluten`) | `false` | — | `true` |

Genel karar önceliği: **`UNSUITABLE` > `CAUTION` > `SUITABLE`**.

## Ortam Değişkenleri

| Değişken | Zorunlu | Varsayılan | Açıklama |
|---|---|---|---|
| `PORT` | Hayır | `8080` | Uygulamanın `0.0.0.0` üzerinde dinlediği port |
| `DATABASE_URL` | Üretimde Evet | — | VibeHub tarafından bağlı PostgreSQL servisinden otomatik enjekte edilir |

## Yerel Çalıştırma

```bash
# 1. Bağımlılıkları kilit dosyasından kur
npm ci

# 2. Birim ve API testlerini çalıştır
npm test

# 3. Güvenlik açığı taraması
npm audit --audit-level=high

# 4. Uygulamayı başlat (PostgreSQL için DATABASE_URL tanımlayın)
# Windows PowerShell:
# $env:DATABASE_URL="postgres://kullanici:sifre@localhost:5432/barkosaglik"
npm start
```

## Docker ile Derleme ve Çalıştırma

```bash
# İmajı yerel olarak derle
docker build -t barkosaglik:local .

# Konteyneri çalıştır
docker run --rm -p 8080:8080 -e DATABASE_URL="postgres://..." barkosaglik:local
```

## Canlı Demo Akışı (Sunum Rehberi)

1. **Ana Senaryo (Diyabet + Meyveli Bar):**
   - `Barkod Tara & Sorgula` sekmesinde **Diyabet** seçili gelir.
   - **Meyveli Bar (30g Şeker)** hızlı demo butonuna tıklayın (veya `8690000000011` girin).
   - Kırmızı sonuç kartı anında görünür: **"Şeker hastası için uygun değildir (100g'da 30g şeker — sınır: 15g)"**.
2. **Çoklu Profil Önceliği:**
   - **Hipertansiyon** + **Çölyak** seçip `Tuzlu Kraker` (`8690000000035`) veya `Glutensiz Pirinç Patlağı` (`8690000000042`) sorgulayarak Kırmızı / Yeşil geçişini gösterin.
3. **Ürün Yönetimi (CRUD):**
   - `Ürün Yönetimi` sekmesinde arama yapın, yeni bir ürün ekleyin, düzenleyin ve tekrar sorgulayın.
4. **Kalıcılık Kanıtı (PostgreSQL):**
   - `Tarama Geçmişi` sekmesini açarak yapılan tüm taramaların PostgreSQL'den listelendiğini ve karar filtresinin çalıştığını gösterin.
5. **Gözlemlenebilirlik ve Sağlık Uç Noktaları:**
   - Üst çubuktaki **Sistem Durumu** rozetini ve `/healthz`, `/readyz`, `/api/status` yanıtlarını gösterin.
