const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { once } = require('events');
const { execFileSync } = require('child_process');

const TMP = path.join(__dirname, 'tmp');
const SOURCE = path.join(TMP, 'big.log');
const TARGET_BYTES = 60 * 1024 * 1024;

const mb = (bytes) => (bytes / 1024 / 1024).toFixed(2);
const rssMb = () => mb(process.memoryUsage().rss);

async function generate() {
  await fsp.mkdir(TMP, { recursive: true });
  const out = fs.createWriteStream(SOURCE);
  let written = 0;
  let i = 0;
  while (written < TARGET_BYTES) {
    const line = `${new Date().toISOString()} INFO request #${i++} handled user=${i % 997} path=/api/items/${i % 53} status=200\n`;
    written += Buffer.byteLength(line);
    if (!out.write(line)) await once(out, 'drain');
  }
  out.end();
  await once(out, 'finish');
  console.log(`Сгенерирован ${SOURCE}: ${mb(written)} МБ`);
}

async function runBuffer() {
  const dest = path.join(TMP, 'big-buffer.gz');
  let peak = process.memoryUsage().rss;
  const touch = () => { peak = Math.max(peak, process.memoryUsage().rss); };
  const before = rssMb();
  const t0 = process.hrtime.bigint();
  const data = await fsp.readFile(SOURCE);
  touch();
  const gz = zlib.gzipSync(data);
  touch();
  await fsp.writeFile(dest, gz);
  touch();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`[буферизация] время: ${ms.toFixed(0)} мс | RSS до: ${before} МБ | после: ${rssMb()} МБ | пик: ${mb(peak)} МБ | размер .gz: ${mb((await fsp.stat(dest)).size)} МБ`);
}

async function runStream() {
  const dest = path.join(TMP, 'big-stream.gz');
  let peak = process.memoryUsage().rss;
  const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 5);
  const before = rssMb();
  const t0 = process.hrtime.bigint();
  await pipeline(fs.createReadStream(SOURCE), zlib.createGzip(), fs.createWriteStream(dest));
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  clearInterval(timer);
  peak = Math.max(peak, process.memoryUsage().rss);
  console.log(`[потоки]      время: ${ms.toFixed(0)} мс | RSS до: ${before} МБ | после: ${rssMb()} МБ | пик: ${mb(peak)} МБ | размер .gz: ${mb((await fsp.stat(dest)).size)} МБ`);
}

async function main() {
  const mode = process.argv[2];
  if (mode === 'buffer') return runBuffer();
  if (mode === 'stream') return runStream();

  await generate();
  for (const m of ['buffer', 'stream']) {
    execFileSync(process.execPath, [__filename, m], { stdio: 'inherit' });
  }
  const a = (await fsp.stat(path.join(TMP, 'big-buffer.gz'))).size;
  const b = (await fsp.stat(path.join(TMP, 'big-stream.gz'))).size;
  console.log(`Размеры .gz совпадают: ${a === b ? 'да' : 'нет'} (${a} и ${b} байт)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
