// Adreslerle ilgili kurallar: izleyici ekleri, aracı yönlendirmeler, sahte alan adları, yerel ağ, arama kısayolları. Ağa çıkmaz.
const net = require('net');
const { domainToUnicode } = require('url');
const { getDomain } = require('tldts-experimental');

const parse = (u) => { try { return new URL(u); } catch { return null; } };
const under = (host, d) => host === d || host.endsWith('.' + d);

// ---------- izleyici ekleri ----------
const TRACK = /^(utm_\w+|(fb|g|d|tw|tt|ys?|ms|wic|rb_|srs|gclsr)cl(id|kid)|fbclid|gclid|dclid|gclsrc|gbraid|wbraid|gad_source|gad_campaignid|msclkid|yclid|ysclid|srsltid|igsh|igshid|mc_eid|mc_cid|_hsenc|_hsmi|__hs(tc|sc|fp)|hsCtaTracking|mkt_tok|vero_id|vero_conv|oly_(anon|enc)_id|li_fat_id|epik|_openstat|wickedid|s_cid|ml_subscriber(_hash)?|_branch_match_id|__tn__|__cft__(\[\d+\])?|mibextid)$/i;
// Yalnızca o sitede izleyici olan ekler
const TRACK_ON = [
  [/(^|\.)(youtube\.com|youtu\.be)$/, /^(si|feature|pp)$/], [/(^|\.)spotify\.com$/, /^(si|context)$/], [/(^|\.)(x|twitter)\.com$/, /^(s|t|ref_src|ref_url)$/],
  [/(^|\.)tiktok\.com$/, /^(is_from_webapp|sender_device|sender_web_id|_t|_r|share_\w+|tt_from|u_code)$/], [/(^|\.)reddit\.com$/, /^(share_id|rdt)$/], [/(^|\.)linkedin\.com$/, /^(trk|trackingId|lipi|rcm)$/],
  [/(^|\.)amazon\.[a-z.]+$/, /^(p[fd]_rd_\w+|ref_?|qid|sr|sprefix|crid|dib|dib_tag|psc|_encoding|content-id)$/], [/(^|\.)facebook\.com$/, /^(ref|fref|refid|refsrc|eid|paipv|rdid|share_url)$/],
];
function clean(url) {
  const u = parse(url);
  if (!u || !/^https?:$/.test(u.protocol) || !u.search) return url;
  const own = TRACK_ON.filter(([h]) => h.test(u.hostname)).map((x) => x[1]);
  // Metin olarak ayıklanır: kalan eklerin yazımı değişirse bazı siteler bozulur
  const parts = u.search.slice(1).split('&'), keep = parts.filter((p) => { let k = p.split('=')[0]; try { k = decodeURIComponent(k); } catch {} return !TRACK.test(k) && !own.some((r) => r.test(k)); });
  if (keep.length === parts.length) return url;
  u.search = keep.join('&');
  return u.href;
}
// Metnin içindeki adresleri temizler
const cleanText = (t) => t.replace(/https?:\/\/[^\s<>"']+/g, clean);

// ---------- aracı yönlendirmeler ----------
// [site, yol, asıl adresi taşıyan ek]
const HOPS = [
  [/^(l|lm)\.facebook\.com$/, /^\/l\.php/, ['u']], [/^l\.instagram\.com$/, /^\//, ['u']], [/^(www\.)?google\.[a-z.]+$/, /^\/url$/, ['q', 'url']], [/^(www\.|m\.)?youtube\.com$/, /^\/redirect$/, ['q']],
  [/^out\.reddit\.com$/, /^\//, ['url']], [/^(www\.)?steamcommunity\.com$/, /^\/linkfilter/, ['u', 'url']], [/^(m\.)?vk\.com$/, /^\/away\.php/, ['to']], [/^t\.umblr\.com$/, /^\/redirect/, ['z']],
  [/^slack-redir\.net$/, /^\/link/, ['url']], [/^duckduckgo\.com$/, /^\/l\//, ['uddg']], [/^(www\.)?linkedin\.com$/, /^\/(safety\/go|redir\/redirect)/, ['url']], [/^(www\.)?pixiv\.net$/, /^\/jump\.php/, ['url']],
];
// Asıl adres kendinde yazmayan kısaltmalar: yalnızca nereye gittiği sorulur
const SHORT = /^(t\.co|lnkd\.in)$/;
function unwrap(url) {
  for (let i = 0; i < 4; i++) {
    const u = parse(url), hop = u && HOPS.find(([h, p]) => h.test(u.hostname) && p.test(u.pathname));
    const next = hop && hop[2].map((k) => u.searchParams.get(k)).find((x) => /^https?:\/\//i.test(x || '') && parse(x));
    if (!next) break;
    url = next;
  }
  return url;
}
const isShort = (url) => { const u = parse(url); return !!u && SHORT.test(u.hostname) && u.pathname.length > 1; };

// ---------- yerel ağ ----------
function isLocal(host) {
  host = host.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (host === 'localhost' || /\.(localhost|local|lan|home|internal|home\.arpa)$/.test(host)) return true;
  if (net.isIPv4(host)) { const [a, b] = host.split('.').map(Number); return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b > 15 && b < 32) || (a === 192 && b === 168) || (a === 100 && b > 63 && b < 128); }
  if (net.isIPv6(host)) {
    const v4 = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(host);
    if (v4) { const n = (parseInt(v4[1], 16) << 16 | parseInt(v4[2], 16)) >>> 0; return isLocal([n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255].join('.')); }
    return host === '::' || host === '::1' || /^f[cd]|^fe[89ab]/.test(host);
  }
  return !host.includes('.') && !!host; // tek kelimelik adlar: modem, yazıcı
}

// ---------- sahte alan adları ----------
const POPULAR = 'google youtube facebook instagram whatsapp twitter tiktok netflix spotify amazon apple icloud microsoft outlook office live paypal github gitlab linkedin reddit discord telegram twitch steampowered steamcommunity roblox epicgames binance coinbase metamask blockchain dropbox adobe wikipedia yahoo ebay aliexpress trendyol hepsiburada sahibinden garanti garantibbva akbank isbank yapikredi ziraatbank vakifbank halkbank qnb enpara papara turkcell vodafone turktelekom'.split(' ');
// Latin harfine benzeyen Kiril, Yunan ve başka harfler
const LOOK = Object.fromEntries([...'аaеeоoрpсcхxуyіiјjѕsԁdһhӏlԛqԝwвbкkмmнhтtгrпnьbαaοoρpνvτtκkιiυuηnχxωwɑaɡgıiℓlօoսuոnհhցgքp'].reduce((l, c, i, a) => (i % 2 ? l : [...l, [c, a[i + 1]]]), []));
const plain = (s) => [...s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')].map((c) => LOOK[c] || c).join('');
// Rakam ve harf ikilisiyle yapılan benzetme: paypa1, rnicrosoft
const loose = (s) => plain(s).replace(/0/g, 'o').replace(/[1|]/g, 'l').replace(/3/g, 'e').replace(/5/g, 's').replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/-/g, '');
// Dönen: benzetildiği ad, karışık alfabe varsa '?', temizse ''. known: kullanıcının girdiği siteler (alan adları)
function lookalike(host, known = []) {
  const dom = getDomain(host);
  if (!dom || isLocal(host) || known.includes(dom)) return '';
  const uni = domainToUnicode(dom), name = uni.split('.')[0], ascii = dom.split('.')[0];
  if (POPULAR.includes(name)) return '';
  const flat = plain(name), names = new Set([...POPULAR, ...known.map((d) => d.split('.')[0]).filter((n) => n.length > 4)]);
  if (names.has(flat) && flat !== name) return flat;
  const hit = POPULAR.find((p) => p.length > 4 && loose(name) === p);
  if (hit) return hit;
  if (ascii.startsWith('xn--')) {
    const kinds = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u, /\p{Script=Armenian}/u].filter((r) => r.test(name)).length;
    if (kinds > 1 || (/^[a-z0-9-]+$/.test(flat) && !/\p{Script=Latin}/u.test(name))) return '?';
  }
  return '';
}

// ---------- arama ----------
// Adres çubuğunun kullandığı arama motorları
const ENGINES = {
  google: { name: 'Google', home: 'https://www.google.com/', find: 'https://www.google.com/search?q=%s' },
  duckduckgo: { name: 'DuckDuckGo', home: 'https://duckduckgo.com/', find: 'https://duckduckgo.com/?q=%s' },
  bing: { name: 'Bing', home: 'https://www.bing.com/', find: 'https://www.bing.com/search?q=%s' },
  brave: { name: 'Brave Search', home: 'https://search.brave.com/', find: 'https://search.brave.com/search?q=%s' },
};

// ---------- yer imi aktarma ----------
// Chrome, Edge ve Brave'in "Bookmarks" dosyası (JSON). Yer imi, içinde durduğu klasörün adını alır; en üstteki klasörler çubuk sayılır
function chromeMarks(json) {
  const out = [];
  const walk = (n, folder, top) => {
    if (n?.type === 'url' && /^https?:/i.test(n.url)) out.push({ url: n.url, title: String(n.name || ''), folder, t: Math.round(Number(n.date_added) / 1000 - 11644473600000) || 0 }); // 1601'den beri geçen mikrosaniye
    else for (const x of Array.isArray(n?.children) ? n.children : []) walk(x, top ? '' : String(n.name || ''), false);
  };
  for (const root of Object.values(json?.roots || {})) walk(root, '', true);
  return out;
}

// ---------- arama kısayolları ----------
const BANGS = {
  g: 'https://www.google.com/search?q=%s', gi: 'https://www.google.com/search?udm=2&q=%s', yt: 'https://www.youtube.com/results?search_query=%s', w: 'https://tr.wikipedia.org/w/index.php?search=%s', wen: 'https://en.wikipedia.org/w/index.php?search=%s',
  ddg: 'https://duckduckgo.com/?q=%s', r: 'https://www.reddit.com/search/?q=%s', gh: 'https://github.com/search?q=%s', x: 'https://x.com/search?q=%s', m: 'https://www.google.com/maps/search/%s', ceviri: 'https://translate.google.com/?sl=auto&tl=tr&text=%s',
  a: 'https://www.amazon.com.tr/s?k=%s', ty: 'https://www.trendyol.com/sr?q=%s', hb: 'https://www.hepsiburada.com/ara?q=%s', sp: 'https://open.spotify.com/search/%s', eksi: 'https://eksisozluk.com/?q=%s', tdk: 'https://sozluk.gov.tr/?ara=%s',
};
// "!yt kedi" ya da "kedi !yt" -> adres; kısayol yoksa ''
function bang(text, own = {}) {
  const m = /^!(\S+)(?:\s+(.*))?$/s.exec(text) || /^(?<q>.+)\s!(?<k>\S+)$/s.exec(text);
  if (!m) return '';
  const k = (m.groups?.k || m[1]).toLowerCase(), q = (m.groups ? m.groups.q : m[2] || '').trim(), all = { ...BANGS, ...own };
  if (!Object.hasOwn(all, k)) return '';
  return q ? all[k].replaceAll('%s', () => encodeURIComponent(q)) : new URL(all[k].replaceAll('%s', '')).origin + '/';
}

// ---------- siteye özel proxy ----------
// "socks5://127.0.0.1:9050" biçimini PAC yazımına çevirir; geçersizse ''
function proxyRule(p) {
  const m = /^(https?|socks[45]):\/\/([a-z0-9.-]+|\[[0-9a-f:]+\]):(\d{1,5})$/i.exec(p || '');
  return m && +m[3] > 0 && +m[3] < 65536 ? `${{ http: 'PROXY', https: 'HTTPS', socks4: 'SOCKS', socks5: 'SOCKS5' }[m[1].toLowerCase()]} ${m[2]}:${m[3]}` : '';
}
// Proxy çalışmıyorsa site açılmaz: doğrudan bağlantıya sessizce dönülmez
function pac(rules) {
  const list = Object.entries(rules).map(([h, p]) => [h.toLowerCase(), proxyRule(p)]).filter((x) => x[1]).sort((a, b) => b[0].length - a[0].length);
  return `function FindProxyForURL(u, host) { host = host.toLowerCase(); var l = ${JSON.stringify(list)}; for (var i = 0; i < l.length; i++) if (host === l[i][0] || host.slice(-l[i][0].length - 1) === '.' + l[i][0]) return l[i][1]; return 'DIRECT'; }`;
}

module.exports = { clean, cleanText, unwrap, isShort, isLocal, lookalike, BANGS, bang, ENGINES, chromeMarks, proxyRule, pac, under };
