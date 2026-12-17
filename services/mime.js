const path = require('path');

const TYPES = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4'
};

function mimeFor(filename) {
  return TYPES[path.extname(filename).toLowerCase()] || 'application/octet-stream';
}

module.exports = { mimeFor, MEDIA_EXTENSIONS: Object.keys(TYPES) };
