const archiver = require('archiver');

function streamZip(res, files, archiveName = 'bundle.zip') {
  const archive = archiver('zip', { zlib: { level: 9 } });

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${archiveName}"`);

  archive.on('error', (err) => {
    console.error('Ошибка архивации:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Ошибка сборки архива' });
    } else {
      res.end();
    }
  });

  res.on('close', () => {
    if (!res.writableFinished) archive.abort();
  });

  archive.pipe(res);

  for (const file of files) {
    archive.file(file.fullPath, { name: file.name });
  }

  const manifest = [
    `Дата сборки: ${new Date().toISOString()}`,
    `Файлов: ${files.length}`,
    ...files.map((f) => `- ${f.name} (${f.size} байт)`)
  ].join('\n');
  archive.append(manifest + '\n', { name: 'manifest.txt' });

  return archive.finalize();
}

module.exports = { streamZip };
