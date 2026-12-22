'use strict';

const fs = require('fs');
const { STATE_FILE, ensureDirs } = require('./config');
const { MARKET_IDS } = require('../markets');

const MAX_ORDERS_PER_MARKET = 100;

function provider(ok, needLogin, error, count, truncated) {
  return {
    ok: Boolean(ok),
    needLogin: Boolean(needLogin),
    error: String(error || '').slice(0, 200),
    count: Number.isFinite(count) ? count : 0,
    truncated: Boolean(truncated),
  };
}

function emptyState(markets = MARKET_IDS) {
  const providers = {};
  for (const id of markets) providers[id] = provider(false, false, '', 0);
  return { version: 1, updatedAt: '', busy: false, orders: [], providers };
}

function validOrder(order) {
  return order
    && typeof order === 'object'
    && MARKET_IDS.includes(order.market)
    && typeof order.title === 'string'
    && typeof order.status === 'string';
}

function cleanOrder(order) {
  return {
    market: order.market,
    id: String(order.id || '').slice(0, 120),
    title: String(order.title || '').slice(0, 200),
    status: String(order.status || '').slice(0, 200),
    detail: String(order.detail || '').slice(0, 200),
    price: String(order.price || '').slice(0, 40),
    url: order.url,
    ready: Boolean(order.ready),
    orderNumber: String(order.orderNumber || '').slice(0, 60),
  };
}

// Keep up to MAX_ORDERS_PER_MARKET orders for each marketplace so one site
// cannot crowd another out of the stored state.
function capOrders(orders) {
  if (!Array.isArray(orders)) return [];
  const counts = {};
  const result = [];
  for (const order of orders) {
    const market = order && typeof order === 'object' ? order.market : '';
    counts[market] = (counts[market] || 0) + 1;
    if (counts[market] <= MAX_ORDERS_PER_MARKET) result.push(order);
  }
  return result;
}

function readState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return emptyState();

    const state = emptyState();
    state.version = 1;
    state.updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '';
    state.busy = Boolean(parsed.busy);
    state.orders = Array.isArray(parsed.orders) ? capOrders(parsed.orders.filter(validOrder)) : [];

    if (parsed.providers && typeof parsed.providers === 'object') {
      for (const id of MARKET_IDS) {
        const old = parsed.providers[id];
        if (old && typeof old === 'object') {
          state.providers[id] = provider(old.ok, old.needLogin, old.error, old.count, old.truncated);
        }
      }
    }
    return state;
  } catch (_) {
    return emptyState();
  }
}

function writeState(state) {
  ensureDirs();
  const tmp = `${STATE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, STATE_FILE);
  try { fs.chmodSync(STATE_FILE, 0o600); } catch (_) {}
}

module.exports = {
  MAX_ORDERS_PER_MARKET,
  provider,
  emptyState,
  cleanOrder,
  capOrders,
  readState,
  writeState,
};
