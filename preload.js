const { contextBridge, ipcRenderer } = require('electron');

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
      onFindOpen: on('app:find-open'),
      onFindClose: on('app:find-close'),
      onFound: on('app:found'),
    });
  }
}
