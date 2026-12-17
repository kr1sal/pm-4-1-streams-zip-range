const fs = require('fs/promises');
const path = require('path');
const { resolveInside } = require('./safePath');

async function listFiles(dir, filter = () => true) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    if (!entry.isFile() || !filter(entry.name)) continue;
    const stat = await fs.stat(path.join(dir, entry.name));
    result.push({ name: entry.name, size: stat.size });
  }
  return result;
}

async function resolveExistingFile(baseDir, name) {
  const fullPath = resolveInside(baseDir, name);
  if (!fullPath) return { status: 400, error: 'Недопустимое имя файла' };
  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile()) return { status: 404, error: 'Файл не найден' };
    return { fullPath, stat };
  } catch (err) {
    if (err.code === 'ENOENT') return { status: 404, error: 'Файл не найден' };
    throw err;
  }
}

module.exports = { listFiles, resolveExistingFile };
