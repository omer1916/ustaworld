# Ustaworld · Topluluk ve Etkinlik Portalı

“Proje ön sunum” dosyasındaki 22 slaytta anlatılan sosyal içerik ve topluluk platformunun çalışan web uygulaması.
Ön yüz saf HTML, CSS ve JavaScript; arka uç ASP.NET (C#) ve MSSQL.

- **Site (hesap açılabilir, test yayını):** http://ustaworld.com.tr
- **Yalnızca demo (sunucusuz):** https://omer1916.github.io/ustaworld/

## Yerelde nasıl açılır?

- **En kolayı:** `index.html` dosyasına çift tıklayın.
- **Yerel sunucuyla:**
  ```bash
  python -m http.server 5173 --bind 127.0.0.1
  ```
  Ardından `http://localhost:5173` adresine gidin.
- **Telefondan denemek için** proje klasörünü ağa açmayın: içinde `.git` ve varsa şifreli `server/web.config` bulunur. Yalnızca `index.html` ile `assets` klasörünü boş bir klasöre kopyalayıp sunucuyu orada `--bind 0.0.0.0` ile başlatın, ardından `http://<bilgisayarın-IP-adresi>:5173` adresini açın.

İlk açılışta tanıtım sayfası gelir. Platforma iki yoldan girilir:

- **Hesapsız demo:** “Hesapsız dene” ile rol kartlarına inip “Bu rolle dene”yi seçin. Rol, sonradan sağ üstteki profil fotoğrafı menüsünden değiştirilebilir (mobilde de aynı yerde).
- **Hesapla giriş:** “Kayıt ol” ile Bursa Uludağ Üniversitesi e-postasıyla hesap açılır. Sunucu gerektirir; GitHub Pages'te ve yerel statik sunucuda çalışmaz.

Demo verileri örnektir ve yalnızca tarayıcıda durur. Gerçek hesapta örnek kişilerin gönderi, sohbet ve sayıları gösterilmez.

## Sunucu

| Dosya | Görev |
|---|---|
| `server/api/auth.ashx` | kayıt, giriş, oturum, şifre, profil, hesap silme |
| `server/api/data.ashx` | gönderi, duyuru, beğeni, üyelik, etkinlik ve kaydı, onaylar, görevler, fotoğraf yükleme izni |
| `server/App_Code/Teams.cs` | danışman, lider ve moderatör yetkileri |
| `server/App_Code/Events.cs` | sitede oluşturulan etkinlikler |
| `server/App_Code/Items.cs` | ihtiyaç ve destek, ilan, reklam, öne çıkarma, sponsor sayfası, eğitim, proje, dergi, etiket, şikâyet, belge |
| `server/App_Code/People.cs` | takip, engelleme, üye listesi, profil, tercihler, bildirimler |
| `server/App_Code/Chat.cs` | kişi, topluluk ve proje sohbetleri |
| `server/App_Code/Guard.cs` | deneme sınırları ve şifre doğrulama |
| `server/App_Code/Mail.cs` | e-posta gönderimi (Brevo ya da SMTP) |
| `server/App_Code/Codes.cs` | tek kullanımlık doğrulama ve şifre sıfırlama kodları |
| `server/App_Code/Uploads.cs` | fotoğraf kotası, sahipsiz ve silinen dosyaların temizliği |
| `server/App_Code/R2.cs` | Cloudflare R2 için imzalı yükleme adresleri |
| `server/App_Code/Schema.cs` | tabloları ilk istekte oluşturur |

**Kurulum:** `server/` içindeki dosyalar site köküne kopyalanır; `web.config.example`, `web.config` adıyla kaydedilip veritabanı bilgisi, R2 anahtarları, e-posta ayarları `Advisors` (danışman akademisyenler) ve `SiteAdmins` (site yöneticilerinin e-postaları) doldurulur. `web.config` depoya eklenmez.

## Güvenlik

- Şifre sunucuda **PBKDF2-SHA256, 210.000 tur** ve rastgele tuzla özetlenir.
- 5 hatalı denemede giriş, o hesap ve bağlantı adresi için kilitlenir (başkası hesabını kilitleyemez); süre her kilitte ikiye katlanır (30 sn → en fazla 15 dk).
- Oturum `HttpOnly` çerezdedir; veritabanında yalnızca belirtecin özeti durur.
- Yetki her istekte sunucuda denetlenir. Yazma istekleri POST ve özel başlık ister (CSRF koruması).
- E-posta servisi açıkken hesap, üniversite e-postasına giden 6 haneli kod girilmeden açılmaz; kod 15 dakika ve 5 deneme geçerlidir, veritabanında yalnızca özeti durur. Şifre sıfırlama da aynı yolla yapılır. Servis ayarlanmadıysa hesaplar "doğrulanmadı" olarak açılır.
- Bağlantıdan (URL) gelen değerler beyaz listeyle sınırlanır, ekrana yazılan tüm içerik kaçışlanır (XSS koruması).
- DOM'a giren tüm HTML tek bir yardımcıdan (`core.js › setHTML`) geçer: betik çalıştırmayan ayrı bir belgede (`DOMParser`) ayrıştırılıp sayfaya taşınmadan önce temizlenir: `script`/`iframe` gibi etiketler, `on*` öznitelikleri ve `javascript:` adresleri silinir; kodda hiç `innerHTML` kullanılmaz. **Trusted Types** zorunludur; bu yardımcı dışındaki her HTML yazımı tarayıcı tarafından engellenir.
- İçerik Güvenliği Politikası (CSP) yalnızca sitenin kendi betiklerine izin verir; satır içi betik, `eval`, çerçeve, eklenti ve form gönderimi kapalıdır; ağ isteği yalnızca siteye ve R2'ye yapılabilir. `'unsafe-inline'` yalnızca `style=""` özniteliklerine açıktır.
- Gönderi fotoğrafları küçültülmeden yüklenir; **konum, cihaz ve diğer üst veriler önce tarayıcıda silinir** (yalnızca görüntü için gereken bölümler geçer).
- Başkalarına ait sunucu verileri (gönderi, başvuru, kayıt yanıtı) tarayıcı deposuna yazılmaz; hesap silmek için şifre istenir.

GitHub Pages özel HTTP başlığı ayarlamaya izin vermez. `frame-ancestors`, `X-Content-Type-Options`, `Permissions-Policy`, HSTS gibi başlıklar `_headers` dosyasında hazırdır; site Netlify veya Cloudflare Pages'e taşınırsa otomatik uygulanır.

## Arama motoru

`robots.txt`, `sitemap.xml`, canonical bağlantısı, Open Graph / Twitter kartı (`assets/og.png`, 1200×630) ve `WebSite` yapısal verisi (JSON-LD) eklidir. Uygulama `#/` ile başlayan adresler kullandığı için yalnızca ana sayfa dizine eklenir.

## Sunumdaki başlıklar ve sitedeki karşılıkları

| Slayt | Konu | Sitede nerede |
|---|---|---|
| 1, 3 | Vizyon ve değer önerisi | Tanıtım sayfası (`#/hosgeldin`) |
| 4 | Hedef kullanıcılar (üye, moderatör, yönetici, sponsor) | Rol seçimi; her rolün menüsü ve yetkileri farklı |
| 5 | Site haritası | Sol menü: akış, keşfet, topluluklar, etkinlikler, sponsorlar, medya, üyeler. Bildirimler (yönetici, moderatör ve sponsorda mesajlar da) üst çubukta; hesapla ilgili her şey profil fotoğrafı menüsünde |
| 6 | Haber akışı (3 kolon) | Ana sayfa: sol menü, ortada akış, sağda “Senin için” |
| 7 | Gönderi kartı | Beğen, paylaş, kaydet, gizle, bildir; kendi gönderinde düzenle ve sil. Gönderilere yorum yazma kapalı |
| 8 | Gönderi oluşturma | “Oluştur” penceresi: karakter sınırı, medya önizleme, konum, duygu, görünürlük, taslak |
| 9 | Topluluk profili | `#/topluluk/doga`: kapak, sekmeler, sabitlenmiş duyuru |
| 10 | Kişiler ve takip | `#/uyeler`: takipçiler, takip edilenler (Instagram gibi tek yönlü, istenince bırakılır), topluluk davetleri, kişi önerileri (yalnızca bireysel kullanıcılar), üye listesi; yönetici üye listesinden moderatör yetkisi verir. Kayıtta kulüp seçilir; başvuru `#/yonetim?tab=uyelik` listesine üyenin bilgileriyle düşer, yönetici onaylar veya reddeder, üyeye sonuç bildirimi gider |
| — | Etiketler | `#/yonetim?tab=etiketler`: topluluk yöneticisi etiket oluşturur, yazı rengini hazır renklerden ya da renk seçiciden belirler, rengi sonradan değiştirir veya siler |
| — | İş & staj ilanları | `#/ilanlar`: sponsorlar etiket seçerek iş, staj, yarı zamanlı ve gönüllü ilanı verir; üyeler tür, etiket, çalışma şekli ve aramayla filtreler, etiket takip eder, kaydeder ve başvurur. İlanlar akışa karışmaz |
| — | Profil belgeleri | `#/profil?tab=belgeler`: sertifika, proje ve CV için PDF yükleme (yalnızca PDF, içerik `%PDF-` ile doğrulanır, en fazla 1,5 MB), açma ve silme |
| 11 | Topluluk türleri | Herkese açık, özel ve gizli topluluk; üyelik isteği; kurallar |
| 12 | Sponsor sayfaları | `#/sayfa/kuzey`: sponsor rolünde istatistik, yayın takvimi ve sayfa rolleri |
| — | Sponsor destek onayı | Sponsor “Destek ol” der, topluluk yöneticisine bildirim gider; yönetici teslim alınca `#/yonetim?tab=destekler`ten onaylar. Karşılanma çubuğu ve kota yalnızca onaylanan destekle ilerler; sponsor tekrar destek verebilir |
| — | Geri bildirim | Moderatör ve topluluk yöneticisi `#/yonetim?tab=geribildirim`den site yönetimine yazar; site yönetimi `#/site?tab=geri`den durum günceller ve yanıtlar |
| 13 | Hikâyeler | Akışın üstündeki topluluk hikâyeleri (24 saat, sessize al, gizle) |
| 14 | Mesajlaşma | `#/mesajlar`: bire bir ve topluluk sohbetleri, dosya veya görsel gönderme. Üye (bireysel kullanıcı) rolünde şimdilik kapalı |
| 15 | Bildirim merkezi | Okundu/okunmadı, tür filtresi, sıklık ve sessiz saat ayarları |
| 16 | Arama ve keşfet | Sekmeli sonuçlar; tarih, konum, içerik türü ve gizlilik filtreleri |
| 17 | Gizlilik ve hesap | `#/ayarlar`: görünürlük, etiketleme, engelleme, veri indirme, 2FA, cihazlar |
| 18 | Güvenlik ve moderasyon | `#/yonetim` › Moderasyon: kuyruk, öncelik, uyar/kaldır/itiraz, denetim kayıtları |
| 19 | Mobil uyum ve erişilebilirlik | Mobilde alt menü, tablette ikon menü, klavye ile gezinme, kontrast, alt metin |
| 21 | KPI'lar | Yönetim paneli › Genel bakış |
| — | Sponsor ihtiyaçları, ortak etkinlik, medya arşivi, SSS | `#/sponsorlar`, `#/etkinlikler?tab=ortak`, `#/medya`, tanıtım sayfasındaki SSS bölümü (`#/sss`) |

## Dosyalar

```
index.html              uygulama kabuğu, CSP ve SEO etiketleri
robots.txt, sitemap.xml arama motoru dosyaları
_headers                güvenlik başlıkları (Netlify / Cloudflare Pages için)
assets/og.png           paylaşım önizleme görseli
assets/css/styles.css   tasarım sistemi (koyu ve açık tema, duyarlı yerleşim)
assets/js/data.js       örnek veri
assets/js/core.js       durum, ikonlar, çizimler, yardımcılar
assets/js/auth.js       hesap, kayıt, giriş ve oturum (sunucuya bağlı)
assets/js/sync.js       sunucudaki içerik, görev ve onayların eşitlenmesi
assets/js/views.js      ekranlar
assets/js/app.js        yönlendirme ve etkileşimler
assets/js/live.js       hesapla girilince sunucuya giden işlemler (mesaj, ilan, reklam, takip…)
server/                 ASP.NET arka ucu
```

Not: Demodaki tüm kişi, kurum ve içerikler örnektir.
