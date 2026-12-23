'use strict';

const { asArray, normalizeText, joinDetail } = require('../../lib/text');
const { extractPrice, formatMoney } = require('../../lib/format');
const { parseDeadlineAt } = require('../../lib/deadline');
const {
  MARKET_ID,
  ORDER_URL_PREFIX,
  MAX_UNWRAP_DEPTH,
  MAX_STATUS_LENGTH,
  MAX_DETAIL_LENGTH,
  DEFAULT_STATUS,
  ORDER_PREFIX,
  RICH_TEXT_KEYS,
  READY_RE,
  TERMINAL_RE,
  STATUS_RE,
  ORDER_NUMBER_RE,
} = require('./constants');

function richText(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return normalizeText(value);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) {
    const joined = value.map((part) => {
      if (!part || typeof part !== 'object') return richText(part);
      if (part.type && String(part.type).toUpperCase() !== 'TEXT') return '';
      return richText(part.value !== undefined ? part.value : part.text);
    }).join('');
    return normalizeText(joined);
  }
  if (typeof value === 'object') {
    for (const key of RICH_TEXT_KEYS) {
      const text = richText(value[key]);
      if (text) return text;
    }
  }
  return '';
}

function actionOrderId(action) {
  if (!action || typeof action !== 'object') return '';
  const params = action.params && typeof action.params === 'object' ? action.params : {};
  const value = params.orderId ?? params.orderIds?.[0] ?? params.id;
  return value === undefined || value === null ? '' : String(value).trim();
}

function idText(value) {
  return value === undefined || value === null ? '' : String(value).trim();
}

function orderIdOf(order, group, index) {
  const direct = order && (order.id ?? order.orderId);
  if (idText(direct)) return idText(direct);
  const fromOrder = actionOrderId(order && order.onClick);
  if (fromOrder) return fromOrder;
  const fromGroup = actionOrderId(group && group.onClick);
  if (fromGroup) return fromGroup;
  const groupId = group && (group.id ?? group.orderId);
  if (idText(groupId)) return idText(groupId);
  return String(index);
}

function looksLikeStatus(text) {
  return Boolean(text) && STATUS_RE.test(text) && !ORDER_NUMBER_RE.test(text);
}

function pickStatus(order, group) {
  const titles = [richText(order && order.title), richText(group && group.title)].filter(Boolean);
  const titleMatch = titles.find(looksLikeStatus);
  if (titleMatch) return titleMatch;
  const subtitles = [
    richText(order && order.subtitle1),
    richText(order && order.subtitle2),
    richText(group && group.subtitle1),
    richText(group && group.subtitle2),
  ].filter(Boolean);
  const subtitleMatch = subtitles.find((text) => looksLikeStatus(text) && text.length <= MAX_STATUS_LENGTH);
  if (subtitleMatch) return subtitleMatch;
  return titles[0] || titles[1] || DEFAULT_STATUS;
}

function priceText(order, group, itemTexts) {
  const sources = [
    order && order.price,
    group && group.price,
    order && order.subtitle2,
    order && order.subtitle1,
    ...itemTexts,
    group && group.subtitle2,
    group && group.subtitle1,
  ];
  for (const source of sources) {
    if (typeof source === 'number' && Number.isFinite(source)) {
      return formatMoney(source);
    }
    const text = richText(source);
    if (!text) continue;
    const price = extractPrice(text);
    if (price) return price;
  }
  return '';
}

function informerTexts(group, order) {
  const texts = [];
  const informers = [
    ...asArray(group && group.informers),
    ...asArray(order && order.informers),
  ];
  for (const informer of informers) {
    texts.push(richText(informer && informer.title), richText(informer && informer.subtitle));
  }
  return texts;
}

function detailText(order, group, status, title, price) {
  const parts = [];
  const add = (value) => {
    const text = richText(value);
    if (!text) return;
    if (text === status || text === title || text === price) return;
    if (ORDER_NUMBER_RE.test(text)) return;
    if (parts.includes(text)) return;
    parts.push(text);
  };

  add(group && group.subtitle1);
  add(group && group.subtitle2);
  add(order && order.subtitle1);
  add(order && order.subtitle2);
  for (const item of asArray(order && order.items)) {
    add(item && item.subtitle);
  }
  for (const informer of [
    ...asArray(group && group.informers),
    ...asArray(order && order.informers),
  ]) {
    add(informer && informer.title);
    add(informer && informer.subtitle);
  }
  return joinDetail(parts).slice(0, MAX_DETAIL_LENGTH);
}

function parseYandexOrder(order, group, index, now = Date.now()) {
  if (!order || typeof order !== 'object') return null;
  const orderId = orderIdOf(order, group, index);
  if (!orderId) return null;

  const status = pickStatus(order, group);
  const allTexts = [
    richText(group && group.title),
    richText(group && group.subtitle1),
    richText(group && group.subtitle2),
    richText(order.title),
    richText(order.subtitle1),
    richText(order.subtitle2),
    ...informerTexts(group, order),
  ];
  const combined = allTexts.filter(Boolean).join(' ');
  if (TERMINAL_RE.test(status)) return null;

  const items = asArray(order.items);
  const itemTitles = items.map((item) => richText(item && item.title)).filter(Boolean);
  const itemTexts = items.map((item) => richText(item && item.subtitle)).filter(Boolean);
  let title = itemTitles[0] || '';
  if (!title) {
    const orderTitle = richText(order.title);
    if (orderTitle && !looksLikeStatus(orderTitle) && !ORDER_NUMBER_RE.test(orderTitle)) title = orderTitle;
  }
  if (!title) title = `${ORDER_PREFIX} ${orderId}`;
  if (itemTitles.length > 1) title = `${title} +${itemTitles.length - 1}`;

  const price = priceText(order, group, itemTexts);
  const detail = detailText(order, group, status, title, price);
  const ready = READY_RE.test(`${status} ${detail} ${combined}`);
  const deadlineAt = parseDeadlineAt(`${detail} ${combined}`, now);

  return {
    market: MARKET_ID,
    id: `${MARKET_ID}-${orderId}`,
    title,
    status,
    detail,
    price,
    url: `${ORDER_URL_PREFIX}${encodeURIComponent(orderId)}`,
    ready,
    orderNumber: orderId,
    deadlineAt,
  };
}

function unwrapYandexData(payload) {
  let current = payload;
  for (let depth = 0; depth < MAX_UNWRAP_DEPTH; depth++) {
    if (!current || typeof current !== 'object') break;
    if (Array.isArray(current) || Array.isArray(current.ordersGroups)) return current;
    if (current.result && typeof current.result === 'object') {
      current = current.result;
      continue;
    }
    if (current.data && typeof current.data === 'object') {
      current = current.data;
      continue;
    }
    break;
  }
  return current;
}

function parseYandexOrders(payload, now = Date.now()) {
  const data = unwrapYandexData(payload);
  const groups = Array.isArray(data)
    ? data
    : data && Array.isArray(data.ordersGroups) ? data.ordersGroups : [];
  const orders = [];
  for (const group of groups) {
    if (!group || typeof group !== 'object') continue;
    const groupOrders = asArray(group.orders);
    for (let index = 0; index < groupOrders.length; index++) {
      const parsed = parseYandexOrder(groupOrders[index], group, index, now);
      if (parsed) orders.push(parsed);
    }
  }
  return orders;
}

module.exports = {
  unwrapYandexData,
  parseYandexOrders,
};
