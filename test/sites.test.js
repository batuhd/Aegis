// node --test test/sites.test.js
const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sites = require('../sites.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dek = crypto.randomBytes(32);
// Sahte site verisi: boş dosya, boş klasör, parça sınırını aşan dosya, çok sayıda küçük dosya ve arşive girmemesi gereken önbellek
function sample(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-sites-')), dir = sites.dirOf(root);
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }));
  const put = (p, b) => { const f = path.join(dir, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); };
  put('Network/Cookies', crypto.randomBytes(40000));
  put('Local Storage/leveldb/LOCK', '');
  put('IndexedDB/büyük.blob', crypto.randomBytes(9 << 20));
  put('IndexedDB/tam-parça', crypto.randomBytes(4 << 20));
  for (let i = 0; i < 300; i++) put(`Service Worker/CacheStorage/${i % 7}/${i}`, crypto.randomBytes(1 + i * 31));
  fs.mkdirSync(path.join(dir, 'Session Storage', 'bos'), { recursive: true });
  return { root, dir, put, file: sites.fileOf(root) };
}
const list = (dir) => Object.fromEntries(fs.readdirSync(dir, { withFileTypes: true, recursive: true }).map((x) => {
  const p = path.join(x.parentPath, x.name);
  return [path.relative(dir, p), x.isFile() ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : 'dir'];
}));

test('paketle, aç: aynı dosyalar, önbellek yok', async (t) => {
  const { root, dir, put, file } = sample(t), before = list(dir);
  put('Cache/Cache_Data/f_1', 'önbellek'); put('Code Cache/js/x', 'önbellek');
  sites.pack(root, sites.newKey(dek));
  assert.ok(!fs.existsSync(file + '.tmp'));
  fs.rmSync(dir, { recursive: true });
  assert.equal(await sites.unpack(root, dek), 'ok');
  assert.deepEqual(list(dir), before);
});

test('arşiv yoksa klasöre dokunulmaz, varsa klasör çöptür', async (t) => {
  const { root, dir, put } = sample(t), before = list(dir);
  assert.equal(await sites.unpack(root, dek), 'none');
  assert.deepEqual(list(dir), before);
  sites.pack(root, sites.newKey(dek));
  put('Network/Cookies', 'yarım'); put('eski', 'artık');
  assert.equal(await sites.unpack(root, dek), 'ok');
  assert.deepEqual(list(dir), before);
});

test('başka anahtar: iz bırakmadan boş başlanır', async (t) => {
  const { root, dir, file } = sample(t);
  sites.pack(root, sites.newKey(dek));
  assert.equal(await sites.unpack(root, crypto.randomBytes(32)), 'other');
  assert.deepEqual([fs.existsSync(file), fs.existsSync(dir), fs.readdirSync(root).filter((x) => x.startsWith('sites'))], [false, false, []]);
});

test('bozuk, kesik ya da sırası değişmiş arşiv kabul edilmez', async (t) => {
  const { root, dir, file } = sample(t);
  sites.pack(root, sites.newKey(dek));
  const good = fs.readFileSync(file), cuts = [64];
  while (cuts.at(-1) < good.length) cuts.push(cuts.at(-1) + 4 + good.readUInt32LE(cuts.at(-1)));
  const cut = (i) => good.subarray(cuts[i], cuts[i + 1]), flipped = Buffer.from(good);
  flipped[good.length - 100] ^= 1;
  const huge = Buffer.from(good); huge.writeUInt32LE(0xffffffff, cuts[1]);
  assert.ok(cuts.length > 4);
  for (const [name, bad] of Object.entries({ flipped, huge, half: good.subarray(0, good.length - 5000), missing: good.subarray(0, cuts.at(-2)), head: good.subarray(0, 64),
    swapped: Buffer.concat([good.subarray(0, cuts[1]), cut(2), cut(1), good.subarray(cuts[3])]) })) {
    fs.writeFileSync(file, bad);
    assert.equal(await sites.unpack(root, dek), 'bad', name);
    assert.ok(!fs.existsSync(dir) && !fs.existsSync(file) && fs.existsSync(path.join(root, 'sites.bad')), name);
  }
});

// Aegis'in yerine geçen süreç: bir dosyayı açık tutar, şifreleyen süreci başlatır, biraz sonra kapanır. Dönen: şifreleyen sürecin kimliği.
const parent = (root, ms = 300) => new Promise((done, fail) => {
  const code = `const cp=require('child_process'),spawn=cp.spawn;cp.spawn=(...a)=>{const p=spawn(...a);process.stdout.write(String(p.pid));return p};
    const s=require(${JSON.stringify(require.resolve('../sites.js'))}),fs=require('fs'),root=${JSON.stringify(root)};
    fs.openSync(require('path').join(s.dirOf(root),'Network/Cookies'), fs.constants.O_RDWR | 0x10000000);
    s.packLater(root, s.newKey(Buffer.from('${dek.toString('hex')}','hex')), [process.pid]).then(()=>setTimeout(()=>process.exit(0),${ms}));`;
  const p = spawn(process.execPath, ['-e', code]);
  let pid = '';
  p.stdout.on('data', (d) => { pid += d; });
  p.on('exit', (c) => (c === 0 ? done(Number(pid)) : fail(new Error('çıkış ' + c))));
});

test('süreç kapanınca şifrelenir, klasör silinir, bekleyen o bitince devam eder', async (t) => {
  const { root, dir, file } = sample(t), before = list(dir);
  await parent(root);
  await sites.settled(root);
  assert.deepEqual([fs.existsSync(file), fs.existsSync(dir)], [true, false]);
  assert.equal(await sites.unpack(root, dek), 'ok');
  assert.deepEqual(list(dir), before);
});

test('başka programın tuttuğu dosya ötekilerin silinmesini engellemez, uzun bekletmez', async (t) => {
  const { dir } = sample(t), held = path.join(dir, 'Service Worker/CacheStorage/3/3');
  const p = spawn(process.execPath, ['-e', `require('fs').openSync(${JSON.stringify(held)}, 0x10000002); process.stdout.write('1'); setInterval(() => {}, 1000)`]);
  t.after(() => p.kill());
  await new Promise((r) => p.stdout.once('data', r));
  const start = Date.now();
  await assert.rejects(sites.drop(dir));
  assert.ok(Date.now() - start < 8000);
  assert.equal(fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((x) => x.isFile()).length, 1);
  await new Promise((r) => { p.on('exit', r); p.kill(); });
  await sites.drop(dir);
  assert.ok(!fs.existsSync(dir));
});

test('şifreleyen süreç hangi anda ölürse ölsün veri kaybolmaz', async (t) => {
  const seen = { klasör: 0, yarım: 0, arşiv: 0 };
  for (let i = 0; i < 20; i++) {
    const { root, dir, put, file } = sample(t), before = list(dir);
    for (let k = 0; k < 400; k++) put('Cache/' + k, 'önbellek');
    const pid = await parent(root, 50);
    await sleep(i * 30);
    try { process.kill(pid); } catch {}
    await sites.settled(root);
    seen[!fs.existsSync(file) ? 'klasör' : fs.existsSync(dir) ? 'yarım' : 'arşiv']++;
    await sites.tidy(root);
    assert.ok(fs.existsSync(file) !== fs.existsSync(dir), 'ikisinden yalnızca biri kalır');
    await sites.unpack(root, dek);
    fs.rmSync(path.join(dir, 'Cache'), { recursive: true, force: true });
    assert.deepEqual(list(dir), before, 'deneme ' + i);
  }
  t.diagnostic('öldürüldüğünde: ' + JSON.stringify(seen));
  assert.ok(seen.klasör && seen.arşiv, 'öldürme anları iki yanı da görmeli');
});
