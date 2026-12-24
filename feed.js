// RSS / Atom çözümleme ve gösterim. panel.html bunu yükler; main.js, açılan akış sayfasına yalıtılmış dünyada enjekte eder.
// Akıştan gelen her şey düz metin olarak basılır, HTML'i çalıştırılmaz.
var Feed = (() => {
  // XML belgesinde createElement HTML öğesi üretmez: ad alanı açıkça verilir
  const el = (tag, cls, ...kids) => {
    const e = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
    if (cls) e.setAttribute('class', cls);
    e.append(...kids.filter(Boolean));
    return e;
  };
  const html = (s) => new DOMParser().parseFromString(s || '', 'text/html');
  const plain = (s) => html(s).body.textContent.replace(/\s+/g, ' ').trim();
  const web = (u, base) => { try { const x = new URL(u, base); return u && /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
  const isRoot = (n) => !!n && /^(rss|feed|rdf)$/i.test(n.localName);
  // Önce ön eksiz olan: <title>, <media:title>'dan önce gelir
  const kids = (n, name) => [...n.children].filter((c) => c.localName === name).sort((a, b) => !!a.prefix - !!b.prefix);
  const val = (n, ...names) => { for (const k of names) { const v = kids(n, k)[0]?.textContent.trim(); if (v) return v; } return ''; };
  const link = (n, base) => {
    const all = kids(n, 'link'), a = all.find((l) => l.hasAttribute('href') && (l.getAttribute('rel') || 'alternate') === 'alternate');
    return web(a?.getAttribute('href') || all.find((l) => l.textContent.trim())?.textContent.trim() || val(n, 'guid'), base);
  };
  function image(n, base, body) {
    for (const e of n.querySelectorAll('*')) {
      const u = e.getAttribute('url') || '';
      if (u && (e.localName === 'thumbnail' || (/^(enclosure|content)$/.test(e.localName) && (/^image/.test(e.getAttribute('type') || e.getAttribute('medium') || '') || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u))))) return web(u, base);
    }
    const i = /<img\b/i.test(body) && html(body).querySelector('img[src]:not([width="1"])');
    return i ? web(i.getAttribute('src'), base) : '';
  }

  // Metinden akış kökü; akış değilse null
  function read(text) {
    const d = new DOMParser().parseFromString(text.trim(), 'text/xml');
    return isRoot(d.documentElement) && (!d.querySelector('parsererror') || d.querySelector('item, entry')) ? d.documentElement : null;
  }
  // Açık belgedeki akış kökü (Chromium XML'i kendi görüntüleyicisine sarar, bazen de düz metin gösterir)
  function own() {
    const v = document.querySelector('#webkit-xml-viewer-source-xml > *') || document.documentElement;
    return isRoot(v) ? v : read(document.body?.textContent || '');
  }
  function parse(root, base) {
    const ch = kids(root, 'channel')[0] || root;
    return {
      title: plain(val(ch, 'title')).slice(0, 200), about: plain(val(ch, 'description', 'subtitle')).slice(0, 300), site: link(ch, base),
      items: [...root.querySelectorAll('item, entry')].slice(0, 100).map((n) => {
        const href = link(n, base), short = val(n, 'description', 'summary'), long = val(n, 'encoded', 'content'), group = kids(n, 'group')[0];
        const sum = plain(short || long || (group && val(group, 'description')));
        return { link: href, title: plain(val(n, 'title')) || href, sum: sum.length > 320 ? sum.slice(0, 320) + '…' : sum, img: image(n, base, short + long), t: Date.parse(val(n, 'pubDate', 'published', 'updated', 'date')) || 0 };
      }).filter((x) => x.link),
    };
  }
  // Sayfanın bildirdiği ilk akış
  const find = (text, base) => web(html(text).querySelector('link[rel~=alternate][type="application/rss+xml" i], link[rel~=alternate][type="application/atom+xml" i]')?.getAttribute('href'), base);

  // Yazılar, en yenisi üstte, güne göre ayrılmış
  function list(items, tr, locale, open) {
    const out = [], seen = new Set(), day = (d) => new Date(d).toDateString();
    let last = '';
    for (const x of [...items].sort((a, b) => b.t - a.t)) {
      if (seen.has(x.link)) continue;
      if (seen.size === 200) break;
      seen.add(x.link);
      const d = new Date(x.t), label = !x.t ? '' : day(d) === day(Date.now()) ? tr('Bugün') : day(d) === day(Date.now() - 864e5) ? tr('Dün') : d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
      if (label && label !== last) out.push(el('h3', 'fd-day', last = label));
      const a = el('a', 'fd-art', el('div', '', el('h2', '', x.title), x.sum && el('p', '', x.sum),
        el('small', '', [x.from, x.t % 864e5 > 0 && d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(', '))));
      a.setAttribute('href', x.link);
      if (x.img) { const i = el('img'); i.setAttribute('alt', ''); i.setAttribute('loading', 'lazy'); i.onerror = () => i.remove(); i.src = x.img; a.append(i); }
      if (open) a.onclick = (e) => { e.preventDefault(); open(x.link); };
      out.push(a);
    }
    return out;
  }
  const button = (text, cls, fn) => { const b = el('button', 'fd-b ' + cls, text); b.setAttribute('type', 'button'); b.onclick = fn; return b; };

  // ---- açılan akış sayfası ----
  let act = () => {}, follow = null, words = {};
  const tr = (s) => words[s] || s;
  const next = () => new Promise((r) => { act = r; }); // main.js düğmelere basılmasını bununla bekler
  function followed(on) {
    follow.textContent = on ? tr('Takipten çıkar') : tr('RSS takip listeme ekle');
    follow.setAttribute('class', 'fd-b' + (on ? '' : ' y'));
  }
  function page(o) {
    const root = (o.text && read(o.text)) || own();
    if (!root) return null;
    words = o.words;
    const f = parse(root, location.href), title = f.title || location.hostname;
    // Yalnızca gerçek tıklama: sayfa betiği düğmeye kendisi basamaz
    follow = button('', '', (e) => { if (e.isTrusted) act('follow'); });
    followed(o.on);
    const site = f.site && el('a', 'fd-b', tr('Siteye git'));
    if (site) site.setAttribute('href', f.site);
    const h = el('html', 'aegis-feed', el('head', '', el('title', '', title)), el('body', '', el('main', 'fd',
      el('header', 'fd-head', el('h1', '', title), f.about && el('p', '', f.about), el('div', 'fd-acts', follow, button(tr('Takip ettiklerim'), '', (e) => { if (e.isTrusted) act('mine'); }), site)),
      ...(f.items.length ? list(f.items, tr, o.locale) : [el('p', 'fd-note', tr('Bu akışta yazı yok.'))]))));
    h.setAttribute('lang', o.locale);
    document.replaceChild(h, document.documentElement);
    return title;
  }
  return { el, read, parse, find, list, button, page, next, followed };
})();
