'use strict';

const fs = require('fs');
const path = require('path');

const HOME = process.env.HOME || '';
const STATE_DIR = process.env.OMARCHY_ORDERS_DIR || path.join(HOME, '.local', 'state', 'omarchy', 'orders');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const PROFILE_DIR = path.join(STATE_DIR, 'chrome-profile');
const LOG_FILE = path.join(STATE_DIR, 'orders.log');

function ensureDirs() {
  fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(STATE_DIR, 0o700); } catch (_) {}
}

function log(message) {
  try {
    ensureDirs();
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${message}\n`, { mode: 0o600 });
  } catch (_) {}
}

module.exports = { HOME, STATE_DIR, STATE_FILE, PROFILE_DIR, LOG_FILE, ensureDirs, log };
