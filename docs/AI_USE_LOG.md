# Yapay Zeka Kullanım Günlüğü (`AI_USE_LOG.md`)

Bu belge, **CENG413 Yazılım Kalite Standartları** dersi kapsamında ekip üyelerinin yapay zeka araçlarını nasıl kullandığını, çıktıları nasıl denetlediğini ve yakalanıp düzeltilen hataları şeffaf biçimde kayıt altına alır.

## Ekip Güncelleme Kuralları
- Yapay zeka destekli her anlamlı değişiklikten sonra tabloya yeni bir satır ekleyin.
- **Human Review/Changes** sütununa kodu okuyup değiştirdiğiniz/doğruladığınız noktaları açıkça yazın.
- **Mistake Caught & Fixed** sütununa AI çıktısında, ortamda veya test/tarama aşamasında yakalanan gerçek sorunları kaydedin (hata yakalanmadıysa yapılan doğrulamayı belirtin).
- Token, parola veya `DATABASE_URL` gibi gizli bilgileri bu dosyaya **asla** yazmayın.

## Kullanım Kayıt Tablosu

| Date | AI Tool | Task | Human Review/Changes | Mistake Caught & Fixed |
|---|---|---|---|---|
| 2026-12-22 | Antigravity + VibeHub MCP | VibeHub MCP bağlantı testi, `bootstrap` (v144) ve `aat-workflow` kurallarının çekilmesi, proje ve PostgreSQL 16.6 servis durumunun incelenmesi | Proje kapsamı (`CENG413 - 220218003 Yiğit Sünbül`) ve yerel geliştirme yolu teyit edildi; VibeHub arayüzünden erişim kilidi manuel olarak onaylandı. | Token başlangıçta kilitliydi (`423 AAT_APPROVAL_PENDING`); kural gereği önce proje onayı alınıp ardından kilit açma isteği gönderilerek bağlam sorunsuz çekildi. |
| 2026-12-22 | Antigravity | Yerel geliştirme ortamı kontrolü ve uygulama mimari planının hazırlanması | Plan ve dosya yapısı gözden geçirildi; eksik olan Node.js kuruldu ve Docker Desktop başlatıldı. | İlk kontrollerde sistemde Node.js bulunmadığı ve Docker Desktop'ın kapalı olduğu tespit edildi; kodlamaya geçmeden önce ortam hazırlandı. |
| 2026-12-22 | Antigravity | BarkoSağlık backend (`Express`, `pg`, saf `nutritionEvaluator`), sıfır-CDN Türkçe arayüz, çok aşamalı `Dockerfile`, birim/API testleri ve GitHub CI pipeline oluşturulması | Tüm modüllerin sade, yorumlu ve 3 ekip üyesi tarafından satır satır anlatılabilir olması kontrol edildi; `npm test`, `npm audit` ve `docker build` ile doğrulandı. | PowerShell yürütme politikası nedeniyle `npm.ps1` engellendi (`UnauthorizedAccess`); doğrulama komutlarında `npm.cmd` kullanılarak sorun aşıldı. |
| 2026-12-22 | Antigravity + VibeHub MCP | İlk VibeHub build (`vibehub-build-7c7892be-fb289b`) güvenlik tarama loglarının incelenmesi ve konteyner imajının sertleştirilmesi | `secret-scan`, `sast` ve `sca` temiz geçmesine rağmen `image-scan` çıktısındaki 91 bulgu insan onayıyla incelendi; `Dockerfile` temel imaj güncellemesi ve runtime temizliği onaylandı. | `node:22.12.0-alpine` temel imajında Alpine OS paketleri (`libssl3`, `libcrypto3`, `musl`, `zlib`, `ssl_client`) ve gömülü `npm`/`corepack`/`yarn` araçlarında (`tar`, `cross-spawn` vb.) 91 High/Critical CVE yakalandı; taban imaj `node:22.24.0-alpine` sürümüne yükseltilip `apk upgrade --no-cache` uygulandı ve çalışma zamanında kullanılmayan `npm`/`corepack`/`yarn` kaldırıldı. |
| 2026-12-22 | Antigravity | Dış kullanıcı geri bildirimi üzerine evrensel kamera/fotoğraf barkod tarama (`@zxing/library`) ve esnek Open Food Facts ayrıştırmasının eklenmesi | Dış tarayıcı testinde bildirilen iki uyarı doğrulandı; sıfır CDN ilkesi korunarak `/vendor/zxing.min.js` yerel servisi ve sodyum/eksik-alan yedekli Open Food Facts ayrıştırıcısı onaylandı. | Yerleşik `BarcodeDetector` iPhone Safari / Windows Chrome / Firefox'ta çalışmadığından canlı kamera açılamıyordu; ayrıca Open Food Facts'te tek bir besin alanı (örn. doymuş yağ) eksik olan gerçek ürünler reddediliyordu. Yerel `@zxing/library` yedeği, "Fotoğraftan Oku" özelliği ve esnek besin ayrıştırıcısı eklenerek giderildi. |
