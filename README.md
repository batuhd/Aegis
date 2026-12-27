<p align="center">
  <img src="assets/logo-256.png" width="112" alt="">
</p>

<h1 align="center">Aegis</h1>

<p align="center">Anahtarı sende olan bir tarayıcı.</p>

<p align="center">Türkçe | <a href="README.en.md">English</a></p>

<p align="center">
  <img src="docs/yeni-sekme.jpg" alt="Aegis'in yeni sekme sayfası: arama kutusu, yer imleri, son girilen siteler ve arkada noktalarla çizilmiş bir gül çelengi">
</p>

Aegis, Windows için Chromium tabanlı bir web tarayıcısı. Şifreyle açılır. Geçmişini, yer imlerini ve açık sekmelerini diskte şifreli tutar. Reklamları ve izleyicileri engeller. Kameranı, mikrofonunu ya da panonu isteyen siteye kapıyı kendisi açmaz, önce sana sorar.

## Neler yapar

**Kilit**

- Geçmiş, yer imleri, açık sekmeler ve ayarlar diske AES-256-GCM ile şifrelenip yazılır. Anahtarı yalnızca senin şifren açar.
- Çerezler ve öteki site verileri Aegis kilitliyken ve kapalıyken tek bir şifreli dosyada durur. Bunun için Aegis kilitlenince kapanır ve kilit ekranıyla geri gelir, bir saniye kadar sürer. Önbellek şifrelenmez, her kilitte silinir.
- Kilitliyken hiçbir eklenti çalışmaz.
- Beş dakika dokunmazsan kilitlenir. Süreyi değiştirebilirsin. Baktığın sekmede video ya da ses çalıyorsa kilitlenmez.
- Kilitlenince anahtarı ve verilerini bellekten bırakır, Aegis'ten kopyaladığın metni panodan siler.
- Bir saat kilitli kalırsa kapanır. Sekmelerin sonraki açılışta geri gelir.

**Gizlilik**

- Reklamları ve izleyicileri uBlock Origin ve EasyList listeleriyle engeller. Kendi filtreni yazabilir, istediğin sitede engellemeyi kapatabilirsin.
- Kamera, mikrofon, bildirim ve pano için sorar. Konum isteklerini baştan reddeder. Kameran açıkken bunu adres çubuğunda yazar.
- Bir bağlantıya tıkladığında yeni site, hangi siteden geldiğini göremez.
- Her site için ayrı çerez kuralı koyabilir, kapanışta çerezleri ve site verilerini sildirebilir ya da geçmişi hiç tutmayabilirsin.
- İstersen üçüncü taraf çerezlerini engeller, WebRTC'nin IP adresini göstermesini önler, sitelere verilerini satmamalarını söyler (Global Privacy Control).
- Daha sıkı koruma için JIT, WebGL ve WebGPU kapatılabilir.
- Bildirilmiş dolandırıcılık sitelerinde, bilinen adlara benzetilmiş adreslerde ve HTTPS'i olmayan sitelerde önce sorar. Denetim bilgisayarında yapılır, girdiğin adres kimseye gönderilmez.
- Bağlantılardaki izleyici ekleri (utm, fbclid, igsh) siler, t.co gibi aracı adresleri atlar, çerez pencerelerini senin yerine reddeder.
- Unutan sekme: çerezleri yalnızca bellekte durur, sekme kapanınca gider.
- Penceresi ekran görüntülerinde ve ekran paylaşımında görünmez. Kendin görüntü alacaksan Ayarlar > Gizlilik ve güvenlik'ten kapat.
- İsteğe bağlı: şifreli DNS, siteye özel proxy ya da Tor, parmak izi koruması, yerel ağ kalkanı, siteyi yakma ve panik düğmesi.

**Sekmeler**

- Dört sayfaya kadar yan yana açar: sekmeyi sayfanın üstüne sürükle, çıkan düzenlerden birine bırak.
- Sekmeler üstte, yanda ya da dar bir çubukta durur, çalışma alanlarına ayrılır. Yandayken çerçeve açık alanın renginden biraz alır. Uzun süre bakmadıkların arşive kalkar.
- Alt'a basıp bir bağlantıya tıklarsan sayfayı açmadan önizler.
- Yarım kalan form, sekme çökse ya da kapansa da geri gelir. Şifre ve kart alanları kaydedilmez.
- Sekmeleri gruplar, sabitler, üstünde durunca önizleme gösterir.
- Kaldığın yerden devam eder. Kullanmadığın sekmeleri uyutup belleği boşaltır.
- Yeni sekmede arama motorun (Google, DuckDuckGo, Brave Search ya da Bing) ya da Aegis'in kendi sayfası açılır. Yukarıdaki güller ikincisinde, Ayarlar > Sekmeler'den seçilir. Renkleri saate ve mevsime göre değişir.

**Yanında gelenler**

- Komut kutusu (Ctrl+K): sekme, geçmiş, yer imi, ayar ve komutları tek yerden bulur. `!yt kedi` gibi arama kısayolları da var. Bütün kısayollar değiştirilebilir.
- İngilizce ve Türkçe arasında sayfa çevirisi. Çeviri bilgisayarında yapılır, dosyaları ilk kullanımda iner.
- Sayfa araçları: öğe gizleme, tam sayfa ekran görüntüsü, yüzen video, temiz kopyalama, bir sayfanın seçtiğin kısmı değişince haber verme.
- Site paneli: bir sitenin izinleri, çerezleri, sesi, JavaScript'i ve engellemesi adres çubuğundaki tek düğmede.
- Sekmelerin bellek ve işlemci kullanımını gösteren görev yöneticisi.
- Yer imleri, geçmiş ve ayarlar için şifreli yedek. Chrome, Edge ve Brave'deki yer imlerini de alır.
- Çerez düzenleyici ve sekmenin sesini %600'e kadar açan ses yükseltici. Ayarlar > Eklentiler'den açılır.
- RSS okuyucu.
- Chrome Web Mağazası'ndan eklenti kurma.
- O açılışta inen dosyaları kapanırken silme. Silmeden önce uyarır.
- Türkçe ve İngilizce arayüz.

## Kurulum

Windows ve [Node.js](https://nodejs.org) 22.12 ya da üstü gerekir.

```
git clone https://github.com/batuhd/Aegis.git
cd Aegis
npm install
npm start
```

İlk açılışta Electron indiği için biraz bekletir.

Kendi başına çalışan bir uygulama klasörü üretmek için:

```
npm run build
```

`release/Aegis` klasörü oluşur, içindeki `Aegis.exe` ile açılır. Taşırken klasörün tamamını taşı.

PowerShell `npm.ps1` dosyasını çalıştıramadığını söylerse `npm` yerine `npm.cmd` yaz.

## Bilmen gerekenler

- **Şifreni kimse kurtaramaz.** Unutursan tek yol her şeyi silip baştan başlamak.
- **Her şey şifreli değil.** Kilit açıkken site verileri (çerezler, girişler, önbellek) Chromium'un kendi klasöründe şifresiz durur. Windows'u Aegis açıkken kapatırsan ya da bilgisayar birden kapanırsa sonraki kilide kadar orada kalır. Eklentilerin kodu ile dil ve reklam engelleme düzeyi gibi, kilit açılmadan gereken birkaç ayar hiç şifrelenmez.
- **Kendini güncellemez.** Güvenlik yamalarını almak için yeni sürümü senin kurman gerekir.
- **Seni görünmez yapmaz.** Girdiğin siteler IP adresini görür. VPN'in ya da Tor'un yerini tutmaz. Siteye özel proxy yalnızca o sitenin kendi adreslerini kapsar, sayfanın başka yerlerden aldığı parçalar doğrudan gider.
- **Bağımsız bir güvenlik denetiminden geçmedi.**

## Teşekkür

Aegis bu projelerin üstünde duruyor: [Chromium](https://www.chromium.org/), [Electron](https://www.electronjs.org/), [Ghostery Adblocker](https://github.com/ghostery/adblocker), [uBlock Origin](https://github.com/gorhill/uBlock), [EasyList](https://easylist.to/) [electron-browser-shell](https://github.com/samuelmaddock/electron-browser-shell) ve çeviri için Mozilla'nın [Bergamot](https://browser.mt/) motoru (MPL 2.0). Tehlikeli site listeleri: [malware-filter](https://gitlab.com/malware-filter) ve [URLhaus](https://urlhaus.abuse.ch/).

Yeni sekmedeki tablo: Daniel Seghers (Anvers, 1590–1661), *Garland of roses and ivy suspended by ribbons, with a cabbage white and a tortoiseshell butterfly*. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Daniel_seghers_a_garland_of_roses_and_ivy_suspended_by_ribbons_with_a073258%29.jpg), kamu malı.

---

<p align="center">Adını Zeus'un kalkanından aldı, inadını Sinope'den.</p>

<p align="center">
  <a href="docs/HIKAYE.md"><img src="docs/hikaye-tusu.svg" height="46" alt="Aegis ve Sinope'nin hikâyesini oku"></a>
</p>
