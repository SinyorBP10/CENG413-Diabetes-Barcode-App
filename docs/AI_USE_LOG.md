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
