// Site verisi (Partitions/vault): Aegis kilitliyken ya da kapalıyken tek şifreli dosyada (sites.aeg), kilit açıkken Chromium'un klasöründe durur.
// Kural: sites.aeg varsa doğru olan odur, klasör çöptür; yoksa doğru olan klasördür. Hangi adımda kesilirse kesilsin biri sağlam kalır.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

// Kendiliğinden yeniden oluşan önbellekler: arşive girmez, klasörle birlikte silinir
const SKIP = ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache', 'VideoDecodeStats', 'blob_storage'];
const MAGIC = Buffer.from('AEV1'), HEAD = 60, CHUNK = 4 << 20;
const dirOf = (root) => path.join(root, 'Partitions', 'vault');
const fileOf = (root) => path.join(root, 'sites.aeg');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// AES-256-GCM: iv (12) + doğrulama etiketi (16) + şifreli metin. 'name' dosyaların birbirinin yerine konmasını engeller.
function seal(key, buf, name) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(name)), ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}
function open(key, buf, name) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(name)).setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}

// Her arşivin kendi anahtarı vardır; veri anahtarıyla sarılıp dosyanın başına yazılır. Şifreleyen süreç veri anahtarını hiç görmez.
function newKey(dek) {
  const key = crypto.randomBytes(32);
  return { key, head: seal(dek, key, 'sites') };
}

// Arşivin parçalarını sırayla açar; ilk parça dosya listesidir. Sıra numarası doğrulamaya girer: parçalar yer değiştiremez.
function* parts(file, keyOf) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    let at = 0;
    const take = (n) => {
      if (n > size - at) throw new Error('arşiv kesik');
      const b = Buffer.allocUnsafe(n);
      for (let i = 0, got; i < n; i += got) if (!(got = fs.readSync(fd, b, i, n - i, null))) throw new Error('arşiv kesik');
      at += n;
      return b;
    };
    if (!take(4).equals(MAGIC)) throw new Error('arşiv tanınmadı');
    const key = keyOf(take(HEAD));
    for (let n = 0; at < size; n++) yield open(key, take(take(4).readUInt32LE()), 'sites' + n);
  } finally { fs.closeSync(fd); }
}

// Klasörü sites.aeg'e yazar. Dosya diske geçip baştan okunmadan yerine konmaz; klasörü silmek çağırana kalır.
function pack(root, { key, head }) {
  const dir = dirOf(root), tmp = fileOf(root) + '.tmp', dirs = [], files = [];
  const walk = (rel) => {
    for (const x of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const p = rel + x.name;
      if (x.isDirectory()) { if (rel || !SKIP.includes(x.name)) { dirs.push(p); walk(p + '/'); } }
      else if (x.isFile()) files.push([p, fs.statSync(path.join(dir, p)).size]);
    }
  };
  walk('');
  const total = files.reduce((n, f) => n + f[1], 0), out = fs.openSync(tmp, 'w'), buf = Buffer.allocUnsafe(CHUNK);
  let n = 0, at = 0;
  const put = (b) => {
    const s = seal(key, b, 'sites' + n++), len = Buffer.alloc(4);
    len.writeUInt32LE(s.length);
    fs.writeFileSync(out, len); fs.writeFileSync(out, s);
  };
  try {
    fs.writeFileSync(out, MAGIC); fs.writeFileSync(out, head);
    put(Buffer.from(JSON.stringify({ dirs, files })));
    for (const [p, size] of files) {
      const f = fs.openSync(path.join(dir, p), 'r');
      try {
        for (let left = size, got; left; left -= got) {
          if (!(got = fs.readSync(f, buf, at, Math.min(left, CHUNK - at), null))) break;
          if ((at += got) === CHUNK) { put(buf); at = 0; }
        }
        if (fs.fstatSync(f).size !== size) throw new Error('dosya okunurken değişti');
      } finally { fs.closeSync(f); }
    }
    if (at) put(buf.subarray(0, at));
    fs.fsyncSync(out);
  } finally { fs.closeSync(out); }
  let seen = 0, first = true;
  for (const b of parts(tmp, () => key)) { if (!first) seen += b.length; first = false; }
  if (first || seen !== total) throw new Error('arşiv doğrulanamadı');
  fs.renameSync(tmp, fileOf(root));
}

// rm'in kendi maxRetries'ı her klasör düzeyinde baştan sayılır: başka programın tuttuğu tek dosya dakikalarca bekletirdi
async function drop(p, tries = 8) {
  for (let i = 1; ; i++) try { return await fs.promises.rm(p, { recursive: true, force: true }); } catch (e) { if (i === tries) throw e; await sleep(i * 100); }
}

// sites.aeg'i klasöre açar. Dönen: 'none' (arşiv yok, klasör geçerli), 'ok', 'other' (bu anahtarın değil: boş başlanır), 'bad' (bozuk: kenara konur, boş başlanır).
// Disk dolu gibi hatalar fırlatılır; arşiv yerinde kalır, yeniden denenebilir.
async function unpack(root, dek) {
  const dir = dirOf(root), file = fileOf(root);
  if (!fs.existsSync(file)) return 'none';
  await drop(dir);
  let ours = false, files = null, i = 0, off = 0;
  try {
    for (const b of parts(file, (h) => { const k = open(dek, h, 'sites'); ours = true; return k; })) {
      if (!files) {
        const list = JSON.parse(b.toString());
        for (const d of ['', ...list.dirs]) fs.mkdirSync(path.join(dir, d), { recursive: true });
        for (const f of list.files) if (!f[1]) fs.writeFileSync(path.join(dir, f[0]), '');
        files = list.files.filter((f) => f[1]);
        continue;
      }
      const jobs = [];
      for (let at = 0, n; at < b.length; at += n) {
        const [p, size] = files[i];
        n = Math.min(size - off, b.length - at);
        jobs.push([path.join(dir, p), b.subarray(at, at + n), off ? 'a' : 'w']);
        if ((off += n) === size) { i++; off = 0; }
      }
      await Promise.all(Array.from({ length: 16 }, async () => { for (let j; (j = jobs.pop());) await fs.promises.writeFile(j[0], j[1], { flag: j[2] }); }));
    }
    if (!files || i < files.length) throw new Error('arşiv kesik');
    return 'ok';
  } catch (e) {
    await drop(dir);
    if (e.syscall && e.code !== 'EIO') throw e;
    if (!ours) { await drop(file); return 'other'; }
    fs.renameSync(file, path.join(root, 'sites.bad'));
    return 'bad';
  }
}

// ---------- Aegis kapandıktan sonra çalışan süreç ----------
// Chromium dosyaları ancak süreçleri bitince bırakır; şifrelemeyi bu yüzden ayrı bir süreç yapar.
const pipeOf = (root) => '\\\\.\\pipe\\aegis-' + crypto.createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 32);
// O süreç çalışıyorsa bitmesini bekler: çalıştığı sürece bu kanalı açık tutar
const settled = (root) => new Promise((done) => { net.connect(pipeOf(root)).on('error', () => {}).on('close', done).resume(); });

// Yarım kalan işlerden artanlar: arşiv varsa klasör çöptür
async function tidy(root) {
  await settled(root);
  await drop(fileOf(root) + '.tmp');
  if (fs.existsSync(fileOf(root))) await drop(dirOf(root));
}

// Bu süreç kapanınca klasörü şifreleyip silecek süreci başlatır; o süreç hazır olup anahtarı alınca döner. Anahtar stdin'den gider, komut satırında görünmez.
// Beş saniyede hazır olmayan süreç öldürülür: sonradan uyanıp yeniden açılmış Aegis'in klasörüne dokunmasın.
// Aegis.exe burada Node olarak çalışır: Electron'un RunAsNode sigortası kapatılırsa şifreleme durur.
function packLater(root, { key, head }, pids) {
  return new Promise((ok, no) => {
    const p = spawn(process.execPath, [__filename, root], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const late = setTimeout(() => p.kill(), 5000);
    p.on('error', no).on('exit', () => no(new Error('şifreleyen süreç başlamadı')));
    p.stdin.on('error', no);
    p.stdout.once('data', () => { clearTimeout(late); ok(); });
    p.stdin.write(JSON.stringify({ key: key.toString('hex'), head: head.toString('hex'), pids }) + '\n');
  });
}

async function afterExit(root) {
  await new Promise((ok) => net.createServer((c) => c.on('error', () => {})).on('error', () => process.exit(1)).listen(pipeOf(root), ok));
  let job = null, text = '';
  await new Promise((done) => {
    process.stdin.on('data', (d) => { text += d; if (!job && text.endsWith('\n')) { job = JSON.parse(text); process.stdout.write('1'); } });
    process.stdin.on('end', done).on('error', done);
  });
  if (!job) process.exit(1);
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; i < 150 && job.pids.some(alive); i++) await sleep(100);
  const k = { key: Buffer.from(job.key, 'hex'), head: Buffer.from(job.head, 'hex') };
  for (let i = 1; ; i++) {
    try { pack(root, k); break; } catch (e) {
      // Klasör olduğu gibi kalır: veri kaybolmaz, bir sonraki kilitte yeniden denenir
      if (i === 8 || e.code === 'ENOSPC') { await drop(fileOf(root) + '.tmp').catch(() => {}); process.exit(1); }
      await sleep(i * 250);
    }
  }
  await drop(dirOf(root), 20).catch(() => {}); // kalan olursa sonraki açılış siler
  process.exit(0);
}
if (require.main === module) afterExit(process.argv[2]);

module.exports = { seal, open, newKey, pack, unpack, packLater, settled, tidy, drop, dirOf, fileOf };
