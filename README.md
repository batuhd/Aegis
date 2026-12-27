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

Hesap açman gerekmez, verilerin bilgisayarında kalır.

**İçindekiler:** [Neler yapar](#neler-yapar) | [Kurulum](#kurulum) | [Nasıl çalışır](#nasıl-çalışır) | [Bilmen gerekenler](#bilmen-gerekenler) | [Geliştirme](#geliştirme) | [Lisans](#lisans) | [Teşekkür](#teşekkür)

## Neler yapar

### Kilit

![Kilit ekranı: ortada şifre kutusu, arkada güller](docs/tr/lock.jpg)

- Geçmiş, yer imleri, açık sekmeler ve ayarlar diske AES-256-GCM ile şifrelenip yazılır. Anahtarı yalnızca senin şifren açar.
- Çerezler ve öteki site verileri Aegis kilitliyken ve kapalıyken tek bir şifreli dosyada durur.
- Beş dakika dokunmazsan kilitlenir. Süreyi değiştirebilirsin. Baktığın sekmede video ya da ses çalıyorsa kilitlenmez.
- Kilitlenince anahtarı ve verilerini bellekten bırakır, Aegis'ten kopyaladığın metni panodan siler.
- Kilitliyken hiçbir eklenti çalışmaz.
- Bir saat kilitli kalırsa kapanır. Sekmelerin sonraki açılışta geri gelir.

### Gizlilik ve güvenlik

![Gizlilik ve güvenlik ayarları: her satır o anki durumu gösteriyor](docs/tr/privacy.jpg)

**Sen bir şey yapmadan:**

- Reklamları ve izleyicileri uBlock Origin ve EasyList listeleriyle engeller. Kendi filtreni yazabilir, istediğin sitede engellemeyi kapatabilirsin.
- Kamera, mikrofon, bildirim ve pano için sorar. Konum isteklerini baştan reddeder. Kameran açıkken bunu adres çubuğunda yazar.
- Bağlantılardaki izleyici ekleri (utm, fbclid, igsh) siler, t.co gibi aracı adresleri atlar.
- Çerez pencerelerini senin yerine reddeder.
- Bir bağlantıya tıkladığında yeni site, hangi siteden geldiğini göremez.
- Penceresi ekran görüntülerinde ve ekran paylaşımında görünmez. Kendin görüntü alacaksan Ayarlar > Gizlilik ve güvenlik'ten kapat.

**İstersen açabileceklerin:**

- Şifreli DNS (Cloudflare, Quad9, Google, AdGuard, Mullvad ya da kendi sunucun).
- Siteye özel proxy ya da Tor.
- Üçüncü taraf çerezlerini engelleme, parmak izi koruması, Global Privacy Control.
- WebRTC'nin IP adresini göstermesini önleme.
- Yerel ağ kalkanı: internetteki sayfalar modemine ve yazıcına istek gönderemez.
- JIT, WebGL ve WebGPU'yu kapatarak saldırı yüzeyini küçültme.
- Her site için ayrı çerez kuralı, kapanışta silme ya da geçmişi hiç tutmama.
- Tek düğmeyle siteyi yakma: açık sitenin sekmelerini, çerezlerini, verisini ve geçmişini siler.
- Panik düğmesi: pencereyi gizler, sesi keser, Aegis'i kilitler.

**Unutan sekme** (Ctrl+Shift+N) çerezlerini yalnızca bellekte tutar, sekme kapanınca hepsi gider.

### Sahte ve tehlikeli siteler

![Aegis, wikipedia adına benzeyen sahte bir adresi açmadan önce uyarıyor](docs/tr/warning.jpg)

Aegis üç durumda sayfayı açmadan önce sorar: adres bildirilmiş bir dolandırıcılık ya da zararlı yazılım sitesiyse, bildiğin bir ada benzetilmişse, site HTTPS kullanmıyorsa. Denetim bilgisayarında yapılır, girdiğin adres kimseye gönderilmez.

### Sekmeler

![Yanda duran sekmeler ve yan yana açılmış iki sayfa](docs/tr/side-tabs.jpg)

- Sekmeler üstte, yanda ya da dar bir çubukta durur. Yandayken çerçeve, açık alanın renginden biraz alır.
- Dört sayfaya kadar yan yana açar: sekmeyi sayfanın üstüne sürükle, çıkan düzenlerden birine bırak.
- Çalışma alanları okul, iş ve kişisel sekmeleri birbirinden ayırır.
- Sekmeleri gruplar, sabitler, üstünde durunca önizleme gösterir.
- Alt'a basıp bir bağlantıya tıklarsan sayfayı açmadan önizler.
- Kaldığın yerden devam eder. Kullanmadığın sekmeleri uyutup belleği boşaltır, uzun süre bakmadıklarını arşive kaldırır.
- Yarım kalan form, sekme çökse ya da kapansa da geri gelir. Şifre ve kart alanları kaydedilmez.

### Komut kutusu

![Komut kutusu: yazılan sözle eşleşen sekmeler ve arama](docs/tr/command-box.jpg)

Ctrl+K; sekme, geçmiş, yer imi, ayar ve komutları tek yerden bulur. `!yt kedi` yazarsan doğrudan YouTube'da arar. Bu kısayollara kendininkileri ekleyebilirsin.

### Site paneli

![Site paneli: bağlantı durumu, reklam engelleme, ses, JavaScript ve çerez ayarları](docs/tr/site-panel.jpg)

Bir sitenin izinleri, çerezleri, sesi, JavaScript'i ve engellemesi adres çubuğundaki tek düğmede.

### Yanında gelenler

- İngilizce ve Türkçe arasında sayfa çevirisi. Çeviri bilgisayarında yapılır, dosyaları ilk kullanımda iner.
- Sayfa araçları: öğe gizleme, tam sayfa ekran görüntüsü, yüzen video, temiz kopyalama, bir sayfanın seçtiğin kısmı değişince haber verme.
- Chrome Web Mağazası'ndan eklenti kurma.
- Yer imleri, geçmiş ve ayarlar için şifreli yedek. Chrome, Edge ve Brave'deki yer imlerini de alır.
- Sekmelerin bellek ve işlemci kullanımını gösteren görev yöneticisi, isteğe bağlı bellek sınırı.
- RSS okuyucu, çerez düzenleyici ve sekmenin sesini %600'e kadar açan ses yükseltici.
- O açılışta inen dosyaları kapanırken silme. Silmeden önce uyarır.
- Arama motoru seçimi: Google, DuckDuckGo, Brave Search ya da Bing.
- Türkçe ve İngilizce arayüz.

### Güller

![Yeni sekme sayfası bir kış akşamında: aynı güller mor ve mavi](docs/tr/night.jpg)

Yeni sekmedeki güller 17. yüzyıldan bir tablo. Aegis onu noktalara ayırıp canlı çizer, renklerini saate ve mevsime göre değiştirir. En üstteki görüntüyle bu, aynı resmin iki hâli. Sayfayı Ayarlar > Sekmeler'den seçebilir, hareketini Ayarlar > Görünüm'den durdurabilirsin.

### Kısayollar

| Kısayol | Ne yapar |
|---|---|
| Ctrl+K | Komut kutusu |
| Ctrl+T, Ctrl+W | Sekme aç, kapat |
| Ctrl+Shift+T | Kapatılan sekmeyi geri aç |
| Ctrl+Shift+N | Unutan sekme |
| Ctrl+Shift+C | Temiz kopyala |
| Ctrl+Shift+H | Sayfadan öğe gizle |
| Ctrl+Shift+S | Tam sayfa ekran görüntüsü |
| Ctrl+Shift+P | Yüzen video |
| Alt+tık | Bağlantıyı önizle |

Klavye kısayolları Ayarlar > Sistem > Kısayollar'dan değiştirilebilir.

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

`release/Aegis` klasörü oluşur, içindeki `Aegis.exe` ile açılır. Klasör 400 MB'a yakındır. Taşırken tamamını taşı.

PowerShell `npm.ps1` dosyasını çalıştıramadığını söylerse `npm` yerine `npm.cmd` yaz.

## Nasıl çalışır

Aegis, [Electron](https://www.electronjs.org/) üstünde düz JavaScript ve HTML ile yazıldı. Arayüzde bir çatı (framework) ya da derleme adımı yok: `npm run build` yalnızca dosyaları Electron'un yanına kopyalar.

### Parçalar

```mermaid
flowchart TB
  main["Ana süreç: main.js<br>pencere, sekmeler, istek denetimi, kilit"]
  ui["Arayüz: app.html, panel.html, lock.html"]
  tab1["Sekme<br>kum havuzunda"]
  tab2["Sekme<br>kum havuzunda"]
  tr["Çeviri: translate.js<br>ayrı iş parçacığı"]
  pack["Şifreleyen süreç: sites.js<br>Aegis kapanınca çalışır"]
  disk[("Disk")]
  ui <-->|"preload.js köprüsü"| main
  main --> tab1
  main --> tab2
  main --> tr
  main <-->|"şifreli dosyalar"| disk
  main -->|"kilitlenirken"| pack
  pack -->|"sites.aeg"| disk
```

- **Ana süreç** pencereyi, sekmeleri, izinleri ve diski yönetir. Kararların hepsi burada verilir.
- **Her sekme** Chromium'un kum havuzunda çalışır. Sayfaların Node.js'e erişimi yoktur, Aegis'in kendi betiği sayfanınkinden ayrı bir bağlamda durur.
- **Arayüz** ana süreçle yalnızca `preload.js`'teki dar köprüden konuşur. Ana süreç, komutun gerçekten arayüzden geldiğini her seferinde denetler.

### Şifreden anahtara

```mermaid
flowchart LR
  pw["Şifren"] -->|"scrypt, ayrı tuz"| hash["Doğrulama özeti<br>vault.json"]
  pw -->|"scrypt, ayrı tuz"| wrap["Sarma anahtarı<br>diske yazılmaz"]
  wrap -->|"açar"| dek["Veri anahtarı<br>rastgele, 256 bit"]
  dek --> json["Geçmiş, yer imleri,<br>sekmeler, ayarlar"]
  dek -->|"açar"| ak["Arşiv anahtarı<br>her kilitte yeni"]
  ak --> sites["Çerezler ve site verisi<br>sites.aeg"]
```

- Şifren hiçbir yere yazılmaz. Ondan [scrypt](https://datatracker.ietf.org/doc/html/rfc7914) ile (N=32768, r=8, p=1) iki ayrı değer türetilir: biri şifreyi doğrular, öteki veri anahtarını açar. Dosyadaki özet, anahtarı ele vermez.
- Verileri şifreleyen anahtar şifrenden bağımsız ve rastgeledir. Bu yüzden şifreni değiştirmek verileri baştan şifrelemeyi gerektirmez.
- Her dosya AES-256-GCM ile şifrelenir. Dosyanın adı da doğrulamaya girer: içeriği değiştirilen ya da bir başkasının yerine konan dosya açılmaz.
- Yanlış denemelerde bekleme süresi her seferinde ikiye katlanır, bir dakikaya kadar çıkar.

### Kilitlenince ne olur

Chromium çerez dosyalarını çalıştığı sürece açık tutar, yani onlar Aegis açıkken şifrelenemez. Aegis bu yüzden kilitlenirken kapanır ve kilit ekranıyla geri gelir. Bir saniye kadar sürer.

1. Sekmeler kapanır; geçmiş, sekmeler ve ayarlar şifreli yazılır.
2. Veri anahtarı bellekten bırakılır.
3. Aegis kapanır, küçük bir yardımcı süreç başlar. Bu süreç yalnızca o arşivin anahtarını alır, veri anahtarını hiç görmez.
4. Yardımcı süreç site verisini `sites.aeg` dosyasına şifreler, dosyayı baştan okuyup doğrular, ancak ondan sonra şifresiz klasörü siler. Önbellek arşive girmez, silinir.
5. Şifreni girince arşiv geri açılır. Eklentiler ve sekmeler ondan sonra başlar.

İş yarıda kesilirse kural tektir: `sites.aeg` varsa doğru olan odur, yoksa klasördür. Bir indirme sürüyorsa yeniden başlatma, indirme bitene kadar bekler.

### Diskte ne nasıl durur

Veriler `%APPDATA%\Aegis` klasöründedir.

| Dosya | İçinde ne var | Şifreli mi |
|---|---|---|
| `vault.json` | Şifrenin tuzu ve özeti, sarılmış veri anahtarı | Anahtar sarılı durur |
| `history.json`, `bookmarks.json`, `session.json`, `settings.json`, `archive.json`, `icons.json` | Geçmiş, yer imleri, sekmeler, ayarlar | Evet |
| `sites.aeg` | Çerezler, girişler, site ve eklenti verisi | Evet |
| `Partitions\vault` | Aynı veri, kilit açıkken | Hayır |
| `prefs.json` | Kilitten önce gereken birkaç ayar: dil, reklam engelleme düzeyi, simge gibi | Hayır |
| `danger.txt`, `adblock-*.bin` | Herkese açık tehlikeli site ve filtre listeleri | Hayır |
| `Extensions` | Kurduğun eklentilerin kodu | Hayır |

### Bir adres açılırken

Aegis, sayfa istenmeden önce sırayla şunları yapar: aracı adresi atlar, izleyici ekleri siler, adresi tehlikeli site listesine ve benzetilmiş adlara karşı denetler, siteyi HTTPS'e yükseltmeyi dener. Şüpheli bir şey çıkarsa durup sorar. Sayfanın içindeki istekler reklam engelleyiciden geçer.

Kısaltılmış bir adresin (t.co gibi) nereye gittiğini öğrenmek için o servise çerezsiz bir istek gönderilir.

### İnternete neler gider

Aegis'in kullanım istatistiği toplayan bir sunucusu ya da hesabı yok. Girdiğin sitelerin dışında kendi başına şunlara bağlanır:

| Nereye | Ne için | Ne zaman |
|---|---|---|
| Ghostery'nin GitHub deposu | Reklam engelleme listesi | İlk açılışta ve engelleme düzeyi ilk kez değişince |
| malware-filter yansıları | Tehlikeli site listeleri | Günde bir |
| Mozilla | Çeviri motoru ve dil dosyaları | İlk çeviride |
| Chrome Web Mağazası | Eklentiler | Eklenti kurarken ve güncellerken |
| Seçtiğin DNS sunucusu | Şifreli DNS | Açtıysan |
| Eklediğin RSS kaynakları, takip ettiğin sayfalar | Yenilikler | Kullanıyorsan |

Çeviri dosyaları, Aegis'in içindeki SHA-256 özetleriyle karşılaştırılmadan kullanılmaz.

## Bilmen gerekenler

- **Şifreni kimse kurtaramaz.** Unutursan tek yol her şeyi silip baştan başlamak.
- **Her şey şifreli değil.** Kilit açıkken site verileri (çerezler, girişler, önbellek) Chromium'un kendi klasöründe şifresiz durur. Windows'u Aegis açıkken kapatırsan ya da bilgisayar birden kapanırsa sonraki kilide kadar orada kalır.
- **Silinen dosyalar bir süre kurtarılabilir.** Aegis şifresiz klasörü siler ama diskin üstüne yazmaz. Buna karşı Windows'un sürücü şifrelemesini de aç.
- **Açık bir bilgisayarı korumaz.** Bilgisayarında zararlı yazılım varsa ya da kilit açıkken başına biri geçerse şifreleme işe yaramaz.
- **Kendini güncellemez.** Chromium'un güvenlik yamalarını almak için yeni sürümü senin kurman gerekir.
- **Reklam filtreleri kendiliğinden yenilenmez.** Bir kez iner ve saklanır. Yenilemek için Aegis kapalıyken `%APPDATA%\Aegis` içindeki `adblock-*.bin` dosyalarını sil.
- **Seni görünmez yapmaz.** Girdiğin siteler IP adresini görür. VPN'in ya da Tor'un yerini tutmaz. Siteye özel proxy yalnızca o sitenin kendi adreslerini kapsar, sayfanın başka yerlerden aldığı parçalar doğrudan gider.
- **Bağımsız bir güvenlik denetiminden geçmedi.**

## Geliştirme

| Dosya | Görevi |
|---|---|
| `main.js` | Ana süreç: pencere, sekmeler, istek denetimi, izinler, kilit, kayıt |
| `sites.js` | Site verisinin şifreli arşivi |
| `links.js` | Adres temizleme, benzetilmiş ad denetimi, arama motorları |
| `preload.js`, `page.js` | Sayfaya eklenen korumalar ve sayfa araçları |
| `app.html` | Sekmeler, araç çubuğu, menüler |
| `panel.html` | Yeni sekme, ayarlar, geçmiş ve öteki iç sayfalar |
| `lock.html`, `tip.html` | Kilit ekranı, sekme önizlemesi |
| `translate.js` | Çevrimdışı çeviri |
| `feed.js` | RSS okuyucu |
| `art.js` | Güller |
| `lang.js` | Arayüzün İngilizce metinleri |
| `build.js` | Paketleme |

Şifreli arşivin ve adres denetiminin testleri:

```
node --test
```

Hata bildirmek ya da bir şey önermek için [Issues](https://github.com/batuhd/Aegis/issues) sayfasını kullan.

## Lisans

Aegis [MIT lisansıyla](LICENSE) dağıtılır: çatallayabilir, değiştirebilir, kendi projende kullanabilirsin. Lisans metnini ve telif satırını koruman yeterli. `vendor/bergamot-translator.js` Mozilla'nındır ve MPL 2.0 ile gelir.

## Teşekkür

Aegis bu projelerin üstünde duruyor: [Chromium](https://www.chromium.org/), [Electron](https://www.electronjs.org/), [Ghostery Adblocker](https://github.com/ghostery/adblocker), [uBlock Origin](https://github.com/gorhill/uBlock), [EasyList](https://easylist.to/), [electron-browser-shell](https://github.com/samuelmaddock/electron-browser-shell) ve çeviri için Mozilla'nın [Bergamot](https://browser.mt/) motoru (MPL 2.0). Tehlikeli site listeleri: [malware-filter](https://gitlab.com/malware-filter) ve [URLhaus](https://urlhaus.abuse.ch/).

Yeni sekmedeki tablo: Daniel Seghers (Anvers, 1590–1661), *Garland of roses and ivy suspended by ribbons, with a cabbage white and a tortoiseshell butterfly*. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Daniel_seghers_a_garland_of_roses_and_ivy_suspended_by_ribbons_with_a073258%29.jpg), kamu malı.

Ekran görüntülerindeki Vikipedi içeriği [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.tr) lisanslıdır.

---

<p align="center">Adını Zeus'un kalkanından aldı, inadını Sinope'den.</p>

<p align="center">
  <a href="docs/HIKAYE.md"><img src="docs/hikaye-tusu.svg" height="46" alt="Aegis ve Sinope'nin hikâyesini oku"></a>
</p>
