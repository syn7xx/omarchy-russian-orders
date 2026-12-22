'use strict';

const { sleep, withPage } = require('../lib/browser');

const SITE = 'https://www.wildberries.ru';
const PURCHASES_URL = 'https://www.wildberries.ru/lk/mypurchases';
const ACTIVE_ORDERS_PAGE = 'https://www.wildberries.ru/lk/myorders/active';
const ORDERS_API = 'https://wbxoofex.wildberries.ru/api/v2/orders?limit=100&exclude_delivery_types=777%2C778&exclude_b2b=true&offset=0';
const STATUSES_API = 'https://wbx-status-tracker.wildberries.ru/api/v5/statuses';
const READY_RE = /приходите за товаром|готов к получению|можно забрать|ожидает в пункте|прибыл в пункт|готов к выдаче/i;

function formatDay(unixSeconds) {
  const value = Number(unixSeconds);
  if (!Number.isFinite(value) || value <= 0) return '';
  const date = new Date(value * 1000);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function parseWildberriesOrders(rawOrders, statuses, points) {
  const statusMap = statuses && typeof statuses === 'object' ? statuses : {};
  const pointMap = points && typeof points === 'object' ? points : {};
  const orders = [];

  for (const order of Array.isArray(rawOrders) ? rawOrders : []) {
    if (!order || !order.id) continue;
    const rids = Array.isArray(order.rids) ? order.rids : [];
    const items = rids.map((rid) => {
      const list = statusMap[rid.uid] || [];
      const last = list[list.length - 1] || null;
      const title = [rid.brand, rid.name].filter(Boolean).join(' ').trim() || 'Товар';
      const pointId = String(rid.dst_office_id != null ? rid.dst_office_id : (order.dst_office_id != null ? order.dst_office_id : ''));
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
    });

    const first = items[0] || { title: `Заказ ${order.id}`, status: '', place: '', address: '', ready: false };
    const anyReady = items.some((item) => item.ready);
    const readyItem = items.find((item) => item.ready && item.status) || items.find((item) => item.ready) || null;
    const statusItem = readyItem || items.find((item) => item.status) || {};
    const status = statusItem.status || 'Активный заказ';
    const place = (readyItem && readyItem.address)
      || (items.find((item) => item.address) || {}).address
      || (items.find((item) => item.place) || {}).place
      || order.full_address
      || '';

    const deadlines = items.filter((item) => item.ready && item.expiryRaw > 0).map((item) => item.expiryRaw);
    const expected = items.filter((item) => !item.ready && item.expectedRaw > 0).map((item) => item.expectedRaw);
    const deadline = deadlines.length ? formatDay(Math.min(...deadlines)) : '';
    const expectedDay = expected.length ? formatDay(Math.min(...expected)) : '';

    const detailParts = [];
    if (items.length > 1) detailParts.push(`${items.length} шт.`);
    if (place) detailParts.push(place);
    if (anyReady && deadline) detailParts.push(`до ${deadline}`);
    else if (!anyReady && expectedDay) detailParts.push(`ожидается ${expectedDay}`);

    orders.push({
      market: 'wildberries',
      id: `wb-${order.id}`,
      title: items.length > 1 ? `${first.title} +${items.length - 1}` : first.title,
      status,
      detail: detailParts.join(' · '),
      url: ACTIVE_ORDERS_PAGE,
      ready: anyReady,
      orderNumber: String(order.id),
    });
  }
  return orders;
}

async function passAntibot(browser) {
  let tab = null;
  try {
    tab = await browser.openPage(`${SITE}/`, 30000);
    await browser.waitFor(
      tab,
      () => performance.getEntriesByType('resource').some((entry) => /__wbaas\/challenges\/antibot\/api\/v1\/create-token/.test(entry.name)),
      10000,
    ).catch(() => {});
    await sleep(1500);
  } catch (_) {
  } finally {
    if (tab) await browser.closePage(tab);
  }
}

async function fetchWildberries(browser, page) {
  // Runs inside the wildberries.ru page and uses its cookies, deviceid and token.
  const read = () => browser.evaluate(page, async (ordersUrl, statusesApi) => {
    let token = null;
    try {
      const raw = JSON.parse(localStorage.getItem('wbx__tokenData') || '{}');
      token = raw.token || null;
    } catch (_) {}
    if (!token) return { status: 401, needLogin: true };

    const isSameOrigin = (url) => url.startsWith('/') || url.startsWith('https://www.wildberries.ru/');
    const headersFor = (url, extra) => {
      const headers = { Accept: 'application/json' };
      const sid = localStorage.getItem('wbx__sessionID') || '';
      if (sid && isSameOrigin(url)) {
        headers.deviceid = sid;
        headers['x-requested-with'] = 'XMLHttpRequest';
      }
      if (extra) Object.assign(headers, extra);
      headers.Authorization = `Bearer ${token}`;
      return headers;
    };
    const fromNano = (ns) => {
      if (!ns) return null;
      const ms = Number(String(ns).slice(0, 13));
      if (!Number.isFinite(ms) || ms <= 0) return null;
      const date = new Date(ms);
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    };

    try {
      const response = await fetch(ordersUrl, {
        headers: headersFor(ordersUrl),
        credentials: 'include',
        signal: AbortSignal.timeout(25000),
      });
      const text = await response.text();
      if (response.status !== 200) return { status: response.status, text: text.slice(0, 200) };

      let data;
      try {
        data = JSON.parse(text);
      } catch (_) {
        return { status: 502, text: text.slice(0, 200) };
      }
      const orders = Array.isArray(data.data) ? data.data : [];

      const points = {};
      try {
        const key = Object.keys(localStorage).find((name) => name.startsWith('wb_delivery-points'));
        if (key) {
          const stored = JSON.parse(localStorage.getItem(key) || '{}');
          const list = [...(stored.self || []), ...(stored.courier || [])];
          for (const point of list) {
            if (!point || point.is_deleted || point.id == null) continue;
            points[String(point.id)] = {
              address: point.address || '',
              workTime: point.workTime || '',
              type: point.pointTypeName || point.deliveryType || '',
            };
          }
        }
      } catch (_) {}

      const uids = [];
      for (const order of orders) {
        for (const rid of order.rids || []) {
          if (rid && rid.uid && !uids.includes(rid.uid)) uids.push(rid.uid);
        }
      }

      const statuses = {};
      if (uids.length) {
        let shard = '';
        try {
          const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
          const payload = JSON.parse(atob(b64 + '='.repeat((4 - b64.length % 4) % 4)));
          shard = encodeURIComponent(payload.shard_key || '');
        } catch (_) {}

        const statusUrl = `${statusesApi}?shard=${shard}&lang=ru`;
        let trackerRes;
        try {
          trackerRes = await fetch(statusUrl, {
            method: 'POST',
            headers: headersFor(statusUrl, { 'Content-Type': 'application/json' }),
            credentials: 'include',
            body: JSON.stringify({ ids: uids }),
            signal: AbortSignal.timeout(25000),
          });
        } catch (_) {
          return { status: 590, text: 'statuses_unreachable' };
        }
        if (!trackerRes.ok) return { status: 590, text: `statuses_http_${trackerRes.status}` };
        let lists;
        try {
          lists = await trackerRes.json();
        } catch (_) {
          return { status: 590, text: 'statuses_invalid_json' };
        }
        for (const list of Array.isArray(lists) ? lists : []) {
          for (const entry of list || []) {
            if (!entry || !entry.rid) continue;
            (statuses[entry.rid] = statuses[entry.rid] || []).push({
              date: fromNano(entry.date),
              status: String(entry.status_name || '').trim(),
              place: String(entry.place_name || '').trim(),
              final: Boolean(entry.is_final),
            });
          }
        }
        for (const key of Object.keys(statuses)) {
          statuses[key].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        }
      }

      return { status: 200, orders, statuses, points };
    } catch (error) {
      return { status: 599, text: String(error) };
    }
  }, ORDERS_API, STATUSES_API);

  let result = await read();
  if (result.status === 498 || result.status === 403) {
    // Refresh the __wbaas token by loading the site, then retry once.
    await passAntibot(browser);
    result = await read();
    if (result.status === 498 || result.status === 403) throw new Error('wildberries_antibot');
  }
  return interpretWildberriesResult(result);
}

function interpretWildberriesResult(result) {
  if (!result || typeof result !== 'object') throw new Error('wildberries_network');
  if (result.status === 401 || result.needLogin) return { needLogin: true, orders: [] };
  if (result.status === 590 || result.status === 599 || result.status === 0) throw new Error('wildberries_network');
  if (result.status !== 200) throw new Error(`wildberries_http_${result.status || 0}`);

  const rawOrders = Array.isArray(result.orders) ? result.orders : [];
  return {
    needLogin: false,
    orders: parseWildberriesOrders(result.orders, result.statuses, result.points),
    truncated: Boolean(result.hasMore) || rawOrders.length >= 100,
  };
}

async function read(browser) {
  return withPage(
    browser,
    `${SITE}/`,
    35000,
    async (page) => {
      await browser.waitFor(
        page,
        () => document.readyState !== 'loading' && Boolean(document.title) && !/проверк|challenge/i.test(document.title),
        25000,
      ).catch(() => {});
      await sleep(3500);
    },
    (page) => fetchWildberries(browser, page),
  );
}

module.exports = {
  id: 'wildberries',
  label: 'WB',
  loginUrl: PURCHASES_URL,
  parse: parseWildberriesOrders,
  interpret: interpretWildberriesResult,
  read,
};
