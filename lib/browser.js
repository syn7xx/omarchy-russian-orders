'use strict';

const fs = require('fs');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const { PROFILE_DIR, ensureDirs, log } = require('./config');
const { TIMEOUTS } = require('./constants');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CHROME_CANDIDATES = [
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];
const CHROME_BINARY = 'google-chrome-stable';
const CHROME_NOT_FOUND = 'Chrome not found';
const CHROME_VERSION_RE = /(\d+\.\d+\.\d+\.\d+)/;
const DEFAULT_CHROME_VERSION = '140.0.0.0';
const CHROME_BASE_ARGS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-blink-features=AutomationControlled',
  '--lang=ru-RU',
  '--window-size=1366,900',
  '--password-store=basic',
];
const CHROME_HEADLESS_ARGS = [
  '--disable-dev-shm-usage',
  '--headless=new',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--hide-scrollbars',
];
const PROFILE_LOCK_FILES = ['SingletonLock', 'SingletonCookie', 'SingletonSocket'];
const ORPHAN_CLEANUP_ATTEMPTS = 20;
const STOP_GRACE_ATTEMPTS = 30;
const STOP_KILL_ATTEMPTS = 10;
const DEFAULT_PAGE_OPEN_TIMEOUT_MS = TIMEOUTS.PAGE_OPEN_MS;
const DEFAULT_EVALUATE_TIMEOUT_MS = TIMEOUTS.EVALUATE_MS;
const DEVTOOLS_POLL_MS = TIMEOUTS.DEVTOOLS_POLL_MS;
const STOP_POLL_MS = TIMEOUTS.STOP_POLL_MS;
const WAIT_POLL_MS = TIMEOUTS.WAIT_POLL_MS;

function isExited(proc) {
  return !proc || proc.pid === undefined || proc.exitCode !== null || proc.signalCode !== null;
}

function exitReason(proc) {
  if (!proc) return 'unknown';
  if (proc.signalCode) return `signal_${proc.signalCode}`;
  return `exit_${proc.exitCode}`;
}

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const which = spawnSync('which', [CHROME_BINARY], { encoding: 'utf8' });
    const found = (which.stdout || '').trim();
    if (found) return found;
  } catch (_) {}
  throw new Error(CHROME_NOT_FOUND);
}

function chromeUserAgent(chromePath) {
  let version = '';
  try {
    const out = spawnSync(chromePath, ['--version'], {
      encoding: 'utf8',
      timeout: TIMEOUTS.CHROME_VERSION_MS,
    }).stdout || '';
    const match = out.match(CHROME_VERSION_RE);
    if (match) version = match[1];
  } catch (_) {}
  // Last-resort version only when the installed Chrome refuses --version;
  // normally this is the exact version of the local browser.
  if (!version) version = DEFAULT_CHROME_VERSION;
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`;
}

// Chrome rewrites /proc/<pid>/cmdline into one space-separated string, so
// matching individual arguments is unreliable.
function procCommand(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' ');
  } catch (_) {
    return '';
  }
}

function procStat(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const end = stat.lastIndexOf(')');
    if (end === -1) return null;
    const fields = stat.slice(end + 2).trim().split(/\s+/);
    return {
      state: fields[0],
      ppid: Number(fields[1]),
      pgid: Number(fields[2]),
      sid: Number(fields[3]),
    };
  } catch (_) {
    return null;
  }
}

function isOrdersHelper(pid, command) {
  const text = procCommand(pid);
  if (!text) return false;
  const match = text.match(/(?:^|\s)(?:\S*\/)?orders\.js(?:\s+(\S+))?/);
  if (!match) return false;
  return !command || match[1] === command;
}

function listProfileProcesses() {
  const result = [];
  const marker = `--user-data-dir=${PROFILE_DIR}`;
  let entries = [];
  try {
    entries = fs.readdirSync('/proc');
  } catch (_) {
    return result;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (pid === process.pid) continue;
    const text = procCommand(pid);
    if (!text.includes(marker)) continue;
    const stat = procStat(pid);
    if (!stat) continue;
    result.push({
      pid,
      ppid: stat.ppid,
      pgid: stat.pgid,
      sid: stat.sid,
      isChild: /(?:^|\s)--type=/.test(text),
      headless: /(?:^|\s)--headless(?:=new)?(?:\s|$)/.test(text),
    });
  }
  return result;
}

function profileMainProcesses() {
  return listProfileProcesses().filter((proc) => !proc.isChild);
}

// Clean up headless Chrome left behind when a helper was killed mid-poll, for
// example by a shell reload. Visible login windows are left alone.
async function killOrphanHeadless() {
  const targets = profileMainProcesses().filter((proc) => proc.headless && !isOrdersHelper(proc.ppid, 'poll'));
  if (!targets.length) return 0;

  for (const proc of targets) {
    try {
      if (proc.pgid > 1 && proc.pgid === proc.pid) process.kill(-proc.pgid, 'SIGKILL');
      else process.kill(proc.pid, 'SIGKILL');
    } catch (_) {}
  }

  const pids = new Set(targets.map((proc) => proc.pid));
  for (let i = 0; i < ORPHAN_CLEANUP_ATTEMPTS; i++) {
    await sleep(TIMEOUTS.ORPHAN_POLL_MS);
    if (!profileMainProcesses().some((proc) => pids.has(proc.pid))) break;
  }
  for (const proc of profileMainProcesses()) {
    if (!pids.has(proc.pid)) continue;
    try { process.kill(proc.pid, 'SIGKILL'); } catch (_) {}
  }
  return targets.length;
}

function profileInUse() {
  return profileMainProcesses().some((proc) => !proc.headless || isOrdersHelper(proc.ppid, 'poll'));
}

async function cleanStaleLocks() {
  const killed = await killOrphanHeadless();
  if (killed) log(`cleaned ${killed} orphan headless Chrome process(es)`);
  if (profileInUse()) return false;

  for (const name of PROFILE_LOCK_FILES) {
    const lock = `${PROFILE_DIR}/${name}`;
    try {
      if (fs.existsSync(lock) || fs.lstatSync(lock).isSymbolicLink()) fs.unlinkSync(lock);
    } catch (_) {}
  }
  return true;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function chromeBaseArgs() {
  return [`--user-data-dir=${PROFILE_DIR}`, ...CHROME_BASE_ARGS];
}

function chromeArgs(port, headless) {
  const args = [`--remote-debugging-port=${port}`, ...chromeBaseArgs()];
  if (headless) {
    args.push(...CHROME_HEADLESS_ARGS);
    try {
      args.push(`--user-agent=${chromeUserAgent(findChrome())}`);
    } catch (_) {}
  }
  args.push('about:blank');
  return args;
}

async function launchBrowser(headless, onSpawn) {
  ensureDirs();
  if (!(await cleanStaleLocks())) throw new Error('profile_busy');

  const port = await freePort();
  // detached makes Chrome a process-group leader so a signal can stop the
  // whole browser tree (renderer/GPU children) with kill(-pid, ...).
  const proc = spawn(findChrome(), chromeArgs(port, headless), { stdio: 'ignore', detached: true });
  let spawnError = null;
  proc.on('error', (error) => { spawnError = error; });
  try {
    // Let the caller register the child before we wait for DevTools, so a
    // signal during startup can still kill it.
    if (typeof onSpawn === 'function') onSpawn(proc);
    await waitForDevtools(port, proc, TIMEOUTS.DEVTOOLS_MS, () => spawnError);
  } catch (error) {
    await stopProcess(proc);
    throw error;
  }
  return { proc, port };
}

async function openLoginWindow(urls) {
  ensureDirs();
  if (!(await cleanStaleLocks())) return { ok: false, busy: true };

  let proc;
  try {
    proc = spawn(findChrome(), [...chromeBaseArgs(), '--new-window', ...urls], { stdio: 'ignore' });
  } catch (error) {
    log(`login spawn failed: ${error.message}`);
    if (error && error.message === CHROME_NOT_FOUND) return { ok: false, error: CHROME_NOT_FOUND };
    return { ok: false, error: `chrome_spawn_${(error && error.code) || 'error'}` };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    proc.once('error', (error) => {
      log(`login spawn failed: ${error.message}`);
      finish({ ok: false, error: `chrome_spawn_${error.code || 'error'}` });
    });
    proc.once('exit', (code, signal) => {
      if (code === 0) {
        finish({ ok: true, closed: true });
        return;
      }
      const reason = signal ? `chrome_signal_${signal}` : `chrome_exited_${code}`;
      log(`login window failed: ${reason}`);
      finish({ ok: false, closed: false, error: reason });
    });
  });
}

async function waitForDevtools(port, proc, timeoutMs, spawnError) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const error = spawnError ? spawnError() : null;
    if (error) throw new Error(`chrome_spawn_${error.code || 'error'}`);
    if (isExited(proc)) throw new Error(`chrome_${exitReason(proc)}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
        signal: AbortSignal.timeout(TIMEOUTS.DEVTOOLS_PROBE_MS),
      });
      if (response.ok) return;
    } catch (_) {}
    await sleep(DEVTOOLS_POLL_MS);
  }
  throw new Error('chrome_devtools_timeout');
}

async function stopProcess(proc) {
  if (isExited(proc)) return;
  const pid = proc.pid;
  const signalGroup = (signal) => {
    let signalled = false;
    if (pid !== undefined) {
      try {
        process.kill(-pid, signal);
        signalled = true;
      } catch (_) {}
    }
    if (!signalled) {
      try { proc.kill(signal); } catch (_) {}
    }
  };
  const groupAlive = () => {
    if (pid === undefined) return false;
    try {
      process.kill(-pid, 0);
      return true;
    } catch (_) {
      return false;
    }
  };

  signalGroup('SIGTERM');
  for (let i = 0; i < STOP_GRACE_ATTEMPTS && (!isExited(proc) || groupAlive()); i++) await sleep(STOP_POLL_MS);

  // Child processes can keep the profile open even after the main process
  // exits, so escalate both to the process group and to the main process.
  if (!isExited(proc) || groupAlive()) {
    signalGroup('SIGKILL');
    for (let i = 0; i < STOP_KILL_ATTEMPTS && (!isExited(proc) || groupAlive()); i++) await sleep(STOP_POLL_MS);
  }
}

// Minimal Chrome DevTools Protocol client on top of Node's built-in WebSocket.
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.closed = false;
    ws.addEventListener('message', (event) => this.onMessage(String(event.data)));
    ws.addEventListener('close', () => this.onClose());
  }

  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set());
    this.handlers.get(method).add(handler);
    return () => this.handlers.get(method)?.delete(handler);
  }

  static async connect(port, timeoutMs = TIMEOUTS.CDP_CONNECT_MS) {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`cdp_http_${response.status}`);
    const { webSocketDebuggerUrl } = await response.json();
    const ws = new WebSocket(webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cdp_connect_timeout')), timeoutMs);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('cdp_connect_failed')); }, { once: true });
    });
    return new Cdp(ws);
  }

  send(method, params = {}, sessionId, timeoutMs = DEFAULT_EVALUATE_TIMEOUT_MS) {
    if (this.closed) return Promise.reject(new Error('cdp_closed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`cdp_timeout_${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      let payload;
      try {
        const message = { id, method, params };
        if (sessionId) message.sessionId = sessionId;
        payload = JSON.stringify(message);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(`cdp_send_${error.message || 'failed'}`));
        return;
      }
      try {
        this.ws.send(payload);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(`cdp_send_${error.message || 'failed'}`));
      }
    });
  }

  onMessage(raw) {
    let message;
    try { message = JSON.parse(raw); } catch (_) { return; }
    if (message.id === undefined) {
      if (message.method && this.handlers.has(message.method)) {
        for (const handler of this.handlers.get(message.method)) {
          try { handler(message.params || {}, message.sessionId); } catch (_) {}
        }
      }
      return;
    }
    const entry = this.pending.get(message.id);
    if (!entry) return;
    this.pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error) entry.reject(new Error(`cdp_${message.error.message || 'error'}`));
    else entry.resolve(message.result);
  }

  onClose() {
    this.closed = true;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('cdp_closed'));
    }
    this.pending.clear();
  }

  close() {
    try { this.ws.close(); } catch (_) {}
  }
}

class Browser {
  constructor(cdp) {
    this.cdp = cdp;
    this.sessions = new Map();
  }

  async attach(page) {
    let sessionId = this.sessions.get(page.targetId);
    if (!sessionId) {
      const result = await this.cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
      sessionId = result.sessionId;
      this.sessions.set(page.targetId, sessionId);
      await this.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId).catch(() => {});
    }
    return sessionId;
  }

  async openPage(url, timeoutMs = DEFAULT_PAGE_OPEN_TIMEOUT_MS) {
    const { targetId } = await this.cdp.send('Target.createTarget', { url });
    const page = { targetId, url };
    await this.waitFor(page, () => location.href !== 'about:blank' && document.readyState !== 'loading', timeoutMs).catch(() => {});
    return page;
  }

  async closePage(page) {
    this.sessions.delete(page.targetId);
    await this.cdp.send('Target.closeTarget', { targetId: page.targetId }).catch(() => {});
  }

  async send(page, method, params = {}, timeoutMs) {
    const sessionId = await this.attach(page);
    return this.cdp.send(method, params, sessionId, timeoutMs);
  }

  async evaluateWithTimeout(page, fn, args, timeoutMs = DEFAULT_EVALUATE_TIMEOUT_MS) {
    const expression = `(${fn})(${args.map((arg) => JSON.stringify(arg)).join(', ')})`;
    const { result, exceptionDetails } = await this.send(page, 'Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    }, timeoutMs);
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description?.split('\n')[0] || exceptionDetails.text || 'evaluate_failed');
    }
    return result.value;
  }

  async evaluate(page, fn, ...args) {
    return this.evaluateWithTimeout(page, fn, args);
  }

  async waitFor(page, predicate, timeoutMs, ...args) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const ok = await this.evaluate(page, predicate, ...args).catch(() => false);
      if (ok) return true;
      await sleep(WAIT_POLL_MS);
    }
    return false;
  }
}

async function withPage(browser, url, timeoutMs, prepare, read) {
  const page = await browser.openPage(url, timeoutMs);
  try {
    await prepare(page);
    return await read(page);
  } finally {
    await browser.closePage(page);
  }
}

module.exports = {
  sleep,
  withPage,
  launchBrowser,
  openLoginWindow,
  stopProcess,
  profileInUse,
  cleanStaleLocks,
  Cdp,
  Browser,
};
