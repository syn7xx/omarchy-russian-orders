'use strict';

const { log } = require('../lib/config');
const { sleep, withPage } = require('../lib/browser');

const SITE = 'https://www.avito.ru';
const ORDERS_PAGE = `${SITE}/orders/purchases`;
const ORDERS_API = `${SITE}/web/1/orders`;
const READY_VALUES = new Set(['delivered_in_pvz', 'ready_for_pickup', 'waiting_pickup']);
const READY_RE = /доставлен[а-я]* в (?:пункт|пвз)|готов[а-я]* к (?:выдаче|получению)|можно забирать|прибыл[а-я]* в пункт|ожидает получения/i;
const TERMINAL_VALUES = /^(?:finished|canceled|cancelled|completed|delivered|archived|closed)$/i;
const TERMINAL_LABELS = /^(?:заверш[её]н|отмен[её]н|получен|доставлен покупател|архив)/i;

const ADDRESS_PATHS = [
  'pickupAddress',
  'pickupPointAddress',
  'pvzAddress',
  'deliveryAddress',
  'fullAddress',
  'address',
  'pickupPoint.address',
  'pickupPoint.title',
  'pvz.address',
  'point.address',
  'delivery.address',
  'delivery.pickupPoint.address',
  'delivery.pickupPoint.title',
  'delivery.pvz.address',
  'delivery.point.address',
  'delivery.place.address',
  'delivery.pickup.address',
  'delivery.pickup.title',
  'deliveryInfo.address',
  'deliveryInfo.pickupPoint.address',
  'provider.address',
];

const DEADLINE_PATHS = [
  'storageDeadline',
  'storageExpiresAt',
  'storageUntil',
  'keepUntil',
  'pickupDeadline',
  'pickupUntil',
  'expiresAt',
  'expireAt',
  'expiry',
  'deadline',
  'storage.expiresAt',
  'storage.deadline',
  'delivery.storageDeadline',
  'delivery.expiresAt',
  'delivery.deadline',
  'delivery.pickup.deadline',
  'delivery.pickup.expiresAt',
  'deliveryInfo.storageDeadline',
  'deliveryInfo.expiresAt',
];

function textValue(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (!value || typeof value !== 'object') return '';
  for (const key of ['label', 'title', 'name', 'value', 'address', 'text', 'alt']) {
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

function dayMonth(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatDeadline(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return '';
    const date = dayMonth(value < 1e12 ? value * 1000 : value);
    return date ? `до ${date}` : '';
  }
  const text = textValue(value);
  if (!text) return '';
  if (/^\d{10,13}$/.test(text)) {
    const time = Number(text);
    const date = dayMonth(text.length > 10 ? time : time * 1000);
    return date ? `до ${date}` : '';
  }
  // Date-only values are calendar dates, not instants: parse the components
  // directly so negative UTC offsets do not shift them to the previous day.
  const dateOnly = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return `до ${dateOnly[3]}.${dateOnly[2]}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    const date = dayMonth(text);
    if (date) return `до ${date}`;
  }
  if (text.length > 40) return '';
  return /^до(?:\s|$)/i.test(text) ? text : `до ${text}`;
}

function formatPrice(order) {
  let source = order.price;
  if (order.cost !== undefined) {
    if (order.cost && typeof order.cost === 'object') {
      source = order.cost.total ?? order.cost.value ?? order.cost.amount ?? source;
    } else {
      source = order.cost;
    }
  }
  if (source === undefined || source === null) source = order.total;
  if (source === undefined || source === null) return '';
  if (typeof source === 'number' && Number.isFinite(source)) {
    const value = Math.round(source);
    return `${String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₽`;
  }
  const text = textValue(source);
  if (!text) return '';
  return /₽|руб/i.test(text) ? text : `${text} ₽`;
}

function parseAvitoOrder(order) {
  if (!order || typeof order !== 'object') return null;
  const orderId = String(order.orderId ?? order.id ?? order.number ?? '').trim();
  if (!orderId) return null;

  const statusInfo = order.status;
  const statusValue = statusInfo && typeof statusInfo === 'object'
    ? String(statusInfo.value || '')
    : '';
  const status = textValue(statusInfo) || statusValue || 'Активный заказ';
  if (TERMINAL_VALUES.test(statusValue) || TERMINAL_LABELS.test(status)) return null;

  const images = Array.isArray(order.imgSet) ? order.imgSet : [];
  const items = Array.isArray(order.items) ? order.items : [];
  let title = textValue(order.title)
    || textValue(order.name)
    || textValue(images[0])
    || textValue(items[0]);
  const count = Number(order.totalItemsCount ?? order.itemsCount ?? items.length) || 0;
  if (!title) title = `Заказ ${orderId}`;
  else if (count > 1) title = `${title} +${count - 1}`;

  const provider = textValue(order.provider);
  const tracking = order.provider && typeof order.provider === 'object'
    ? textValue(order.provider.trackingNumber)
    : '';
  const address = textValue(firstPath(order, ADDRESS_PATHS));
  const deadline = formatDeadline(firstPath(order, DEADLINE_PATHS));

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
    : /^https:\/\/www\.avito\.ru\//.test(rawUrl)
      ? rawUrl
      : `${SITE}/orders/${encodeURIComponent(orderId)}`;

  return {
    market: 'avito',
    id: `avito-${orderId}`,
    title,
    status,
    detail: detail.join(' · '),
    price: formatPrice(order),
    url,
    ready,
    orderNumber: orderId,
  };
}

function parseAvitoOrders(payload) {
  const list = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.orders) ? payload.orders : [];
  return list.map(parseAvitoOrder).filter(Boolean);
}

async function read(browser) {
  return withPage(
    browser,
    ORDERS_PAGE,
    35000,
    async (page) => {
      await browser.waitFor(page, () => document.readyState !== 'loading', 15000).catch(() => {});
      await sleep(1500);
    },
    async (page) => {
      // Up to five sequential requests with 25 s timeouts each can take about
      // 130 s, so the CDP call gets a larger budget than the 60 s default.
      const result = await browser.evaluateWithTimeout(page, async (api, limit, maxOrders) => {
        const requestPage = async (number) => {
          try {
            const response = await fetch(`${api}?page=${number}&limit=${limit}&action=buy`, {
              credentials: 'include',
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(25000),
            });
            const text = await response.text();
            let json = null;
            try { json = JSON.parse(text); } catch (_) {}
            return { status: response.status, text: text.slice(0, 400), json };
          } catch (error) {
            return { status: 0, text: String(error), json: null };
          }
        };

        const collect = (body) => {
          if (Array.isArray(body)) return body;
          return body && Array.isArray(body.orders) ? body.orders : [];
        };

        const first = await requestPage(1);
        const out = {
          pageUrl: location.href,
          pageTitle: document.title || '',
          first,
          orders: [],
          complete: true,
          failed: null,
          hasMore: false,
        };
        if (first.status !== 200 || !first.json) return out;

        out.orders.push(...collect(first.json));
        let hasMore = Boolean(first.json && first.json.hasMore);
        for (let number = 2; hasMore && number <= 5 && out.orders.length < maxOrders; number++) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          const next = await requestPage(number);
          if (next.status !== 200 || !next.json) {
            out.complete = false;
            out.hasMore = hasMore;
            out.failed = { status: next.status, text: String(next.text || '').slice(0, 400) };
            break;
          }
          out.orders.push(...collect(next.json));
          hasMore = Boolean(next.json && next.json.hasMore);
        }
        out.hasMore = hasMore;
        return out;
      }, [ORDERS_API, 20, 100], 150000);

      return interpretAvitoResult(result);
    },
  );
}

function interpretAvitoResult(result) {
  const first = (result && result.first) || {};
  const status = Number(first.status) || 0;
  const body = String(first.text || '');
  const json = first.json;
  const pageTitle = String((result && result.pageTitle) || '');
  const pageBlocked = /доступ ограничен|проблема с ip|проверка безопасности/i.test(pageTitle);
  const logBlocked = () => log(
    `avito blocked: status=${status} url=${String((result && result.pageUrl) || '').slice(0, 120)} title=${pageTitle.slice(0, 80)}`,
  );

  if (status === 429 || status === 439
    || (json && (Number(json.code) === 429 || json['too-many-requests']))
    || /too-many-requests|firewall|доступ с вашего ip/i.test(body)) {
    logBlocked();
    throw new Error('avito_antibot');
  }
  if (status === 401 || (json && Number(json.code) === 401)
    || /user id is missing|unauthorized|не авториз/i.test(body)) {
    return { needLogin: true, orders: [] };
  }
  if (status === 0) throw new Error('avito_network');
  if (status !== 200 || !json) {
    if (pageBlocked) {
      logBlocked();
      throw new Error('avito_antibot');
    }
    throw new Error(`avito_http_${status || 0}`);
  }
  if (json.code && Number(json.code) >= 400) throw new Error(`avito_http_${json.code}`);

  if (result && result.complete === false) {
    const failure = result.failed || {};
    const failureStatus = Number(failure.status) || 0;
    const failureText = String(failure.text || '');
    if (failureStatus === 429 || failureStatus === 439
      || /too-many-requests|firewall|доступ с вашего ip/i.test(failureText)) {
      log(`avito blocked on next page: status=${failureStatus}`);
      throw new Error('avito_antibot');
    }
    if (failureStatus === 401
      || /user id is missing|unauthorized|не авториз/i.test(failureText)) {
      return { needLogin: true, orders: [] };
    }
    if (failureStatus === 0) throw new Error('avito_network');
    throw new Error(`avito_http_${failureStatus || 0}`);
  }

  return {
    needLogin: false,
    orders: parseAvitoOrders((result && result.orders) || []),
    truncated: Boolean(result && result.hasMore),
  };
}

module.exports = {
  id: 'avito',
  label: 'Avito',
  labels: { ru: 'Авито', en: 'Avito' },
  loginUrl: ORDERS_PAGE,
  parse: parseAvitoOrders,
  interpret: interpretAvitoResult,
  read,
};
