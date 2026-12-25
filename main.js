const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, Menu, clipboard, dialog, nativeImage, nativeTheme, systemPreferences } = require('electron');
const { execFile } = require('child_process');
const { getDomain } = require('tldts-experimental');
const { ElectronBlocker, adsLists, adsAndTrackingLists, fullLists } = require('@ghostery/adblocker-electron');
const { ElectronChromeExtensions } = require('electron-chrome-extensions');
const { installChromeWebStore, loadAllExtensions, uninstallExtension } = require('electron-chrome-web-store');
const { pathToFileURL } = require('url');
const { Worker } = require('worker_threads');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const sites = require('./sites.js');
const { seal, open } = sites;

// Reklam engelleyicinin sayfaya enjekte ettiği scriptlet'ler bazı sitelerde hata verir; bu uygulamayı etkilemez
process.on('unhandledRejection', (e) => { if (!/Script failed to execute/.test(String(e))) console.error(e); });

const IDLE_MINS = [5, 15, 30, 60]; // seçilebilen otomatik kilit süreleri
const BAR_H = 88, SUB_H = 32;    // app.html üst kısım: 42 sekme şeridi + 46 araç çubuğu; yer imi/arama satırı açıksa +32
const GAP = 6;                  // bölünmüş ekranda ayraç kalınlığı (app.html'deki #divider ile aynı)
const PARTITION = 'persist:vault';
const HOME = 'https://www.google.com/';
const PAGES = ['general', 'address', 'performance', 'security', 'history', 'bookmarks', 'downloads', 'extensions', 'rss', 'adblock', 'password', 'about', 'tabs', 'sites'];
const OVERLAYS = ['drag', 'menu', 'resize', 'ask'];
const DARK = '#17161a';          // app.html'deki --page
const PANEL = path.join(__dirname, 'panel.html');
const PANEL_URL = pathToFileURL(PANEL).href;

// Uygulama adı Aegis. Eski veri klasörü (vault-browser) varsa ve yenisi yoksa tek seferlik Aegis'e taşınır;
// taşınamazsa eski klasör kullanılır, böylece şifre/oturumlar hiçbir durumda kaybolmaz.
app.setName('Aegis');
{
  const base = app.getPath('appData'), oldDir = path.join(base, 'vault-browser'), newDir = path.join(base, 'Aegis');
  try { if (fs.existsSync(oldDir) && !fs.existsSync(newDir)) fs.renameSync(oldDir, newDir); }
  catch (e) { console.error('veri klasörü taşınamadı, eski klasör kullanılacak:', e.message); }
  app.setPath('userData', fs.existsSync(newDir) || !fs.existsSync(oldDir) ? newDir : oldDir);
}

// Siteler sade Chrome User-Agent'ı görür (Electron/Aegis adı çıkarılır). İstisna Google girişi: Chrome taklidini
// "güvenli olmayabilir" diye reddediyor, Electron'un kendi kimliğini kabul ediyor (stablyai/orca#36519).
const ELECTRON_UA = app.userAgentFallback;
app.userAgentFallback = ELECTRON_UA.replace(/\s(Electron|Aegis)\/\S+/gi, '');
// Aynı sitenin alt alanları (img.x.com, x.com) bir sayılır
const siteOf = (u) => { try { const h = new URL(u).hostname; return getDomain(h) || h; } catch { return ''; } };
// İstek, açık sayfadan başka bir siteye mi gidiyor?
function isThird(d) {
  if (d.resourceType === 'mainFrame' || !(d.webContentsId > 0)) return false;
  const page = tabs.find((t) => t.view.webContents?.id === d.webContentsId)?.view.webContents.getURL();
  return !!page && /^https?:/i.test(page) && siteOf(page) !== siteOf(d.url);
}
const without = (h, name) => Object.fromEntries(Object.entries(h).filter(([k]) => k.toLowerCase() !== name));
// Siteye özel çerez kuralı: allow (hep tut), session (kapanınca sil), block (hiç kaydetme). Alt alanları da kapsar.
function ruleOf(host) {
  host = host.replace(/^\./, '');
  const k = Object.keys(settings.cookieRules).filter((x) => host === x || host.endsWith('.' + x)).sort((a, b) => b.length - a.length)[0];
  return k && settings.cookieRules[k];
}
function noCookie(d) {
  let rule;
  try { rule = ruleOf(new URL(d.url).hostname); } catch {}
  return rule === 'block' || (settings.noCookies3p && rule !== 'allow' && isThird(d));
}
function hookRequests(s) {
  // Betikle yazılan çerezler başlıktan geçmez
  s.cookies.on('changed', (_e, c, _cause, removed) => { if (!removed && ruleOf(c.domain) === 'block') s.cookies.remove(cookieUrl(c), c.name).catch(() => {}); });
  s.webRequest.onBeforeSendHeaders((d, cb) => {
    let h = d.requestHeaders;
    if (/^https:\/\/accounts\.(google|youtube)\.com\//.test(d.url)) h = { ...h, 'User-Agent': ELECTRON_UA };
    if (noCookie(d)) h = without(h, 'cookie');
    if (settings.gpc) h = { ...h, 'Sec-GPC': '1' };
    if (settings.noReferrer && d.resourceType === 'mainFrame' && d.method === 'GET' && h.Referer && siteOf(h.Referer) !== siteOf(d.url)) h = without(h, 'referer');
    cb({ requestHeaders: h });
  });
}
// Reklam engelleyici de yanıt başlıklarını dinler; ikisi tek dinleyicide birleşir
function hookResponses() {
  ses().webRequest.onHeadersReceived((d, cb) => {
    const done = (r = {}) => {
      const h = r.responseHeaders || d.responseHeaders;
      cb(h && noCookie(d) ? { ...r, responseHeaders: without(h, 'set-cookie') } : r);
    };
    if (settings.adblock && blocker) blocker.onHeadersReceived(d, done); else done();
  });
}

// Tek pencere: aynı veri klasörünü iki süreç birden kullanmasın. İkinci açılış mevcut pencereyi öne getirir.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', (_e, argv) => {
  fromApp(argv);
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

// Site verisi ancak Aegis'in süreçleri bitince şifrelenebilir: kilitlenince Aegis kilit ekranıyla yeniden başlar.
// Kilit ekranında gerekenleri eski süreç tek kullanımlık anahtarla şifreleyip bırakır; anahtar yalnızca yeni sürecin ortam değişkenindedir.
const handFile = path.join(app.getPath('userData'), 'restart.bin');
// shortcut: tam bu yarım saniyede başka programdan bağlantı açılırsa o süreç öne geçer, kilit kapanış sayılır (oturum çerezleri gider); sık yaşanırsa anahtar requestSingleInstanceLock verisiyle taşınabilir
let resumed = null;               // bu süreç kilitlenen Aegis'in devamı: { win, after, mine, downloads, waiting }
let hand = null;                  // bu süreç kilitlendi ve yeniden başlıyor: yeni sürece bırakılacaklar
if (app.hasSingleInstanceLock()) {
  const k = process.env.AEGIS_RESUME;
  delete process.env.AEGIS_RESUME;
  if (k) try { resumed = JSON.parse(open(Buffer.from(k, 'hex'), fs.readFileSync(handFile), 'restart').toString()); } catch (e) { console.error('kilit bilgisi okunamadı:', e.message); }
  try { fs.rmSync(handFile, { force: true }); } catch {}
}

let win, idleTimer;
let unlocked = false, fails = 0, blockedUntil = 0;
let usedAlt = false;                // bu oturum ikinci şifreyle mi açıldı (yalnızca bellekte)
let tabs = [], nextTab = 1, activeId = null;
let split = null;                 // [solId, sağId] veya null; boş bekleyen taraf null
let ratio = 0.5;                  // sol panelin payı (0.2 – 0.8)
const overlays = new Set();       // boş değilse web görünümleri gizli: menü / sürükleme / ayraç taşıma
const LANGS = { tr: {}, en: require('./lang.js').en };
const DEFAULTS = { lang: 'tr', adblock: true, adLevel: 'tracking', adOff: [], adFilters: '', startPage: false, bmBar: true, idleMin: 5, sleepMin: 15, sleepPinned: false, lazyTabs: true, fullUrl: false, urlComplete: true, volOn: false, volSites: {}, feeds: [], noCookies3p: false, noReferrer: true, lockClean: true, noJit: false, noWebgl: false, noWebgpu: false, smoothScroll: true, noWebrtc: false, gpc: false, lockQuitMin: 60, noHist: false, clearOnClose: false, cookieRules: {},
  theme: 'system', startArt: 'live', appIcon: 'logo', sealed: false, underline: false, dlDir: '', dlAsk: false, dlDelete: false, tabSwitch: false, extNext: false, tabMru: false, tabPreview: true, tabGroup: true, askClose: false, cookieOn: false, ownPins: ['ad', 'vol', 'cookie'], pinnedExts: [], histDays: 0, histLast: 0, histAll: false };
let subOpen = false;              // yer imi/arama satırı görünüyor mu (app.html bildirir)
let icons = {};                   // site -> simge; yalnızca geçmişteki siteler
let after = resumed && { ...DEFAULTS, ...resumed.after }; // kilitliyken gereken ayarlar (ötekiler kilitlenince unutulur)
let fresh = !resumed;             // bu açılışta kilit henüz hiç açılmadı
let opened = false;               // site verisinin oturumu bu süreçte açıldı; ondan önce Partitions/vault'a dokunulmaz
let packKey = null;               // kilitliyken bellekteki tek anahtar: yalnızca site arşivini şifreler
let tidied = null, opening = null; // yarım kalanların silinmesi, süren kilit açma
let bookmarks = [], history = [], settings = { ...DEFAULTS };
// Kilit açılmadan bilinmesi gereken, kişisel olmayan ayarlar: şifresiz prefs.json'da durur
const PREFS = ['lang', 'adblock', 'adLevel', 'startArt', 'appIcon', 'noJit', 'noWebgl', 'noWebgpu', 'smoothScroll'], STRICT = PREFS.slice(5);
const MARKS = ['logo', 'wreath', 'red', 'white', 'yellow', 'pink']; // Aegis'in simgesi: assets/<ad>-64.png ve -256.png
const prefsOf = (o) => Object.fromEntries(PREFS.filter((k) => typeof o[k] === typeof DEFAULTS[k] && (k !== 'appIcon' || MARKS.includes(o[k]))).map((k) => [k, o[k]]));
let early = [];                   // açılışta prefs.json'da bulunan ayarlar
let boot = {};                    // açılıştaki sıkı koruma ve kaydırma ayarları: değişiklik yeniden başlatınca geçerli olur
// Arayüz metnini seçili dile çevirir (lang.js)
const tr = (text, ...a) => (LANGS[settings.lang]?.[text] || text).replace(/\{(\d)\}/g, (_, i) => a[i]);
const downloads = resumed?.downloads || [];
let nextDl = 1 + Math.max(0, ...downloads.map((d) => d.id));
let closed = [];                  // son kapatılan sekmeler { url, i }, yalnızca bellekte
let exts = null, extLoad = null, unlockSeq = 0;

const ses = () => session.fromPartition(PARTITION);
const tab = (id) => tabs.find((t) => t.id === id);
const active = () => tab(activeId);
const opt = (k) => (after || settings)[k];
// Uyuyan sekme henüz hiç yüklenmemişse adresi yalnızca t.lazy bilir
const urlOf = (t) => t.lazy || t.view.webContents.getURL();
// Çift, başka sekmeye geçilince bozulmaz; yalnızca ikisinden biri etkinken yan yana görünür
const splitOn = () => !!split && split.includes(activeId);
const visible = () => (splitOn() ? split : [activeId]).map(tab).filter(Boolean);
const clampRatio = (r) => Math.min(0.8, Math.max(0.2, Number(r) || 0.5));

// ---------- şifre kasası ----------
const vaultFile = () => path.join(app.getPath('userData'), 'vault.json');
const readVault = () => { try { return JSON.parse(fs.readFileSync(vaultFile(), 'utf8')); } catch { return null; } };
// Kayıt: { salt, hash, alt }. 'alt' her zaman vardır (ikinci şifre yoksa rastgele): dosyaya bakan biri ikinci şifre olup olmadığını anlayamaz.
// 'key': veri anahtarının şifreyle sarılmış hâli. İkinci kayıtta rastgeledir ya da yalnızca kendi oturumunun anahtarını taşır: ana veriyi açamaz.
const randomRecord = () => ({ salt: crypto.randomBytes(16).toString('hex'), hash: crypto.randomBytes(64).toString('hex'), key: crypto.randomBytes(60).toString('hex') });
const verify = (pw, rec) => {
  try { return crypto.timingSafeEqual(hash(pw, Buffer.from(rec.salt, 'hex')), Buffer.from(rec.hash, 'hex')); } catch { return false; }
};
const saveVault = (v) => {
  const tmp = vaultFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(v), { mode: 0o600 });
  fs.renameSync(tmp, vaultFile());
};
const hash = (pw, salt) =>
  crypto.scryptSync(pw, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

// Şifreden sarma anahtarı. Kayıttaki 'hash'ten farklı bir tuzla türetilir: dosyadaki hash anahtarı ele vermez.
const wrapKey = (pw, salt) => crypto.scryptSync(pw, Buffer.concat([salt, Buffer.from('key')]), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
function newRecord(pw, key) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString('hex'), hash: hash(pw, salt).toString('hex'), key: key ? seal(wrapKey(pw, salt), key, 'key').toString('hex') : crypto.randomBytes(60).toString('hex') };
}
// Doğrulanmış şifreyle veri anahtarını açar. Eski kasada anahtar yoksa bir kez oluşturulur.
function dataKey(pw, v) {
  const rec = usedAlt ? v.alt : v, wrap = wrapKey(pw, Buffer.from(rec.salt, 'hex'));
  let key = null;
  try { key = open(wrap, Buffer.from(rec.key, 'hex'), 'key'); } catch {}
  if (key && v.alt?.key) return key;
  if (usedAlt) { key ||= wrap; if (v.key && v.alt.key) return key; } // ikinci oturum dosyada iz bırakmaz
  else { key ||= crypto.randomBytes(32); v.key = seal(wrap, key, 'key').toString('hex'); }
  v.key ||= randomRecord().key;
  v.alt ||= randomRecord();
  v.alt.key ||= randomRecord().key;
  saveVault(v);
  return key;
}
let dek = null;                   // veri anahtarı: yalnızca kilit açıkken bellekte

// ---------- kalıcı veri: geçici dosyaya yaz + yeniden adlandır (yarım yazılmış dosya kalmaz) ----------
const dataFile = (n) => path.join(app.getPath('userData'), n + '.json');
const MAGIC = Buffer.from('AEG1');
let sawPlain = false;             // eski, şifresiz dosya okundu: hemen şifreli yazılır
const loadJson = (n, fallback) => {
  try {
    let b = fs.readFileSync(dataFile(n));
    if (b.subarray(0, 4).equals(MAGIC)) b = open(dek, b.subarray(4), n); else sawPlain = true;
    const v = JSON.parse(b.toString('utf8'));
    return Array.isArray(fallback) ? (Array.isArray(v) ? v : fallback) : (v && typeof v === 'object' ? v : fallback);
  } catch { return fallback; }
};
const writing = {}, lastWrite = {};
let lastSession = '';
function writeAtomic(name, value, sync) {
  if (!dek) return; // kilitliyken bellek boştur: dosyaların üstüne yazılmaz
  const f = dataFile(name), body = JSON.stringify(value);
  if (name === 'session' && !sync) { if (body === lastSession) return; lastSession = body; }
  const n = lastWrite[name] = (lastWrite[name] || 0) + 1, data = Buffer.concat([MAGIC, seal(dek, Buffer.from(body), name)]);
  if (sync) {
    const tmp = f + '.sync';
    try {
      fs.writeFileSync(tmp, data);
      open(dek, fs.readFileSync(tmp).subarray(4), name); // açılamayan dosya sağlamın yerine geçmesin
      fs.renameSync(tmp, f);
    } catch (e) { console.error(`${name} kaydedilemedi:`, e.message); }
    return;
  }
  const tmp = f + '.tmp';
  writing[name] = (writing[name] || Promise.resolve())
    .then(async () => { await fs.promises.writeFile(tmp, data); if (lastWrite[name] === n) await fs.promises.rename(tmp, f); else await fs.promises.rm(tmp, { force: true }); })
    .catch((e) => console.error(`${name} kaydedilemedi:`, e.message));
}
let lastPrefs = '';
function savePrefs() {
  const body = JSON.stringify(prefsOf(settings)), f = dataFile('prefs');
  if (body === lastPrefs) return;
  try { fs.writeFileSync(f + '.tmp', body); fs.renameSync(f + '.tmp', f); lastPrefs = body; } catch (e) { console.error('prefs kaydedilemedi:', e.message); }
}
// Uygulama açılırken: eski sürümden geçişte ayarlar henüz şifresiz settings.json'dadır
const plain = prefsOf(fs.existsSync(dataFile('prefs')) ? loadJson('prefs', {}) : loadJson('settings', {}));
settings = { ...DEFAULTS, ...plain };
early = Object.keys(plain);
boot = Object.fromEntries(STRICT.map((k) => [k, settings[k] === true]));
if (boot.noJit) app.commandLine.appendSwitch('js-flags', '--jitless');
if (!boot.smoothScroll) app.commandLine.appendSwitch('disable-smooth-scrolling');
if (boot.noWebgpu) app.commandLine.appendSwitch('disable-features', 'WebGPUService');

let savedSession = null;
function loadData() {
  sawPlain = false;
  bookmarks = loadJson('bookmarks', []);
  history = loadJson('history', []);
  icons = loadJson('icons', {});
  const kept = loadJson('settings', {});
  settings = { ...DEFAULTS, ...kept, ...prefsOf(settings) };
  // prefs.json'a bu sürümde eklenen ayar orada henüz yoksa şifreli dosyadaki geçerli
  for (const k of PREFS) if (!early.includes(k) && k in kept) settings[k] = kept[k];
  early = PREFS;
  savedSession = fresh && settings.noHist ? null : loadJson('session', null);
  nativeTheme.themeSource = settings.theme;
  savePrefs();
  if (!sawPlain) return;
  for (const n of ['history', 'bookmarks', 'settings', 'icons']) writeAtomic(n, stores[n](), true);
  if (savedSession) writeAtomic('session', savedSession, true);
  for (const n of ['history', 'bookmarks', 'settings', 'session']) fs.rmSync(dataFile(n) + '.tmp', { force: true });
}
function saveAll() {
  if (!dek) return;
  for (const k of Object.keys(timers)) clearTimeout(timers[k]);
  for (const n of ['history', 'bookmarks', 'settings', 'icons']) writeAtomic(n, stores[n](), true);
  const snap = snapshot();
  if (snap) writeAtomic('session', snap, true); // kilitten sonra açınca kaldığın yerden devam
}
// Kilitlenince kişisel veriler ve anahtar bellekten bırakılır
function forget() {
  dek?.fill(0); dek = null;
  after = settings;
  history = []; icons = {}; bookmarks = []; savedSession = null; lastSession = '';
  settings = { ...DEFAULTS, ...prefsOf(settings) };
}
// Aegis'ten kopyalanan metin: yalnızca özeti tutulur, başka programdan kopyalanana dokunulmaz
let copied = '';
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const markCopy = () => setTimeout(async () => { const t = await clipboard.readText().catch(() => ''); if (t) copied = sha(t); }, 200);
const copyText = (t) => { clipboard.writeText(t).catch(() => {}); copied = sha(t); };
let cleaning = null;              // süren pano temizliği: uygulama kapanmadan bitmeli
function cleanUp() {
  if (!settings.lockClean) return;
  const mine = copied;
  if (mine) cleaning = Promise.race([clipboard.readText().then((t) => { if (sha(t) === mine) clipboard.clear(); }), new Promise((r) => setTimeout(r, 1000))]).catch(() => {}).finally(() => { cleaning = null; });
  copied = ''; closed = [];
  ses().clearHostResolverCache().catch(() => {});
}
const stores = { icons: () => { const keep = new Set(history.map((h) => hostOf(h.url))); return icons = Object.fromEntries(Object.entries(icons).filter(([h]) => keep.has(h))); }, history: () => history, bookmarks: () => bookmarks, session: () => snapshot(), settings: () => settings };
const timers = {};
function persist(name) {
  if (name === 'settings') savePrefs();
  clearTimeout(timers[name]);
  timers[name] = setTimeout(() => { const v = stores[name](); if (v) writeAtomic(name, v, false); }, 1000);
}

function addHistory(u, title) {
  if (settings.noHist) return;
  if (!/^https?:/i.test(u) || history[0]?.url === u) return;
  history.unshift({ url: u, title: title || '', t: Date.now() });
  if (history.length > 5000) history.length = 5000;
  persist('history');
}

const cookieUrl = (c) => `http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path}`;

// Yıldız / Ctrl+D: sayfayı ekler ve düzenleme kutusunu açar. Zaten ekliyse yalnızca kutuyu açar.
function bookmarkPage() {
  const a = active(), u = a?.view.webContents.getURL();
  if (!u || !/^https?:/i.test(u)) return;
  let b = bookmarks.find((x) => x.url === u);
  const added = !b;
  if (added) {
    b = { url: u, title: a.view.webContents.getTitle(), t: Date.now() };
    if (a.favicon) b.icon = smallIcon(a.favicon);
    bookmarks.unshift(b);
    persist('bookmarks');
    pushStateNow(); // kutu açılırken yer imi listede olmalı
  }
  win.webContents.focus();
  win.webContents.send('app:bm-edit', b.t, added);
}
function bookmarkOp(op, id, arg) {
  if (op === 'hidebar') return void setSetting({ k: 'bmBar', v: false });
  if (op === 'openfolder') return void bookmarks.filter((b) => b.folder === id).slice(0, 30).forEach((b) => createTab(b.url, { activate: false }));
  if (op === 'unfolder') for (const b of bookmarks) { if (b.folder === id) delete b.folder; }
  else {
    const b = bookmarks.find((x) => x.t === id);
    if (!b) return;
    if (op === 'open') return void createTab(b.url, { activate: false });
    if (op === 'split') {
      const side = splitOn() && !split[0] ? 'left' : 'right';
      if (!splitOn()) split = [activeId, null]; // açık sayfa yanda kalır
      return doSplit(createTab(b.url, { activate: false }).id, side);
    }
    if (op === 'copy') return copyText(b.url);
    if (op === 'del') bookmarks = bookmarks.filter((x) => x !== b);
    else if (op === 'save' && typeof arg?.title === 'string' && typeof arg.folder === 'string') {
      b.title = arg.title.trim().slice(0, 300) || b.url;
      const f = arg.folder.trim().slice(0, 60);
      if (f) b.folder = f; else delete b.folder;
    } else return;
  }
  persist('bookmarks');
  pushState();
}
// Simgeler yer imiyle birlikte saklanır; büyükler 32 piksele küçültülür
function smallIcon(d) {
  if (d.length < 6000) return d;
  const img = nativeImage.createFromDataURL(d);
  if (!img.isEmpty()) return img.resize({ width: 32, height: 32, quality: 'best' }).toDataURL();
  return d.length < 60000 ? d : '';
}
function bookmarkIcon(url, d) {
  const h = hostOf(url);
  if (!d || !h) return;
  const icon = smallIcon(d);
  if (!settings.noHist && icons[h] !== icon) { icons[h] = icon; persist('icons'); }
  let changed = false;
  // Aynı sitedeki diğer yer imlerinin yalnızca eksik simgesi doldurulur
  for (const b of bookmarks) if (b.icon !== icon && (b.url === url || (!b.icon && hostOf(b.url) === h))) { b.icon = icon; changed = true; }
  if (changed) { persist('bookmarks'); pushState(); }
}
// Simgesi olmayan eski yer imleri: sitenin kendi favicon'u bir kez, çerezsiz istenir
async function fillIcons() {
  const need = new Map(bookmarks.filter((b) => b.icon === undefined).map((b) => [hostOf(b.url), b.url]));
  for (const [h, url] of need) {
    const d = await favData(new URL('/favicon.ico', url).href, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
    if (!unlocked) return;
    if (d) bookmarkIcon(url, d);
    for (const b of bookmarks) if (b.icon === undefined && hostOf(b.url) === h) b.icon = '';
  }
  if (need.size) persist('bookmarks');
}

// ---------- oturumu hatırla ----------
function snapshot() {
  if (!unlocked) return null;
  const ts = tabs.filter((t) => !t.internal && /^https?:/i.test(urlOf(t)));
  if (!tabs.length) return null;
  const idx = (id) => ts.findIndex((t) => t.id === id);
  const sp = split && split.every((i) => idx(i) >= 0) ? split.map(idx) : null;
  return { urls: ts.map(urlOf), titles: ts.map((t) => t.title), icons: ts.map((t) => (t.favicon ? smallIcon(t.favicon) : '')), pinned: ts.map((t) => t.pinned), active: Math.max(0, idx(activeId)), split: sp, ratio,
    groups: [...groups].map(([id, g]) => ({ ...g, tabs: ts.flatMap((t, i) => (t.group === id ? [i] : [])) })).filter((g) => g.tabs.length) };
}

function restore(snap) {
  const urls = Array.isArray(snap?.urls) ? snap.urls.slice(0, 30) : [];
  const ok = urls.length && urls.every((u) => typeof u === 'string' && /^https?:/i.test(u));
  if (!ok) return newTab();
  // Ayar açıksa yalnızca açık olan ve sabitlenmiş sekmeler hemen yüklenir; ötekiler tıklanınca
  const str = (x) => (typeof x === 'string' ? x : '');
  const made = urls.map((u, i) => {
    const pinned = snap.pinned?.[i] === true;
    return createTab(u, { activate: false, pinned, lazy: settings.lazyTabs && (!pinned || settings.sleepPinned) && { title: str(snap.titles?.[i]), icon: /^data:image\//.test(str(snap.icons?.[i])) ? snap.icons[i] : '' } });
  });
  const sp = snap.split;
  if (Array.isArray(sp) && sp.length === 2 && sp[0] !== sp[1] && made[sp[0]] && made[sp[1]]) {
    split = sp.map((i) => made[i].id);
    ratio = clampRatio(snap.ratio);
  }
  for (const g of Array.isArray(snap.groups) ? snap.groups : []) {
    const id = nextGroup++;
    groups.set(id, { name: str(g?.name).slice(0, 40), color: COLORS.includes(g?.color) ? g.color : COLORS[0], closed: g?.closed === true });
    for (const i of Array.isArray(g?.tabs) ? g.tabs : []) if (made[i]) made[i].group = id;
  }
  sortPins();
  const act = made[snap.active] ?? made[0];
  activate(act.id);
}

// ---------- adres çubuğu girdisi ----------
function toUrl(s) {
  s = String(s || '').trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s && !/\s/.test(s)) {
    try {
      const host = new URL('https://' + s).hostname;
      if (/^(localhost|(\d{1,3}\.){3}\d{1,3})$/i.test(host)) return 'http://' + s;
      if (/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(host)) return 'https://' + s;
    } catch {}
  }
  return 'https://www.google.com/search?q=' + encodeURIComponent(s);
}

// Favikonları kasa oturumundan çekip data: URL olarak arayüze veriyoruz; arayüz ağa çıkmıyor.
const favCache = new Map();
async function favData(u, init) {
  if (favCache.has(u)) return favCache.get(u);
  let d = '';
  try {
    const r = await ses().fetch(u, init);
    const type = (r.headers.get('content-type') || '').split(';')[0];
    const buf = Buffer.from(await r.arrayBuffer());
    if (r.ok && /^image\//.test(type) && buf.length < 200000) d = `data:${type};base64,${buf.toString('base64')}`;
  } catch {}
  favCache.set(u, d);
  return d;
}

// ---------- yerleşim ----------
function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const y = win.isFullScreen() ? 0 : BAR_H + (subOpen ? SUB_H : 0), ch = Math.max(0, h - y);
  const full = tabs.find((t) => t.fs); // video vb. tam ekran: yalnızca o sekme
  const shown = new Map();
  if (!overlays.size) {
    if (full) shown.set(full.id, { x: 0, y: 0, width: w, height: h });
    else if (splitOn()) {
      const lw = Math.round(w * ratio) - GAP / 2;
      shown.set(split[0], { x: 0, y, width: lw, height: ch });
      shown.set(split[1], { x: lw + GAP, y, width: w - lw - GAP, height: ch });
    } else if (activeId) {
      shown.set(activeId, { x: 0, y, width: w, height: ch });
    }
  }
  for (const t of tabs) {
    const b = shown.get(t.id);
    t.view.setVisible(!!b);
    if (b) { t.view.setBounds(b); wake(t); t.seen = Date.now(); }
  }
}

function setOverlay(name, on) {
  if (!OVERLAYS.includes(name)) return;
  const was = overlays.size;
  if (on) overlays.add(name); else overlays.delete(name);
  if (was !== overlays.size) layout();
}

let stateTimer = null;
function pushState() {
  stateTimer ||= setTimeout(pushStateNow, 40);
}
function pushStateNow() {
  clearTimeout(stateTimer);
  stateTimer = null;
  if (!win || win.isDestroyed() || !unlocked) return;
  persist('session');
  const a = active();
  const wc = a?.view.webContents;
  const url = a && !a.internal ? urlOf(a) : '';
  win.webContents.send('app:state', {
    tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.internal ? '' : urlOf(t), asleep: !!t.asleep, favicon: t.favicon, loading: t.loading,
      pinned: t.pinned, audible: t.view.webContents.isCurrentlyAudible(), muted: t.view.webContents.isAudioMuted(), vol: t.vol || null, group: t.group || null })),
    groups: [...groups].map(([id, g]) => ({ id, ...g })),
    tabGroup: settings.tabGroup, tabPreview: settings.tabPreview, cookieOn: settings.cookieOn, ownPins: settings.ownPins,
    volOn: settings.volOn,
    feeds: a?.feeds || [],
    volSaved: settings.volSites?.[hostOf(url)] || 0,
    active: activeId,
    split,
    splitOn: splitOn(),
    ratio,
    url,
    loading: !!a?.loading,
    zoom: wc ? Math.round(wc.getZoomFactor() * 100) : 100,
    bookmarked: !!url && bookmarks.some((b) => b.url === url),
    bookmarks: bookmarks.slice(0, 200).map((b) => ({ t: b.t, title: b.title || b.url, url: b.url, icon: b.icon || '', folder: b.folder || '' })),
    canBack: !!wc && wc.navigationHistory.canGoBack(),
    canForward: !!wc && wc.navigationHistory.canGoForward(),
    bmBar: settings.bmBar,
    site: /^https?:/i.test(url) ? { secure: /^https:/i.test(url), used: [...decided].some(([k, ok]) => ok && k.startsWith(siteKey(url) + '|')), cap: a.cap || null } : null,
    fullUrl: settings.fullUrl,
    pinnedExts: settings.pinnedExts,
  });
  pushBlocked();
}

function activate(id) {
  const t = tab(id);
  if (!t) return;
  const prev = active();
  if (prev && prev.id !== id) {
    prev.view.webContents.stopFindInPage('clearSelection');
    win.webContents.send('app:find-close');
    if (prev.fs) prev.view.webContents.executeJavaScript('document.exitFullscreen()').catch(() => {});
  }
  if (split && !split.includes(id) && split.includes(null)) split = null; // boş taraf doldurulmadan vazgeçildi
  if (prev && prev.id !== id) shoot(prev);
  activeId = id;
  if (groups.has(t.group)) groups.get(t.group).closed = false;
  if (!mru) t.used = ++useSeq;
  showTip(null);
  layout();
  t.view.webContents.focus();
  exts?.selectTab(t.view.webContents);
  pushStateNow(); // tıklanan sekme beklemeden öne çıksın
}

// ---------- sekme önizlemesi ----------
// Sekmeden ayrılırken küçük bir görüntüsü alınır; yalnızca bellekte, sekmeyle birlikte gider
function shoot(t) {
  if (!settings.tabPreview || t.internal || t.asleep || !t.view.getVisible()) return;
  t.view.webContents.capturePage().then((img) => { if (!img.isEmpty()) t.thumb = 'data:image/jpeg;base64,' + img.resize({ width: 480 }).toJPEG(72).toString('base64'); }).catch(() => {});
}
let tip = null, tipSeq = 0;
function showTip(id, x) {
  const n = ++tipSeq, t = id !== null && unlocked && settings.tabPreview && !overlays.size && !win.isFullScreen() && tab(id);
  if (!t) return void tip?.setVisible(false);
  if (!tip) {
    tip = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } });
    tip.setBackgroundColor('#00000000');
    tip.setVisible(false);
    tip.webContents.loadFile(path.join(__dirname, 'tip.html'));
  }
  const img = t.id === activeId || t.internal ? '' : t.thumb || '', w = 264, [cw] = win.getContentSize(), was = tip.getVisible();
  const d = { title: t.title || urlOf(t), host: t.internal ? 'Aegis' : hostOf(urlOf(t)), note: t.asleep ? tr('Uyuyor, tıklayınca yüklenir') : '', img, was };
  tip.webContents.executeJavaScript(`show(${JSON.stringify(d)})`).then((h) => {
    if (n !== tipSeq || !unlocked || win.isDestroyed()) return;
    if (!was) win.contentView.addChildView(tip); // en üste
    // Açıkken başka sekmeye geçilince oraya kayar. Süresiz konum verilirse yarım kalan kayma onu sonradan eski yerine götürür
    tip.setBounds({ x: Math.max(4, Math.min(Math.round(Number(x) || 0), cw - w - 4)), y: 42, width: w, height: Math.min(260, Math.ceil(h)) }, { animate: { duration: was && !systemPreferences.getAnimationSettings().prefersReducedMotion ? 140 : 1, easing: 'ease-out' } });
    tip.setVisible(true);
  }).catch(() => {});
}

// ---------- sekme grupları ----------
const COLORS = ['#ffe01b', '#ff8a4c', '#7db4ff', '#7fd88f', '#ff9ac1', '#c3a6ff'];
const groups = new Map();         // kimlik -> { name, color, closed }
let nextGroup = 1;
// Grubun sekmeleri hep bitişik durur; sabit sekme gruba girmez, boş grup silinir
function tidyGroups() {
  for (const t of tabs) if (t.pinned || !groups.has(t.group)) t.group = null;
  for (const id of [...groups.keys()]) {
    const m = tabs.filter((t) => t.group === id);
    if (!m.length) { groups.delete(id); continue; }
    const at = tabs.indexOf(m[0]);
    tabs = tabs.filter((t) => t.group !== id);
    tabs.splice(at, 0, ...m);
  }
}
const withPair = (t) => (split?.includes(t.id) ? split.map(tab).filter(Boolean) : [t]);
function groupTab(id, onto) {
  const t = tab(id), o = tab(onto);
  if (!t || !o || t.pinned || o.pinned) return null;
  const made = !groups.has(o.group), g = made ? nextGroup++ : o.group;
  if (made) groups.set(g, { name: '', color: COLORS.find((c) => ![...groups.values()].some((x) => x.color === c)) || COLORS[0], closed: false });
  const own = withPair(t), there = withPair(o);
  for (const x of [...own, ...there]) x.group = g;
  if (t !== o && !there.includes(t)) {
    tabs = tabs.filter((x) => !own.includes(x));
    tabs.splice(tabs.indexOf(there.at(-1)) + 1, 0, ...own);
  }
  sortPins();
  pushStateNow();
  return { id: g, made };
}
function groupDo(op, id, a) {
  const g = groups.get(id), list = tabs.filter((t) => t.group === id);
  if (!g) return;
  if (op === 'toggle') {
    if (!g.closed && list.some((t) => t.id === activeId)) {
      const i = tabs.indexOf(list[0]), next = tabs.slice(i).find((t) => t.group !== id) || tabs.slice(0, i).findLast((t) => t.group !== id);
      if (next) activate(next.id); else newTab();
    }
    g.closed = !g.closed;
  } else if (op === 'save' && typeof a?.name === 'string') {
    g.name = a.name.trim().slice(0, 40);
    if (COLORS.includes(a.color)) g.color = a.color;
  } else if (op === 'ungroup') groups.delete(id);
  else if (op === 'newtab') newTab().group = id;
  else if (op === 'close') return closeMany(list);
  tidyGroups();
  pushState();
}

// ---------- başka uygulamalardan gelen bağlantılar ----------
let waiting = resumed?.waiting || []; // kilitliyken gelenler, kilit açılınca açılır
function fromApp(argv) {
  waiting.push(...argv.slice(1).filter(isWeb));
  if (unlocked && !fresh) openWaiting();
}
function openWaiting() {
  for (const u of waiting.splice(0, 20)) {
    const a = active(), t = createTab(u);
    if (!settings.extNext || !a) continue;
    tabs.splice(tabs.indexOf(t), 1);
    tabs.splice(tabs.indexOf(withPair(a).at(-1)) + 1, 0, t);
    t.group = a.group;
    sortPins();
    pushState();
  }
}
// Windows'a "Aegis bir tarayıcıdır" kaydını yazar (yalnızca bu kullanıcı) ve seçim ekranını açar; seçimi Windows kullanıcıya bırakır
async function registerBrowser(name = 'Aegis') {
  const exe = app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${__dirname}"`, cls = `HKCU\\Software\\Classes\\${name}HTML`, root = `Software\\Clients\\StartMenuInternet\\${name}`, cap = `HKCU\\${root}\\Capabilities`;
  const add = (key, v, data) => new Promise((ok, no) => execFile('reg.exe', ['add', key, ...(v ? ['/v', v] : ['/ve']), '/d', data, '/f'], { windowsHide: true }, (e) => (e ? no(e) : ok())));
  await add(cls, '', name + ' Web');
  await add(cls + '\\DefaultIcon', '', `${process.execPath},0`);
  await add(cls + '\\shell\\open\\command', '', exe + ' "%1"');
  await add('HKCU\\' + root, '', name);
  await add('HKCU\\' + root + '\\shell\\open\\command', '', exe);
  await add(cap, 'ApplicationName', name);
  await add(cap, 'ApplicationDescription', name);
  for (const p of ['http', 'https']) await add(cap + '\\URLAssociations', p, name + 'HTML');
  await add('HKCU\\Software\\RegisteredApplications', name, root + '\\Capabilities');
}

// ---------- uyuyan sekmeler ----------
// Uzun süredir bakılmayan sekmenin sayfa süreci kapatılır; sekme, adresi ve geri/ileri geçmişi durur, tıklanınca yeniden yüklenir.
function canSleep(t) {
  const wc = t.view.webContents;
  return !t.asleep && !t.internal && (!t.pinned || settings.sleepPinned) && !t.loading && !t.typed && !t.keep && !t.fs
    && /^https?:/i.test(urlOf(t)) && !wc.isCurrentlyAudible() && !wc.isDevToolsOpened() && (t.vol || !wc.isBeingCaptured());
}
const pidsOf = (t) => { try { return t.asleep ? [] : t.view.webContents.mainFrame.framesInSubtree.map((f) => f.osProcessId); } catch { return []; } };
function sleepTabs() {
  if (!unlocked) return;
  const now = Date.now();
  for (const t of visible()) t.seen = now;
  if (!settings.sleepMin) return;
  let list = tabs.filter((t) => now - t.seen >= settings.sleepMin * 60000 && !visible().includes(t) && canSleep(t));
  // Aynı sitenin sekmeleri tek süreci paylaşabilir: uyanık bir sekmenin kullandığı süreç kapatılmaz
  for (let n = -1; n !== list.length;) {
    n = list.length;
    const busy = new Set(tabs.filter((t) => !list.includes(t)).flatMap(pidsOf));
    list = list.filter((t) => !busy.has(t.view.webContents.getOSProcessId()));
  }
  for (const t of list) t.asleep = true;
  for (const t of list) if (!t.view.webContents.isCrashed()) t.view.webContents.forcefullyCrashRenderer();
  if (list.length) pushState();
}
setInterval(sleepTabs, 60 * 1000);
function wake(t) {
  if (!t.asleep) return;
  t.asleep = false;
  t.seen = Date.now();
  t.view.setBackgroundColor(DARK);
  if (t.lazy) t.view.webContents.loadURL(t.lazy).catch(() => {}); else t.view.webContents.reload();
}

// ---------- sekmeler ----------
let addingTab = false;
const whiten = (t) => { if (tabs.includes(t)) t.view.setBackgroundColor('#ffffff'); }; // zemin rengi vermeyen sayfalar okunaklı kalsın
const webrtc = (wc) => wc.setWebRTCIPHandlingPolicy(settings.noWebrtc ? 'disable_non_proxied_udp' : 'default');
function linkCss(t) {
  const wc = t.view.webContents;
  if (t.css) wc.removeInsertedCSS(t.css).catch(() => {});
  t.css = null;
  if (settings.underline && !t.internal) wc.insertCSS('a:any-link { text-decoration-line:underline !important; }', { cssOrigin: 'user' }).then((k) => { t.css = k; }).catch(() => {});
}
function createTab(url, opts = {}) {
  const view = new WebContentsView(opts.adopt || {
    webPreferences: {
      partition: PARTITION,
      webgl: !boot.noWebgl,
      additionalArguments: [...(settings.noReferrer ? ['--aegis-noref'] : []), ...(settings.gpc ? ['--aegis-gpc'] : [])],
      plugins: true, // yerleşik PDF görüntüleyici
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  const t = { id: nextTab++, view, internal: !!opts.page, title: '', favicon: '', loading: false, fs: false, pinned: !!opts.pinned, blocked: new Map(), seen: Date.now() };
  if (opts.lazy) Object.assign(t, { asleep: true, lazy: url, host: hostOf(url), title: opts.lazy.title, favicon: opts.lazy.icon });
  tabs.push(t);
  if (!opts.adopt) view.setBackgroundColor(DARK); // sayfa gelene kadar beyaz parlamasın; ilk çizimde whiten() beyaza çevirir
  win.contentView.addChildView(view);

  const wc = view.webContents;
  webrtc(wc);
  // Açılan pencere sekme olur; window.opener korunur, yoksa "Google ile giriş" gibi pencereler sonucu geri iletemez
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (!/^(https?:|about:blank$|$)/i.test(url)) return { action: 'deny' };
    const activate = settings.tabSwitch || disposition !== 'background-tab';
    return {
      action: 'allow',
      outlivesOpener: true,
      createWindow: ({ webContents, webPreferences }) =>
        createTab(url || 'about:blank', { activate, adopt: webContents && { webContents, webPreferences } }).view.webContents,
    };
  });
  wc.on('destroyed', () => { if (unlocked && tab(t.id)) closeTab(t.id); }); // sayfa kendini window.close() ile kapattı
  wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) { t.blocked.clear(); pushBlocked(); } });
  wc.on('enter-html-full-screen', () => { t.fs = true; layout(); });
  wc.on('leave-html-full-screen', () => { t.fs = false; layout(); });
  wc.on('audio-state-changed', pushState);
  wc.on('zoom-changed', (_e, dir) => zoom(wc, dir === 'in' ? 1 : -1));
  // Electron, sayfa "ayrılma" dediğinde gezinmeyi sessizce iptal eder; Chrome gibi soralım
  wc.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, { type: 'question', message: tr('Bu sayfadan ayrılmak istiyor musun?'), detail: tr('Yaptığın değişiklikler kaydedilmemiş olabilir.'), buttons: [tr('Ayrıl'), tr('Kal')], defaultId: 0, cancelId: 1, noLink: true });
    if (r === 0) e.preventDefault();
  });
  wc.on('will-navigate', (e, u) => { if (!/^https?:/i.test(u)) e.preventDefault(); });
  wc.on('before-input-event', hotkey);
  wc.on('context-menu', (_e, p) => {
    const items = [];
    if (/^https?:/i.test(p.linkURL)) {
      items.push({ label: tr('Bağlantıyı yeni sekmede aç'), click: () => createTab(p.linkURL, { activate: settings.tabSwitch }) },
                 { label: tr('Bağlantı adresini kopyala'), click: () => copyText(p.linkURL) }, { type: 'separator' });
    }
    if (/^https?:/i.test(p.linkURL)) items.push({ label: tr('Varsayılan tarayıcıda aç'), click: () => openExternal(p.linkURL) });
    if (p.mediaType === 'image' && /^https?:/i.test(p.srcURL)) {
      items.push({ label: tr('Resmi yeni sekmede aç'), click: () => createTab(p.srcURL, { activate: settings.tabSwitch }) },
                 { label: tr('Resmi kaydet'), click: () => wc.downloadURL(p.srcURL) },
                 { label: tr('Resmi kopyala'), click: () => wc.copyImageAt(p.x, p.y) },
                 { label: tr('Resim adresini kopyala'), click: () => copyText(p.srcURL) }, { type: 'separator' });
    }
    if (p.misspelledWord) {
      for (const w of p.dictionarySuggestions) items.push({ label: w, click: () => wc.replaceMisspelling(w) });
      items.push({ label: tr('Sözlüğe ekle'), click: () => ses().addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
    }
    const sel = p.selectionText.trim();
    if (sel) items.push({ label: tr('Google\'da ara: "{0}"', (sel.length > 30 ? sel.slice(0, 30) + '…' : sel).replace(/&/g, '&&')), click: () => createTab('https://www.google.com/search?q=' + encodeURIComponent(sel)) });
    if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' });
    else if (p.selectionText) items.push({ role: 'copy' }, { type: 'separator' });
    if (!t.internal) {
      items.push({ label: tr('Geri'), enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
                 { label: tr('İleri'), enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
                 { label: tr('Yenile'), click: () => wc.reload() }, { type: 'separator' },
                 { label: tr('Farklı kaydet…'), click: () => savePage(wc) },
                 { label: tr('Yazdır…'), click: () => wc.print() },
                 { label: tr('Sayfa kaynağını görüntüle'), click: () => viewSource(wc) }, { type: 'separator' });
    }
    const extItems = exts?.getContextMenuItems(wc, p) || [];
    if (extItems.length) items.push(...extItems, { type: 'separator' });
    if (!t.internal) items.push({ label: tr('Bu sayfayı varsayılan tarayıcıda aç'), click: () => openExternal(wc.getURL()) });
    items.push({ label: tr('İncele'), click: () => { wc.inspectElement(p.x, p.y); if (wc.isDevToolsOpened()) wc.devToolsWebContents?.focus(); } });
    Menu.buildFromTemplate(items).popup({ window: win });
  });
  wc.on('found-in-page', (_e, r) => {
    if (t.id === activeId && r.finalUpdate) win.webContents.send('app:found', { n: r.activeMatchOrdinal, total: r.matches });
  });
  wc.on('page-title-updated', (_e, title) => {
    t.title = title;
    if (history[0]?.url === wc.getURL()) { history[0].title = title; persist('history'); }
    pushState();
  });
  wc.on('page-favicon-updated', (_e, icons) => {
    const u = icons.find((i) => /^https?:/i.test(i));
    const page = wc.getURL();
    if (u) favData(u).then((d) => { t.favicon = d; pushState(); bookmarkIcon(page, d); });
  });
  wc.on('media-started-playing', () => { if (t.vol) syncVol(); }); // uykudan dönen sekmenin sesi yeniden bağlanır
  wc.on('did-start-loading', () => { t.loading = true; t.asleep = false; pushState(); });
  wc.on('did-stop-loading', () => { t.loading = false; pushState(); });
  wc.on('dom-ready', () => { setTimeout(whiten, 600, t); findFeeds(t); t.css = null; linkCss(t); });
  wc.on('did-navigate', (_e, u) => {
    t.internal = u.startsWith('file:');
    // Yenilemede Chromium simgeyi yeniden bildirmez: yalnızca site değişince silinir
    if (hostOf(u) !== t.host) { t.favicon = ''; t.keep = false; }
    t.lazy = ''; t.thumb = ''; t.cap = null; t.feeds = []; t.typed = false; t.path = u.split(/[?#]/)[0];
    t.host = hostOf(u);
    addHistory(u, wc.getTitle());
    pushState();
  });
  wc.on('did-navigate-in-page', (_e, u, isMain) => {
    if (!isMain || t.internal) return;
    if (u.split(/[?#]/)[0] !== t.path) { t.path = u.split(/[?#]/)[0]; t.typed = false; } // başka sayfaya geçildi, yazılan gitti
    addHistory(u, wc.getTitle());
    pushState();
  });

  addingTab = true; // kütüphane eklenen sekmeyi seçmeye kalkar; hangi sekmenin açılacağına burada karar verilir
  try { exts?.addTab(wc, win); } finally { addingTab = false; }
  if (opts.page) wc.loadFile(PANEL, { hash: opts.page });
  else if (!opts.adopt && !opts.lazy) wc.loadURL(url);
  if (opts.activate === false) { layout(); pushState(); } else activate(t.id);
  return t;
}

// Yeni sekme: ayara göre Google ya da Aegis başlangıç sayfası (imleç adres çubuğunda)
function newTab() {
  if (!settings.startPage) return createTab(HOME);
  const t = createTab(null, { page: 'start' });
  // Sayfa yüklenirken odağı geri alır; bu yüzden odak yükleme bitince verilir
  t.view.webContents.once('did-finish-load', () => {
    if (t.id !== activeId || win.isFullScreen()) return;
    win.webContents.focus();
    win.webContents.send('app:focus-url');
  });
  return t;
}
const isStart = (t) => t.internal && t.view.webContents.getURL() === PANEL_URL + '#start';

// Birden çok sekme birlikte kapanacaksa (ayar açıksa) önce sorulur
const sureMany = async (n) => !settings.askClose || n < 2 || ask({ title: tr('{0} sekme kapatılsın mı?', n), yes: tr('Kapat'), now: true });
async function closeMany(list) {
  list = list.filter((x) => !x.pinned);
  if (await sureMany(list.length)) for (const x of list) closeTab(x.id);
}

function closeTab(id) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0 || win.isDestroyed()) return;
  const [t] = tabs.splice(i, 1);
  if (t.fs) win.setFullScreen(false);
  win.contentView.removeChildView(t.view);
  const wc = t.view.webContents;
  if (wc && !wc.isDestroyed()) {
    if (/^https?:/i.test(urlOf(t))) closed = [...closed, { url: urlOf(t), i }].slice(-25);
    wc.close();
  }
  if (split && split.includes(id)) { if (activeId === id) activeId = split.find((x) => x !== id); split = null; }
  tidyGroups();
  if (activeId === id) activeId = null;
  if (!activeId) activeId = (tabs[i] || tabs[i - 1])?.id ?? null;
  if (!tabs.length) newTab();
  else activate(activeId);
}

// Kilit/sıfırlama: liste önce boşalır, yoksa kapanan her görünüm "destroyed" ile yeni sekme açtırır
function dropTabs() {
  const old = tabs;
  tabs = []; activeId = null; split = null; overlays.clear(); groups.clear(); mru = null;
  if (tip) { win.contentView.removeChildView(tip); tip.webContents?.close(); tip = null; }
  pendingAsk?.done(false);
  for (const t of old) { win.contentView.removeChildView(t.view); t.view.webContents?.close(); }
  for (const w of BrowserWindow.getAllWindows()) if (w !== win) w.destroy(); // açık eklenti penceresi
  if (win.isFullScreen()) win.setFullScreen(false);
}

function reopenTab() {
  const c = closed.pop();
  if (!c) return;
  createTab(c.url);
  tabs.splice(c.i, 0, tabs.pop());
  sortPins();
  pushState();
}

// Sabit sekmeler hep solda durur
function sortPins() {
  tabs.sort((a, b) => b.pinned - a.pinned);
  joinPair();
  tidyGroups();
}
// Yan yana açılan iki sekme şeritte de bitişik durur (sağdaki, soldakinin hemen ardında)
function joinPair() {
  const [l, r] = (split || []).map(tab);
  if (!l || !r) return;
  if (l.pinned !== r.pinned) { l.pinned = r.pinned = false; tabs.sort((a, b) => b.pinned - a.pinned); }
  r.group = l.group;
  tabs.splice(tabs.indexOf(r), 1);
  tabs.splice(tabs.indexOf(l) + 1, 0, r);
}

function orderTabs(ids, moved) {
  if (!Array.isArray(ids)) return;
  const pos = (t) => { const i = ids.indexOf(t.id); return i < 0 ? ids.length : i; };
  tabs.sort((a, b) => pos(a) - pos(b));
  // Bir grubun ortasına bırakılan sekme gruba girer, grubundan uzağa bırakılan çıkar
  const m = tab(moved);
  if (m) {
    const own = withPair(m).sort((a, b) => tabs.indexOf(a) - tabs.indexOf(b)), prev = tabs[tabs.indexOf(own[0]) - 1]?.group, next = tabs[tabs.indexOf(own.at(-1)) + 1]?.group;
    const others = tabs.some((x) => !own.includes(x) && x.group && x.group === m.group);
    if (prev && prev === next) for (const x of own) x.group = prev;
    else if (others && prev !== m.group && next !== m.group) for (const x of own) x.group = null;
  }
  sortPins();
  pushState();
}

function muteTab(id) {
  const wc = tab(id)?.view.webContents;
  if (wc) { wc.setAudioMuted(!wc.isAudioMuted()); syncVol(); pushState(); }
}

// ---------- ses yükseltici ----------
// Sekmenin sesi arayüz penceresinde yakalanıp yükseltilir (sayfanın içinden yapılsa başka siteden gelen videolar susardı).
// t.vol yoksa sese hiç dokunulmaz.
let volTarget = null;
function setVol(id, a) {
  const t = tab(id), h = t && hostOf(urlOf(t));
  if (!settings.volOn || !t || t.internal || !Number.isFinite(a?.v)) return;
  const v = Math.max(0, Math.min(600, Math.round(a.v))), mode = ['voice', 'bass'].includes(a.mode) ? a.mode : '';
  t.vol = a.end && v === 100 && !mode ? null : { v, mode };
  syncVol();
  if (!a.end) return; // sürgü sürüklenirken yalnızca ses değişir
  const sites = { ...settings.volSites };
  delete sites[h];
  if (h && v !== 100 && !settings.noHist) sites[h] = v;
  settings.volSites = Object.fromEntries(Object.entries(sites).slice(-200));
  persist('settings');
  pushState();
}
function syncVol() {
  if (!unlocked || !win || win.isDestroyed()) return;
  const list = tabs.filter((t) => t.vol && !t.asleep).map((t) => ({ id: t.id, ...t.vol, muted: t.view.webContents.isAudioMuted() }));
  // Yakalama kullanıcı hareketi ister: ikinci değer onu sağlar
  win.webContents.executeJavaScript(`window.volSync?.(${JSON.stringify(list)})`, true).catch(() => {});
}
// Geçmişte kalmayan sitenin ses ayarı da silinir
function pruneVol() {
  const keep = new Set(history.map((h) => hostOf(h.url)));
  settings.volSites = Object.fromEntries(Object.entries(settings.volSites || {}).filter(([h]) => keep.has(h)));
  persist('settings');
  persist('icons');
}

function tabMenu(id) {
  const t = tab(id);
  if (!t) return;
  const wc = t.view.webContents, i = tabs.indexOf(t), url = urlOf(t);
  const closeAll = closeMany;
  Menu.buildFromTemplate([
    { label: tr('Yenile'), click: () => (t.asleep ? wake(t) : wc.reload()) },
    { label: tr('Çoğalt'), enabled: /^https?:/i.test(url), click: () => createTab(url) },
    { label: t.pinned ? tr('Sabitlemeyi kaldır') : tr('Sabitle'), click: () => { const on = !t.pinned; t.pinned = on; if (split?.includes(id)) for (const x of split.map(tab)) if (x) x.pinned = on; sortPins(); pushState(); } },
    { label: wc.isAudioMuted() ? tr('Sesi aç') : tr('Sesi kapat'), click: () => muteTab(id) },
    ...(t.pinned ? [] : [t.group ? { label: tr('Gruptan çıkar'), click: () => { for (const x of withPair(t)) x.group = null; tabs.push(...tabs.splice(tabs.indexOf(withPair(t)[0]), withPair(t).length)); sortPins(); pushState(); } }
      : { label: tr('Yeni gruba ekle'), click: () => { const g = groupTab(id, id); if (g) win.webContents.send('app:group-edit', g.id); } }]),
    { type: 'separator' },
    { label: tr('Kapat'), click: () => closeTab(id) },
    { label: tr('Diğer sekmeleri kapat'), enabled: tabs.length > 1, click: () => closeAll(tabs.filter((x) => x !== t)) },
    { label: tr('Sağdaki sekmeleri kapat'), enabled: i < tabs.length - 1, click: () => closeAll(tabs.slice(tabs.indexOf(t) + 1)) },
    { type: 'separator' },
    { label: tr('Kapatılan sekmeyi aç'), enabled: !!closed.length, click: reopenTab },
  ]).popup({ window: win });
}

// Son kullanılan sırası: Ctrl basılı kaldıkça sıra sabittir, bırakınca seçilen sekme en üste geçer
let mru = null, useSeq = 0;
function endCycle() {
  if (!mru) return;
  mru = null;
  const a = active();
  if (a) a.used = ++useSeq;
}
function cycle(d) {
  if (!tabs.length) return;
  if (settings.tabMru) {
    mru ||= { list: [...tabs].sort((a, b) => (b.used || 0) - (a.used || 0)).map((t) => t.id), i: 0 };
    mru.list = mru.list.filter(tab);
    if (!mru.list.length) return void (mru = null);
    mru.i = (mru.i + d + mru.list.length) % mru.list.length;
    return activate(mru.list[mru.i]);
  }
  const i = tabs.findIndex((t) => t.id === activeId);
  activate(tabs[(i + d + tabs.length) % tabs.length].id);
}

// Panel sekmesi varsa onu yeniden kullan ve yalnızca hash'i değiştir; yoksa tek bir tane aç.
function openInternal(page) {
  if (!PAGES.includes(page)) return;
  const ex = tabs.find((t) => t.internal && !isStart(t) && t.view.webContents.getURL().startsWith(PANEL_URL));
  if (ex) { ex.view.webContents.loadURL(PANEL_URL + '#' + page); activate(ex.id); }
  else createTab(null, { page });
}

// ---------- RSS okuyucu ----------
const isWeb = (u) => typeof u === 'string' && u.length <= 2000 && URL.canParse(u) && /^https?:$/.test(new URL(u).protocol);
// Sayfanın bildirdiği akışlar; sayfanın kendisi akışsa 'own', düz metin olarak gösterilmiş akışsa 'text'. Yalıtılmış dünyada çalışır, sayfa karışamaz.
const FEED_JS = fs.readFileSync(path.join(__dirname, 'feed.js'), 'utf8'), FEED_CSS = fs.readFileSync(path.join(__dirname, 'feed.css'), 'utf8');
const FIND_FEEDS = `(() => {
  const v = document.querySelector('#webkit-xml-viewer-source-xml > *') || document.documentElement;
  if (/^(rss|feed|rdf)$/i.test(v.localName)) return 'own';
  if (/^text\\/plain|xml/.test(document.contentType) && /<(rss|feed|rdf:RDF)[\\s>]/.test((document.body?.textContent || '').slice(0, 2000))) return 'text';
  return [...document.querySelectorAll('link[rel~=alternate][type="application/rss+xml" i], link[rel~=alternate][type="application/atom+xml" i]')].slice(0, 10).map((l) => ({ url: l.href, title: l.title }));
})()`;
const inPage = (wc, code) => wc.executeJavaScriptInIsolatedWorld(998, [{ code }]);
async function findFeeds(t) {
  const wc = t.view.webContents, url = wc.getURL();
  if (!isWeb(url)) return;
  const list = await inPage(wc, FIND_FEEDS).catch(() => null);
  if (!list || wc.isDestroyed() || wc.getURL() !== url) return;
  if (list === 'own' || list === 'text') return showFeed(wc, url, list === 'text');
  if (!Array.isArray(list) || !list.length) return;
  t.feeds = list.filter((f) => isWeb(f?.url)).map((f) => ({ url: f.url, title: String(f.title || '').slice(0, 200) }));
  if (t.id === activeId) pushState();
}
// Akış adresi açıldı: ham XML yerine okunur sayfa gösterilir. Adres, geri/ileri ve yenileme aynen çalışır.
async function showFeed(wc, url, asText) {
  const has = () => settings.feeds.some((f) => f.url === url);
  try {
    // Düz metin gösterilirken Chromium XML'in bildirdiği kodlamaya bakmaz, Türkçe harfler bozulur: metin yeniden alınır
    const text = asText ? (await feedGet(url))?.text : '';
    await wc.insertCSS(FEED_CSS);
    const title = await inPage(wc, FEED_JS + `;Feed.page(${JSON.stringify({ text, on: has(), locale: settings.lang === 'en' ? 'en-GB' : 'tr-TR', words: LANGS[settings.lang] || {} })})`);
    if (title === null) return;
    for (;;) {
      const act = await inPage(wc, 'Feed.next()'); // sayfadan çıkılınca hata verir, döngü biter
      if (!unlocked) return;
      if (act === 'mine') openInternal('rss');
      else if (act === 'follow') {
        if (has()) feedDel(url); else feedAdd({ url, title });
        await inPage(wc, `Feed.followed(${has()})`);
      } else return;
    }
  } catch {}
}
// Akışı kasa oturumundan çerezsiz çeker; çözümlemeyi panel.html yapar
async function feedGet(url) {
  if (!isWeb(url)) return null;
  try {
    const res = await ses().fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const parts = [];
    let size = 0;
    for await (const c of res.body) { if ((size += c.length) > 5e6) return null; parts.push(c); }
    const buf = Buffer.concat(parts);
    const cs = /charset=["']?([\w-]+)/i.exec(res.headers.get('content-type') || '') || /<\?xml[^>]*encoding=["']([\w-]+)/i.exec(buf.toString('latin1', 0, 300));
    let dec;
    try { dec = new TextDecoder(cs?.[1] || 'utf-8'); } catch { dec = new TextDecoder(); }
    return { url: res.url || url, text: dec.decode(buf) };
  } catch { return null; }
}
function feedDel(url) {
  settings.feeds = settings.feeds.filter((f) => f.url !== url);
  persist('settings');
  return true;
}
function feedAdd(f) {
  if (!isWeb(f?.url)) return false;
  settings.feeds = [...settings.feeds.filter((x) => x.url !== f.url), { url: f.url, title: String(f.title || '').slice(0, 200) }].slice(-100);
  persist('settings');
  return true;
}

function nav(act) {
  const a = active();
  if (!a) return;
  const wc = a.view.webContents, h = wc.navigationHistory;
  if (act === 'back' && h.canGoBack()) h.goBack();
  else if (act === 'forward' && h.canGoForward()) h.goForward();
  else if (act === 'reload') wc.reload();
}

function zoom(wc, d) {
  wc.setZoomLevel(d ? Math.min(8, Math.max(-6, wc.getZoomLevel() + d * 0.5)) : 0);
  pushState();
}

async function savePage(wc) {
  const name = (wc.getTitle() || 'sayfa').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 100);
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(dlDir(), name + '.html'), filters: [{ name: tr('Web sayfası'), extensions: ['html'] }] });
  if (!r.canceled && !wc.isDestroyed()) wc.savePage(r.filePath, 'HTMLComplete').catch((e) => ask({ title: tr('Sayfa kaydedilemedi'), note: e.message, yes: tr('Tamam'), now: true, only: true }));
}

function viewSource(wc) {
  if (/^https?:/i.test(wc.getURL())) createTab('view-source:' + wc.getURL());
}

// Araç çubuğundan ve kısayollardan gelen komutlar
const onActive = (fn) => () => { const wc = active()?.view.webContents; if (wc) fn(wc); };
const COMMANDS = {
  reopen: reopenTab,
  print: onActive((wc) => wc.print()),
  fullscreen: () => win.setFullScreen(!win.isFullScreen()),
  zoomreset: onActive((wc) => zoom(wc, 0)),
  zoomin: onActive((wc) => zoom(wc, 1)),
  zoomout: onActive((wc) => zoom(wc, -1)),
  webstore: () => createTab('https://chromewebstore.google.com/'),
  hardreload: onActive((wc) => wc.reloadIgnoringCache()),
  stop: onActive((wc) => wc.stop()),
};

// Adres çubuğu tamamlama: önce en çok ziyaret edilen alan adı, sonra tam adres
function complete(p) {
  p = String(p || '').toLowerCase();
  if (!p || p.length > 200 || /\s/.test(p)) return '';
  const urls = [...history, ...bookmarks].map((x) => x.url.replace(p.startsWith('www.') ? /^https?:\/\//i : /^https?:\/\/(www\.)?/i, ''));
  const hosts = new Map();
  for (const u of urls) { const h = u.split(/[/?#]/)[0]; if (h.startsWith(p)) hosts.set(h, (hosts.get(h) || 0) + 1); }
  if (hosts.size) return [...hosts].sort((a, b) => b[1] - a[1])[0][0];
  return urls.find((u) => u.toLowerCase().startsWith(p)) || '';
}

// Sekmeyi sola/sağa bırakınca ekranı ikiye böl
function doSplit(id, side) {
  if (!tab(id) || (side !== 'left' && side !== 'right')) return;
  // Diğer taraf kendiliğinden doldurulmaz: kullanıcı oraya da sekme sürükleyene kadar boş kalır
  if (!splitOn()) { split = [null, null]; ratio = 0.5; }
  const [l, r] = split;
  const other = id === l ? r : id === r ? l : side === 'left' ? r : l;
  split = side === 'left' ? [id, other] : [other, id];
  joinPair();
  activate(id);
}

// ---------- sayfa içi arama ----------
function find(text, forward, next) {
  const a = active();
  if (!a) return;
  const wc = a.view.webContents;
  if (!text) { wc.stopFindInPage('clearSelection'); win.webContents.send('app:found', { n: 0, total: 0 }); return; }
  wc.findInPage(text, { forward: forward !== false, findNext: !!next });
}

// Gmail / Google Forms gibi Google girişi isteyen sayfalar için: varsayılan sistem tarayıcısında aç (yalnızca http/https)
function openExternal(url) {
  if (/^https?:/i.test(url)) shell.openExternal(url);
}

function toggleDevTools() {
  const a = active();
  if (!a) return;
  const wc = a.view.webContents;
  if (wc.isDevToolsOpened()) wc.closeDevTools(); else wc.openDevTools({ mode: 'detach' });
}

// F11'de araç çubuğu görünmez; ona yazılacaksa önce tam ekrandan çık
function focusUI() {
  if (win.isFullScreen()) win.setFullScreen(false);
  win.webContents.focus();
}

function findOpen() {
  focusUI();
  win.webContents.send('app:find-open');
}

function hotkey(e, i) {
  if (i.type === 'keyUp' && i.key === 'Control') endCycle();
  if (!unlocked || i.type !== 'keyDown') return;
  const c = i.control || i.meta, sh = i.shift, k = i.key.toLowerCase();
  if (c && i.alt) return; // AltGr = Ctrl+Alt; Türkçe klavyede @, €, { yazmayı bozmasın
  const a = active();
  if (k === 'escape') { if (a?.loading) a.view.webContents.stop(); return; }
  const focusUrl = () => { focusUI(); win.webContents.send('app:focus-url'); };
  let run;
  if (c && (k === '+' || k === '=')) run = onActive((wc) => zoom(wc, 1));
  else if (c && (k === '-' || k === '_')) run = onActive((wc) => zoom(wc, -1));
  else if (c && k === 'tab') run = () => cycle(sh ? -1 : 1);
  else if (c && sh) run = { o: () => openInternal('bookmarks'), i: toggleDevTools, t: reopenTab, r: COMMANDS.hardreload }[k];
  else if (c && /^[1-9]$/.test(k)) run = () => { const t = k === '9' ? tabs[tabs.length - 1] : tabs[k - 1]; if (t) activate(t.id); };
  else if (c) {
    run = { t: newTab, w: () => closeTab(activeId), l: focusUrl, d: bookmarkPage, f: findOpen, h: () => openInternal('history'), j: () => openInternal('downloads'),
            r: () => nav('reload'), p: COMMANDS.print, s: onActive(savePage), u: onActive(viewSource), 0: COMMANDS.zoomreset, f5: COMMANDS.hardreload }[k];
  } else if (i.alt) run = { arrowleft: () => nav('back'), arrowright: () => nav('forward'), d: focusUrl }[k];
  else run = { f12: toggleDevTools, f11: COMMANDS.fullscreen, f5: sh ? COMMANDS.hardreload : () => nav('reload') }[k];
  if (run) { e.preventDefault(); run(); }
}

// ---------- kilit ----------
function resetIdle() {
  clearTimeout(idleTimer);
  // Video izlerken fare/klavye kullanılmaz; görünen sekme ses çıkarıyor ya da tam ekransa kilitleme, süreyi yeniden başlat
  if (unlocked) idleTimer = setTimeout(() => (visible().some((t) => t.fs || t.view.webContents.isCurrentlyAudible()) ? resetIdle() : lock()), settings.idleMin * 60000);
}

const within = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(ok, ms))]);
const downloading = () => downloads.some((d) => d.state === 'progressing' || d.state === 'paused');
let locking = null;               // kilitlenmenin süren kısmı: bitmeden kilit açılmaz
function lock() {
  if (!unlocked) return;
  ses().cookies.flushStore().catch(() => {});
  saveAll();
  unlocked = false;
  clearTimeout(idleTimer);
  dropTabs();
  cleanUp();
  favCache.clear();
  // Yeniden başlatmak süren indirmeyi keser: o zaman kilit ekranı bu süreçte açılır, indirme bitince yeniden başlanır
  const stay = downloading();
  win.loadFile(path.join(__dirname, 'lock.html'), stay ? {} : { search: 'closing' });
  locking = (async () => {
    // Yalnızca bellekte duranlar. Kilitlenmek kapanmak değildir: kilit açılınca geri konur.
    const cookies = await within(sessionCookies().catch((e) => console.error('oturum çerezleri okunamadı:', e.message)), 3000) || [];
    writeAtomic('resume', { cookies, decided: [...decided], closed }, true);
    packKey = sites.newKey(dek);
    forget();
    armQuit();
    if (stay) for (const x of ses().extensions.getAllExtensions()) ses().extensions.removeExtension(x.id); // süreç yaşıyor: eklentiler ayrıca durdurulur
    else { await sealSites(); restart(); } // pencere, şifreleyecek süreç hazırlanırken ekranda kalır
  })().catch((e) => console.error('kilitlenme yarım kaldı:', e.message));
}
// Aegis kilit ekranıyla, aynı yerde yeniden başlar
function restart() {
  if (win.isDestroyed()) return; // bu arada kapatıldı
  hand = { win: { ...win.getNormalBounds(), max: win.isMaximized(), focus: win.isFocused() }, after: Object.fromEntries(['lockQuitMin', 'dlDelete', 'clearOnClose', 'noHist', 'cookieRules'].map((k) => [k, after[k]])), mine, downloads: downloads.map(({ item, ...d }) => d) };
  app.quit();
}
// Kilitliyken indirme bitti: kilit ekranında şifre yazılmıyor, kilit açılmıyorsa yeniden başla
let lastInput = 0;
function settle() {
  if (unlocked || !packKey || hand || downloading()) return;
  if (opening || Date.now() - lastInput < 15000) setTimeout(settle, 5000); else restart();
}
// Bitiş tarihi olmayan çerezleri bütün özellikleriyle okur, verilirse geri koyar. Electron'un cookies arayüzü başka sitelere gömülü
// sayfaların bölümlenmiş çerezlerini ayırt ettirmez: geri konunca düz çereze dönüşür, siteler arası izlemeye yararlardı.
async function sessionCookies(put) {
  const wc = new WebContentsView({ webPreferences: { session: ses() } }).webContents, ask = (m, p) => wc.debugger.sendCommand('Network.' + m, p);
  try {
    wc.debugger.attach('1.3');
    if (put) await Promise.all(put.map((c) => ask('setCookie', c).catch(() => {})));
    else return (await ask('getAllCookies')).cookies.filter((c) => c.session && !c.partitionKeyOpaque);
  } finally { wc.close(); }
}
// Kilitlenirken bırakılanları geri koyar
async function bringBack() {
  const r = loadJson('resume', null);
  if (!r) return;
  await within(sessionCookies(r.cookies).catch((e) => console.error('oturum çerezleri geri konamadı:', e.message)), 3000);
  for (const [k, ok] of r.decided) { decided.set(k, ok); grants.set(k, Promise.resolve(ok)); }
  closed = r.closed;
}

// Uzun süre kilitli kalınca Aegis kapanır: bellekte iz kalmaz. Süren indirme ya da silinmesi sorulacak dosya varsa bekler.
let quitTimer = null;
function armQuit() {
  clearTimeout(quitTimer);
  if (!after?.lockQuitMin) return;
  quitTimer = setTimeout(() => {
    if (unlocked) return;
    if (downloading() || (opt('dlDelete') && leftovers().length)) return armQuit();
    app.quit();
  }, after.lockQuitMin * 60000);
}

// Şifre doğrulandı: arşiv klasöre açılır, Chromium o klasörü ancak ondan sonra kullanmaya başlar.
// Dönen: 'live' (oturum zaten açıktı), 'ok', 'left' (klasör geçen seferden şifresiz kalmış), 'none' (hiç veri yok), 'other', 'bad' (arşiv okunamadı)
async function openSites(key) {
  const fade = () => win.webContents.send('vault:opening'); // kilit ekranı, geri kalan işler sürerken solar
  if (opened) { fade(); return 'live'; }
  const root = app.getPath('userData');
  await tidied;
  const how = await sites.unpack(root, key);
  if (win.isDestroyed()) throw new Error('kapandı');
  fade();
  // Yeni yazılan dosyalar diske tam geçene kadar arşiv durur: elektrik kesilirse ona dönülür
  const spare = () => setTimeout(() => sites.drop(sites.fileOf(root)).catch(spare), 60000);
  if (how === 'ok') spare();
  const left = how === 'none' && fs.existsSync(sites.dirOf(root));
  openSession();
  return left ? 'left' : how;
}
function openSession() {
  purgeExtData(false); // oturum açılmadan: sonrasında dosyalar kilitli
  opened = true;
  const s = ses();
  hookRequests(s);
  hookResponses();
  s.setPermissionRequestHandler(onPermission);
  s.setPermissionCheckHandler(checkPermission);
  s.on('will-download', (_e, item) => trackDownload(item));
  // Eklenti güncellemesi kilitliyken biterse yeni sürüm çalışmasın
  s.extensions.on('extension-loaded', (_e, x) => setTimeout(() => { if (!unlocked) s.extensions.removeExtension(x.id); }));
  initExtensions();
  applyAdblock();
}

function unlock(how) {
  const first = fresh;
  unlocked = true;
  fresh = false;
  after = null; packKey = null;
  erase(dataFile('resume'));
  clearTimeout(quitTimer);
  fails = 0;
  resetIdle();
  // Kayıtlı sekmeler baştan okunur: eklentiler yüklenirken açılan bir sekme dosyanın üstüne yazabilir
  const n = ++unlockSeq, snap = savedSession;
  win.webContents.once('did-finish-load', async () => {
    pushDl();
    if (first) await endClean(); // kilitliyken ya da birden kapandıysa geçen seferden kalanlar
    await histAuto(); // sekmeler açılmadan: silinecek çerezler gönderilmesin
    if (settings.adFilters) await initAdblock(); // kendi filtrelerin şifreli dosyada: ancak şimdi okunabildi
    await loadExtensions();
    if (!unlocked || n !== unlockSeq) return;
    restore(snap); fillIcons(); openWaiting();
    if (how === 'bad') ask({ title: tr('Site verisi okunamadı'), note: tr('Dosya bozulmuş. Sitelere yeniden giriş yapman gerekebilir.'), yes: tr('Tamam'), now: true, only: true });
    if (how === 'left' && settings.sealed) ask({ title: tr('Site verisi geçen sefer şifrelenemedi'), note: tr('Bilgisayar birden kapanmış olabilir. Aegis kilitlenince ya da kapanınca yeniden şifrelenecek.'), yes: tr('Tamam'), now: true, only: true });
    if (how === 'ok' && !settings.sealed) { settings.sealed = true; persist('settings'); }
  });
  win.loadFile(path.join(__dirname, 'app.html'));
}

// ---------- indirmeler ----------
function uniquePath(dir, name) {
  const { name: base, ext } = path.parse(name);
  let p = path.join(dir, name), n = 1;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${n++})${ext}`);
  return p;
}

const dlList = () => downloads.map(({ item, path: _p, ...d }) => d);
let dlTimer = null;
function pushDl() {
  if (dlTimer) return;
  dlTimer = setTimeout(() => {
    dlTimer = null;
    if (!unlocked || win.isDestroyed()) return; // dosya adları kilit ekranına gitmesin
    const list = dlList();
    win.webContents.send('app:downloads', list.slice(0, 5));
    for (const t of tabs) if (t.internal) t.view.webContents.send('data:downloads', list);
  }, 250);
}

function dlOp(op, id) {
  const d = downloads.find((x) => x.id === id);
  if (op === 'dlOpen' && d?.state === 'completed') shell.openPath(d.path);
  else if (op === 'dlShow' && d) shell.showItemInFolder(d.path);
  else if (op === 'dlCancel' && d?.state === 'progressing') d.item.cancel();
}

let mine = resumed?.mine || [];   // bu açılışta inen dosyalar { path, size, time }; yalnızca bellekte
// Yerinde duran ve sonradan değiştirilmemiş olanlar
const leftovers = () => mine.filter((f) => { try { const s = fs.statSync(f.path); return s.size === f.size && s.mtimeMs === f.time; } catch { return false; } });
const dlDir = () => (settings.dlDir && fs.existsSync(settings.dlDir) ? settings.dlDir : app.getPath('downloads'));
function trackDownload(item) {
  const p = uniquePath(dlDir(), path.basename(item.getFilename()) || 'indirme');
  if (settings.dlAsk) item.setSaveDialogOptions({ defaultPath: p }); else item.setSavePath(p);
  const d = { id: nextDl++, name: path.basename(p), path: p, state: 'progressing', received: 0, total: item.getTotalBytes(), t: Date.now(), item };
  downloads.unshift(d);
  const where = () => { const x = item.getSavePath(); if (x) { d.path = x; d.name = path.basename(x); } };
  item.on('updated', (_e, state) => {
    where();
    d.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
    d.received = item.getReceivedBytes();
    d.total = item.getTotalBytes();
    pushDl();
  });
  item.once('done', (_e, state) => {
    where();
    if (state === 'completed') try { const s = fs.statSync(d.path); mine.push({ path: d.path, size: s.size, time: s.mtimeMs }); } catch {}
    d.state = state; d.received = item.getReceivedBytes(); pushDl(); settle(); });
  pushDl();
}

// ---------- reklam / izleyici engelleme ----------
// uBlock Origin'in filtre listeleri + EasyList/EasyPrivacy, Ghostery motoruyla. Gerçek uBO eklentisi Electron'da çalışmaz (webRequest engelleme API'si yok).
let blocker = null;
// Etkin sayfada engellenen istekler; yalnızca bellekte, sayfa değişince sıfırlanır
let blockTimer = null;
function countBlocked(r) {
  const t = tabs.find((x) => x.view.webContents?.id === r.tabId);
  if (!t) return;
  t.blocked.set(r.hostname, (t.blocked.get(r.hostname) || 0) + 1);
  if (t.id === activeId) pushBlocked();
}
function pushBlocked() {
  blockTimer ||= setTimeout(() => {
    blockTimer = null;
    if (!unlocked || win.isDestroyed()) return;
    const hosts = [...(active()?.blocked || [])].sort((a, b) => b[1] - a[1]);
    win.webContents.send('app:blocked', { n: hosts.reduce((s, h) => s + h[1], 0), hosts: hosts.slice(0, 8) });
  }, 250);
}
function applyAdblock() {
  if (!blocker || !opened) return;
  const s = ses();
  try {
    if (settings.adblock && !blocker.isBlockingEnabled(s)) blocker.enableBlockingInSession(s);
    else if (!settings.adblock && blocker.isBlockingEnabled(s)) blocker.disableBlockingInSession(s);
  } catch (e) { console.error('adblock:', e.message); }
  hookResponses();
}
// Kapsam -> hazır motor (kozmetik filtre + scriptlet dahil), olmazsa listelerden kurulum
const AD_LEVELS = {
  ads: ['adblock-ads.bin', 'fromPrebuiltAdsOnly', adsLists],
  tracking: ['adblock-engine.bin', 'fromPrebuiltAdsAndTracking', adsAndTrackingLists],
  full: ['adblock-full.bin', 'fromPrebuiltFull', fullLists],
};
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const siteOff = (u) => { const h = hostOf(u); return !!h && settings.adOff.some((x) => h === x || h.endsWith('.' + x)); };
let adSeq = 0;
function initAdblock() {
  const n = ++adSeq, [file, prebuilt, lists] = AD_LEVELS[settings.adLevel] || AD_LEVELS.tracking;
  const caching = { path: path.join(app.getPath('userData'), file), read: fs.promises.readFile, write: fs.promises.writeFile };
  return ElectronBlocker[prebuilt](fetch, caching)
    .catch(() => ElectronBlocker.fromLists(fetch, lists, {}, caching))
    .then((b) => {
      if (n !== adSeq) return; // bu arada başka ayar seçildi
      const own = settings.adFilters.split('\n').map((x) => x.trim()).filter(Boolean);
      if (own.length) b.updateFromDiff({ added: own });
      // Kapatılan sitelerde ne istek engellenir ne sayfa değiştirilir. Ölçüt isteğin değil sekmenin adresi.
      const { onBeforeRequest, onHeadersReceived, onInjectCosmeticFilters } = b;
      const off = (d) => settings.adOff.length && siteOff(d.resourceType === 'mainFrame' ? d.url : tabs.find((t) => t.view.webContents?.id === d.webContentsId)?.view.webContents.getURL());
      b.onBeforeRequest = (d, cb) => (off(d) ? cb({}) : onBeforeRequest(d, cb));
      b.onHeadersReceived = (d, cb) => (off(d) ? cb({}) : onHeadersReceived(d, cb));
      b.onInjectCosmeticFilters = async (e, ...a) => (siteOff(e.sender.getURL()) ? undefined : onInjectCosmeticFilters(e, ...a));
      b.on('request-blocked', countBlocked);
      b.on('request-redirected', countBlocked);
      if (opened && blocker?.isBlockingEnabled(ses())) blocker.disableBlockingInSession(ses());
      blocker = b;
      applyAdblock();
    })
    .catch((e) => { console.error('adblock listeleri yüklenemedi:', e.message); return false; });
}
function adState() {
  const u = active()?.view.webContents.getURL() || '';
  return { on: settings.adblock, ready: !!blocker, site: /^https?:/i.test(u) ? hostOf(u) : '', siteOn: !siteOff(u) };
}
function adSite(on) {
  const wc = active()?.view.webContents, h = wc && /^https?:/i.test(wc.getURL()) && hostOf(wc.getURL());
  if (!h) return;
  settings.adOff = settings.adOff.filter((x) => h !== x && !h.endsWith('.' + x));
  if (!on) settings.adOff.push(h);
  persist('settings');
  wc.reload();
}

// ---------- geçmiş temizleme ----------
// Büyük/küçük harf ve I/ı/İ/i farkı aramayı bozmasın
const fold = (x) => String(x).toLowerCase().replace(/\u0307/g, '').replace(/ı/g, 'i');
const plainUrl = (u) => { try { return decodeURIComponent(u.replace(/\+/g, ' ')); } catch { return u; } };
// from <= zaman < to ve (varsa) başlıkta ya da adreste kelime. Ölçüt bozuksa hiçbir şey eşleşmez.
function histMatch({ from, to, word } = {}) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || typeof word !== 'string') return () => false;
  const w = fold(word.trim());
  return (h) => h.t >= from && h.t < to && (!w || fold(h.title + ' ' + h.url + ' ' + plainUrl(h.url)).includes(w));
}
const SITE_DATA = ['cookies', 'localStorage', 'indexedDB', 'serviceWorkers', 'fileSystems', 'backgroundFetch'];
const EVERYTHING = { from: 0, to: Number.MAX_SAFE_INTEGER, word: '' };
// Çerezlerin ne zaman yazıldığı bilinmez: zaman seçilince o sürede girilen siteler temizlenir.
// Kelime sayfa başlığında değil site adresinde aranır; yoksa Google'da "youtube" aramak Google oturumunu da kapatırdı.
// Dönen: 'all' ya da kökenler (origin).
async function cleanSites(q) {
  const hit = histMatch({ ...q, word: '' }), w = fold(String(q?.word ?? '').trim()), always = q?.from === 0 && q.to >= Date.now();
  if (always && !w) return 'all';
  const urls = history.filter(hit).map((h) => h.url);
  if (always) for (const c of await ses().cookies.get({})) urls.push('https://' + c.domain.replace(/^\./, ''));
  const out = new Set();
  for (const u of urls) try { const { host, origin } = new URL(u); if (!w || fold(host).includes(w)) out.add(origin).add('https://' + host); } catch {}
  return [...out];
}
const cleanDls = (q) => { const hit = histMatch(q); return downloads.filter((d) => d.state !== 'progressing' && d.state !== 'paused' && hit({ t: d.t, title: d.name, url: '' })); };
async function cleanCount(q) {
  const sites = await cleanSites(q);
  return { history: history.filter(histMatch(q)).length, sites: sites === 'all' ? 'all' : new Set(sites.map(hostOf)).size, downloads: cleanDls(q).length };
}
// kinds: history, sites (çerez + site verisi), cache, downloads
async function clean(q, kinds) {
  if (!Array.isArray(kinds)) return false;
  // Siteler geçmişten bulunduğu için geçmişten önce hesaplanır
  const sites = kinds.includes('sites') || kinds.includes('cache') ? cleanSites(q) : null;
  if (kinds.includes('downloads')) { const del = cleanDls(q); for (let i = downloads.length - 1; i >= 0; i--) if (del.includes(downloads[i])) downloads.splice(i, 1); pushDl(); }
  if (kinds.includes('history')) { const hit = histMatch(q); history = history.filter((h) => !hit(h)); persist('history'); pruneVol(); }
  const origins = await sites, dataTypes = [...(kinds.includes('sites') ? SITE_DATA : []), ...(kinds.includes('cache') ? ['cache'] : [])];
  if (!dataTypes.length || !origins?.length) return true;
  try {
    await ses().clearData(origins === 'all' ? { dataTypes } : { dataTypes, origins });
    if (kinds.includes('sites')) { if (origins === 'all') await ses().clearAuthCache(); await ses().cookies.flushStore(); }
    return true;
  } catch (e) { console.error('site verileri silinemedi:', e.message); return false; }
}
// Verilen siteler ve alt alanları için bilinen kökenler (çerezlerden ve geçmişten)
async function originsOf(hosts) {
  const known = [...hosts, ...hosts.map((h) => 'www.' + h), ...(await ses().cookies.get({})).map((c) => c.domain.replace(/^\./, '')), ...history.map((h) => { try { return new URL(h.url).host; } catch { return ''; } })];
  return [...new Set(known.filter((k) => hosts.some((h) => { const n = k.replace(/:\d+$/, ''); return n === h || n.endsWith('.' + h); })))].flatMap((h) => ['https://' + h, 'http://' + h]);
}
// Aegis kapanırken (ve kapanış yarım kaldıysa sonraki açılışta) silinecekler
async function endClean() {
  const rules = Object.entries(opt('cookieRules')), all = opt('clearOnClose') || opt('noHist'), of = (v) => originsOf(rules.filter((x) => x[1] === v).map((x) => x[0]));
  try {
    if (opt('noHist')) fs.rmSync(dataFile('session'), { force: true });
    if (all) { const keep = await of('allow'); await ses().clearData({ dataTypes: [...SITE_DATA, 'cache'], ...(keep.length ? { excludeOrigins: keep } : {}) }); }
    else { const origins = await of('session'); if (origins.length) await ses().clearData({ dataTypes: SITE_DATA, origins }); }
    await ses().cookies.flushStore();
  } catch (e) { console.error('site verileri silinemedi:', e.message); }
}
const erase = (p) => sites.drop(p).catch((e) => console.error('silinemedi:', e.message));
// Kilit ekranındayken kapanıyor: site verisi arşivde, anahtarı yok
async function endLocked() {
  const root = app.getPath('userData'), busy = opening;
  // Bazı siteler tutulacaksa ayıklamak anahtar ister: onu kilit açılınca endClean yapar
  const wipe = resumed && (opt('clearOnClose') || opt('noHist')) && !Object.values(opt('cookieRules')).includes('allow');
  // Yarıda kalan kilit açmanın klasörü şifresiz kalmasın, süren şifreleme silinenin yerine yenisini koymasın
  if (busy || wipe) { await busy; await sites.tidy(root).catch((e) => console.error('silinemedi:', e.message)); }
  if (wipe) { await erase(sites.fileOf(root)); await erase(sites.dirOf(root)); }
  if (resumed) await erase(dataFile('resume'));
  if (resumed && opt('noHist')) await erase(dataFile('session'));
}
async function siteList() {
  const n = new Map();
  for (const c of await ses().cookies.get({})) { const h = c.domain.replace(/^\./, ''), k = getDomain(h) || h; n.set(k, (n.get(k) || 0) + 1); }
  return [...n].map(([site, count]) => ({ site, count })).sort((a, b) => a.site.localeCompare(b.site));
}
async function siteWipe(site) {
  if (typeof site !== 'string' || !site) return false;
  await ses().clearData({ dataTypes: SITE_DATA, origins: await originsOf([site]) });
  await ses().cookies.flushStore();
  return true;
}
async function dataSize() {
  const root = path.join(app.getPath('userData'), 'Partitions', 'vault');
  const walk = async (d) => {
    let n = 0;
    for (const x of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(d, x.name);
      n += x.isDirectory() ? await walk(p) : (await fs.promises.stat(p).catch(() => null))?.size || 0;
    }
    return n;
  };
  return (await Promise.all(['Cache', 'IndexedDB', 'Local Storage', 'Service Worker', 'File System', 'WebStorage', 'Network'].map((d) => walk(path.join(root, d))))).reduce((a, b) => a + b, 0);
}

// ---------- çerez düzenleyici ----------
const cookiePage = () => { const a = active(), u = a && !a.internal ? urlOf(a) : ''; return isWeb(u) ? u : ''; };
async function cookieList() {
  const url = cookiePage();
  return url ? { host: new URL(url).hostname, list: await ses().cookies.get({ url }) } : null;
}
// Yalnızca açık sayfanın sitesine ait çerezler değiştirilebilir. Dönen: hata metni ya da ''
async function cookieDo(op, a) {
  const url = cookiePage(), str = (...x) => x.every((v) => typeof v === 'string');
  const own = (c) => c && str(c.name, c.value, c.domain, c.path) && c.path.startsWith('/') && URL.canParse(cookieUrl(c)) && siteOf(cookieUrl(c)) === siteOf(url);
  const set = (c) => ses().cookies.set({ url: cookieUrl(c), name: c.name, value: c.value, path: c.path, secure: !!c.secure, httpOnly: !!c.httpOnly, sameSite: ['no_restriction', 'lax', 'strict'].includes(c.sameSite) ? c.sameSite : 'unspecified',
    ...(c.domain.startsWith('.') ? { domain: c.domain } : {}), ...(Number.isFinite(c.expirationDate) ? { expirationDate: c.expirationDate } : {}) });
  if (!url) return tr('Bu sayfanın çerezi olmaz.');
  try {
    if (op === 'clear') for (const c of await ses().cookies.get({ url })) await ses().cookies.remove(cookieUrl(c), c.name);
    else if (op === 'del' && own(a)) await ses().cookies.remove(cookieUrl(a), a.name);
    else if (op === 'save') {
      if (!own(a?.next) || (a.old && !own(a.old))) return tr('Alan bu siteye ait olmalı, yol / ile başlamalı.');
      if (a.old) await ses().cookies.remove(cookieUrl(a.old), a.old.name);
      try { await set(a.next); } catch (e) { if (a.old) await set(a.old).catch(() => {}); throw e; }
    }
    await ses().cookies.flushStore();
    return '';
  } catch (e) { return tr('Çerez kaydedilemedi') + ': ' + e.message; }
}

// ---------- başlangıç sayfası ----------
function startData() {
  const recent = new Map();
  for (const h of history) { const k = hostOf(h.url); if (!recent.has(k)) recent.set(k, { url: h.url, title: h.title || k, host: k, t: h.t, icon: icons[k] || '' }); if (recent.size === 10) break; }
  return { bookmarks, recent: [...recent.values()] };
}
// Simgesi eksik siteler: favicon bir kez, çerezsiz istenir
async function startIcons() {
  const need = startData().recent.filter((x) => icons[x.host] === undefined);
  await Promise.all(need.map(async (x) => { const d = await favData(new URL('/favicon.ico', x.url).href, { credentials: 'omit', signal: AbortSignal.timeout(8000) }); if (unlocked) icons[x.host] = d ? smallIcon(d) : ''; }));
  if (need.length && unlocked) persist('icons');
  return startData();
}

// Düzenli silme: süre dolduysa tüm geçmiş silinir. Aegis kapalıyken dolan süre bir sonraki açılışta işlenir.
async function histAuto() {
  if (!unlocked || !settings.histDays || Date.now() - settings.histLast < settings.histDays * 864e5) return;
  settings.histLast = Date.now();
  persist('settings');
  await clean(EVERYTHING, settings.histAll ? ['history', 'sites', 'cache', 'downloads'] : ['history']);
}
setInterval(histAuto, 60 * 60 * 1000);

// ---------- ayarlar sayfası ----------
const CHECKS = {
  lang: (v) => Object.hasOwn(LANGS, v),
  startPage: (v) => typeof v === 'boolean',
  bmBar: (v) => typeof v === 'boolean',
  sleepPinned: (v) => typeof v === 'boolean',
  lazyTabs: (v) => typeof v === 'boolean',
  fullUrl: (v) => typeof v === 'boolean',
  urlComplete: (v) => typeof v === 'boolean',
  ...Object.fromEntries(['noWebrtc', 'gpc', 'noHist', 'clearOnClose', 'underline', 'dlAsk', 'dlDelete', 'tabSwitch', 'extNext', 'tabMru', 'tabPreview', 'tabGroup', 'askClose', 'cookieOn', 'noCookies3p', 'noReferrer', 'lockClean', ...STRICT].map((k) => [k, (v) => typeof v === 'boolean'])),
  volOn: (v) => typeof v === 'boolean',
  lockQuitMin: (v) => [0, 15, 30, 60, 180].includes(v),
  theme: (v) => ['system', 'light', 'dark'].includes(v),
  startArt: (v) => ['live', 'still', 'off'].includes(v),
  appIcon: (v) => MARKS.includes(v),
  ownPins: (v) => Array.isArray(v) && v.length <= 3 && v.every((x) => ['ad', 'vol', 'cookie'].includes(x)),
  cookieRules: (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 500 && Object.entries(v).every(([h, x]) => h && siteOf('https://' + h) && hostOf('https://' + h) === h && ['allow', 'block', 'session'].includes(x)),
  adblock: (v) => typeof v === 'boolean',
  idleMin: (v) => IDLE_MINS.includes(v),
  sleepMin: (v) => [0, 5, 15, 30, 60].includes(v),
  histAll: (v) => typeof v === 'boolean',
  histDays: (v) => [0, 1, 7, 15, 30].includes(v),
  adLevel: (v) => Object.hasOwn(AD_LEVELS, v),
  adOff: (v) => Array.isArray(v) && v.length <= 1000 && v.every((x) => typeof x === 'string' && x),
  adFilters: (v) => typeof v === 'string' && v.length <= 200000,
};
// Dil değişince Aegis'in kendi sayfaları yeni metinlerle açılır; sitelere dokunulmaz
function reloadUI() {
  if (!unlocked || win.isDestroyed()) return;
  win.webContents.once('did-finish-load', () => { pushState(); pushDl(); pushBlocked(); syncVol(); });
  win.webContents.reload();
  for (const t of tabs) if (t.internal) t.view.webContents.reload();
}
// Seçilen simge pencerede, Aegis'in açık sayfalarında ve Aegis'i açan kısayollarda da değişir
const markPng = () => path.join(__dirname, 'assets', settings.appIcon + '-256.png');
function applyMark() {
  win.setIcon(markPng());
  for (const wc of [win.webContents, ...tabs.filter((t) => t.internal).map((t) => t.view.webContents)]) wc.send('mark', settings.appIcon);
  const roaming = app.getPath('appData'), exe = process.execPath, icon = settings.appIcon === 'logo' ? exe : path.join(__dirname, 'assets', settings.appIcon + '.ico');
  for (const dir of [app.getPath('desktop'), path.join(roaming, 'Microsoft/Windows/Start Menu/Programs'), path.join(roaming, 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar')]) {
    const f = path.join(dir, 'Aegis.lnk');
    try { if (shell.readShortcutLink(f).target.toLowerCase() === exe.toLowerCase()) shell.writeShortcutLink(f, 'update', { target: exe, icon, iconIndex: 0 }); } catch { /* bu klasörde kısayol yok */ }
  }
}
const artOf = () => settings.startArt === 'off' ? null : { live: settings.startArt === 'live', src: 'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, 'assets', 'flowers.jpg')).toString('base64') };
const needRestart = () => STRICT.some((k) => settings[k] !== boot[k]);
async function setSetting({ k, v } = {}) {
  if (!Object.hasOwn(CHECKS, k) || !CHECKS[k](v)) return null;
  settings[k] = v;
  if (k === 'histDays') settings.histLast = Date.now(); // süre seçildiği andan başlar
  persist('settings');
  if (k === 'adblock') applyAdblock();
  const failed = (k === 'adLevel' || k === 'adFilters') && (await initAdblock()) === false;
  if (k === 'idleMin') resetIdle();
  if (k === 'theme') nativeTheme.themeSource = v;
  if (k === 'appIcon') applyMark();
  if (k === 'underline') tabs.forEach(linkCss);
  if (k === 'noWebrtc') for (const t of tabs) webrtc(t.view.webContents);
  if (k === 'tabPreview' && !v) for (const t of tabs) t.thumb = '';
  if (k === 'cookieRules') for (const c of await ses().cookies.get({})) if (ruleOf(c.domain) === 'block') await ses().cookies.remove(cookieUrl(c), c.name).catch(() => {});
  if (k === 'volOn' && !v) { for (const t of tabs) t.vol = null; syncVol(); }
  pushState();
  if (k === 'lang') setTimeout(reloadUI, 50);
  return { ...settings, adReady: !!blocker, failed, restart: needRestart() };
}

// Ana şifreyi ya da ikinci şifreyi değiştirir. İkinci şifreyle açılan oturumda "mevcut şifre" odur; yanlış dersek
// gerçek şifre olmadığı anlaşılır. O oturumda ana şifre değişikliği de ikinci kayda yazılır.
function setPassword(which, { cur, next } = {}) {
  const v = readVault();
  if (!v || typeof cur !== 'string' || typeof next !== 'string') return { ok: false, error: tr('Kaydedilemedi') };
  if (!verify(cur, usedAlt ? v.alt : v)) return { ok: false, error: tr('Mevcut şifre yanlış') };
  if (which === 'main') {
    if (next.length < 8) return { ok: false, error: tr('En az 8 karakter olmalı') };
    if (!usedAlt && verify(next, v.alt)) return { ok: false, error: tr('İkinci şifreyle aynı olamaz') };
    if (usedAlt) v.alt = newRecord(next, dek); else Object.assign(v, newRecord(next, dek));
  } else {
    if (next && next.length < 4) return { ok: false, error: tr('En az 4 karakter olmalı') };
    if (next && next === cur) return { ok: false, error: tr('Mevcut şifreyle aynı olamaz') };
    if (usedAlt) return { ok: true };
    v.alt = next ? newRecord(next, null) : randomRecord();
  }
  try { saveVault(v); } catch (err) { return { ok: false, error: tr('Kaydedilemedi') + ': ' + err.message }; }
  return { ok: true };
}

// ---------- izinler ----------
// Sorular Aegis'in kendi penceresinde (app.html) sorulur; sırayla, kilitlenince "hayır" sayılır
let pendingAsk = null, askId = 0, askQueue = Promise.resolve();
function ask(o) {
  const p = askQueue.then(() => new Promise((done) => {
    if (!(unlocked || o.locked) || win.isDestroyed()) return done(false);
    const id = ++askId;
    pendingAsk = { id, done: (v) => { pendingAsk = null; done(v); } };
    win.webContents.focus();
    win.webContents.send('app:ask', { id, ...o });
  }));
  askQueue = p.catch(() => {});
  return p;
}
// Eklenti izinlerinin anlaşılır karşılığı; listede olmayanlar ham adıyla gösterilir
const PERMS = {
  tabs: 'Açık sekmelerini ve adreslerini görme', activeTab: 'Tıkladığında açık sayfaya erişme', history: 'Geçmişini okuma ve değiştirme', cookies: 'Çerezleri okuma ve değiştirme',
  bookmarks: 'Yer imlerini okuma ve değiştirme', downloads: 'İndirmelerini yönetme', storage: 'Kendi verisini saklama', unlimitedStorage: 'Sınırsız veri saklama', scripting: 'Sayfalarda kod çalıştırma',
  userScripts: 'Sayfalarda kullanıcı kodu çalıştırma', notifications: 'Bildirim gösterme', clipboardRead: 'Panonu okuma', clipboardWrite: 'Panoya yazma', contextMenus: 'Sağ tık menüsüne öğe ekleme',
  alarms: 'Zamanlanmış iş çalıştırma', offscreen: 'Arka planda görünmez sayfa açma', webNavigation: 'Hangi sayfalara gittiğini görme', webRequest: 'Ağ isteklerini görme', declarativeNetRequest: 'Ağ isteklerini engelleme',
  declarativeNetRequestWithHostAccess: 'Ağ isteklerini engelleme', nativeMessaging: 'Bilgisayarındaki programlarla konuşma', identity: 'Hesabınla oturum açma', management: 'Diğer eklentileri yönetme', geolocation: 'Konumunu görme', fontSettings: 'Yazı tipi ayarlarını değiştirme',
};
const permLines = (list) => {
  const l = [...new Set(list.filter((x) => typeof x === 'string'))], all = l.some((x) => /^(<all_urls>|(\*|https?):\/\/\*\/)/.test(x));
  const hosts = l.filter((x) => x.includes('://')), out = all ? [tr('Girdiğin tüm sitelerdeki verileri okuma ve değiştirme')] : hosts.map((x) => tr('{0} verilerini okuma ve değiştirme', x.replace(/^[^:]+:\/\//, '').replace(/\/.*$/, '')));
  return [...new Set([...out, ...l.filter((x) => x !== '<all_urls>' && !x.includes('://')).map((x) => tr(PERMS[x] || x))])].slice(0, 30);
};

const AUTO = ['clipboard-sanitized-write', 'fullscreen', 'pointerLock'];
const ASK = { notifications: 'bildirim göstermek', 'clipboard-read': 'panonu okumak' };
const grants = new Map(); // "köken|izin" -> Promise<boolean>, yalnızca bellekte
const decided = new Map(); // aynı anahtar -> son karar
const siteKey = (u) => { try { const x = new URL(u); return x.protocol + '//' + x.host; } catch { return ''; } };
// Site "iznim var mı" diye sorarsa: hassas izinler, sen vermediysen kapalı görünür (Electron varsayılanı hepsine "var" der)
const SENSITIVE = ['notifications', 'clipboard-read', 'deprecated-sync-clipboard-read', 'media', 'geolocation', 'midi', 'midiSysex', 'usb', 'hid', 'serial', 'idle-detection', 'local-fonts', 'display-capture', 'window-management', 'speaker-selection'];
function checkPermission(_wc, perm, origin, d) {
  if (perm === 'clipboard-sanitized-write') markCopy();
  if (!SENSITIVE.includes(perm) || !/^https?:/i.test(origin || '')) return true;
  const kind = perm === 'media' && d?.mediaType !== 'unknown' ? d?.mediaType : null;
  return [...decided].some(([k, ok]) => { const [site, p, ...m] = k.split('|'); return ok && site === siteKey(origin) && p === perm && (!kind || m.includes(kind)); });
}
// Adres çubuğundaki kilit: bağlantı, izinler, çerezler
const PERM_NAMES = { notifications: 'Bildirimler', 'clipboard-read': 'Panoyu okuma', 'media|audio': 'Mikrofon', 'media|video': 'Kamera', 'media|audio|video': 'Kamera ve mikrofon' };
async function siteInfo() {
  const a = active(), url = a && !a.internal ? urlOf(a) : '', site = siteKey(url);
  if (!/^https?:/i.test(site)) return null;
  const perms = [...decided].filter(([k]) => k.startsWith(site + '|')).map(([k, on]) => ({ key: k, name: tr(PERM_NAMES[k.slice(site.length + 1)] || k.slice(site.length + 1)), on }));
  return { id: a.id, host: hostOf(url), secure: site.startsWith('https:'), muted: a.view.webContents.isAudioMuted(), perms, cookies: (await ses().cookies.get({ url })).length };
}
async function siteDo(op, arg) {
  const a = active(), url = a && !a.internal ? urlOf(a) : '', site = siteKey(url);
  if (!/^https?:/i.test(site)) return;
  if (op === 'perm' && decided.has(arg) && arg.startsWith(site + '|')) {
    const on = !decided.get(arg);
    decided.set(arg, on); grants.set(arg, Promise.resolve(on));
    if (!on) a.view.webContents.reload(); // açık kamera/mikrofon da kapansın
  } else if (op === 'clear') {
    await ses().clearData({ dataTypes: SITE_DATA, origins: [site] });
    await ses().cookies.flushStore();
    a.view.webContents.reload();
  }
  pushState();
}
function onPermission(wc, perm, cb, d) {
  if (perm === 'clipboard-sanitized-write') markCopy();
  if (AUTO.includes(perm)) return cb(true);
  const media = perm === 'media' ? [...(d.mediaTypes || [])].sort() : [];
  const what = media.length ? (media.length > 1 ? 'mikrofonunu ve kameranı' : media[0] === 'video' ? 'kameranı' : 'mikrofonunu') + ' kullanmak' : ASK[perm];
  let site = '';
  try { const u = new URL(d.requestingUrl); site = u.protocol + '//' + u.host; } catch {}
  if (!what || !site || !unlocked) return cb(false);
  const key = [site, perm, ...media].join('|');
  if (!grants.has(key)) grants.set(key, ask({ title: tr('{0} {1} istiyor', site, tr(what)), note: tr('Seçimin Aegis kapanana kadar hatırlanır.'), yes: tr('İzin ver') }));
  grants.get(key).then((ok) => { if (!unlocked) grants.delete(key); else if (decided.get(key) !== ok) { decided.set(key, ok); pushState(); } const t = ok && byWc(wc); if (t) { t.keep = true; if (media.length && !d.isMainFrame) { t.cap = { audio: t.cap?.audio || media.includes('audio'), video: t.cap?.video || media.includes('video') }; pushState(); } } cb(ok); }, () => cb(false));
}

// ---------- eklentiler ----------
const extDir = () => path.join(app.getPath('userData'), 'Extensions');
const isExtId = (id) => typeof id === 'string' && /^[a-p]{32}$/.test(id);
// Simge veri adresi olarak verilir: crx:// kasa oturumunda açılsa siteler kurulu eklentileri yoklayabilirdi
function extIcon(x) {
  const sizes = Object.keys(x.manifest.icons || {}).map(Number).sort((a, b) => a - b), size = sizes.find((n) => n >= 48) || sizes.at(-1);
  try { return 'data:image/png;base64,' + fs.readFileSync(path.join(x.path, x.manifest.icons[size])).toString('base64'); } catch { return ''; }
}
const listExts = () => ses().extensions.getAllExtensions().filter((x) => x.path.startsWith(extDir())).map((x) => {
  const m = x.manifest, page = m.options_page || m.options_ui?.page;
  return { id: x.id, name: x.name, version: x.version, description: m.description || '', icon: extIcon(x), options: page ? new URL(page, x.url).href : '', pinned: settings.pinnedExts.includes(x.id) };
});
function pinExt(id) {
  if (!isExtId(id)) return;
  settings.pinnedExts = settings.pinnedExts.includes(id) ? settings.pinnedExts.filter((x) => x !== id) : [...settings.pinnedExts, id];
  persist('settings');
  pushState();
}
async function removeExt(id) {
  if (!isExtId(id)) return;
  if (settings.pinnedExts.includes(id)) pinExt(id);
  await uninstallExtension(id, { session: ses(), extensionsPath: extDir() }).catch((e) => console.error('eklenti kaldırılamadı:', e.message));
}
const byWc = (wc) => tabs.find((t) => t.view.webContents === wc);

function initExtensions() {
  const open = (url, active) => createTab(/^(https?|chrome-extension):/i.test(url) ? url : HOME, { activate: active });
  exts = new ElectronChromeExtensions({
    session: ses(),
    createTab: async (d) => [open(d.url, d.active !== false).view.webContents, win],
    selectTab: (wc) => { const t = byWc(wc); if (t && t.id !== activeId && !addingTab) activate(t.id); },
    removeTab: (wc) => { const t = byWc(wc); if (t && unlocked) closeTab(t.id); },
    createWindow: async (d) => { for (const u of [d.url].flat()) if (u) open(u, true); return win; }, // tek pencereli tarayıcı: sekme olarak aç
    removeWindow: async () => {},
    requestPermissions: (ext, p) => ask({ title: tr('{0} ek izin istiyor', ext.name), lines: permLines([...(p.permissions || []), ...(p.origins || [])]), yes: tr('İzin ver') }),
  });
  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession); // araç çubuğundaki eklenti simgeleri
}

// Kilit açılınca: kilitliyken hiçbir eklenti çalışmaz. Hata ya da takılma sekmelerin açılmasını engellemez.
function loadExtensions() {
  // Süreç kilitten sonra da yaşadıysa mağaza kurulu, yalnızca durdurulan eklentiler yeniden yüklenir
  extLoad = (extLoad ? extLoad.then(() => loadAllExtensions(ses(), extDir())) : installChromeWebStore({
    session: ses(),
    extensionsPath: extDir(),
    beforeInstall: async ({ localizedName, manifest: m, icon }) => {
      const lines = permLines([...(m.permissions || []), ...(m.host_permissions || []), ...(m.content_scripts || []).flatMap((c) => c.matches || [])]);
      const ok = await ask({ title: tr('{0} eklensin mi?', localizedName), icon: icon && !icon.isEmpty() ? icon.toDataURL() : '', lines, note: lines.length ? tr('Bu eklenti şunları yapabilecek:') : tr('Özel bir izin istemiyor.'), yes: tr('Eklentiyi ekle') });
      return { action: ok ? 'allow' : 'deny' };
    },
  })).catch((e) => console.error('eklentiler yüklenemedi:', e.message));
  return Promise.race([extLoad, new Promise((r) => setTimeout(r, 4000))]);
}

// Eklentilerin sakladığı veri clearStorageData ile silinmez. all=false: yalnızca artık kurulu olmayanlarınki.
function purgeExtData(all) {
  const root = path.join(app.getPath('userData'), 'Partitions', 'vault');
  const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
  const keep = all ? [] : ls(extDir());
  const gone = ['Local Extension Settings', 'Sync Extension Settings'].flatMap((d) => ls(path.join(root, d)).filter((id) => !keep.includes(id)).map((id) => path.join(root, d, id)));
  if (!keep.length) gone.push(...['Extension State', 'Extension Rules', 'Extension Scripts'].map((d) => path.join(root, d)));
  for (const p of gone) try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { console.error('eklenti verisi silinemedi:', e.message); }
}

// ---------- her şeyi sıfırla ----------
// Siler: çerezler/oturumlar ve tüm site verisi, geçmiş, yer imleri, kayıtlı sekmeler, ayarlar, şifre ve deneme sayacı.
// Silmez: İndirilenler klasöründeki dosyalar. keepVault=true ise şifre kaydı (vault.json) kalır.
async function wipeAll(keepVault) {
  unlocked = false;
  clearTimeout(idleTimer);
  dropTabs();
  for (const k of Object.keys(timers)) clearTimeout(timers[k]);
  await Promise.all(Object.values(writing));
  for (const d of downloads) if (d.state === 'progressing') d.item.cancel();
  dek = null; after = null; packKey = null; mine = []; icons = {}; history = []; bookmarks = []; savedSession = null; settings = { ...DEFAULTS, lang: settings.lang, startArt: settings.startArt, appIcon: settings.appIcon }; // dil ve görünüş kişisel veri değil: ekran birden değişmesin
  downloads.length = 0; closed = []; lastSession = ''; grants.clear(); decided.clear();
  favCache.clear(); blockedUntil = 0;
  const root = app.getPath('userData');
  if (opened) {
    const s = ses();
    try {
      await s.clearStorageData();
      await s.clearCache();
      await s.clearAuthCache();
      await s.clearHostResolverCache();
      await s.cookies.flushStore();
    } catch (e) { console.error('oturum verisi silinemedi:', e.message); }
    try { for (const x of listExts()) s.extensions.removeExtension(x.id); } catch (e) { console.error('eklentiler kapatılamadı:', e.message); }
  }
  await tidied; // şifreleyen süreç hâlâ yazıyorsa bitsin, yazdığı da silinsin
  // Oturum açıksa klasördeki dosyalar kilitlidir: yukarıda içi boşaltıldı, kalanı sonraki açılışta silinir
  for (const p of [sites.fileOf(root), sites.fileOf(root) + '.tmp', path.join(root, 'sites.bad'), extDir(), ...(opened ? [] : [sites.dirOf(root)])]) await erase(p);
  if (opened) purgeExtData(true);
  for (const n of ['history', 'icons', 'bookmarks', 'session', 'settings', 'resume', ...(keepVault ? [] : ['vault'])]) {
    for (const ext of ['.json', '.json.tmp', '.json.sync']) {
      try { fs.rmSync(path.join(app.getPath('userData'), n + ext), { force: true }); } catch (e) { console.error(n + ' silinemedi:', e.message); }
    }
  }
  nativeTheme.themeSource = settings.theme;
  savePrefs();
  fails = 0;
  initAdblock();
}

// ---------- kapanış ----------
let relaunch = false;
let asked = 0;                    // kapanma sorusunun açıldığı an; -1: cevaplandı, kapanabilir
// true: kapan, null: cevap bekleniyor
function closeAsk() {
  if (hand) return true; // kilitlenip yeniden başlıyor: kapanma soruları sorulmaz
  const files = opt('dlDelete') ? leftovers() : [];
  if (!files.length && (!unlocked || !settings.askClose || tabs.length < 2)) return true;
  // Soru açıkken yeniden kapatmaya basınca kapanır, dosyalar silinmez: arayüz yanıt vermese de pencere kapanabilsin
  if (asked < 0 || (asked && Date.now() - asked > 2000)) return true;
  if (!asked) {
    asked = Date.now();
    if (win.isMinimized()) win.restore(); // görev çubuğundan kapatıldıysa soru görünsün
    win.focus();
    (files.length ? askFiles(files) : sureMany(tabs.length)).then((ok) => { asked = ok ? -1 : 0; if (ok) win.close(); else relaunch = false; });
  }
  return null;
}
// Aegis'ten inen dosyalar. Dönen: kapansın mı. Dosya adları kilit ekranında yazılmaz.
async function askFiles(files) {
  const names = (l) => (unlocked ? l.slice(0, 8).map((f) => path.basename(f.path)).concat(l.length > 8 ? '…' : []) : []);
  const pick = await ask({ title: tr('Dikkat: Aegis\'ten inen {0} dosya silinecek', files.length), note: tr('Silinen dosyalar geri gelmez.'), lines: names(files), yes: tr('Sil ve kapat'), alt: tr('Dosyaları tut ve kapat'), danger: true, locked: true });
  if (!pick) return false;
  const stuck = pick === true ? files.filter((f) => { try { fs.rmSync(f.path); return false; } catch { return true; } }) : [];
  if (stuck.length) await ask({ title: tr('Bazı dosyalar silinemedi'), lines: names(stuck), yes: tr('Kapat'), now: true, only: true, locked: true });
  mine = [];
  return true;
}

// ---------- IPC
// Ana pencerenin arayüzünden (app.html / lock.html) gelen çağrılar
const fromUI = (e) => win && e.sender === win.webContents;
// Yalnızca bizim panel.html sayfasından gelen çağrılar (web sayfaları file: URL'ine gidemez)
const fromPanel = (e) => e.senderFrame?.url.startsWith(PANEL_URL) && tabs.some((t) => t.view.webContents === e.sender);

app.whenReady().then(() => {
  tidied = sites.tidy(app.getPath('userData')).catch((e) => console.error('yarım kalan site verisi silinemedi:', e.message));
  if (!resumed) erase(dataFile('resume'));
  initAdblock();

  const w = resumed?.win, back = w && !w.focus; // kilitlenirken öndeki pencere değildi: kimsenin önüne çıkmaz, odağı almadan küçülmüş açılır
  win = new BrowserWindow({
    width: 1280, height: 820,
    ...(w && { x: w.x, y: w.y, width: w.width, height: w.height, show: w.focus }), ...(back && { focusable: false }),
    backgroundColor: '#17161a',
    icon: markPng(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1b1a1d', symbolColor: '#f3f1f4', height: 41 },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  win.setMenuBarVisibility(false);
  if (back) { win.minimize(); win.setFocusable(true); }
  else if (w) { win.setAlwaysOnTop(true); win.setAlwaysOnTop(false); } // Windows yeni süreci öne almayabilir: hiç değilse arkada kalmasın
  if (w?.max) { if (back) win.once('restore', () => win.maximize()); else win.maximize(); }
  if (resumed) armQuit();
  win.on('resize', layout);
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);
  // Pencereyle birlikte sekmeler de yok edilir; oturum ondan önce yazılmalı
  win.on('blur', endCycle);
  win.on('close', (e) => {
    if (!closeAsk()) return e.preventDefault();
    saveAll(); if (dek) cleanUp(); unlocked = false; clearTimeout(idleTimer);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('before-input-event', hotkey);
  // Arayüz yeniden yüklenirse açık kalmış menü/sürükleme durumu görünümleri gizli bırakmasın
  win.webContents.on('did-start-loading', () => { overlays.clear(); layout(); });
  win.loadFile(path.join(__dirname, 'lock.html'));
  fromApp(process.argv);

  ipcMain.handle('vault:art', (e) => fromUI(e) ? artOf() : null);
  ipcMain.handle('vault:status', (e) => fromUI(e) ? { hasPassword: !!readVault() } : null);

  // 'dek' ancak site verisi ve ayarlar açılınca atanır: pencere bu sırada kapanırsa boş bellek dosyaların üstüne yazılmasın
  const enter = async (key) => {
    let how;
    try { how = await openSites(key); } catch (err) { return { ok: false, error: err.code === 'ENOSPC' ? tr('Diskte yer kalmadı. Yer açıp yeniden dene.') : tr('Site verisi açılamadı') + ': ' + (err.code || err.message) }; }
    dek = key;
    loadData();
    if (resumed && how !== 'live') await bringBack();
    unlock(how);
    return { ok: true };
  };
  // Aynı anda tek kilit açma; endLocked bitmesini bekler
  const one = (fn) => (e, ...a) => {
    if (!fromUI(e) || unlocked || opening) return { ok: false };
    const p = Promise.resolve(locking).then(() => fn(...a));
    opening = p.catch(() => {}).finally(() => { opening = null; });
    return p;
  };
  ipcMain.handle('vault:setup', one(async (pw) => {
    if (readVault()) return { ok: false };
    if (typeof pw !== 'string' || pw.length < 8) return { ok: false, error: tr('En az 8 karakter') };
    const key = crypto.randomBytes(32);
    saveVault({ ...newRecord(pw, key), alt: randomRecord() });
    usedAlt = false;
    return enter(key);
  }));

  ipcMain.handle('vault:unlock', one(async (pw) => {
    const wait = blockedUntil - Date.now();
    if (wait > 0) return { ok: false, wait: Math.ceil(wait / 1000) };
    const v = readVault();
    if (!v || typeof pw !== 'string') return { ok: false };
    // İki doğrulama da her zaman yapılır: süreden hangi şifrenin denendiği anlaşılmasın
    const isReal = verify(pw, v);
    const isDuress = verify(pw, v.alt || randomRecord());
    if (isReal) {
      usedAlt = false;
      let key;
      try { key = dataKey(pw, v); } catch (err) { return { ok: false, error: tr('Kaydedilemedi') + ': ' + err.message }; }
      return enter(key);
    }
    if (isDuress) {
      // İkinci şifre: tüm veriyi sessizce sil, sonra normal bir açılışmış gibi boş tarayıcıyı aç
      await wipeAll(true);
      usedAlt = true;
      let key;
      try { key = dataKey(pw, v); } catch { key = crypto.randomBytes(32); }
      return enter(key);
    }
    fails++;
    blockedUntil = Date.now() + Math.min(2 ** fails * 500, 60000);
    return { ok: false, wait: Math.ceil((blockedUntil - Date.now()) / 1000) };
  }));

  // "Şifremi unuttum": şifre kurtarılamaz, tek yol her şeyi silip yeniden kurmak
  ipcMain.handle('vault:reset', one(async (confirm) => {
    if (confirm !== tr('SIFIRLA')) return { ok: false };
    await wipeAll();
    return { ok: true };
  }));

  const ui = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (fromUI(e) && unlocked) fn(...a); });
  ipcMain.on('app:lock', (e) => { if (fromUI(e)) lock(); });
  ui('app:go', (input) => {
    const a = active();
    if (!a || (a.internal && !isStart(a))) createTab(toUrl(input));
    else a.view.webContents.loadURL(toUrl(input));
  });
  ui('app:nav', nav);
  ui('app:newtab', newTab);
  ui('app:dl', dlOp);
  ui('app:activate', (id) => Number.isInteger(id) && activate(id));
  ui('app:close', (id) => Number.isInteger(id) && closeTab(id));
  ui('app:order', orderTabs);
  ui('app:group-do', groupDo);
  ipcMain.handle('app:group', (e, id, onto) => (fromUI(e) && unlocked && settings.tabGroup ? groupTab(id, onto) : null));
  ui('app:tip', showTip);
  ipcMain.handle('app:cookies', (e) => (fromUI(e) && unlocked && settings.cookieOn ? cookieList() : null));
  ipcMain.handle('app:cookie-do', (e, op, a) => (fromUI(e) && unlocked && settings.cookieOn ? cookieDo(op, a) : ''));
  ui('app:tabmenu', tabMenu);
  ui('app:mute', muteTab);
  ui('app:vol', setVol);
  ipcMain.handle('app:site', (e) => (fromUI(e) && unlocked ? siteInfo() : null));
  ui('app:site-do', (op, arg) => siteDo(op, arg).catch((err) => console.error('site:', err.message)));
  ipcMain.handle('app:vol-target', (e, id) => { volTarget = fromUI(e) && tab(id)?.vol ? id : null; return volTarget !== null; });
  // Yalnızca arayüz penceresi, yalnızca az önce istediği sekmenin sesini alabilir
  win.webContents.session.setDisplayMediaRequestHandler((q, cb) => {
    const t = q.frame === win.webContents.mainFrame && tab(volTarget);
    volTarget = null;
    cb(t && t.vol && !t.asleep ? { audio: t.view.webContents.mainFrame } : {});
  });
  ui('app:cmd', (name) => { if (Object.hasOwn(COMMANDS, name)) COMMANDS[name](); });
  ipcMain.handle('app:complete', (e, p) => (fromUI(e) && unlocked && settings.urlComplete ? complete(p) : ''));
  ui('app:sub', (on) => { if (subOpen !== !!on) { subOpen = !!on; layout(); } });
  ipcMain.on('app:answer', (e, id, v) => { if (fromUI(e) && pendingAsk?.id === id) pendingAsk.done(v === 'alt' ? v : v === true); }); // kilit ekranı da cevaplar
  ui('app:overlay', (name, on) => setOverlay(name, !!on));
  ui('app:split', (id, side) => Number.isInteger(id) && doSplit(id, side));
  ui('app:unsplit', () => { split = null; layout(); pushState(); });
  ui('app:ratio', (r) => { ratio = clampRatio(r); layout(); pushState(); });
  ui('app:bookmark', bookmarkPage);
  ui('app:bm', bookmarkOp);
  ui('app:external', () => { const a = active(); if (a && !a.internal) openExternal(a.view.webContents.getURL()); });
  ui('app:togglemax', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
  let winDrag = null;
  ui('app:windrag', (phase, dx, dy) => {
    if (phase === 'start') winDrag = win.isMaximized() ? null : win.getBounds();
    else if (phase === 'move' && winDrag) win.setBounds({ ...winDrag, x: winDrag.x + Math.round(dx), y: winDrag.y + Math.round(dy) });
    else winDrag = null;
  });
  // Menü/ayraç/sürükleme sırasında web görünümleri gizlenir; yerine o anki görüntüleri gösteririz ki sayfa kaybolmasın
  ipcMain.handle('app:snapshot', async (e) => {
    if (!fromUI(e) || !unlocked || overlays.size) return [];
    const out = [];
    for (const t of visible()) {
      try {
        const b = t.view.getBounds();
        const img = await t.view.webContents.capturePage();
        if (!img.isEmpty() && b.width > 0) out.push({ ...b, src: 'data:image/jpeg;base64,' + img.resize({ width: b.width }).toJPEG(70).toString('base64') });
      } catch {}
    }
    return out;
  });
  ui('app:open', openInternal);
  ui('app:feed', (url) => { if (isWeb(url)) createTab(url); });
  ui('app:find', (text, forward, next) => find(String(text || ''), forward, next));
  ui('app:findstop', () => { const a = active(); if (a) { a.view.webContents.stopFindInPage('clearSelection'); a.view.webContents.focus(); } });

  ipcMain.handle('adblock:get', (e) => (fromUI(e) && unlocked ? adState() : null));
  ipcMain.handle('adblock:set', (e, on) => {
    if (!fromUI(e) || !unlocked) return null;
    settings.adblock = !!on;
    persist('settings');
    applyAdblock();
    return adState();
  });
  ui('adblock:site', (on) => adSite(!!on));

  // Bölünmüş ekranda tıklanan panel odağı alır
  ipcMain.on('pane', (e) => {
    const t = tabs.find((x) => x.view.webContents === e.sender);
    if (t && split && split.includes(t.id) && t.id !== activeId) { activeId = t.id; pushState(); }
  });
  ipcMain.on('painted', (e) => whiten(byWc(e.sender)));
  ipcMain.on('typed', (e) => { const t = byWc(e.sender); if (t) t.typed = true; }); // yazılan metin uykuda kaybolmasın
  // Ana sayfadaki kamera/mikrofon yayını başladı ya da bitti
  ipcMain.on('cap', (e, c) => { const t = byWc(e.sender); if (!t || !unlocked) return; t.cap = c?.audio || c?.video ? { audio: !!c.audio, video: !!c.video } : null; pushState(); });
  ipcMain.on('copied', () => { if (unlocked) markCopy(); });
  ipcMain.on('activity', () => { if (unlocked) resetIdle(); else lastInput = Date.now(); });

  // Yalnızca yerel sayfaların preload'u ister
  ipcMain.on('lang', (e) => { e.returnValue = { lang: settings.lang, text: LANGS[settings.lang] || {}, icon: settings.appIcon }; });

  // panel.html (geçmiş / yer imleri / indirilenler)
  ipcMain.handle('data', (e, op, a) => {
    if (!fromPanel(e) || !unlocked) return null;
    switch (op) {
      case 'settings': return { ...settings, adReady: !!blocker, restart: needRestart() };
      case 'restart': relaunch = true; app.quit(); return true;
      case 'dlPick': return dialog.showOpenDialog(win, { defaultPath: dlDir(), properties: ['openDirectory', 'createDirectory'] }).then((x) => { if (!x.canceled && x.filePaths[0]) { settings.dlDir = x.filePaths[0]; persist('settings'); } return dlDir(); });
      case 'dlReset': settings.dlDir = ''; persist('settings'); return dlDir();
      case 'dlDir': return dlDir();
      case 'defaultBrowser': return registerBrowser().then(() => shell.openExternal('ms-settings:defaultapps?registeredAppUser=Aegis')).then(() => true, (err) => { console.error('kayıt:', err.message); return false; });
      case 'siteList': return siteList();
      case 'siteWipe': return siteWipe(a).catch(() => false);
      case 'dataSize': return dataSize();
      case 'start': return startData();
      case 'startIcons': return startIcons();
      case 'startArt': return artOf();
      case 'go': if (typeof a === 'string' && a.trim()) e.sender.loadURL(toUrl(a)); return true;
      case 'set': return setSetting(a);
      case 'password': return setPassword('main', a);
      case 'password2': return setPassword('second', a);
      case 'about': return { version: require('./package.json').version, chrome: process.versions.chrome, electron: process.versions.electron };
      case 'link': if (/^https:\/\//.test(a)) createTab(a); return true;
      case 'feeds': return settings.feeds;
      case 'feedGet': return feedGet(a);
      case 'feedAdd': return feedAdd(a);
      case 'feedDel': return feedDel(a);
      case 'article': if (isWeb(a)) createTab(a); return true;
      case 'exts': return listExts();
      case 'extPin': pinExt(a); return listExts();
      case 'extRemove': return removeExt(a).then(listExts);
      case 'extOptions': { const x = listExts().find((y) => y.id === a); if (x?.options) createTab(x.options); return true; }
      case 'webstore': COMMANDS.webstore(); return true;
      case 'bookmarks': return bookmarks;
      case 'unbookmark': bookmarks = bookmarks.filter((b) => b.t !== a); persist('bookmarks'); pushState(); return true;
      case 'history': return history;
      case 'unhistory': history = history.filter((h) => h.t !== a); persist('history'); pruneVol(); return true;
      case 'cleanCount': return cleanCount(a);
      case 'clean': return clean(a?.q, a?.kinds);
      case 'downloads': return dlList();
      case 'dlOpen': case 'dlShow': case 'dlCancel': dlOp(op, a); return true;
      case 'dlClear': for (let i = downloads.length - 1; i >= 0; i--) if (downloads[i].state !== 'progressing') downloads.splice(i, 1); pushDl(); return true;
    }
    return null;
  });
  ipcMain.on('data:open', (e, url) => {
    if (fromPanel(e) && /^https?:/i.test(url)) e.sender.loadURL(url);
  });
});

app.on('before-quit', () => {
  if (opened) ses().cookies.flushStore().catch(() => {});
  saveAll();
});
// Site verisini Aegis kapanınca şifreleyecek süreç bir kez başlar. Kilitliyken anahtar packKey'dedir.
let sealing = null;
const sealSites = () => sealing ||= (async () => {
  const key = packKey || (dek && sites.newKey(dek));
  if (opened && key) await sites.packLater(app.getPath('userData'), key, [process.pid, ...app.getAppMetrics().map((m) => m.pid)]);
})().catch((e) => console.error('site verisi şifrelenemeyecek:', e.message));
// Son temizlik bitmeden süreç kapanmaz (en çok 15 saniye)
let ended = false;
app.on('will-quit', (e) => {
  if (!ended) {
    e.preventDefault();
    ended = true;
    within(Promise.all([cleaning, !opened ? endLocked() : hand ? ses().cookies.flushStore() : endClean()]), 15000).catch((err) => console.error('son temizlik:', err.message))
      .then(sealSites).finally(() => setImmediate(() => app.quit())); // bu olay bitmeden çağrılan quit yok sayılır, süreç asılı kalır
  } else {
    if (hand) try {
      const k = crypto.randomBytes(32);
      fs.writeFileSync(handFile, seal(k, Buffer.from(JSON.stringify({ ...hand, waiting })), 'restart'));
      process.env.AEGIS_RESUME = k.toString('hex');
    } catch (err) { console.error('kilit bilgisi bırakılamadı:', err.message); }
    // Aegis bir bağlantıyla açıldıysa o bağlantı her yeniden başlatmada baştan açılmasın
    if (relaunch || hand) app.relaunch({ args: process.argv.slice(1).filter((a) => !isWeb(a)) });
    // Chromium bazen kapanırken asılı kalıyor; asılı süreç Aegis'in yeniden açılmasını engeller. Veriler bu noktada yazılmıştır.
    new Worker('setTimeout(() => process.kill(process.pid), 5000)', { eval: true });
  }
});
app.on('window-all-closed', () => app.quit());
