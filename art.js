// Çiçekli arkaplan: yeni sekme (panel.html) ve kilit ekranı (lock.html) kullanır.
// Daniel Seghers'in gül çelengi (17. yy, telifsiz), 8x8 Bayer deseniyle karelere ayrılır, aşağıdan yukarı açılır ve nabız gibi atar
const CELL = 2;
const BAYER = (() => { let m = [[0]]; while (m.length < 8) { const n = m.length; m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => m[y % n][x % n] * 4 + [[0, 2], [3, 1]][y < n ? 0 : 1][x < n ? 0 : 1])); } return m.flat().map((v) => (v + 0.5) / 64); })();
// Yeni sekmede tablo mevsime ve saate göre renk değiştirir: [kırmızı, yeşil, mavi, canlılık, renk kayması]
const SEASONS = [[0.9, 1.0, 1.22, 0.6, 0], [0.98, 1.1, 0.98, 1.15, 0], [1.1, 1.04, 0.84, 1.3, 0], [1.24, 0.95, 0.66, 1.1, 0.35]]; // kış, ilkbahar, yaz, sonbahar (yapraklar kızarır)
const HOURS = [[0, 0.76, 0.84, 1.16], [5, 0.78, 0.85, 1.14], [7, 1.2, 0.92, 0.96], [10, 1.04, 1.03, 0.98], [16, 1.06, 1, 0.92], [19, 1.32, 0.86, 0.66], [21, 0.86, 0.8, 1.16], [24, 0.76, 0.84, 1.16]];
function tintOf(d) {
  // Mevsim, ayın ortasından öteki ayın ortasına yavaşça geçer
  const m = ((d.getMonth() + (d.getDate() - 15) / 30.5 + 12) % 12), at = ((m + 1) / 3) % 4, a = SEASONS[Math.floor(at)], b = SEASONS[(Math.floor(at) + 1) % 4], f = Math.max(0, Math.min(1, ((at % 1) - 0.6) / 0.4));
  const s = a.map((v, i) => v + (b[i] - v) * f), h = d.getHours() + d.getMinutes() / 60, n = HOURS.findIndex((x) => x[0] > h), p = HOURS[n - 1], q = HOURS[n], k = (h - p[0]) / (q[0] - p[0]);
  return [0, 1, 2].map((i) => s[i] * (p[i + 1] + (q[i + 1] - p[i + 1]) * k)).concat(s[3], s[4]);
}
// away: arkasında resmin soluk kalacağı öğeler. rest: bu kadar ms fare ve klavye oynamazsa hareket durur (0: durmaz)
// canvas.dataset.full varsa ortadan dışarı ışık dalgaları yayılır (kilit açılırken). Bir dalga 1,1 sn: lock.html'deki simge de o sürede atar
async function dither(canvas, src, live, away, rest = 0) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const g = canvas.getContext('2d'), calm = matchMedia('(prefers-reduced-motion:reduce)'), still = () => !live || calm.matches;
  const main = document.querySelector('main');
  if (!still()) canvas.parentNode.style.animation = 'none'; // hareketsiz çiçekler solarak gelir, canlılar açılarak
  let tint = '', W = 0, H = 0, tone, shade, out, last = 0, clock = 0, glow = 0, wave = 0, top, touched = performance.now(), awake = true;
  const place = () => document.querySelector(away)?.getBoundingClientRect().top;
  function sample() {
    top = place();
    W = canvas.width = Math.ceil(innerWidth / CELL); H = canvas.height = Math.ceil(innerHeight / CELL);
    Object.assign(canvas.style, { width: W * CELL + 'px', height: H * CELL + 'px' });
    // Güllerin ortası (tablonun yarısı) yazıların altına gelir; üstteki dallar iki yandan çıkar
    const k = Math.max(W / img.width, H / img.height) * 1.12, w = img.width * k, h = img.height * k;
    g.imageSmoothingQuality = 'high';
    const y0 = H * 0.84 - h * 0.5;
    const shot = (blur) => { g.clearRect(0, 0, W, H); g.filter = blur; g.drawImage(img, (W - w) / 2, y0, w, h); return g.getImageData(0, 0, W, H).data; };
    const px = shot('none'), soft = shot('blur(9px)');
    if (main) canvas.parentNode.style.right = innerWidth - main.clientWidth - main.offsetLeft + 'px'; // kaydırma çubuğu açıkta kalır
    tone = new Float32Array(W * H); shade = new Uint8Array(W * H); out = g.createImageData(W, H);
    const [tr, tg, tb, vivid, turn] = main ? tintOf(new Date()) : [1, 1, 1, 1, 0];
    tint = new Date().getHours();
    const boxes = [...document.querySelectorAll(away)].map((e) => { const r = e.getBoundingClientRect(); return [r.left / CELL, r.top / CELL, r.right / CELL, r.bottom / CELL]; });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, r = px[i * 4], gr = px[i * 4 + 1], b = px[i * 4 + 2], l = (0.299 * r + 0.587 * gr + 0.114 * b) / 255;
      let far = Math.max(0, Math.min(1, (y - y0) / 24)); // resmin üst kenarı belli olmasın
      for (const [l, t, r, b] of boxes) far = Math.min(far, Math.hypot(Math.max(l - x, 0, x - r), Math.max(t - y, 0, y - b)) / 45);
      const around = (0.299 * soft[i * 4] + 0.587 * soft[i * 4 + 1] + 0.114 * soft[i * 4 + 2]) / 255;
      tone[i] = Math.max(0, (l - 0.185) * 2.4 + (l - around) * 3); // çevresinden farkı yaprak kenarlarını ortaya çıkarır
      shade[i] = 28 + 210 * far; // yazıların arkasında soluk kalır
      const up = 1.12 * Math.pow(Math.max(40, r, gr, b) / 255, -0.35); // kare kendi tonunu taşır, koyular biraz açılır
      const leaf = turn && gr > r * 0.9 && gr > b ? turn * 90 : 0, grey = l * 255; // yeşil yapraklar sonbaharda kızarır
      out.data[i * 4] = (grey + (r - grey) * vivid + leaf) * up * tr; out.data[i * 4 + 1] = (grey + (gr - grey) * vivid) * up * tg; out.data[i * 4 + 2] = (grey + (b - grey) * vivid - leaf * 0.4) * up * tb;
    }
  }
  function draw(t) {
    const calmly = still(), pulse = calmly ? 0.6 : 0.62 + 0.34 * Math.sin(t / 900), px = out.data;
    // Dalganın ortadan uzaklığa göre parlaklığı: önü keskin, arkası yumuşak
    const ring = glow && Float32Array.from({ length: Math.ceil(Math.hypot(W, H) / 2) + 1 }, (_, d) => { const at = (((d / 260 - wave / 1100) % 1) + 1) % 1; return pulse + (0.4 + 1.5 * at ** 3 * Math.min(1, (1 - at) * 8) - pulse) * glow; });
    for (let y = 0, i = 0; y < H; y++) {
      const k = calmly ? 1 : Math.max(0, Math.min(1, t / 700 - (1 - y / H) * 1.1)), open = k * k * (3 - 2 * k), row = (y & 7) * 8, dy = (y - H / 2) ** 2;
      for (let x = 0; x < W; x++, i++) {
        const beat = ring ? ring[Math.sqrt((x - W / 2) ** 2 + dy) | 0] : pulse, on = Math.min(1.25, tone[i]) * beat * open > BAYER[row + (x & 7)];
        px[i * 4 + 3] = on ? shade[i] : shade[i] * Math.min(0.3, tone[i] * 2) * open; // sönük kare de çiçeğin koyu tonunu gösterir
      }
    }
    g.putImageData(out, 0, 0);
  }
  const watch = new ResizeObserver(() => { if (canvas.isConnected) { sample(); draw(clock); } });
  for (const e of [document.body, ...document.querySelectorAll(away)]) watch.observe(e);
  // Sekme görünmezken tarayıcı kare istemez. Nabza saniyede 12 kare yeter, açılırken 30
  const loop = (t) => {
    if (!canvas.isConnected) return watch.disconnect();
    const lit = canvas.dataset.full ? 1 : 0;
    if (tone && t - last > (clock < 1500 || glow !== lit ? 30 : 80)) {
      const moved = place() !== top || (main && tint !== new Date().getHours()); // sayfa kaydırıldı ya da saat değişti
      if (moved) sample();
      const step = Math.min(t - last, 100); // aradan sonra kaldığı yerden sürer
      clock += step;
      glow = lit ? Math.min(1, glow + step / 350) : Math.max(0, glow - step / 300);
      wave = glow ? wave + step : 0;
      if (moved || !still()) draw(clock);
      last = t;
    }
    awake = !rest || t - touched < rest;
    if (awake) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  if (rest) for (const ev of ['mousemove', 'keydown']) addEventListener(ev, () => { touched = performance.now(); if (!awake) { awake = true; requestAnimationFrame(loop); } });
}
