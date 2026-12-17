const path = require('path');
const express = require('express');
const { listFiles, resolveExistingFile } = require('./services/files');
const { streamFile } = require('./services/streaming');
const { streamZip } = require('./services/archive');
const { MEDIA_EXTENSIONS } = require('./services/mime');

function createApp({
  mediaDir = path.join(__dirname, 'media'),
  filesDir = path.join(__dirname, 'files'),
  publicDir = path.join(__dirname, 'public')
} = {}) {
  const app = express();

  app.use(express.static(publicDir));

  app.get('/api/media', async (req, res, next) => {
    try {
      const items = await listFiles(mediaDir, (n) =>
        MEDIA_EXTENSIONS.includes(path.extname(n).toLowerCase())
      );
      res.json(items);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/files', async (req, res, next) => {
    try {
      res.json(await listFiles(filesDir));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/stream/:filename', async (req, res, next) => {
    try {
      const found = await resolveExistingFile(mediaDir, req.params.filename);
      if (found.error) return res.status(found.status).json({ error: found.error });
      await streamFile(req, res, found.fullPath, found.stat, req.params.filename);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/archive', async (req, res, next) => {
    try {
      const raw = req.query.files;
      const names = [...new Set([].concat(raw === undefined ? [] : raw))];
      if (names.length === 0 || names.some((n) => typeof n !== 'string')) {
        return res.status(400).json({ error: 'Не выбраны файлы' });
      }
      const files = [];
      for (const name of names) {
        const found = await resolveExistingFile(filesDir, name);
        if (found.error) return res.status(found.status).json({ error: found.error, file: name });
        files.push({ name, fullPath: found.fullPath, size: found.stat.size });
      }
      await streamZip(res, files);
    } catch (err) {
      next(err);
    }
  });

  app.use((err, req, res, next) => {
    console.error(err);
    if (res.headersSent) return res.end();
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  });

  return app;
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  createApp().listen(port, () => console.log(`http://localhost:${port}`));
}

module.exports = { createApp };
