// Açık sayfanın içinde, yalıtılmış dünyada çalıştırılan parçalar (main.js: inPage). Sayfanın kendi betikleri bunları göremez.
const call = (fn) => (...a) => `(${fn})(${a.map((x) => JSON.stringify(x)).join(',')})`;

// Çerez penceresini bulup reddeder. Dönen: basıldı mı
const reject = call(async () => {
  const KNOWN = '#onetrust-reject-all-handler, .ot-pc-refuse-all-handler, #CybotCookiebotDialogBodyButtonDecline, #CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll, #didomi-notice-disagree-button, .didomi-continue-without-agreeing, .cmplz-deny, .cky-btn-reject, .iubenda-cs-reject-btn, .cm-btn-decline, #cookiescript_reject, .cc-deny, .fc-cta-do-not-consent, .osano-cm-denyAll, .osano-cm-deny, #truste-consent-required, .trustarc-declineall-btn, #tarteaucitronAllDenied2, .moove-gdpr-infobar-reject-btn, [data-cookiefirst-action="reject"], #axeptio_btn_dismiss, .termly-styles-module-rejectAll, #shopify-pc__banner__btn-decline, .efl-reject, #efilli-reject';
  const SAY = /^(t[üu]m[üu]n[üu]?\s*(çerezleri)?\s*reddet|hepsini reddet|reddet|kabul etm(iyorum|e)|(yaln[ıi]zca|sadece) (gerekli|zorunlu)( olan)?( çerezler)?(i|e)?( izin ver| kabul et| kullan)?|kabul etmeden devam et|reject( all)?( cookies)?|decline( all)?( cookies)?|deny( all)?|refuse( all)?|(accept |use |allow )?(only )?(strictly )?(necessary|essential)( cookies)?( only)?|continue without (accepting|agreeing|consent)|do not (accept|consent)|alle ablehnen|ablehnen|nur (notwendige|erforderliche)( cookies)?|tout refuser|refuser( tout)?|continuer sans accepter|rechazar( todo| todas)?|rifiuta( tutto)?|alles weigeren|weigeren)$/i;
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 8 && r.height > 8 && getComputedStyle(e).visibility !== 'hidden'; };
  // Düğme bir çerez kutusunda mı: üst öğelerinden biri çerezden söz etmeli
  const about = (e) => { for (let n = e.parentElement, i = 0; n && n !== document.body && i < 9; n = n.parentElement || n.getRootNode().host, i++) { const t = n.textContent; if (t.length > 6000) return false; if (t.length > 60 && /çerez|cookie|consent|gdpr|kvkk|datenschutz|consentement/i.test(t)) return true; } return false; };
  const hunt = () => {
    const roots = [document, ...[...document.querySelectorAll('#usercentrics-root, #usercentrics-cmp-ui, #cmpwrapper, [id*=efilli], [class*=efilli]')].map((e) => e.shadowRoot).filter(Boolean)];
    for (const r of roots) {
      const k = [...r.querySelectorAll(KNOWN)].find(seen);
      if (k) return k;
      for (const b of r.querySelectorAll('button, [role=button], a[href="#"], a:not([href]), input[type=button], input[type=submit]')) {
        const t = (b.value || b.textContent || '').replace(/\s+/g, ' ').trim();
        if (t.length < 60 && SAY.test(t) && seen(b) && about(b)) return b;
      }
    }
  };
  for (const wait of [0, 400, 800, 1300, 2500, 4000]) {
    await new Promise((ok) => setTimeout(ok, wait));
    const b = hunt();
    if (b) { b.click(); return true; }
  }
  return false;
});

// Fareyle öğe seçtirir. Dönen: { sel, text } ya da null (Esc)
const pick = call((hint) => new Promise((done) => {
  window.__aegisPick?.(null);
  const box = document.createElement('div'), tip = document.createElement('div');
  const css = (e, s) => { for (const [k, v] of Object.entries(s)) e.style.setProperty(k, v, 'important'); };
  css(box, { all: 'initial', position: 'fixed', 'z-index': '2147483647', 'pointer-events': 'none', border: '2px solid #ffe01b', background: 'rgba(255,224,27,.18)', 'border-radius': '4px', display: 'none' });
  css(tip, { all: 'initial', position: 'fixed', 'z-index': '2147483647', 'pointer-events': 'none', left: '50%', bottom: '24px', transform: 'translateX(-50%)', padding: '10px 18px', 'border-radius': '20px', background: '#1b1a1d', color: '#f3f1f4', font: '14px "Segoe UI",sans-serif' });
  tip.textContent = hint;
  document.documentElement.append(box, tip);
  let cur = null;
  const esc = CSS.escape, one = (s) => { try { return document.querySelectorAll(s).length === 1; } catch { return false; } };
  // Sınıf ve kimliklerden, sayfa yenilenince de tutacak en kısa seçici; içinde uzun rakam olanlar her yüklemede değişir
  const steady = (n) => n && n.length < 40 && !/\d{3,}|^[a-z]{1,3}[A-Z0-9][A-Za-z0-9_-]{3,}$|^css-/.test(n);
  const name = (e) => { if (steady(e.id)) return '#' + esc(e.id); const c = [...e.classList].filter(steady).slice(0, 3); return e.localName + c.map((x) => '.' + esc(x)).join(''); };
  const selector = (e) => {
    let s = '';
    for (let n = e; n && n !== document.documentElement; n = n.parentElement) {
      const plain = name(n), twins = n.parentElement ? [...n.parentElement.children].filter((x) => x.localName === n.localName) : [];
      if (one(plain + (s && ' > ' + s))) return plain + (s && ' > ' + s);
      s = (twins.length > 1 && !plain.startsWith('#') ? plain + `:nth-of-type(${twins.indexOf(n) + 1})` : plain) + (s && ' > ' + s);
      if (one(s)) return s;
    }
    return s;
  };
  const at = (e) => { cur = e.target; if (cur?.nodeType !== 1 || cur === document.documentElement || cur === document.body) { cur = null; return css(box, { display: 'none' }); } const r = cur.getBoundingClientRect(); css(box, { display: 'block', left: r.left - 2 + 'px', top: r.top - 2 + 'px', width: r.width + 'px', height: r.height + 'px' }); };
  const eat = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const click = (e) => { eat(e); if (e.button) return end(null); at(e); if (cur) end({ sel: selector(cur), text: cur.innerText?.trim().slice(0, 20000) || '' }); };
  const key = (e) => { if (e.key === 'Escape') { eat(e); end(null); } };
  const on = [['mousemove', at], ['click', click], ['auxclick', click], ['contextmenu', click], ['mousedown', eat], ['mouseup', eat], ['pointerdown', eat], ['pointerup', eat], ['keydown', key]];
  const end = window.__aegisPick = (v) => { window.__aegisPick = null; box.remove(); tip.remove(); for (const [k, f] of on) window.removeEventListener(k, f, true); done(v); };
  for (const [k, f] of on) window.addEventListener(k, f, true);
}));

const text = call((sel) => { const e = document.querySelector(sel); return e ? (e.innerText ?? e.textContent).trim().slice(0, 20000) : null; });

// auto: sekmeden ayrılırken yalnızca sesli oynayan video ayrılır. Dönen: ayrıldı mı
const pip = call(async (auto) => {
  if (document.pictureInPictureElement) { if (!auto) await document.exitPictureInPicture(); return true; }
  const v = [...document.querySelectorAll('video')].filter((x) => x.readyState > 1 && (!auto || (!x.paused && !x.muted && x.volume))).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (!v) return false;
  v.disablePictureInPicture = false;
  await v.requestPictureInPicture();
  return true;
});
const unpip = call(() => { if (document.pictureInPictureElement) document.exitPictureInPicture(); });

// ---------- çeviri ----------
// Paragraflar, içlerindeki bağlantı gibi öğeler numaralı boş etiketlere dönüştürülüp gönderilir; gelen çeviride etiketlerin yerine sayfanın kendi öğeleri konur.
// Sayfaya HTML yazılmaz: çeviriden yalnızca metin ve sıra alınır.
const collect = call(() => {
  const SKIP = 'script,style,noscript,sup,.IPA,code,pre,textarea,input,select,svg,math,canvas,video,audio,iframe,[contenteditable=true],[translate=no],.notranslate';
  const inline = (e) => /^(inline|contents|ruby|none)/.test(getComputedStyle(e).display), esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const blocks = window.__aegisText = [], out = [];
  const pack = (n, kids) => [...n.childNodes].map((c) => {
    if (c.nodeType === 3) return esc(c.data);
    if (c.nodeType !== 1) return '';
    const i = kids.push(c) - 1;
    return `<b id="${i}">${c.matches(SKIP) ? '' : pack(c, kids)}</b>`;
  }).join('');
  const walk = (e) => {
    if (e.matches(SKIP)) return;
    const own = [...e.childNodes].some((c) => c.nodeType === 3 && /\p{L}{2}/u.test(c.data));
    if (own && [...e.querySelectorAll('*')].every((c) => inline(c) || c.matches(SKIP))) {
      const kids = [], html = pack(e, kids);
      if (html.length < 8000) { blocks.push([e, kids]); out.push(html); }
      return;
    }
    for (const c of e.children) walk(c);
    // Blok öğelerle yan yana duran çıplak metin
    if (own) for (const c of e.childNodes) if (c.nodeType === 3 && /\p{L}{2}/u.test(c.data)) { blocks.push([c, null]); out.push(esc(c.data)); }
  };
  walk(document.body);
  const sample = ' ' + document.body.innerText.slice(0, 20000).toLowerCase() + ' ', count = (l) => l.reduce((n, w) => n + sample.split(' ' + w + ' ').length - 1, 0);
  return { texts: out, tr: count(['ve', 'bir', 'bu', 'için', 'ile', 'da', 'de', 'olarak', 'daha', 'çok']), en: count(['the', 'and', 'of', 'to', 'is', 'in', 'for', 'with', 'that', 'on']) };
});
const apply = call((from, list) => {
  list.forEach((html, i) => {
    const [e, kids] = window.__aegisText[from + i] || [];
    if (!e?.isConnected) return;
    const doc = new DOMParser().parseFromString(html, 'text/html').body;
    if (!kids) { e.data = doc.textContent; return; }
    const used = new Set();
    const fill = (to, src) => {
      const nodes = [];
      for (const c of src.childNodes) {
        if (c.nodeType === 3) { nodes.push(document.createTextNode(c.data)); continue; }
        const k = c.nodeType === 1 && kids[c.id];
        if (!k || used.has(k)) { if (c.textContent) nodes.push(document.createTextNode(c.textContent)); continue; }
        used.add(k); nodes.push(k);
        if (c.childNodes.length) fill(k, c);
      }
      to.replaceChildren(...nodes);
    };
    const parents = kids.map((k) => k.parentNode);
    fill(e, doc);
    kids.forEach((k, n) => { if (!used.has(k)) (used.has(parents[n]) ? parents[n] : e).append(k); }); // çeviride düşen resim ve düğmeler kaybolmasın
  });
});

module.exports = { reject, pick, text, pip, unpip, collect, apply };
