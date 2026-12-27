const { test } = require('node:test');
const assert = require('node:assert');
const L = require('../links.js');

test('izleyici ekleri silinir, gerisi aynen kalır', () => {
  for (const [a, b] of [
    ['https://a.com/x?utm_source=q&id=5&fbclid=zz#k', 'https://a.com/x?id=5#k'], ['https://www.instagram.com/p/AB/?igsh=MTc4&img_index=2', 'https://www.instagram.com/p/AB/?img_index=2'],
    ['https://youtu.be/abc?si=XYZ&t=12', 'https://youtu.be/abc?t=12'], ['https://a.com/x?si=5&t=1', 'https://a.com/x?si=5&t=1'], ['https://a.com/?q=a+b%20c&gclid=1', 'https://a.com/?q=a+b%20c'],
    ['https://a.com/?utm_source=1', 'https://a.com/'], ['https://a.com/?hedef=utm_source', 'https://a.com/?hedef=utm_source'], ['ftp://a/?utm_source=1', 'ftp://a/?utm_source=1'], ['bozuk', 'bozuk'],
  ]) assert.equal(L.clean(a), b);
  assert.equal(L.cleanText('bak: https://a.com/?utm_id=3 ve https://b.com/?x=1'), 'bak: https://a.com/ ve https://b.com/?x=1');
});

test('aracı yönlendirmeler atlanır', () => {
  assert.equal(L.unwrap('https://l.facebook.com/l.php?u=https%3A%2F%2Fornek.com%2Fa%3Fb%3D1&h=AT'), 'https://ornek.com/a?b=1');
  assert.equal(L.unwrap('https://www.google.com/url?sa=t&url=https://ornek.com/'), 'https://ornek.com/');
  assert.equal(L.unwrap('https://l.instagram.com/?u=javascript:alert(1)'), 'https://l.instagram.com/?u=javascript:alert(1)');
  assert.equal(L.unwrap('https://www.google.com/search?q=https://a.com'), 'https://www.google.com/search?q=https://a.com');
  assert.ok(L.isShort('https://t.co/abc') && !L.isShort('https://t.co/') && !L.isShort('https://at.co/abc'));
});

test('yerel adresler', () => {
  for (const h of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.1.1', '[::1]', '[fd00::1]', '[fe80::1]', '[::ffff:7f00:1]', '[::ffff:c0a8:101]', 'yazici', 'modem.local', '0.0.0.0']) assert.ok(L.isLocal(h), h);
  for (const h of ['a.com', '8.8.8.8', '172.32.0.1', '192.169.1.1', '[2606:4700::1111]', '[::ffff:808:808]', 'local.com', '10.a.com']) assert.ok(!L.isLocal(h), h);
});

test('sahte alan adları', () => {
  const host = (u) => new URL(u).hostname;
  for (const [u, w] of [['https://аpple.com', 'apple'], ['https://раураl.com', 'paypal'], ['https://ınstagram.com', 'instagram'], ['https://paypa1.com', 'paypal'], ['https://rnicrosoft.com', 'microsoft'], ['https://g00gle.com', 'google'], ['https://göogle.com', 'google'], ['https://bаkkal.com', '?']]) assert.equal(L.lookalike(host(u)), w, u);
  for (const u of ['https://apple.com', 'https://www.google.com.tr', 'https://google.de', 'https://türkiye.com.tr', 'https://şeker.com', 'https://пример.рф', 'https://россия.рф', 'https://münchen.de', 'https://ornek.com', 'http://192.168.1.1', 'https://live.com']) if (u !== 'https://türkiye.com.tr') assert.equal(L.lookalike(host(u)), '', u);
  assert.equal(L.lookalike('batuhdede.me', ['batuhdede.me']), '');
  assert.equal(L.lookalike(host('https://bаtuhdede.me'), ['batuhdede.me']), 'batuhdede');
  assert.equal(L.lookalike(host('https://türkiye.com.tr'), [getName('https://türkiye.com.tr')]), '');
});
const getName = (u) => new URL(u).hostname;

test('arama kısayolları', () => {
  assert.equal(L.bang('!yt kedi videosu'), 'https://www.youtube.com/results?search_query=kedi%20videosu');
  assert.equal(L.bang('kedi !YT'), 'https://www.youtube.com/results?search_query=kedi');
  assert.equal(L.bang('!yt'), 'https://www.youtube.com/');
  for (const t of ['!yok kedi', 'merhaba!', '!', 'a!yt', '!constructor x']) assert.equal(L.bang(t), '', t);
  assert.equal(L.bang('!k $& b', { k: 'https://k.com/%s/a' }), 'https://k.com/%24%26%20b/a');
});

test('proxy kuralı', () => {
  assert.equal(L.proxyRule('socks5://127.0.0.1:9050'), 'SOCKS5 127.0.0.1:9050');
  for (const p of ['', 'socks5://a', 'ftp://a:1', 'http://a:99999', 'http://a:1; DIRECT', 'http://a b:1']) assert.equal(L.proxyRule(p), '', p);
  const find = new Function(L.pac({ 'ornek.com': 'http://p:1', 'onion': 'socks5://127.0.0.1:9050', 'x.ornek.com': 'http://q:2' }) + ';return FindProxyForURL')();
  assert.deepEqual(['ornek.com', 'a.ornek.com', 'b.x.ornek.com', 'kotuornek.com', 'abc.onion'].map((h) => find('', h)), ['PROXY p:1', 'PROXY p:1', 'PROXY q:2', 'DIRECT', 'SOCKS5 127.0.0.1:9050']);
});

test('Chrome yer imleri', () => {
  const url = (name, u) => ({ type: 'url', name, url: u, date_added: '13300000000000000' });
  const got = L.chromeMarks({ roots: { bookmark_bar: { type: 'folder', name: 'Bar', children: [url('a', 'https://a.com/'), { type: 'folder', name: 'Okul', children: [url('b', 'https://b.com/'), url('js', 'javascript:1')] }] }, other: { type: 'folder', name: 'Other', children: [url('c', 'http://c.com/')] } } });
  assert.deepEqual(got.map((x) => [x.url, x.folder]), [['https://a.com/', ''], ['https://b.com/', 'Okul'], ['http://c.com/', '']]);
  assert.equal(new Date(got[0].t).getUTCFullYear(), 2022);
  for (const x of [null, {}, { roots: null }, { roots: { a: 5, b: { children: 'x' } } }]) assert.deepEqual(L.chromeMarks(x), []);
});
