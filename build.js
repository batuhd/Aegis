// Aegis'i tek klasörlük bir Windows uygulamasına paketler: release/Aegis/Aegis.exe
// Kullanım: npm run build
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { rcedit } = require('rcedit');

const root = __dirname;
const out = path.join(root, 'release', 'Aegis');
const app = path.join(out, 'resources', 'app');
const dist = path.join(root, 'node_modules', 'electron', 'dist');
const pkg = require('./package.json');

// .ico: PNG'leri doğrudan ICO içine gömer (Windows Vista+ destekler)
function makeIco(pngPaths, icoPath) {
  const pngs = pngPaths.map((p) => fs.readFileSync(p));
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((png, i) => {
    const size = png.readUInt32BE(16); // IHDR genişliği
    const o = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, o); head.writeUInt8(size >= 256 ? 0 : size, o + 1);
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(png.length, o + 8); head.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  fs.writeFileSync(icoPath, Buffer.concat([head, ...pngs]));
}

(async () => {
  require('electron'); // Electron 42+ ikili dosyayı kurulumda değil ilk kullanımda indirir
  if (!fs.existsSync(path.join(dist, 'electron.exe'))) throw new Error('node_modules/electron/dist/electron.exe yok');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(out), { recursive: true });

  console.log('1/5 Electron çalışma dosyaları kopyalanıyor…');
  fs.cpSync(dist, out, { recursive: true });
  fs.renameSync(path.join(out, 'electron.exe'), path.join(out, 'Aegis.exe'));
  fs.rmSync(path.join(out, 'resources', 'default_app.asar'), { force: true });

  console.log('2/5 Uygulama dosyaları kopyalanıyor…');
  fs.mkdirSync(app, { recursive: true });
  for (const f of ['main.js', 'sites.js', 'links.js', 'page.js', 'translate.js', 'preload.js', 'lang.js', 'art.js', 'feed.js', 'feed.css', 'app.html', 'lock.html', 'panel.html', 'tip.html', 'package-lock.json']) fs.copyFileSync(path.join(root, f), path.join(app, f));
  fs.cpSync(path.join(root, 'vendor'), path.join(app, 'vendor'), { recursive: true });
  const assets = path.join(app, 'assets');
  fs.cpSync(path.join(root, 'assets'), assets, { recursive: true });
  // Çiçek simgesi seçilince kısayollar bu .ico dosyalarını gösterir
  for (const n of ['wreath', 'red', 'white', 'yellow', 'pink']) makeIco([path.join(assets, n + '-64.png'), path.join(assets, n + '-256.png')], path.join(assets, n + '.ico'));
  // Yalnızca çalışma zamanı bağımlılıkları: electron ve rcedit gibi geliştirme paketleri dahil edilmez
  const appPkg = { name: pkg.name, productName: pkg.productName, version: pkg.version, main: pkg.main, dependencies: pkg.dependencies, overrides: pkg.overrides };
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify(appPkg, null, 2));

  console.log('3/5 Bağımlılıklar kuruluyor (npm ci --omit=dev)…');
  execSync('npm.cmd ci --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: app, stdio: 'inherit', shell: true });

  console.log('4/5 Simge ve sürüm bilgisi yazılıyor…');
  const ico = path.join(root, 'assets', 'aegis.ico');
  makeIco([path.join(root, 'assets', 'logo-64.png'), path.join(root, 'assets', 'logo-256.png')], ico);
  await rcedit(path.join(out, 'Aegis.exe'), {
    icon: ico,
    'version-string': { ProductName: 'Aegis', FileDescription: 'Aegis', InternalName: 'Aegis', OriginalFilename: 'Aegis.exe' },
    'file-version': pkg.version, 'product-version': pkg.version,
  });

  console.log('5/5 Tamam: ' + path.join(out, 'Aegis.exe'));
})().catch((e) => { console.error('Derleme başarısız:', e.message); process.exit(1); });
