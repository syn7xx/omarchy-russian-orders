'use strict';

const { asArray, normalizeText, joinDetail } = require('../../lib/text');
const { formatMoney } = require('../../lib/format');
const { parseDeadlineAt } = require('../../lib/deadline');
const {
  MARKET_ID,
  DETAILS_URL,
  ORDERLIST_URL,
  WIDGET_PREFIX,
  TAG_STATUS,
  TAG_PRICE,
  TAG_EXPIRATION,
  DEFAULT_STATUS,
  DEFAULT_TITLE,
  ORDER_LINK_RE,
  POSTING_LINK_RE,
  TERMINAL_STATUS_RE,
  READY_RE,
  TRAILING_ARROW_RE,
} = require('./constants');

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
    return;
  }
  visit(node);
  for (const value of Object.values(node)) walk(value, visit);
}

function atom(value) {
  if (typeof value === 'string') return value.trim() || null;
  if (value && typeof value === 'object') {
    if (typeof value.text === 'string') return value.text.trim() || null;
    if (Array.isArray(value.price)) {
      for (const part of value.price) {
        const text = atom(part);
        if (text) return text;
      }
    }
  }
  return null;
}

function taggedText(node, tag) {
  let found = null;
  walk(node, (candidate) => {
    if (found) return;
    for (const holder of [candidate, candidate.common]) {
      const info = holder && typeof holder === 'object' ? holder.testInfo : null;
      if (!info || info.automatizationId !== tag) continue;
      const text = atom(candidate);
      if (text) {
        found = text;
        return;
      }
    }
  });
  return found;
}

function firstText(node) {
  let found = null;
  walk(node, (candidate) => {
    if (!found && typeof candidate.text === 'string' && candidate.text.trim()) {
      found = candidate.text.trim();
    }
  });
  return found;
}

function findWidget(data, prefix = WIDGET_PREFIX) {
  const states = (data && data.widgetStates) || {};
  const keys = Object.keys(states);
  const exact = keys.filter((key) => key.split('-', 1)[0] === prefix);
  const loose = keys.filter((key) => key.startsWith(prefix));
  const key = exact[0] || loose[0];
  if (!key) return null;
  const raw = states[key];
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function linkIds(row) {
  const orders = new Set();
  const postings = new Set();
  walk(row, (node) => {
    if (typeof node.link !== 'string') return;
    const order = node.link.match(ORDER_LINK_RE);
    const posting = node.link.match(POSTING_LINK_RE);
    if (order) orders.add(order[1]);
    if (posting) postings.add(posting[1]);
  });
  return { orderNumbers: [...orders], postingIds: [...postings] };
}

function priceText(products) {
  const texts = [];
  for (const product of asArray(products)) {
    const text = taggedText(product, TAG_PRICE);
    if (text) texts.push(text);
  }
  if (!texts.length) return '';

  let total = 0;
  let symbol = '';
  for (const text of texts) {
    const normalized = normalizeText(text);
    const match = normalized.match(/(\d[\d\s]*)\s*(.*)$/);
    if (!match) return texts.length === 1 ? texts[0] : '';
    const value = Number(match[1].replace(/\s+/g, ''));
    if (!Number.isFinite(value)) return texts.length === 1 ? texts[0] : '';
    total += value;
    if (!symbol) symbol = (match[2] || '').trim();
  }
  if (!symbol) return texts.length === 1 ? texts[0] : '';
  return formatMoney(total, symbol);
}

function stripTrailingArrow(text) {
  return normalizeText(text).replace(TRAILING_ARROW_RE, '').trim();
}

function productTitle(product) {
  for (const key of ['title', 'name', 'productName']) {
    const value = product && product[key];
    if (!value) continue;
    if (typeof value === 'string') {
      const text = value.trim();
      if (text) return text;
      continue;
    }
    if (typeof value === 'object') {
      if (typeof value.name === 'string' && value.name.trim()) return value.name.trim();
      if (value.name && typeof value.name === 'object') {
        const text = atom(value.name);
        if (text) return text;
      }
      const text = atom(value);
      if (text) return text;
    }
  }

  let found = null;
  walk(product, (node) => {
    if (found) return;
    for (const key of ['name', 'productName', 'title']) {
      const value = node[key];
      if (typeof value === 'string' && value.trim()) {
        found = value.trim();
        return;
      }
      if (value && typeof value === 'object') {
        const text = atom(value);
        if (text) {
          found = text;
          return;
        }
      }
    }
  });
  return found;
}

function parseOzonRow(row, index, now = Date.now()) {
  if (!row || typeof row !== 'object') return null;

  const left = row.leftBlock || {};
  const statusIcon = left.textIcon || {};
  const status = taggedText(statusIcon, TAG_STATUS) || firstText(statusIcon) || '';
  if (TERMINAL_STATUS_RE.test(status)) return null;

  const { orderNumbers, postingIds } = linkIds(row);
  const orderNumber = orderNumbers[0] || '';
  const postingId = postingIds[0] || '';
  const rowKey = orderNumber
    ? (postingIds.length ? `${orderNumber}-${postingIds.join('-')}` : orderNumber)
    : (postingId || String(index));

  const productsBlock = ((row.rightBlock || {}).products || {}).products || [];
  const products = asArray(productsBlock);
  const pickup = atom(left.title) || '';
  const slot = atom(left.subtitle) || '';
  const titles = products.map((product) => productTitle(product)).filter(Boolean);

  let deadline = '';
  for (const product of products) {
    const text = taggedText(product, TAG_EXPIRATION);
    if (text) {
      deadline = stripTrailingArrow(text);
      break;
    }
  }

  let title = '';
  if (titles.length > 1) title = `${titles[0]} +${titles.length - 1}`;
  else if (titles.length === 1) title = titles[0];
  else if (orderNumber) title = `Заказ ${orderNumber}`;
  else if (pickup) title = pickup;
  else title = DEFAULT_TITLE;

  const detailParts = [];
  if (products.length > 1) detailParts.push(`${products.length} шт.`);
  if (pickup && pickup !== title) detailParts.push(pickup);
  if (slot && slot !== pickup && slot !== status) detailParts.push(slot);
  if (deadline && deadline !== status) detailParts.push(deadline);

  const url = orderNumber
    ? `${DETAILS_URL}?orderNumber=${encodeURIComponent(orderNumber)}${postingId ? `&postingId=${encodeURIComponent(postingId)}` : ''}`
    : ORDERLIST_URL;

  return {
    market: MARKET_ID,
    id: `${MARKET_ID}-${rowKey}`,
    title,
    status: status || DEFAULT_STATUS,
    detail: joinDetail(detailParts),
    price: priceText(products),
    url,
    ready: READY_RE.test(status),
    orderNumber,
    deadlineAt: deadline ? parseDeadlineAt(deadline, now) : '',
  };
}

function parseOzonOrders(pageData, now = Date.now()) {
  const state = findWidget(pageData, WIDGET_PREFIX);
  const rows = state && Array.isArray(state.ordersV2) ? state.ordersV2 : [];
  return rows.map((row, index) => parseOzonRow(row, index, now)).filter(Boolean);
}

module.exports = {
  walk,
  findWidget,
  parseOzonOrders,
};
