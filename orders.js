#!/usr/bin/env node
'use strict';

// Ozon, Wildberries, Avito and Yandex Market order tracker. Each marketplace lives in
// markets/<id>.js; this file handles the CLI, polling lifecycle and state updates.

const { MARKETS, MARKET_IDS, MARKET_BY_ID, normalizeMarkets, marketsFromArgs } = require('./markets');
const { log } = require('./lib/config');
const { CLI } = require('./lib/constants');
const { launchBrowser, openLoginWindow, Cdp, Browser, stopProcess, profileInUse } = require('./lib/browser');
const { failedProvider, busyState, emptyState, capOrders, readState, writeState } = require('./lib/state');
const { pollMarket } = require('./lib/poller');
const { pollDue } = require('./lib/schedule');
const { acquireLock, lockOwner } = require('./lib/lock');
const { notifyChanges } = require('./lib/notify');
const { once, installSignalHandlers, SIGNAL_EXIT_CODE } = require('./lib/lifecycle');

const INTERVAL_PREFIX = `${CLI.INTERVAL}=`;
const USAGE = `Usage: node orders.js poll|login|state [--markets ${MARKET_IDS.join(',')}] [--interval N] [--force]`;

function parsePollOptions(args) {
  let force = false;
  let intervalMin = 0;
  for (let i = 0; i < args.length; i++) {
    const arg = String(args[i] || '');
    if (arg === CLI.FORCE) {
      force = true;
    } else if (arg === CLI.INTERVAL) {
      const next = args[i + 1];
      if (next !== undefined && !String(next).startsWith('--')) {
        const value = Number(next);
        if (Number.isFinite(value) && value > 0) intervalMin = value;
        i++;
      }
    } else if (arg.startsWith(INTERVAL_PREFIX)) {
      const value = Number(arg.slice(INTERVAL_PREFIX.length));
      if (Number.isFinite(value) && value > 0) intervalMin = value;
    }
  }
  return { force, intervalMin };
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && error.code === 'EPERM');
  }
}

function reportBusy(previous, owner) {
  // A second monitor's poll while another poll is already running keeps the
  // current state quietly. An open sign-in window is visible busy state.
  if (!owner || !isAlive(owner.pid) || owner.command === 'poll') {
    console.log(JSON.stringify(previous));
    return;
  }
  const busy = busyState(previous);
  writeState(busy);
  console.log(JSON.stringify(busy));
}

async function poll(selectedMarkets, options = {}) {
  const enabled = normalizeMarkets(selectedMarkets);
  const lock = await acquireLock('poll');
  if (!lock) {
    reportBusy(readState(), lockOwner());
    return;
  }
  const releaseLock = once(() => lock.release());

  let handle = null;
  let cdp = null;
  const killChrome = () => {
    if (!handle || !handle.proc) return;
    try {
      process.kill(-handle.proc.pid, 'SIGKILL');
    } catch (_) {
      try { handle.proc.kill('SIGKILL'); } catch (_) {}
    }
  };
  const onSignal = () => {
    killChrome();
    releaseLock();
    process.exit(SIGNAL_EXIT_CODE);
  };
  const removeSignalHandlers = installSignalHandlers(onSignal);

  try {
    const previous = readState();
    if (!options.force && !pollDue(previous, options.intervalMin)) {
      console.log(JSON.stringify(previous));
      return;
    }
    if (profileInUse()) {
      const busy = busyState(previous);
      writeState(busy);
      console.log(JSON.stringify(busy));
      return;
    }

    const state = emptyState(enabled);
    try {
      handle = await launchBrowser(true, (proc) => { handle = { proc }; });
      cdp = await Cdp.connect(handle.port);
      const browser = new Browser(cdp);
      for (const id of enabled) {
        await pollMarket(browser, state, previous, MARKET_BY_ID[id]);
      }
    } catch (error) {
      // The browser itself failed to start: keep the last known orders for enabled markets.
      const message = (error && error.message) || 'error';
      log(`browser failed: ${message}`);
      state.orders = previous.orders.filter((order) => enabled.includes(order.market));
      state.providers = {};
      for (const id of enabled) {
        const old = previous.providers && previous.providers[id];
        state.providers[id] = failedProvider(
          old,
          message,
          state.orders.filter((order) => order.market === id).length,
        );
      }
    } finally {
      if (cdp) cdp.close();
      if (handle) await stopProcess(handle.proc);
    }

    state.orders = capOrders(state.orders);
    state.updatedAt = new Date().toISOString();
    writeState(state);
    console.log(JSON.stringify(state));
    notifyChanges(previous, state, enabled);
  } finally {
    releaseLock();
    removeSignalHandlers();
  }
}

function loginTargets(selectedMarkets, state) {
  const enabled = normalizeMarkets(selectedMarkets);
  const providers = state && state.providers && typeof state.providers === 'object' ? state.providers : {};
  return enabled.filter((id) => {
    const providerState = providers[id];
    return !(providerState && providerState.ok && !providerState.needLogin);
  });
}

async function login(selectedMarkets) {
  const targets = loginTargets(selectedMarkets, readState());
  if (!targets.length) {
    console.log(JSON.stringify({ ok: true, skipped: true, closed: false }));
    return;
  }
  const lock = await acquireLock('login');
  if (!lock) {
    console.log(JSON.stringify({ ok: false, busy: true }));
    return;
  }
  const releaseLock = once(() => lock.release());
  // A visible sign-in window is left open if the helper is stopped; only the
  // lock is released so a later poll does not see a stale helper lock.
  const onSignal = () => {
    releaseLock();
    process.exit(SIGNAL_EXIT_CODE);
  };
  const removeSignalHandlers = installSignalHandlers(onSignal);

  try {
    const pages = targets.map((id) => MARKET_BY_ID[id].loginUrl);
    const result = await openLoginWindow(pages);
    if (result.busy) {
      console.log(JSON.stringify({ ok: false, busy: true }));
      return;
    }
    if (!result.ok) {
      console.log(JSON.stringify({ ok: false, closed: false, error: result.error || 'chrome_error' }));
      return;
    }
    console.log(JSON.stringify({ ok: true, closed: true, markets: targets }));
  } finally {
    releaseLock();
    removeSignalHandlers();
  }
}

function printState() {
  console.log(JSON.stringify(readState()));
}

async function main() {
  const command = process.argv[2] || 'state';
  const args = process.argv.slice(3);
  const markets = marketsFromArgs(args);
  if (command === 'poll') await poll(markets, parsePollOptions(args));
  else if (command === 'login') await login(markets);
  else if (command === 'state') printState();
  else {
    console.error(USAGE);
    process.exitCode = 2;
  }
}

if (require.main === module) {
  main().catch((error) => {
    log(`fatal: ${error && error.stack ? error.stack : error}`);
    console.error(String(error && error.message ? error.message : error));
    process.exitCode = 1;
  });
}

module.exports = { poll, login, loginTargets, parsePollOptions };
