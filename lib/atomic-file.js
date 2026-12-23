'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Write to a unique sibling temp file, fsync it, then rename it over the target.
// A crash leaves either the old complete file or the new complete file, never
// a truncated state/lock document.
function atomicWriteFile(filePath, data, options = {}) {
  const mode = options.mode === undefined ? 0o600 : options.mode;
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const suffix = `${process.pid}.${crypto.randomBytes(8).toString('hex')}`;
  const tmp = path.join(dir, `.${base}.${suffix}.tmp`);
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', mode);
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, filePath);
    try { fs.chmodSync(filePath, mode); } catch (_) {}
    try {
      const dirFd = fs.openSync(dir, 'r');
      try { fs.fsyncSync(dirFd); } catch (_) {}
      fs.closeSync(dirFd);
    } catch (_) {}
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (_) {}
    }
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw error;
  }
}

module.exports = { atomicWriteFile };
