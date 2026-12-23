'use strict';

const { asArray, asObject, joinDetail } = require('../../lib/text');
const { formatUnixDay } = require('../../lib/format');
const {
  MARKET_ID,
  ACTIVE_ORDERS_PAGE,
  READY_RE,
  DEFAULT_PRODUCT_TITLE,
  DEFAULT_STATUS,
  DEFAULT_ORDER_PREFIX,
  ID_PREFIX,
} = require('./constants');

function itemFromRid(rid, order, statusMap, pointMap) {
  const list = statusMap[rid.uid] || [];
  const last = list[list.length - 1] || null;
  const title = [rid.brand, rid.name].filter(Boolean).join(' ').trim() || DEFAULT_PRODUCT_TITLE;
  const pointId = String(rid.dst_office_id != null
    ? rid.dst_office_id
    : (order.dst_office_id != null ? order.dst_office_id : ''));
  const point = pointMap[pointId] || {};
  const status = last ? String(last.status || '').trim() : '';
  return {
    title,
    status,
    place: last ? String(last.place || '').trim() : '',
    address: point.address || order.full_address || '',
    nmId: rid.nm_id || null,
    ready: READY_RE.test(status),
    expiryRaw: Number(rid.expiry_dt) || 0,
    expectedRaw: Number(rid.delivery_time) || 0,
  };
}

function parseWildberriesOrder(order, statusMap, pointMap) {
  if (!order || !order.id) return null;
  const rids = asArray(order.rids);
  const items = rids.map((rid) => itemFromRid(rid, order, statusMap, pointMap));

  const first = items[0] || {
    title: `${DEFAULT_ORDER_PREFIX} ${order.id}`,
    status: '',
    place: '',
    address: '',
    ready: false,
  };
  const anyReady = items.some((item) => item.ready);
  const readyItem = items.find((item) => item.ready && item.status) || items.find((item) => item.ready) || null;
  const statusItem = readyItem || items.find((item) => item.status) || {};
  const status = statusItem.status || DEFAULT_STATUS;
  const place = (readyItem && readyItem.address)
    || (items.find((item) => item.address) || {}).address
    || (items.find((item) => item.place) || {}).place
    || order.full_address
    || '';

  const deadlines = items.filter((item) => item.ready && item.expiryRaw > 0).map((item) => item.expiryRaw);
  const expected = items.filter((item) => !item.ready && item.expectedRaw > 0).map((item) => item.expectedRaw);
  const minDeadline = deadlines.length ? Math.min(...deadlines) : 0;
  const deadline = minDeadline ? formatUnixDay(minDeadline) : '';
  const deadlineDate = minDeadline ? new Date(minDeadline * 1000) : null;
  const deadlineAt = deadlineDate && !Number.isNaN(deadlineDate.getTime())
    ? deadlineDate.toISOString()
    : '';
  const expectedDay = expected.length ? formatUnixDay(Math.min(...expected)) : '';

  const detailParts = [];
  if (items.length > 1) detailParts.push(`${items.length} шт.`);
  if (place) detailParts.push(place);
  if (anyReady && deadline) detailParts.push(`до ${deadline}`);
  else if (!anyReady && expectedDay) detailParts.push(`ожидается ${expectedDay}`);

  return {
    market: MARKET_ID,
    id: `${ID_PREFIX}-${order.id}`,
    title: items.length > 1 ? `${first.title} +${items.length - 1}` : first.title,
    status,
    detail: joinDetail(detailParts),
    url: ACTIVE_ORDERS_PAGE,
    ready: anyReady,
    orderNumber: String(order.id),
    deadlineAt,
  };
}

function parseWildberriesOrders(rawOrders, statuses, points) {
  const statusMap = asObject(statuses);
  const pointMap = asObject(points);
  return asArray(rawOrders)
    .map((order) => parseWildberriesOrder(order, statusMap, pointMap))
    .filter(Boolean);
}

module.exports = { parseWildberriesOrders };
