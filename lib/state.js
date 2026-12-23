'use strict';

const fs = require('fs');
const { STATE_FILE, ensureDirs } = require('./config');
const { LIMITS } = require('./constants');
const { atomicWriteFile } = require('./atomic-file');
const { MARKET_IDS } = require('../markets');

const MAX_ORDERS_PER_MARKET = LIMITS.MAX_ORDERS_PER_MARKET;

function provider(ok, needLogin, error, count, truncated) {
  return {
    ok: Boolean(ok),
    needLogin: Boolean(needLogin),
    error: String(error || '').slice(0, LIMITS.MAX_ERROR_TEXT),
    count: Number.isFinite(count) ? count : 0,
    truncated: Boolean(truncated),
  };
}

// Preserve the last login/truncation flags when a poll fails for one market.
function failedProvider(previousProvider, error, count) {
  return provider(
    false,
    Boolean(previousProvider && previousProvider.needLogin),
    error || 'error',
    count,
    Boolean(previousProvider && previousProvider.truncated),
  );
}

function busyState(state) {
  return Object.assign({}, state, { busy: true });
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
    id: String(order.id || '').slice(0, LIMITS.MAX_ORDER_ID),
    title: String(order.title || '').slice(0, LIMITS.MAX_TITLE),
    status: String(order.status || '').slice(0, LIMITS.MAX_STATUS),
    detail: String(order.detail || '').slice(0, LIMITS.MAX_DETAIL),
    price: String(order.price || '').slice(0, LIMITS.MAX_PRICE),
    url: order.url,
    ready: Boolean(order.ready),
    orderNumber: String(order.orderNumber || '').slice(0, LIMITS.MAX_ORDER_NUMBER),
    deadlineAt: String(order.deadlineAt || '').slice(0, LIMITS.MAX_DEADLINE),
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
  atomicWriteFile(STATE_FILE, JSON.stringify(state, null, 2));
}

module.exports = {
  MAX_ORDERS_PER_MARKET,
  provider,
  failedProvider,
  busyState,
  emptyState,
  cleanOrder,
  capOrders,
  readState,
  writeState,
};
