# Lumina — Çok Dilli Kelime Çalışma Uygulaması

Düz HTML/CSS/JS arayüzü + Firebase (giriş ve ilerleme senkronu) + isteğe bağlı .NET 9 / SQL Server API.

## Klasör yapısı

```
index.html             Tek sayfa uygulama
service-worker.js      Çevrimdışı önbellek (kökte olmalı)
css/style.css          Tüm stiller
img/                   Logo ve simgeler (logo.png, favicon.png, apple-touch-icon.png)
js/
  firebase-config.js   Firebase ve API ayarları
  utils.js             Ortak yardımcılar (escapeHtml)
  auth.js              Giriş (Firebase Auth) + ilerleme senkronu (Firestore)
  app/                 Uygulama — index.html'deki sırayla yüklenir
    tomer.js           TÖMER modülü: seviye → Kelime/Gramer, konu testleri, analiz ve grafikler
    dersler.js         Derslerim: kişiye özel ders notları, normal + klasik sorular (yalnızca yetkili hesap)
    theme.js           Görünüm & renk teması (açık/koyu/sistem, paletler, kendi renkleri)
    nav.js             Geri gitme: ekranları tarayıcı geçmişine yazar (kaydırma / fare geri tuşu)
    state.js           Sabitler, global durum, çevrimdışı bildirimi
    data.js            CSV/API okuma, dil kaynakları
    progress.js        localStorage ilerleme kaydı
    dashboard.js       Ekran geçişleri, ana panel
    study.js           Grup ekranı ve kart oturumu
    lab.js             Fiil lab, eşleştirme, sandbox, sesli okuma
    ui.js              Bildirimler, tema, modallar
    main.js            Sayfa açılış kurulumu
    test-write.js      Test ve yazma modları
    race.js            Yarış arenası (hızlı yazma / şık / eşleştirme)
    account.js         Hesap menüsü
data/*.csv             Kelime listeleri (futbol.csv dahil)
firestore.rules        Firestore güvenlik kuralları
firebase.json          Firebase Hosting ayarı
server/
  Lumina.Api/          İsteğe bağlı C# API
  Database/            SQL Server şeması ve içe aktarma betikleri
Baslat.bat             Yerelde çalıştırır (http://localhost:3000)
```

`js/app/` içindeki dosyalar ayrı `<script>` etiketleriyle yüklenir ve aynı global kapsamı paylaşır; bu yüzden **sıraları önemlidir**. Yeni dosya eklerseniz hem `index.html`'e hem `service-worker.js` → `STATIC_ASSETS` listesine ekleyin.

## Sürüm güncelleme
Kodu değiştirip yayınlarken `index.html` içindeki tüm `?v=` değerlerini ve `service-worker.js` içindeki `CACHE_NAME` sürümünü bir artırın; böylece kullanıcılar eski dosyaları görmez.

## Hızlı başlangıç (sunucusuz)
1. Firebase Console'da proje açın → **Authentication → Sign-in method**: *E-posta/Şifre* ve *Google*'ı etkinleştirin.
2. **Proje ayarları → Web uygulaması (</>)** değerlerini `js/firebase-config.js` içine yapıştırın.
3. **Authentication → Settings → Authorized domains**: yayın alan adınızı ekleyin.
4. **Firestore Database** oluşturun, ardından kuralları yayınlayın (kurallar değiştiğinde tekrar çalıştırın):
   `firebase deploy --only firestore:rules`
5. Yerelde denemek için `Baslat.bat`'a çift tıklayın (ya da klasörde `npx serve .`). Dosyayı çift tıklayıp `file://` ile açmayın; Firebase ve service worker çalışmaz.
6. Yayın: `firebase deploy --only hosting` (`firebase.json` hazır).

Firebase ayarı yapılmadan da uygulama açılır; yalnızca **Misafir** modu çalışır (ilerleme sadece o cihazda).

## Kelime verisi
Kaynak Excel: `Lumına Kelime/Lumina_Kelimeler (3).xlsx` (depoda yok, yedeğini ayrıca saklayın). Excel'i değiştirirseniz ilgili sayfayı aynı sütun düzeniyle `;` ayraçlı CSV olarak `data/` klasörüne kaydedin; çevirisi boş satırlar uygulamada otomatik atlanır.

| Dosya | Sütunlar |
|---|---|
| english.csv | Kelime; Türkçe; V1; V2; V3 |
| german.csv | ID; Kelime; Frekans; Türkçe |
| french.csv, spanish.csv, norwegian.csv, futbol.csv | Sıra; Kelime; Tür; Türkçe |
| swedish.csv | Sıra; Fransızca; İsveççe; Türkçe |
| italian.csv, portuguese.csv, russian.csv, dutch.csv | Sıra; Kelime; Tür; Türkçe |
| polish.csv, greek.csv, japanese.csv, korean.csv, arabic.csv | Sıra; Kelime; Tür; Türkçe |
| chinese.csv, hindi.csv, ukrainian.csv, danish.csv, indonesian.csv | Sıra; Kelime; Tür; Türkçe |
| catalan.csv, croatian.csv, hungarian.csv, albanian.csv, czech.csv, persian.csv, latin.csv | Sıra; Kelime; Tür; Türkçe |

İtalyanca, Portekizce (Avrupa Portekizcesi), Rusça ve Felemenkçe listeleri ~1.000 temel kelimeden oluşur; isimler artikelleriyle yazılmıştır (il/la, o/a, de/het). Excel'de karşılığı yoktur, doğrudan bu CSV'ler düzenlenir.

Lehçe, Yunanca, Japonca, Korece ve Arapça listeleri de ~1.000 temel kelimedir. Yunanca isimler artikelleriyle yazılır; Yunanca, Japonca, Korece ve Arapça kelimelerin yanında parantez içinde Latin harfli okunuşu bulunur, örn. `水 (mizu)`. Çince (pinyin) ve Hintçe de aynı şekilde okunuşludur; Danca isimler en/et artikeliyle yazılır. Farsça okunuşludur, Katalanca isimler artikellidir; Latince için tarayıcılarda ses olmadığından İtalyanca ses kullanılır. Sesli okumada parantez içi okunmaz.

Çince, Hintçe, Arapça, Portekizce ve Rusça ikinci 1.000'lik listeyle ~2.000 kelimeye çıkarıldı (vücut, ev, yemek, şehir/seyahat, doğa, iş/okul/teknoloji, fiiller, sıfatlar, kalıp ifadeler, toplum). Diğer diller sırayla aynı listeyle büyütülecek.

Endonezce, Japonca, Farsça, Korece, İtalyanca, Lehçe, Ukraynaca, Felemenkçe, Yunanca ve Macarca da aynı listeyle ~2.000 kelimeye çıkarıldı.

## Dil ekleme / sıralama
Tüm diller `js/app/data.js` → `LANGUAGES` listesinde tanımlıdır; dil seçim ekranındaki kartlar, başlıklar, bayraklar, sesli okuma dili ve grup sayıları buradan üretilir. Listedeki sıra ekrandaki sıradır.

1. Kelime dosyasını `data/` klasörüne koyun (`Sıra;Kelime;Tür;Türkçe Anlamı` düzeni en kolayıdır → `parse: parseSimpleCsv`).
2. `LANGUAGES` listesine bir satır ekleyin. `code` ilerleme anahtarıdır; yayına aldıktan sonra değiştirmeyin.
3. İsterseniz `css/style.css` sonundaki "YENİ DİL TEMALARI" bölümünden bir tema kopyalayıp renklerini değiştirin.

**TÖMER** kartı şimdilik `soon: true` ile "Yakında" olarak duruyor. İçerik hazır olunca `data/tomer.csv` dosyasını ekleyip satırda `csv: 'tomer.csv', parse: parseSimpleCsv` yazın ve `soon: true` kısmını silin.

## Nasıl çalışır
- **Kelimeler:** `data/*.csv` doğrudan okunur (UTF-8 ve Windows-1254 otomatik tanınır). `apiBaseUrl` doluysa önce API denenir, olmazsa CSV'ye düşer.
- **Hesap:** Firebase Authentication — e-posta/şifre, Google, gerçek şifre sıfırlama e-postası, e-posta doğrulama.
- **İlerleme:** `localStorage` + Firestore (`users/{uid}/progress/{dil}`); iki cihaz arasında son güncellenen kazanır.
- **Admin:** Rol Firestore'daki `users/{uid}.role` alanındadır. Kendinizi admin yapmak için Firebase Console'dan o belgeye `role: "admin"` yazın (kurallar istemcinin bunu yapmasını engeller).

## İsteğe bağlı API (SQL Server)
1. `server/Database/schema.sql` (İngilizce için) ve `server/Database/import_words.sql` (diğer diller; önce CSV'leri `C:\LuminaData\` içine kopyalayın) dosyalarını SSMS'de çalıştırın.
2. `server/Lumina.Api/appsettings.json` içindeki `ConnectionStrings:Lumina` ve `Cors:AllowedOrigins` değerlerini ayarlayın.
3. `cd server/Lumina.Api && dotnet run`, ardından `js/firebase-config.js` → `apiBaseUrl: 'http://localhost:7047/api'`.

Uç noktalar: `GET /api/words`, `/api/words/{german|french|swedish|spanish|norwegian}`, her biri için `/count`. Futbol listesi yalnızca CSV'den okunur.

## TÖMER (kişisel çalışma alanı)
İçerik `data/tomer/` klasöründedir ve **.gitignore ile GitHub'a gönderilmez** (telifli kitap içeriği). Canlı sitede kullanmak için TÖMER ekranındaki **☁️ Hesabıma Yükle** düğmesiyle Firestore'a (`tomer` koleksiyonu) yüklenir; `firestore.rules` gereği yalnızca `salpersalih@gmail.com` hesabı okuyup yazabilir. İçerik ne yerelde ne bulutta varsa TÖMER kartı "Yakında" görünür. **🗑 Buluttan Sil** ile kaldırılır.

```
data/tomer/index.json         seviyeler (A1–B2) ve hangilerinin hazır olduğu
data/tomer/a1/grammar.json    üniteler, gramer konuları (Türkçe özet/notlar) ve konu soruları
data/tomer/a1/words.csv       kelimeler: Ünite;Kelime;Tür;Türkçe Anlamı
```

Yeni seviye eklemek: `data/tomer/a2/` klasörünü aynı düzenle oluşturup `index.json`'da `available: true` yapmak yeterli.
İlerleme (doğruluk, konu/beceri hataları, test geçmişi) `progress/tomergr` olarak hesaba senkronlanır; bunun için güncel `firestore.rules` dosyasının yayınlanmış olması gerekir.

## Uygulamayı Kur
`manifest.webmanifest` (ad, simge, renk), `js/app/install.js` (tuş), `service-worker.js` (internetsiz açılış). Simgeler: `img/icon-192.png`, `img/logo.png`, `img/icon-maskable-512.png`, `img/apple-touch-icon.png`.

## Listelerim (kullanıcının kendi kelimeleri)
Kod: `js/app/my-lists.js` (liste, düzenleyici, senkron), `js/app/list-import.js` (Excel/CSV/yapıştırma okuyucu), `css/my-lists.css`.
Kişi başı en çok 2 liste, toplam 200 kelime; 100'erli gruplara bölünür. Kayıt: `users/{uid}/lists/mine`.
Sınırı artırmak: `my-lists.js` → `MAX_WORDS` ile `firestore.rules` → `lists` bölümündeki 200 **birlikte** değişir, sonra kurallar yeniden yayınlanır.
Daha fazla kelime isteyenler: Firestore → `users` → `wantsMoreWords` alanı olan belgeler.

Futbol yalnızca sahibin hesabında görünür (`data.js` → `ownerOnly`).

## Derslerim (kişiye özel ders çalışma)
Yalnızca `salpersalih@gmail.com` hesabında görünür; başka hesaplarda ve misafir modunda kart hiç çizilmez. Asıl koruma `firestore.rules` içindeki `dersler/{docId}` kuralıdır (yalnızca bu e-posta okuyup yazabilir).
İçerik ders PDF'lerinden hazırlanmıştır ve `data/dersler/` klasöründedir; **.gitignore ile GitHub'a gönderilmez**. Canlı sitede kullanmak için Derslerim ekranındaki **☁️ Hesabıma Yükle** düğmesiyle Firestore'a (`dersler` koleksiyonu) yüklenir; **🗑 Buluttan Sil** ile kaldırılır.

```
data/dersler/index.json       dersler ve konu başlıkları (kaynağı olmayan dersler boş listelenir)
data/dersler/<ders>.json      konu notları (markdown benzeri), normal sorular (mc/tf/fill), klasik sorular (open/code/calc)
```
Akış: ders → konu listesi → konu notları → normal sorular (anında geri bildirim + açıklama) → klasik sorular (önce kendi cevabın, sonra model cevap + kontrol listesi + öz değerlendirme) → sonuç / Yanlışlarım.
İlerleme `progress/dersgr` olarak hesaba senkronlanır.
