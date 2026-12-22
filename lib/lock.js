'use strict';

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { STATE_DIR, ensureDirs } = require('./config');

const LOCK_FILE = path.join(STATE_DIR, 'helper.lock');
const REPAIR_FILE = `${LOCK_FILE}.repair`;

// The real lock is an abstract Linux Unix socket: binding is atomic and the
// kernel releases it automatically when the helper exits or crashes, so there
// is no stale-lock recovery race. helper.lock stays as diagnostic metadata.
const LOCK_ADDRESS = `\0omarchy-russian-orders-${crypto
  .createHash('sha256')
  .update(STATE_DIR)
  .digest('hex')
  .slice(0, 16)}`;

function ownerInfo(command) {
  return {
    pid: process.pid,
    token: crypto.randomBytes(12).toString('hex'),
    command: String(command || ''),
    createdAt: new Date().toISOString(),
  };
}

function readOwner() {
  try {
    const info = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
    if (!info || typeof info !== 'object') return null;
    return {
      pid: Number(info.pid) || 0,
      token: typeof info.token === 'string' ? info.token : '',
      command: typeof info.command === 'string' ? info.command : '',
      createdAt: typeof info.createdAt === 'string' ? info.createdAt : '',
    };
  } catch (_) {
    return null;
  }
}

function writeOwner(info) {
  const tmp = `${LOCK_FILE}.${process.pid}.${info.token}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(info), { mode: 0o600 });
  try {
    fs.renameSync(tmp, LOCK_FILE);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw error;
  }
  try { fs.chmodSync(LOCK_FILE, 0o600); } catch (_) {}
}

function listenExclusive(server) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(LOCK_ADDRESS);
  });
}

async function acquireLock(command) {
  ensureDirs();
  const server = net.createServer((socket) => socket.destroy());
  try {
    await listenExclusive(server);
  } catch (error) {
    server.close();
    if (error && error.code === 'EADDRINUSE') return null;
    throw error;
  }
  server.unref();

  const info = ownerInfo(command);
  try {
    writeOwner(info);
  } catch (error) {
    server.close();
    throw error;
  }
  // Remove a legacy repair guard left by an older helper version.
  try { fs.unlinkSync(REPAIR_FILE); } catch (_) {}

  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      const current = readOwner();
      if (current && current.pid === info.pid && current.token === info.token) {
        try { fs.unlinkSync(LOCK_FILE); } catch (_) {}
      }
      server.close();
    },
  };
}

function lockOwner() {
  return readOwner();
}

module.exports = { acquireLock, lockOwner, LOCK_FILE };
