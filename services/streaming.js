const fs = require('fs');
const { pipeline } = require('stream/promises');
const { mimeFor } = require('./mime');

const CHUNK_SIZE = 1024 * 1024;

function parseRange(header, fileSize) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (match[1] === '' && match[2] === '')) return null;
  let start;
  let end;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (suffix === 0) return null;
    start = Math.max(fileSize - suffix, 0);
    end = fileSize - 1;
  } else {
    start = Number(match[1]);
    const requestedEnd = match[2] ? Number(match[2]) : start + CHUNK_SIZE - 1;
    end = Math.min(requestedEnd, fileSize - 1);
  }
  if (start >= fileSize || start > end) return null;
  return { start, end };
}

async function streamFile(req, res, fullPath, stat, filename) {
  const fileSize = stat.size;
  const mimeType = mimeFor(filename);
  const rangeHeader = req.headers.range;
  let options;

  if (rangeHeader) {
    const range = parseRange(rangeHeader, fileSize);
    if (!range) {
      res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${range.start}-${range.end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': range.end - range.start + 1,
      'Content-Type': mimeType
    });
    options = { start: range.start, end: range.end };
  } else {
    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': fileSize,
      'Content-Type': mimeType
    });
    options = {};
  }

  try {
    await pipeline(fs.createReadStream(fullPath, options), res);
  } catch (err) {
    if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') {
      console.error('Ошибка стриминга:', err.message);
    }
  }
}

module.exports = { streamFile, parseRange, CHUNK_SIZE };
