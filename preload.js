const { contextBridge, ipcRenderer, webFrame } = require('electron');
if (process.isMainFrame) ipcRenderer.on('run', (_e, code) => { webFrame.executeJavaScriptInIsolatedWorld(998, [{ code }]).catch(() => {}); });

// Her sayfada: sadece "aktivite var" ve "bu panele tıklandı" sinyali gönderir, API açmaz.
let last = 0;
const ping = () => {
  const now = Date.now();
  if (now - last > 1000) { last = now; ipcRenderer.send('activity'); }
};
for (const ev of ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart']) {
  window.addEventListener(ev, ping, { passive: true, capture: true });
}
let typed = 0;
window.addEventListener('input', (e) => { if (e.isTrusted && Date.now() - typed > 1000) { typed = Date.now(); ipcRenderer.send('typed'); } }, { passive: true, capture: true });
window.addEventListener('mousedown', () => ipcRenderer.send('pane'), { passive: true, capture: true });
// Kilitlenince pano temizlensin diye yalnızca "bir şey kopyalandı" haberi gider
for (const ev of ['copy', 'cut']) window.addEventListener(ev, (e) => { if (e.isTrusted) ipcRenderer.send('copied'); }, { passive: true, capture: true });
// Sekme, sayfa ilk kez çizilene kadar koyu zeminde bekler
if (process.isMainFrame) new PerformanceObserver((_l, o) => { o.disconnect(); ipcRenderer.send('painted'); }).observe({ type: 'paint', buffered: true });
// Başka siteden gelindiyse sayfa, önceki adresi betikle de göremesin
if (process.isMainFrame && process.argv.includes('--aegis-noref') && document.referrer) {
  const base = (h) => { const p = h.split('.'); return p.slice(/^(com|co|gov|edu|org|net|gen|ac|bel|k12)$/.test(p.at(-2)) ? -3 : -2).join('.'); };
  if (base(new URL(document.referrer).hostname) !== base(location.hostname)) contextBridge.executeInMainWorld({ func: () => { Object.defineProperty(document, 'referrer', { get: () => '' }); } });
}

// func değer döndürmemeli: köprüden geçemeyen dönüş değeri ön yüklemeyi yarıda keser
if (process.isMainFrame && /^https?:$/.test(location.protocol) && process.argv.includes('--aegis-gpc')) contextBridge.executeInMainWorld({ func: () => { Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, enumerable: true, configurable: true }); } });
// Sayfa kendiliğinden geçiş anahtarı isteyince Windows penceresi açılıyor (Chrome'daki sessiz öneri Electron'da yok).
// Yalnızca kullanıcı tıkladıktan sonra gelen isteklere izin verilir.
if (process.isMainFrame && /^https?:$/.test(location.protocol)) contextBridge.executeInMainWorld({
  func: () => {
    if (!window.PublicKeyCredential) return;
    const wrap = (name) => {
      CredentialsContainer.prototype[name] = new Proxy(CredentialsContainer.prototype[name], {
        apply: (f, self, a) => {
          const o = a[0];
          if (!o?.publicKey || (o.mediation !== 'conditional' && navigator.userActivation.isActive)) return Reflect.apply(f, self, a);
          if (o.mediation !== 'conditional') return Promise.reject(new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError'));
          return new Promise((_, no) => { const stop = () => no(o.signal.reason); if (o.signal?.aborted) stop(); else o.signal?.addEventListener('abort', stop); });
        },
      });
    };
    wrap('get'); wrap('create');
    PublicKeyCredential.isConditionalMediationAvailable = new Proxy(PublicKeyCredential.isConditionalMediationAvailable, { apply: () => Promise.resolve(false) });
    if (PublicKeyCredential.getClientCapabilities) PublicKeyCredential.getClientCapabilities = new Proxy(PublicKeyCredential.getClientCapabilities, { apply: (f, self, a) => Reflect.apply(f, self, a).then((c) => ({ ...c, conditionalGet: false, conditionalCreate: false })) });
  },
});
// Kamera/mikrofon yayını sürüyor mu? Kilit simgesi buna bakar.
if (process.isMainFrame && /^https?:$/.test(location.protocol) && location.hostname !== 'accounts.google.com') contextBridge.executeInMainWorld({
  args: [(c) => ipcRenderer.send('cap', c)],
  func: (report) => {
    if (!window.MediaDevices) return;
    const live = new Set();
    let timer = null, last = '';
    const check = () => {
      for (const t of live) if (t.readyState !== 'live') live.delete(t);
      const c = { audio: [...live].some((t) => t.kind === 'audio'), video: [...live].some((t) => t.kind === 'video') };
      if (last !== (last = JSON.stringify(c))) report(c);
      if (!live.size) { clearInterval(timer); timer = null; }
    };
    MediaDevices.prototype.getUserMedia = new Proxy(MediaDevices.prototype.getUserMedia, {
      apply: (f, self, a) => { const p = Reflect.apply(f, self, a); p.then((s) => { for (const t of s.getTracks()) live.add(t); check(); timer ||= setInterval(check, 1000); }, () => {}); return p; },
    });
    MediaStreamTrack.prototype.clone = new Proxy(MediaStreamTrack.prototype.clone, { apply: (f, self, a) => { const t = Reflect.apply(f, self, a); if (live.has(self)) live.add(t); return t; } });
  },
});

// ---- siteye özel ----
if (/^https?:$/.test(location.protocol)) {
  // Kopyalama ve sağ tık engeli kalkan sitede bu olaylar sayfanın betiklerine hiç ulaşmaz
  let free = false;
  if (process.isMainFrame) ipcRenderer.invoke('page').then((p) => { free = !!p?.free; }, () => {});
  for (const ev of ['contextmenu', 'copy', 'cut', 'selectstart', 'dragstart']) window.addEventListener(ev, (e) => { if (free) e.stopImmediatePropagation(); }, true);
  window.addEventListener('keydown', (e) => { if (free && (e.ctrlKey || e.metaKey) && /^[acx]$/i.test(e.key)) e.stopImmediatePropagation(); }, true);
  // Alt+tık: bağlantının önizlemesi
  window.addEventListener('click', (e) => {
    const a = e.isTrusted && e.altKey && !e.ctrlKey && !e.shiftKey && !e.button && e.composedPath().find((n) => n.localName === 'a' && n.href);
    if (!a || !/^https?:/.test(a.href)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    ipcRenderer.send('peek', a.href);
  }, true);
}

// ---- yarım kalan formlar ----
// Yalnızca kullanıcının yazdığı alanlar; şifre, kart ve kod alanları hiç alınmaz
if (process.isMainFrame && /^https?:$/.test(location.protocol)) {
  const FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable=true], [contenteditable=plaintext-only]', edited = new Set();
  const label = (e) => e.name || e.id || '', secret = (e) => /^(password|hidden|file|submit|button|image|reset)$/.test(e.type) || /cc-|password|one-time/.test(e.autocomplete || '') || /card|cvv|cvc|otp|passw|şifre|sifre|parola|iban|pin\b/i.test(label(e) + ' ' + (e.placeholder || ''));
  let timer = null, sent = '[]';
  const collect = () => {
    timer = null;
    const all = [...document.querySelectorAll(FIELDS)], out = [];
    for (const e of edited) {
      const i = all.indexOf(e), v = e.isContentEditable ? e.innerText : e.value;
      if (i < 0 || (!v && e.type !== 'checkbox') || v.length > 100000) { if (i < 0) edited.delete(e); continue; }
      out.push(/^(checkbox|radio)$/.test(e.type) ? { i, n: label(e), c: e.checked } : { i, n: label(e), v });
    }
    if (sent !== (sent = JSON.stringify(out))) ipcRenderer.send('form', location.href, out.slice(0, 200));
  };
  const soon = () => { if (edited.size) timer ||= setTimeout(collect, 700); };
  window.addEventListener('input', (e) => { const t = e.composedPath()[0]; const f = t?.closest?.(FIELDS); if (e.isTrusted && f && !secret(f)) { edited.add(f); soon(); } }, { passive: true, capture: true });
  for (const ev of ['keydown', 'click']) window.addEventListener(ev, soon, { passive: true, capture: true }); // gönderilen mesaj kutusu boşalır: taslak da silinir
  window.addEventListener('submit', (e) => { for (const x of edited) if (e.target.contains(x)) edited.delete(x); clearTimeout(timer); timer = setTimeout(collect, 50); }, { passive: true, capture: true });
  ipcRenderer.on('form', (_e, list) => {
    let left = list, tries = 0;
    const fill = () => {
      const all = [...document.querySelectorAll(FIELDS)];
      left = left.filter((x) => {
        const e = all[x.i] && label(all[x.i]) === x.n ? all[x.i] : x.n && all.find((y) => label(y) === x.n);
        if (!e || secret(e)) return true;
        if ('c' in x) e.checked = x.c;
        else if (e.isContentEditable) { if (!e.innerText.trim()) e.innerText = x.v; }
        else if (e.localName === 'select' || !e.value || e.value === e.defaultValue) e.value = x.v; // sayfanın kendi geri getirdiği metin ezilmesin
        edited.add(e);
        for (const ev of ['input', 'change']) e.dispatchEvent(new Event(ev, { bubbles: true }));
        return false;
      });
      if (left.length && tries++ < 10) setTimeout(fill, 500); // alanları sonradan kuran sayfalar
      else soon();
    };
    fill();
  });
}

// ---- parmak izi koruması ----
// Çizim, ses ve donanım bilgisi her sitede ve her açılışta biraz farklı görünür; aynı sitede hep aynıdır (her okuyuşta değişse belli olurdu)
// shortcut: Worker içindeki çizimler (OffscreenCanvas) kapsanmaz; orası gerekirse Worker kurucusu sarılır
const mask = process.argv.find((a) => a.startsWith('--aegis-mask='));
if (mask && /^(https?|about|blob):$/.test(location.protocol)) contextBridge.executeInMainWorld({
  args: [mask.slice(13) + (location.hostname.split('.').slice(-2).join('.') || 'x')],
  func: (seed) => {
    let h = 2166136261;
    for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const rnd = (i) => { let x = Math.imul(h ^ i, 0x5bd1e995); x ^= x >>> 15; return ((Math.imul(x, 0x5bd1e995) ^ (x >>> 13)) >>> 0) / 4294967296; };
    const wrap = (o, k, apply) => { if (o?.[k]) o[k] = new Proxy(o[k], { apply }); };
    const give = (o, k, v) => { const d = o && Object.getOwnPropertyDescriptor(o, k); if (d?.get) Object.defineProperty(o, k, { ...d, get: new Proxy(d.get, { apply: (f, self) => { Reflect.apply(f, self, []); return v; } }) }); };
    const C2 = self.CanvasRenderingContext2D?.prototype, EL = self.HTMLCanvasElement?.prototype;
    const read = C2?.getImageData, put = C2?.putImageData, ctx = EL?.getContext;
    // Boyalı piksellerin küçük bir kısmında renk bir birim oynar: gözle görülmez
    const noise = (d, w, x0, y0) => { for (let i = 0; i < d.length; i += 4) { const p = ((y0 + ((i / 4 / w) | 0)) * 4099 + x0 + ((i / 4) % w)) | 0; if (d[i + 3] === 255 && rnd(p) < 0.06) d[i + (p % 3 + 3) % 3] ^= 1; } };
    if (read) {
      wrap(C2, 'getImageData', (f, self, a) => { const r = Reflect.apply(f, self, a); noise(r.data, r.width, a[0] | 0, a[1] | 0); return r; });
      const copy = (el) => {
        if (!el.width || !el.height || el.width * el.height > 4e6) return el;
        const c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
        const g = Reflect.apply(ctx, c, ['2d']);
        try { g.drawImage(el, 0, 0); const d = Reflect.apply(read, g, [0, 0, c.width, c.height]); noise(d.data, d.width, 0, 0); Reflect.apply(put, g, [d, 0, 0]); return c; } catch { return el; }
      };
      for (const k of ['toDataURL', 'toBlob']) wrap(EL, k, (f, self, a) => Reflect.apply(f, copy(self), a));
    }
    for (const G of [self.WebGLRenderingContext, self.WebGL2RenderingContext]) wrap(G?.prototype, 'getParameter', (f, self, a) => { const r = Reflect.apply(f, self, a); return a[0] === 37445 ? 'Google Inc. (Intel)' : a[0] === 37446 ? 'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' : r; });
    const done = new WeakSet();
    wrap(self.AudioBuffer?.prototype, 'getChannelData', (f, self, a) => { const r = Reflect.apply(f, self, a); if (!done.has(r)) { done.add(r); for (let i = 0; i < r.length; i += 97) r[i] += (rnd(i) - 0.5) * 2e-7; } return r; });
    wrap(self.AnalyserNode?.prototype, 'getFloatFrequencyData', (f, self, a) => { Reflect.apply(f, self, a); for (let i = 0; i < a[0].length; i += 7) a[0][i] += (rnd(i) - 0.5) * 1e-3; });
    give(Navigator.prototype, 'hardwareConcurrency', 8);
    give(Navigator.prototype, 'deviceMemory', 8);
  },
});

// API sadece yerel sayfalara (lock.html / app.html / panel.html) açılır.
if (location.protocol === 'file:') {
  let { lang, text, icon } = ipcRenderer.sendSync('lang');
  const tr = (t, ...a) => (Object.hasOwn(text, t) ? text[t] : t).replace(/\{(\d)\}/g, (_, i) => a[i]);
  contextBridge.exposeInMainWorld('tr', tr);
  // Seçili Aegis simgesi: sayfalar yeni resme mark() ile sorar, duranlar (img.mark) burada değişir
  contextBridge.exposeInMainWorld('mark', (size) => `assets/${icon}-${size}.png`);
  const dress = () => { for (const i of document.querySelectorAll('img.mark')) i.src = i.getAttribute('src').replace(/\w+(?=-\d+\.png$)/, icon); };
  ipcRenderer.on('mark', (_e, name) => { icon = name; dress(); });
  // HTML içinde yazılı duran metinler bir kez, sayfa kurulurken çevrilir
  window.addEventListener('DOMContentLoaded', () => {
    document.documentElement.lang = lang;
    dress();
    for (const e of document.body.querySelectorAll('*')) {
      for (const k of ['title', 'placeholder', 'aria-label']) if (e.hasAttribute(k)) e.setAttribute(k, tr(e.getAttribute(k)));
      if (e.tagName !== 'SCRIPT') for (const n of e.childNodes) if (n.nodeType === 3 && n.data.trim()) n.data = n.data.replace(/\S[^]*\S|\S/, (m) => tr(m.replace(/\s+/g, ' ')));
    }
  });
  if (location.pathname.endsWith('/panel.html')) {
    contextBridge.exposeInMainWorld('data', {
      call: (op, arg) => ipcRenderer.invoke('data', op, arg),
      open: (url) => ipcRenderer.send('data:open', url),
      onDownloads: (cb) => ipcRenderer.on('data:downloads', (_e, d) => cb(d)),
    });
  } else {
    const send = (ch) => (...a) => ipcRenderer.send(ch, ...a);
    const on = (ch) => (cb) => ipcRenderer.on(ch, (_e, ...a) => cb(...a));
    // electron-chrome-extensions'ın eklenti düğmesi kanalı
    const crx = (name, ...a) => ipcRenderer.invoke('crx-msg-remote', 'persist:vault', 'browserAction.' + name, ...a);
    contextBridge.exposeInMainWorld('vault', {
      status: () => ipcRenderer.invoke('vault:status'),
      art: () => ipcRenderer.invoke('vault:art'),
      setup: (pw) => ipcRenderer.invoke('vault:setup', pw),
      unlock: (pw) => ipcRenderer.invoke('vault:unlock', pw),
      reset: (confirm) => ipcRenderer.invoke('vault:reset', confirm),
      onOpening: on('vault:opening'),
      lock: send('app:lock'),
      go: send('app:go'),
      nav: send('app:nav'),
      newTab: send('app:newtab'),
      activate: send('app:activate'),
      close: send('app:close'),
      overlay: send('app:overlay'),
      external: send('app:external'),
      snapshot: () => ipcRenderer.invoke('app:snapshot'),
      winDrag: send('app:windrag'),
      toggleMax: send('app:togglemax'),
      split: send('app:split'),
      unsplit: send('app:unsplit'),
      ratio: send('app:ratio'),
      bookmark: send('app:bookmark'),
      bm: send('app:bm'),
      onBmEdit: on('app:bm-edit'),
      open: send('app:open'),
      fold: send('app:fold'),
      find: send('app:find'),
      findStop: send('app:findstop'),
      adblockGet: () => ipcRenderer.invoke('adblock:get'),
      adblock: (onOff) => ipcRenderer.invoke('adblock:set', onOff),
      order: send('app:order'),
      group: (id, onto) => ipcRenderer.invoke('app:group', id, onto),
      groupDo: send('app:group-do'),
      onGroupEdit: on('app:group-edit'),
      tip: send('app:tip'),
      cookies: () => ipcRenderer.invoke('app:cookies'),
      cookieDo: (op, a) => ipcRenderer.invoke('app:cookie-do', op, a),
      tabMenu: send('app:tabmenu'),
      mute: send('app:mute'),
      vol: send('app:vol'),
      site: () => ipcRenderer.invoke('app:site'),
      siteDo: send('app:site-do'),
      feed: send('app:feed'),
      volTarget: (id) => ipcRenderer.invoke('app:vol-target', id),
      cmd: send('app:cmd'),
      complete: (prefix) => ipcRenderer.invoke('app:complete', prefix),
      sub: send('app:sub'),
      onAsk: on('app:ask'),
      answer: send('app:answer'),
      adSite: send('adblock:site'),
      extState: () => crx('getState'),
      extActivate: (details) => crx('activate', details),
      onExtUpdate: (cb) => { ipcRenderer.on('browserAction.update', () => cb()); crx('addObserver'); },
      dl: send('app:dl'),
      onDownloads: on('app:downloads'),
      onBlocked: on('app:blocked'),
      onState: on('app:state'),
      onFocusUrl: on('app:focus-url'),
      splitAt: send('app:split-at'),
      search: (text) => ipcRenderer.invoke('app:search', text),
      run: send('app:run'),
      onPalette: on('app:palette'),
      onNote: on('app:note'),
      peek: send('app:peek-do'),
      space: send('app:space'),
      burnInfo: () => ipcRenderer.invoke('app:burn-info'),
      siteOpt: send('app:site-opt'),
      burn: send('app:burn'),
      onFindOpen: on('app:find-open'),
      onFindClose: on('app:find-close'),
      onFound: on('app:found'),
    });
  }
}
