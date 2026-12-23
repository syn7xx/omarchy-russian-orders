'use strict';

const { log } = require('../lib/config');
const { sleep, withPage } = require('../lib/browser');

const SITE = 'https://market.yandex.ru';
const ORDERS_PAGE = `${SITE}/my/orders?track=menu`;
const ORDERS_API = '/api/web/market.offline.apphost.MarketOfflineApphost/GetOrdersListV2';
const MAX_PAGES = 5;
const PAGE_SIZE = 20;
const READY_RE = /готов[а-я]* к (?:выдаче|получению)|можно забрать|можно получить|приходите за товаром|ожидает в пункте|прибыл[а-я]* в пункт|доставлен[а-я]* в (?:пункт|пвз)|заберите/i;
const TERMINAL_RE = /^(?:получен|заверш[её]н|отмен[её]н|возврат|архив|доставлен покупател)/i;
const STATUS_RE = /(?:доставлен|в пути|ожидает|готов[а-я]* к|можно забрать|можно получить|прибыл|собирается|собираем|упакован|отправлен|передан|курьер|оформлен|обрабатыва|в пункте|получен|отмен[её]н|возврат|едет|доставляется|привез[её]м|доставим|задерживается|таможн)/i;

function richText(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) {
    return value.map((part) => {
      if (!part || typeof part !== 'object') return richText(part);
      if (part.type && String(part.type).toUpperCase() !== 'TEXT') return '';
      return richText(part.value !== undefined ? part.value : part.text);
    }).join('').replace(/\s+/g, ' ').trim();
  }
  if (typeof value === 'object') {
    for (const key of ['value', 'text', 'label', 'title', 'name']) {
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

function orderIdOf(order, group, index) {
  const direct = order && (order.id ?? order.orderId);
  if (direct !== undefined && direct !== null && String(direct).trim()) return String(direct).trim();
  const fromOrder = actionOrderId(order && order.onClick);
  if (fromOrder) return fromOrder;
  const fromGroup = actionOrderId(group && group.onClick);
  if (fromGroup) return fromGroup;
  const groupId = group && (group.id ?? group.orderId);
  if (groupId !== undefined && groupId !== null && String(groupId).trim()) return String(groupId).trim();
  return String(index);
}

function looksLikeStatus(text) {
  return Boolean(text) && STATUS_RE.test(text) && !/^заказ\s*№?\s*\d+/i.test(text);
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
  const subtitleMatch = subtitles.find((text) => looksLikeStatus(text) && text.length <= 60);
  if (subtitleMatch) return subtitleMatch;
  return titles[0] || titles[1] || 'Активный заказ';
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
      const value = Math.round(source);
      return `${String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₽`;
    }
    const text = richText(source);
    if (!text) continue;
    const match = text.match(/\d[\d\s\u00a0\u202f]*\s*(?:₽|руб\.?)/i);
    if (match) {
      return match[0].replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

function detailText(order, group, status, title, price) {
  const parts = [];
  const add = (value) => {
    const text = richText(value);
    if (!text) return;
    if (text === status || text === title || text === price) return;
    if (/^заказ\s*№?\s*\d+/i.test(text)) return;
    if (parts.includes(text)) return;
    parts.push(text);
  };

  add(group && group.subtitle1);
  add(group && group.subtitle2);
  add(order && order.subtitle1);
  add(order && order.subtitle2);
  for (const item of Array.isArray(order && order.items) ? order.items : []) {
    add(item && item.subtitle);
  }
  const informers = [
    ...(Array.isArray(group && group.informers) ? group.informers : []),
    ...(Array.isArray(order && order.informers) ? order.informers : []),
  ];
  for (const informer of informers) {
    add(informer && informer.title);
    add(informer && informer.subtitle);
  }
  return parts.join(' · ').slice(0, 200);
}

function parseYandexOrder(order, group, index) {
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
  ];
  for (const informer of [
    ...(Array.isArray(group && group.informers) ? group.informers : []),
    ...(Array.isArray(order.informers) ? order.informers : []),
  ]) {
    allTexts.push(richText(informer && informer.title), richText(informer && informer.subtitle));
  }
  const combined = allTexts.filter(Boolean).join(' ');
  if (TERMINAL_RE.test(status)) return null;

  const items = Array.isArray(order.items) ? order.items : [];
  const itemTitles = items.map((item) => richText(item && item.title)).filter(Boolean);
  const itemTexts = items.map((item) => richText(item && item.subtitle)).filter(Boolean);
  let title = itemTitles[0] || '';
  if (!title) {
    const orderTitle = richText(order.title);
    if (orderTitle && !looksLikeStatus(orderTitle) && !/^заказ\s*№?\s*\d+/i.test(orderTitle)) title = orderTitle;
  }
  if (!title) title = `Заказ ${orderId}`;
  if (itemTitles.length > 1) title = `${title} +${itemTitles.length - 1}`;

  const price = priceText(order, group, itemTexts);
  const detail = detailText(order, group, status, title, price);
  const ready = READY_RE.test(`${status} ${detail} ${combined}`);

  return {
    market: 'yandex',
    id: `yandex-${orderId}`,
    title,
    status,
    detail,
    price,
    url: `${SITE}/my/order/${encodeURIComponent(orderId)}`,
    ready,
    orderNumber: orderId,
  };
}

function unwrapYandexData(payload) {
  let current = payload;
  for (let depth = 0; depth < 4; depth++) {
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

function parseYandexOrders(payload) {
  const data = unwrapYandexData(payload);
  const groups = Array.isArray(data)
    ? data
    : data && Array.isArray(data.ordersGroups) ? data.ordersGroups : [];
  const orders = [];
  for (const group of groups) {
    if (!group || typeof group !== 'object') continue;
    const groupOrders = Array.isArray(group.orders) ? group.orders : [];
    for (let index = 0; index < groupOrders.length; index++) {
      const parsed = parseYandexOrder(groupOrders[index], group, index);
      if (parsed) orders.push(parsed);
    }
  }
  return orders;
}

async function read(browser) {
  return withPage(
    browser,
    ORDERS_PAGE,
    35000,
    async (page) => {
      await browser.waitFor(page, () => document.readyState === 'complete', 20000).catch(() => {});
      await sleep(2500);
    },
    async (page) => {
      // Runs inside market.yandex.ru and uses its cookies and page state.
      const result = await browser.evaluateWithTimeout(page, async (api, pageSize, maxPages) => {
        const state = window.state || {};
        const user = state.user || {};
        const signed = Boolean((user.uid && String(user.uid)) || (user.login && String(user.login)));
        const base = {
          pageUrl: location.href,
          pageTitle: document.title || '',
        };
        if (!signed) return Object.assign({}, base, { needLogin: true, status: 401, text: '', groups: [], hasMore: false });

        const headers = {
          'X-Requested-With': 'XMLHttpRequest',
          'X-Retpath-Y': location.href,
          'Content-Type': 'application/json',
          'X-Market-Core-Service': 'mf-offline-desktop',
          'X-Market-App-Version': state.version || '',
          'X-Market-Front-Glue': state.marketFrontGlue || '',
          'X-Market-Page-Id': state.pageId || 'market:orders',
          'Accept-Language': state.lang || 'ru',
          'sk': user.sk || '',
          'X-Market-Apphost-Target': 'apphost-offline-backends',
        };

        const unwrap = (payload) => {
          let current = payload;
          for (let depth = 0; depth < 4; depth++) {
            if (!current || typeof current !== 'object') break;
            if (Array.isArray(current) || Array.isArray(current.ordersGroups)) return current;
            if (current.result && typeof current.result === 'object') { current = current.result; continue; }
            if (current.data && typeof current.data === 'object') { current = current.data; continue; }
            break;
          }
          return current;
        };

        const request = async (params) => {
          try {
            const response = await fetch(api, {
              method: 'POST',
              headers,
              credentials: 'include',
              body: JSON.stringify({ path: location.pathname + location.search, params }),
              signal: AbortSignal.timeout(25000),
            });
            return { status: response.status, text: await response.text() };
          } catch (error) {
            return { status: 0, text: String(error) };
          }
        };

        const groups = [];
        let pageToken;
        let hasMore = false;
        let first = null;

        for (let page = 0; page < maxPages; page++) {
          const params = { tab: 'ACTIVE', pageSize };
          if (pageToken) params.pageToken = pageToken;
          const response = await request(params);
          if (page === 0) first = response;
          if (response.status !== 200) {
            return Object.assign({}, base, { status: response.status, text: response.text, groups: [], hasMore: false, failed: page > 0 });
          }
          let parsed;
          try {
            parsed = JSON.parse(response.text);
          } catch (_) {
            return Object.assign({}, base, { status: 502, text: response.text.slice(0, 400), groups: [], hasMore: false, failed: true });
          }
          if (parsed && parsed.error) {
            return Object.assign({}, base, { status: response.status, text: response.text, groups: [], hasMore: false, failed: true });
          }
          const data = unwrap(parsed);
          const pageGroups = data && Array.isArray(data.ordersGroups) ? data.ordersGroups : [];
          groups.push(...pageGroups);
          const token = data && typeof data.pageToken === 'string' ? data.pageToken : '';
          if (!data || data.isLastPage || !token || token === pageToken) break;
          pageToken = token;
          if (page + 1 >= maxPages) {
            hasMore = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 700));
        }

        return Object.assign({}, base, {
          status: first ? first.status : 0,
          text: first ? first.text : '',
          groups,
          hasMore,
        });
      }, [ORDERS_API, PAGE_SIZE, MAX_PAGES], 150000);

      return interpretYandexResult(result);
    },
  );
}

function interpretYandexResult(result) {
  const res = result && typeof result === 'object' ? result : {};
  const pageTitle = String(res.pageTitle || '');
  const pageUrl = String(res.pageUrl || '');
  if (/captcha|робот|подтвердите/i.test(pageTitle) || /smartcaptcha|showcaptcha/i.test(pageUrl)) {
    log(`yandex antibot: url=${pageUrl.slice(0, 120)} title=${pageTitle.slice(0, 80)}`);
    throw new Error('yandex_antibot');
  }
  if (res.needLogin) return { needLogin: true, orders: [] };
  if (res.status === 401) return { needLogin: true, orders: [] };
  if (res.status === 0 || res.status === 590 || res.status === 599) throw new Error('yandex_network');
  if (res.status === 403 || res.status === 429) {
    log(`yandex blocked: status=${res.status} url=${pageUrl.slice(0, 120)}`);
    throw new Error('yandex_antibot');
  }
  if (res.status !== 200) throw new Error(`yandex_http_${res.status || 0}`);

  if (!res.failed && Array.isArray(res.groups)) {
    return {
      needLogin: false,
      orders: parseYandexOrders({ ordersGroups: res.groups }),
      truncated: Boolean(res.hasMore),
    };
  }

  let payload = null;
  try {
    payload = JSON.parse(String(res.text || ''));
  } catch (_) {}
  if (!payload) {
    const text = String(res.text || '');
    if (/login|auth|войдите|авториз/i.test(text)) return { needLogin: true, orders: [] };
    if (/captcha|робот|challenge/i.test(text)) throw new Error('yandex_antibot');
    throw new Error('yandex_bad_response');
  }
  if (payload.error) {
    const error = payload.error || {};
    const code = Number(error.status || error.code || 0);
    const message = String(error.message || '');
    if (code === 401 || /unauthor|not authorized|auth|login|session|войдите|авториз/i.test(message)) {
      return { needLogin: true, orders: [] };
    }
    if (code === 403 || code === 429 || /captcha|robot|робот|too many/i.test(message)) {
      log(`yandex blocked: code=${code} message=${message.slice(0, 80)}`);
      throw new Error('yandex_antibot');
    }
    throw new Error(`yandex_http_${code || res.status || 0}`);
  }
  return {
    needLogin: false,
    orders: parseYandexOrders(payload),
    truncated: false,
  };
}

module.exports = {
  id: 'yandex',
  label: 'Yandex Market',
  labels: { ru: 'Яндекс Маркет', en: 'Yandex Market' },
  loginUrl: ORDERS_PAGE,
  parse: parseYandexOrders,
  interpret: interpretYandexResult,
  read,
};
