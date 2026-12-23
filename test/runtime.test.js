'use strict';

process.env.TZ = 'UTC';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'omarchy-orders-test-'));
process.env.OMARCHY_ORDERS_DIR = STATE_DIR;

const test = require('node:test');
const assert = require('node:assert/strict');
const { STATE_FILE, PROFILE_DIR } = require('../lib/config');
const {
  MAX_ORDERS_PER_MARKET,
  emptyState,
  readState,
  writeState,
  provider,
} = require('../lib/state');
const { acquireLock, lockOwner, LOCK_FILE } = require('../lib/lock');
const { poll, login } = require('../orders');

const ROOT = path.join(__dirname, '..');

function clearStateDir() {
  for (const name of fs.readdirSync(STATE_DIR)) {
    if (name === 'chrome-profile') continue;
    fs.rmSync(path.join(STATE_DIR, name), { recursive: true, force: true });
  }
}

async function captureLog(fn) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  try {
    await fn();
  } finally {
    console.log = original;
  }
  return lines;
}

test.after(() => {
  fs.rmSync(STATE_DIR, { recursive: true, force: true });
});

test.beforeEach(() => clearStateDir());

test('writeState uses mode 0600 and readState filters and caps per marketplace', () => {
  const state = emptyState(['ozon', 'wildberries', 'avito']);
  state.updatedAt = '2026-12-22T10:00:00.000Z';
  state.orders = [
    { market: 'ozon', id: 'ok', title: 'Good', status: 'In transit', detail: '', price: '', url: 'https://www.ozon.ru/order/1', ready: false, deadlineAt: '2026-12-25T12:00:00.000Z' },
    { market: 'ozon', id: 'bad', title: 'Missing status' },
    { market: 'unknown', id: 'x', title: 'Unknown', status: 'Y' },
    ...Array.from({ length: MAX_ORDERS_PER_MARKET + 5 }, (_, index) => ({
      market: 'wildberries',
      id: `w${index}`,
      title: 'Item',
      status: 'In transit',
      detail: '',
      price: '',
      url: 'https://www.wildberries.ru/lk/mypurchases',
      ready: false,
    })),
  ];
  state.providers.wildberries = provider(true, false, '', 10, true);
  writeState(state);

  assert.equal(fs.statSync(STATE_FILE).mode & 0o777, 0o600);
  assert.equal(fs.statSync(STATE_DIR).mode & 0o777, 0o700);

  const read = readState();
  assert.equal(read.updatedAt, state.updatedAt);
  assert.equal(read.orders.filter((order) => order.market === 'ozon').length, 1);
  assert.equal(read.orders.filter((order) => order.market === 'wildberries').length, MAX_ORDERS_PER_MARKET);
  assert.equal(read.orders.some((order) => order.market === 'unknown'), false);
  assert.equal(read.providers.wildberries.truncated, true);
  assert.equal(read.providers.ozon.ok, false);
  assert.equal(read.orders.find((order) => order.id === 'ok').deadlineAt, '2026-12-25T12:00:00.000Z');
});

test('acquireLock is exclusive and releases only its own lock', async () => {
  const first = await acquireLock('poll');
  assert.ok(first);
  const owner = lockOwner();
  assert.equal(owner.pid, process.pid);
  assert.equal(owner.command, 'poll');
  assert.equal(await acquireLock('login'), null);

  const foreign = { pid: process.pid, token: 'foreign-token', command: 'login', createdAt: new Date().toISOString() };
  fs.writeFileSync(LOCK_FILE, JSON.stringify(foreign), { mode: 0o600 });
  first.release();
  assert.equal(fs.existsSync(LOCK_FILE), true);
  assert.equal(lockOwner().token, 'foreign-token');

  fs.unlinkSync(LOCK_FILE);
  const next = await acquireLock('poll');
  assert.ok(next);
  next.release();
  assert.equal(fs.existsSync(LOCK_FILE), false);
});

test('acquireLock ignores stale or unreadable metadata files', async () => {
  const stale = { pid: 999999, token: 'old', command: 'poll', createdAt: '2020-01-01T00:00:00.000Z' };
  fs.writeFileSync(LOCK_FILE, JSON.stringify(stale), { mode: 0o600 });
  const recovered = await acquireLock('poll');
  assert.ok(recovered);
  assert.equal(lockOwner().pid, process.pid);
  assert.notEqual(lockOwner().token, 'old');
  recovered.release();

  fs.writeFileSync(LOCK_FILE, '', { mode: 0o600 });
  const afterUnreadable = await acquireLock('poll');
  assert.ok(afterUnreadable);
  afterUnreadable.release();
});

test('two helpers racing for a stale lock do not both acquire it', async () => {
  const stale = { pid: 999999, token: 'old', command: 'poll', createdAt: '2020-01-01T00:00:00.000Z' };
  fs.writeFileSync(LOCK_FILE, JSON.stringify(stale), { mode: 0o600 });
  fs.writeFileSync(`${LOCK_FILE}.repair`, JSON.stringify(stale), { mode: 0o600 });

  const script = path.join(STATE_DIR, 'orders.js');
  fs.writeFileSync(script, `
    const { acquireLock } = require(process.argv[2]);
    (async () => {
      const lock = await acquireLock('poll');
      if (!lock) { process.stdout.write('busy'); process.exit(0); }
      process.stdout.write('acquired');
      setTimeout(() => { lock.release(); process.exit(0); }, 1200);
    })();
  `);
  const run = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, path.join(ROOT, 'lib', 'lock.js')], {
      cwd: ROOT,
      env: Object.assign({}, process.env, { OMARCHY_ORDERS_DIR: STATE_DIR }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code !== 0) reject(new Error(`helper exited ${code}: ${err}`));
      else resolve(out.trim());
    });
  });

  const results = (await Promise.all([run(), run()])).sort();
  assert.deepEqual(results, ['acquired', 'busy']);
  assert.equal(fs.existsSync(LOCK_FILE), false);
});

test('poll enforces the interval and --force bypasses it when the profile is busy', async () => {
  const state = emptyState(['ozon', 'wildberries', 'avito']);
  state.updatedAt = new Date().toISOString();
  state.providers.ozon = provider(true, false, '', 0);
  writeState(state);

  const lines = await captureLog(() => poll(['ozon'], { intervalMin: 30 }));
  assert.equal(JSON.parse(lines[0]).updatedAt, state.updatedAt);
  assert.equal(fs.existsSync(LOCK_FILE), false);

  const holder = spawn(process.execPath, [
    '-e', 'setTimeout(() => {}, 10000)',
    '--', `--user-data-dir=${PROFILE_DIR}`,
  ], { stdio: 'ignore' });
  try {
    await new Promise((resolve) => setTimeout(resolve, 250));

    const skipped = await captureLog(() => poll(['ozon'], { intervalMin: 30 }));
    assert.equal(JSON.parse(skipped[0]).busy, false);

    const forced = await captureLog(() => poll(['ozon'], { intervalMin: 30, force: true }));
    assert.equal(JSON.parse(forced[0]).busy, true);
    assert.equal(readState().busy, true);
  } finally {
    holder.kill('SIGKILL');
  }
});

test('poll reports busy when a sign-in helper holds the lock', async () => {
  const state = emptyState(['ozon']);
  state.updatedAt = new Date().toISOString();
  writeState(state);

  const loginLock = await acquireLock('login');
  assert.ok(loginLock);
  try {
    const lines = await captureLog(() => poll(['ozon'], { intervalMin: 30, force: true }));
    assert.equal(JSON.parse(lines[0]).busy, true);
    assert.equal(readState().busy, true);
  } finally {
    loginLock.release();
  }
});

test('signal during Chrome startup kills the detached browser process', async () => {
  const readyFile = path.join(STATE_DIR, 'ready.txt');
  const script = path.join(STATE_DIR, 'sigtest.js');
  fs.writeFileSync(script, `
    const fs = require('fs');
    const { spawn } = require('child_process');
    const root = process.argv[2];
    const ready = process.argv[3];
    const browserPath = require.resolve(root + '/lib/browser.js');
    const fake = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
      stdio: 'ignore',
      detached: true
    });
    const mock = {
      launchBrowser: async (headless, onSpawn) => {
        if (onSpawn) onSpawn(fake);
        fs.writeFileSync(ready, String(fake.pid));
        await new Promise(() => {});
      },
      openLoginWindow: async () => ({ ok: false }),
      Cdp: class { static async connect() { throw new Error('unused'); } },
      Browser: class {},
      stopProcess: async () => {},
      profileInUse: () => false,
      sleep: () => Promise.resolve(),
      withPage: async () => {},
    };
    require.cache[browserPath] = {
      id: browserPath,
      filename: browserPath,
      loaded: true,
      exports: mock
    };
    const { poll } = require(root + '/orders.js');
    poll(['ozon'], { force: true, intervalMin: 0 }).catch(() => process.exit(1));
  `);
  const child = spawn(process.execPath, [script, ROOT, readyFile], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { OMARCHY_ORDERS_DIR: STATE_DIR }),
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  let fakePid = null;
  try {
    const deadline = Date.now() + 5000;
    while (!fs.existsSync(readyFile) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(fs.existsSync(readyFile), true, 'helper did not reach launchBrowser');
    fakePid = Number(fs.readFileSync(readyFile, 'utf8'));
    assert.ok(fakePid > 1);

    child.kill('SIGTERM');
    const exit = await new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    assert.equal(exit.code, 143);

    let gone = false;
    for (let i = 0; i < 30; i++) {
      try {
        process.kill(fakePid, 0);
      } catch (_) {
        gone = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(gone, true, 'detached browser process survived SIGTERM');
  } finally {
    if (fakePid) {
      try { process.kill(fakePid, 'SIGKILL'); } catch (_) {}
    }
    try { child.kill('SIGKILL'); } catch (_) {}
  }
});

test('login skips opening Chrome when every selected marketplace is signed in', async () => {
  const state = emptyState(['ozon']);
  state.updatedAt = '2026-12-22T10:00:00.000Z';
  state.providers.ozon = provider(true, false, '', 2);
  writeState(state);

  const lines = await captureLog(() => login(['ozon']));
  assert.deepEqual(JSON.parse(lines[0]), { ok: true, skipped: true, closed: false });
  assert.equal(fs.existsSync(LOCK_FILE), false);
});

test('login reports busy when another helper holds the lock', async () => {
  const state = emptyState(['ozon']);
  state.updatedAt = '2026-12-22T10:00:00.000Z';
  state.providers.ozon = provider(false, false, 'ozon_antibot', 0);
  writeState(state);

  const lock = await acquireLock('poll');
  assert.ok(lock);
  try {
    const lines = await captureLog(() => login(['ozon']));
    assert.deepEqual(JSON.parse(lines[0]), { ok: false, busy: true });
  } finally {
    lock.release();
  }
});
