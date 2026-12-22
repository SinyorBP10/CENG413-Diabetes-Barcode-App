# BarkoSağlık — Ürün Özeti (VibeHub Market)

## Kısa Tanım (TR)
**BarkoSağlık**, ürün barkodlarını kamera veya manuel girişle okutup 100g besin değerlerini **Diyabet**, **Hipertansiyon**, **Yüksek Kolesterol** ve **Çölyak** sağlık profillerine göre anında değerlendiren, Türkçe odaklı web uygulamasıdır.

## Short Summary (EN)
**BarkoSağlık** is a Turkish-first responsive web application that scans or looks up grocery product barcodes and instantly evaluates per-100g nutritional values against **Diabetes**, **Hypertension**, **High Cholesterol**, and **Celiac** health profiles.

## Temel Özellikler
- **Canlı Kamera & Hızlı Barkod Sorgulama:** Tarayıcı `BarcodeDetector` API desteği, manuel barkod girişi ve tek tıkla demo ürünleri.
- **Çoklu Sağlık Profili Değerlendirmesi:** Diyabet (şeker), Hipertansiyon (tuz), Yüksek Kolesterol (doymuş yağ) ve Çölyak (gluten) kuralları; `Uygun Değil > Dikkatli Tüketilmeli > Uygun` öncelik sırasıyla renk kodlu sonuç kartı.
- **Open Food Facts Yedeği:** Yerel PostgreSQL veritabanında bulunmayan barkodlar için 3 sn zaman aşımlı harici sorgu ve otomatik kaydetme.
- **Ürün Yönetimi (CRUD):** Ürün listeleme, büyük/küçük harf duyarsız arama, ekleme, düzenleme ve silme.
- **Kalıcı Tarama Geçmişi:** Her değerlendirme PostgreSQL üzerinde saklanır ve karar durumuna göre filtrelenebilir.
- **Güvenlik ve Platform Uyumluluğu:** Parametreli SQL, XSS korumalı DOM, sıkı güvenlik başlıkları, `/healthz` & `/readyz` sağlık uç noktaları ve sıfır harici CDN bağımlılığı.
