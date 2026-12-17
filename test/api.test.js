const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { parseRange } = require('../services/streaming');
const { resolveInside } = require('../services/safePath');

const SIZE = 3 * 1024 * 1024;
let root;
let server;
let base;

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'lab41-'));
  const mediaDir = path.join(root, 'media');
  const filesDir = path.join(root, 'files');
  fs.mkdirSync(mediaDir);
  fs.mkdirSync(filesDir);
  fs.mkdirSync(path.join(filesDir, 'subdir'));
  const data = Buffer.alloc(SIZE);
  for (let i = 0; i < SIZE; i++) data[i] = i % 251;
  fs.writeFileSync(path.join(mediaDir, 'clip.mp4'), data);
  fs.writeFileSync(path.join(mediaDir, 'song.mp3'), data.subarray(0, 1000));
  fs.writeFileSync(path.join(root, 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(filesDir, 'a.txt'), 'file a');
  fs.writeFileSync(path.join(filesDir, 'b.txt'), 'file b');
  const app = createApp({ mediaDir, filesDir, publicDir: path.join(__dirname, '..', 'public') });
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('resolveInside: допустимое имя', () => {
  assert.ok(resolveInside('/srv/media', 'a.mp4').endsWith('a.mp4'));
});

test('resolveInside: блокирует обход пути', () => {
  for (const bad of ['../x', '..', '/etc/passwd', 'a/../../x', '..\\x', 'a\0.mp4', '', 'sub/file.mp4']) {
    assert.equal(resolveInside('/srv/media', bad), null, bad);
  }
});

test('parseRange: границы включительные', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=500-', 10 * 1024 * 1024), { start: 500, end: 500 + 1024 * 1024 - 1 });
  assert.deepEqual(parseRange('bytes=900-5000', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 });
});

test('parseRange: некорректные диапазоны', () => {
  for (const bad of ['bytes=1000-', 'bytes=50-10', 'items=0-1', 'bytes=abc', 'bytes=-', 'bytes=0-1,5-6']) {
    assert.equal(parseRange(bad, 1000), null, bad);
  }
});

test('GET /api/media возвращает только медиафайлы', async () => {
  const list = await (await fetch(`${base}/api/media`)).json();
  assert.deepEqual(list.map((f) => f.name).sort(), ['clip.mp4', 'song.mp3']);
  assert.equal(list.find((f) => f.name === 'clip.mp4').size, SIZE);
});

test('GET /api/files: только файлы, без подпапок', async () => {
  const list = await (await fetch(`${base}/api/files`)).json();
  assert.deepEqual(list.map((f) => f.name).sort(), ['a.txt', 'b.txt']);
  assert.equal(list[0].size, 6);
});

test('stream: без Range отдаёт 200 целиком', async () => {
  const res = await fetch(`${base}/api/stream/clip.mp4`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'video/mp4');
  assert.equal(res.headers.get('accept-ranges'), 'bytes');
  assert.equal(Number(res.headers.get('content-length')), SIZE);
  assert.equal((await res.arrayBuffer()).byteLength, SIZE);
});

test('stream: Range bytes=0-99 даёт 206 и 100 байт', async () => {
  const res = await fetch(`${base}/api/stream/clip.mp4`, { headers: { Range: 'bytes=0-99' } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), `bytes 0-99/${SIZE}`);
  assert.equal(res.headers.get('content-length'), '100');
  const body = Buffer.from(await res.arrayBuffer());
  assert.equal(body.length, 100);
  assert.equal(body[99], 99 % 251);
});

test('stream: Range из середины совпадает по содержимому', async () => {
  const start = 1_500_000;
  const res = await fetch(`${base}/api/stream/clip.mp4`, { headers: { Range: `bytes=${start}-${start + 9}` } });
  assert.equal(res.status, 206);
  const body = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...body], Array.from({ length: 10 }, (_, i) => (start + i) % 251));
});

test('stream: открытый диапазон ограничен чанком 1 МБ', async () => {
  const res = await fetch(`${base}/api/stream/clip.mp4`, { headers: { Range: 'bytes=0-' } });
  assert.equal(res.status, 206);
  assert.equal(Number(res.headers.get('content-length')), 1024 * 1024);
  assert.equal(res.headers.get('content-range'), `bytes 0-${1024 * 1024 - 1}/${SIZE}`);
  await res.arrayBuffer();
});

test('stream: конец диапазона обрезается по размеру файла', async () => {
  const res = await fetch(`${base}/api/stream/clip.mp4`, { headers: { Range: `bytes=${SIZE - 10}-${SIZE + 500}` } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), `bytes ${SIZE - 10}-${SIZE - 1}/${SIZE}`);
  assert.equal(res.headers.get('content-length'), '10');
  await res.arrayBuffer();
});

test('stream: диапазон за пределами файла даёт 416', async () => {
  const res = await fetch(`${base}/api/stream/clip.mp4`, { headers: { Range: `bytes=${SIZE}-` } });
  assert.equal(res.status, 416);
  assert.equal(res.headers.get('content-range'), `bytes */${SIZE}`);
});

test('stream: кривой Range даёт 416', async () => {
  const res = await fetch(`${base}/api/stream/clip.mp4`, { headers: { Range: 'bytes=abc' } });
  assert.equal(res.status, 416);
});

test('stream: audio/mpeg для .mp3', async () => {
  const res = await fetch(`${base}/api/stream/song.mp3`);
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  await res.arrayBuffer();
});

test('stream: нет файла даёт 404', async () => {
  const res = await fetch(`${base}/api/stream/nope.mp4`);
  assert.equal(res.status, 404);
});

test('stream: Path Traversal даёт 400', async () => {
  for (const p of ['..%2Fsecret.txt', '..%2F..%2Fetc%2Fpasswd', '%2e%2e%2fsecret.txt', '..%5Csecret.txt']) {
    const res = await fetch(`${base}/api/stream/${p}`);
    assert.equal(res.status, 400, p);
    assert.doesNotMatch(await res.text(), /secret$/);
  }
});

test('archive: ZIP из двух файлов с manifest.txt', async () => {
  const res = await fetch(`${base}/api/archive?files=a.txt&files=b.txt`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/zip');
  assert.match(res.headers.get('content-disposition'), /attachment; filename="bundle\.zip"/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
  for (const name of ['a.txt', 'b.txt', 'manifest.txt']) {
    assert.ok(buf.includes(Buffer.from(name)), name);
  }
});

test('archive: ровно один файл (строка, не массив)', async () => {
  const res = await fetch(`${base}/api/archive?files=a.txt`);
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.ok(buf.includes(Buffer.from('a.txt')));
  assert.ok(!buf.includes(Buffer.from('b.txt')));
});

test('archive: дубликаты в списке схлопываются', async () => {
  const res = await fetch(`${base}/api/archive?files=a.txt&files=a.txt`);
  assert.equal(res.status, 200);
  await res.arrayBuffer();
});

test('archive: пустой список даёт 400', async () => {
  assert.equal((await fetch(`${base}/api/archive`)).status, 400);
  assert.equal((await fetch(`${base}/api/archive?files=`)).status, 400);
});

test('archive: несуществующий файл даёт 404 JSON до отправки потока', async () => {
  const res = await fetch(`${base}/api/archive?files=a.txt&files=missing.txt`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.equal((await res.json()).file, 'missing.txt');
});

test('archive: Path Traversal даёт 400', async () => {
  const res = await fetch(`${base}/api/archive?files=${encodeURIComponent('../secret.txt')}`);
  assert.equal(res.status, 400);
});

test('archive: подпапка не архивируется как файл', async () => {
  assert.equal((await fetch(`${base}/api/archive?files=subdir`)).status, 404);
});

test('index.html отдаётся статикой', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Скачать ZIP/);
});
