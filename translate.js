// Çevrimdışı çeviri: Firefox'un motoru (Bergamot) ayrı bir iş parçacığında çalışır, metin bilgisayardan çıkmaz.
// Motor ve dil dosyaları ilk çeviride Mozilla'dan iner, özetleri aşağıdakiyle tutmazsa kullanılmaz.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CDN = 'https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/';
// ad: [adres, açılmış hâlinin sha256 özeti, inen boyut]
const ENGINE = ['translations-wasm-v2/a76f9efe-b185-4a7f-9c3b-5f5d216d12e6.zst', 'f38ef807636a7c994afedaab7ff8ffe0d590d21897f05139f747b80fd7bbe926', 1211955];
const MODELS = {
  entr: {
    model: ['translations-models-v2/b62e0867-6109-42e0-8712-d776a41a8773.zst', 'ea3cd4ee09de190df265c78d84260e277a9a8a3ddff05eb55d72afe7fc0fdbf4', 13065518],
    lex: ['translations-models-v2/4eeb0e3d-4c49-443c-9c14-910e73c8327c.zst', '3aba0be842bd4c192659c781e6fdce8eb9b2b1fff29a40d22f75da369d59f46f', 1142021],
    vocab: ['translations-models-v2/a7764c47-aaa1-4642-a9b9-c7f9dadb1bde.zst', 'a220363d60391f7ce3df8ec9785424dbc00c24d5786d1a4308cf8ca3ed3385c2', 335980],
  },
  tren: {
    model: ['translations-models-v2/89d75d11-df6a-4974-ae4a-0e3fb549ff80.zst', 'bd18594ac5a7f1d9997e7ea5bd80272082219cf8b1ce604766e4f207eb86abbf', 11959737],
    lex: ['translations-models-v2/f3f6dfe9-476d-4d7b-a66e-37180d0164c1.zst', 'd3374ab5267a73ee1aa1d926a298bd349426835f40856991ee959bc5cd4f9fce', 1817316],
    vocab: ['translations-models-v2/7179995b-36d8-4a3d-bf3c-4cf8afb554cc.zst', 'ed328e589a3ccd70fd3ce7773fc3c01d8b7b18c687464cacf17fd40a8c0daadd', 349554],
  },
};

if (!isMainThread && workerData?.files) {
  const { files, pair } = workerData, src = fs.readFileSync(path.join(__dirname, 'vendor', 'bergamot-translator.js'), 'utf8');
  const load = new Function(src + '\nreturn loadBergamot;')();
  const ready = new Promise((ok, no) => {
    const b = load({ INITIAL_MEMORY: 41943040, print() {}, printErr() {}, wasmBinary: files.engine, onAbort: () => no(new Error('motor başlamadı')), onRuntimeInitialized: () => setImmediate(() => ok(b)) });
  }).then((b) => {
    const mem = (data, align) => { const m = new b.AlignedMemory(data.byteLength, align); m.getByteArrayView().set(data); return m; };
    const vocab = new b.AlignedMemoryList();
    vocab.push_back(mem(files.vocab, 64));
    const config = { 'beam-size': 1, normalize: '1.0', 'word-penalty': 0, 'max-length-break': 128, 'mini-batch-words': 1024, workspace: 128, 'max-length-factor': '2.0', 'skip-cost': true, 'cpu-threads': 0, quiet: true, 'quiet-translation': true, 'gemm-precision': 'int8shiftAlphaAll', alignment: 'soft' };
    const model = new b.TranslationModel(pair.slice(0, 2), pair.slice(2), '\n' + Object.entries(config).map(([k, v]) => `            ${k}: ${v}\n`).join('') + '            ', mem(files.model, 256), mem(files.lex, 64), vocab, null);
    return { b, model, service: new b.BlockingService({ cacheSize: 0 }) };
  });
  parentPort.on('message', async ({ id, texts }) => {
    try {
      const { b, model, service } = await ready, messages = new b.VectorString(), options = new b.VectorResponseOptions();
      for (const t of texts) { messages.push_back(t); options.push_back({ qualityScores: false, alignment: true, html: true }); }
      const r = service.translate(model, messages, options), out = texts.map((_, i) => r.get(i).getTranslatedText());
      for (const x of [messages, options, r]) x.delete();
      parentPort.postMessage({ id, out });
    } catch (e) { parentPort.postMessage({ id, error: String(e?.message || e) }); }
  });
}

// Dosyalar klasörde yoksa iner. progress(0..1)
async function fetchFiles(dir, pair, get, progress) {
  const list = { engine: ENGINE, ...MODELS[pair] }, out = {}, total = Object.values(list).reduce((n, f) => n + f[2], 0);
  let done = 0;
  await fs.promises.mkdir(dir, { recursive: true });
  for (const [name, [url, sum, size]] of Object.entries(list)) {
    const file = path.join(dir, sum.slice(0, 32) + '.bin'), right = (b) => crypto.createHash('sha256').update(b).digest('hex') === sum;
    let b = await fs.promises.readFile(file).catch(() => null);
    if (!b || !right(b)) {
      const res = await get(CDN + url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const parts = [];
      let got = 0;
      for await (const c of res.body) { parts.push(c); got += c.length; progress((done + Math.min(got, size)) / total); }
      b = zlib.zstdDecompressSync(Buffer.concat(parts));
      if (!right(b)) throw new Error('dosya doğrulanamadı');
      await fs.promises.writeFile(file + '.tmp', b);
      await fs.promises.rename(file + '.tmp', file);
    }
    done += size;
    progress(done / total);
    out[name] = b;
  }
  return out;
}

let live = null;                  // çalışan motor: { pair, worker, wait }
let idle = null;
function stop() {
  clearTimeout(idle);
  live?.worker.terminate();
  for (const w of live?.wait.values() || []) w.no(new Error('durduruldu'));
  live = null;
}
// Motor 150 MB kadar bellek tutar: üç dakika kullanılmazsa kapanır
const rest = () => { clearTimeout(idle); idle = setTimeout(stop, 180000); };
async function start(dir, pair, get, progress = () => {}) {
  if (live?.pair === pair) return;
  const files = await fetchFiles(dir, pair, get, progress);
  if (live?.pair === pair) return;
  stop();
  const worker = new Worker(__filename, { workerData: { files, pair } }), wait = new Map(), me = { pair, worker, wait, n: 0 };
  live = me;
  const die = (e) => { for (const w of wait.values()) w.no(e); wait.clear(); if (live === me) live = null; };
  worker.on('message', ({ id, out, error }) => { const w = wait.get(id); wait.delete(id); if (error) w?.no(new Error(error)); else w?.ok(out); });
  worker.on('error', die).on('exit', () => die(new Error('motor kapandı')));
  rest();
}
// texts: HTML parçaları; aynı sırayla çevrilmiş döner
function run(texts) {
  if (!live) return Promise.reject(new Error('motor kapalı'));
  rest();
  return new Promise((ok, no) => { const id = ++live.n; live.wait.set(id, { ok, no }); live.worker.postMessage({ id, texts }); });
}
module.exports = { start, run, stop };
