'use strict';

const { asArray, joinDetail } = require('../../lib/text');
const { formatDayMonth, formatRubles } = require('../../lib/format');
const { parseDeadlineAt } = require('../../lib/deadline');
const {
  MARKET_ID,
  SITE,
  READY_VALUES,
  READY_RE,
  TERMINAL_VALUES,
  TERMINAL_LABELS,
  ABSOLUTE_URL_RE,
  DATE_ONLY_RE,
  ISO_DATE_RE,
  NUMERIC_TIMESTAMP_RE,
  BEFORE_PREFIX_RE,
  DEFAULT_STATUS,
  DEFAULT_ORDER_PREFIX,
  ID_PREFIX,
  TEXT_VALUE_KEYS,
  COST_KEYS,
  ADDRESS_PATHS,
  DEADLINE_PATHS,
} = require('./constants');

function textValue(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (!value || typeof value !== 'object') return '';
  for (const key of TEXT_VALUE_KEYS) {
    const text = textValue(value[key]);
    if (text) return text;
  }
  return '';
}

function pathValue(source, path) {
  let current = source;
  for (const key of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = current[key];
  }
  return current;
}

function firstPath(source, paths) {
  for (const path of paths) {
    const value = pathValue(source, path);
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function formatDeadline(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return '';
    const date = formatDayMonth(value < 1e12 ? value * 1000 : value);
    return date ? `до ${date}` : '';
  }
  const text = textValue(value);
  if (!text) return '';
  if (NUMERIC_TIMESTAMP_RE.test(text)) {
    const time = Number(text);
    const date = formatDayMonth(text.length > 10 ? time : time * 1000);
    return date ? `до ${date}` : '';
  }
  // Date-only values are calendar dates, not instants: parse the components
  // directly so negative UTC offsets do not shift them to the previous day.
  const dateOnly = text.match(DATE_ONLY_RE);
  if (dateOnly) return `до ${dateOnly[3]}.${dateOnly[2]}`;
  if (ISO_DATE_RE.test(text)) {
    const date = formatDayMonth(text);
    if (date) return `до ${date}`;
  }
  if (text.length > 40) return '';
  return BEFORE_PREFIX_RE.test(text) ? text : `до ${text}`;
}

function firstDefined(source, keys) {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

function rawPrice(order) {
  let source = order.price;
  if (order.cost !== undefined) {
    if (order.cost && typeof order.cost === 'object') {
      source = firstDefined(order.cost, COST_KEYS) ?? source;
    } else {
      source = order.cost;
    }
  }
  if (source === undefined || source === null) source = order.total;
  return source;
}

function formatPrice(order) {
  const source = rawPrice(order);
  if (source === undefined || source === null) return '';
  if (typeof source === 'number') return formatRubles(source);
  const text = textValue(source);
  return text ? formatRubles(text) : '';
}

function parseAvitoOrder(order, now = Date.now()) {
  if (!order || typeof order !== 'object') return null;
  const orderId = String(order.orderId ?? order.id ?? order.number ?? '').trim();
  if (!orderId) return null;

  const statusInfo = order.status;
  const statusValue = statusInfo && typeof statusInfo === 'object'
    ? String(statusInfo.value || '')
    : '';
  const status = textValue(statusInfo) || statusValue || DEFAULT_STATUS;
  if (TERMINAL_VALUES.test(statusValue) || TERMINAL_LABELS.test(status)) return null;

  const images = asArray(order.imgSet);
  const items = asArray(order.items);
  let title = textValue(order.title)
    || textValue(order.name)
    || textValue(images[0])
    || textValue(items[0]);
  const count = Number(order.totalItemsCount ?? order.itemsCount ?? items.length) || 0;
  if (!title) title = `${DEFAULT_ORDER_PREFIX} ${orderId}`;
  else if (count > 1) title = `${title} +${count - 1}`;

  const provider = textValue(order.provider);
  const tracking = order.provider && typeof order.provider === 'object'
    ? textValue(order.provider.trackingNumber)
    : '';
  const address = textValue(firstPath(order, ADDRESS_PATHS));
  const rawDeadline = firstPath(order, DEADLINE_PATHS);
  const deadline = formatDeadline(rawDeadline);
  const deadlineAt = parseDeadlineAt(rawDeadline, now);

  const detail = [];
  if (count > 1) detail.push(`${count} шт.`);
  if (address && address !== status) detail.push(address);
  if (provider && provider !== address && provider !== status) detail.push(provider);
  else if (tracking && !address && tracking !== status) detail.push(`№ ${tracking}`);
  if (deadline && deadline !== status) detail.push(deadline);

  const ready = READY_VALUES.has(statusValue.toLowerCase()) || READY_RE.test(status);
  const rawUrl = typeof order.url === 'string' ? order.url.trim() : '';
  const url = rawUrl.startsWith('/')
    ? `${SITE}${rawUrl}`
    : ABSOLUTE_URL_RE.test(rawUrl)
      ? rawUrl
      : `${SITE}/orders/${encodeURIComponent(orderId)}`;

  return {
    market: MARKET_ID,
    id: `${ID_PREFIX}-${orderId}`,
    title,
    status,
    detail: joinDetail(detail),
    price: formatPrice(order),
    url,
    ready,
    orderNumber: orderId,
    deadlineAt,
  };
}

function parseAvitoOrders(payload, now = Date.now()) {
  const list = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.orders) ? payload.orders : [];
  return list.map((order) => parseAvitoOrder(order, now)).filter(Boolean);
}

module.exports = { parseAvitoOrders };
