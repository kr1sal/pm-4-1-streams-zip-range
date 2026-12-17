const path = require('path');

function resolveInside(baseDir, name) {
  if (typeof name !== 'string' || name.length === 0) return null;
  if (name.includes('\0')) return null;
  if (name !== path.basename(name)) return null;
  const base = path.resolve(baseDir);
  const full = path.resolve(base, name);
  if (!full.startsWith(base + path.sep)) return null;
  return full;
}

module.exports = { resolveInside };
