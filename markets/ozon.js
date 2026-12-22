'use strict';

const { log } = require('../lib/config');
const { sleep, withPage } = require('../lib/browser');

const ORDERLIST_URL = 'https://www.ozon.ru/my/orderlist';
const READY_RE = /можно забирать|готов к выдаче|ожидает в пункте|прибыл в пункт|готов к получению|жд[её]т вас|можно получить/i;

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

function findWidget(data, prefix) {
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
    const order = node.link.match(/[?&]order(?:Number)?=(\d{6,}-\d{3,})/i);
    const posting = node.link.match(/[?&]postingId=(\d+)/);
    if (order) orders.add(order[1]);
    if (posting) postings.add(posting[1]);
  });
  return { orderNumbers: [...orders], postingIds: [...postings] };
}

function priceText(products) {
  const texts = [];
  for (const product of products) {
    const text = taggedText(product, 'payMoney');
    if (text) texts.push(text);
  }
  if (!texts.length) return '';

  let total = 0;
  let symbol = '';
  for (const text of texts) {
    const normalized = text.replace(/[\u00a0\u202f]/g, ' ');
    const match = normalized.match(/(\d[\d\s]*)\s*(.*)$/);
    if (!match) return texts.length === 1 ? texts[0] : '';
    const value = Number(match[1].replace(/\s+/g, ''));
    if (!Number.isFinite(value)) return texts.length === 1 ? texts[0] : '';
    total += value;
    if (!symbol) symbol = (match[2] || '').trim();
  }
  if (!symbol) return texts.length === 1 ? texts[0] : '';
  return `${String(total).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ${symbol}`;
}

function stripTrailingArrow(text) {
  return String(text || '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s*[>›»]\s*$/, '').trim();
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

function parseOzonRow(row, index) {
  if (!row || typeof row !== 'object') return null;

  const left = row.leftBlock || {};
  const statusIcon = left.textIcon || {};
  const status = taggedText(statusIcon, 'tileStatus') || firstText(statusIcon) || '';
  if (/^(получен|отменен|отменён)/i.test(status)) return null;

  const { orderNumbers, postingIds } = linkIds(row);
  const orderNumber = orderNumbers[0] || '';
  const postingId = postingIds[0] || '';
  const rowKey = orderNumber
    ? (postingIds.length ? `${orderNumber}-${postingIds.join('-')}` : orderNumber)
    : (postingId || String(index));

  const productsBlock = ((row.rightBlock || {}).products || {}).products || [];
  const products = Array.isArray(productsBlock) ? productsBlock : [];
  const pickup = atom(left.title) || '';
  const slot = atom(left.subtitle) || '';
  const titles = products.map((product) => productTitle(product)).filter(Boolean);

  let deadline = '';
  for (const product of products) {
    const text = taggedText(product, 'postingPvzExpiration');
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
  else title = 'Заказ Ozon';

  const detailParts = [];
  if (products.length > 1) detailParts.push(`${products.length} шт.`);
  if (pickup && pickup !== title) detailParts.push(pickup);
  if (slot && slot !== pickup && slot !== status) detailParts.push(slot);
  if (deadline && deadline !== status) detailParts.push(deadline);

  const url = orderNumber
    ? `https://www.ozon.ru/my/orderdetails/?orderNumber=${encodeURIComponent(orderNumber)}${postingId ? `&postingId=${encodeURIComponent(postingId)}` : ''}`
    : ORDERLIST_URL;

  return {
    market: 'ozon',
    id: `ozon-${rowKey}`,
    title,
    status: status || 'Активный заказ',
    detail: detailParts.join(' · '),
    price: priceText(products),
    url,
    ready: READY_RE.test(status),
    orderNumber,
  };
}

function parseOzonOrders(pageData) {
  const state = findWidget(pageData, 'orderList');
  const rows = state && Array.isArray(state.ordersV2) ? state.ordersV2 : [];
  return rows.map((row, index) => parseOzonRow(row, index)).filter(Boolean);
}

async function isSignedIn(browser, page) {
  try {
    const result = await browser.send(page, 'Network.getCookies', { urls: ['https://www.ozon.ru/'] });
    const cookies = (result && result.cookies) || [];
    const user = cookies.find((cookie) => cookie.name === '__Secure-user-id');
    if (user) return Boolean(user.value && user.value !== '0');
  } catch (_) {}
  return null;
}

async function fetchOzon(browser, page) {
  const pageState = () => browser.evaluate(page, () => ({
    url: location.href,
    title: document.title || '',
    text: document.body ? document.body.innerText.slice(0, 400) : '',
  })).catch(() => ({}));

  const before = await pageState();
  if (/нет соединения/i.test(`${before.title || ''} ${before.text || ''}`)) {
    log(`ozon blocked: url=${String(before.url || '').slice(0, 120)} title=${String(before.title || '').slice(0, 80)}`);
    throw new Error('ozon_antibot');
  }

  const signed = await isSignedIn(browser, page);
  if (signed === false) return { needLogin: true, orders: [] };

  const readPage = () => browser.evaluate(page, async (path) => {
    try {
      const response = await fetch(`/api/composer-api.bx/page/json/v2?url=${encodeURIComponent(path)}`, {
        headers: { accept: 'application/json', 'x-o3-app-name': 'dweb_client' },
        credentials: 'include',
        signal: AbortSignal.timeout(25000),
      });
      return {
        status: response.status,
        antibot: response.headers.get('ozon-antibot') || '',
        text: await response.text(),
      };
    } catch (error) {
      return { status: 0, antibot: '', text: String(error) };
    }
  }, '/my/orderlist');

  let result = await readPage();
  if (isOzonAntibot(result, tryParseOzon(result))) {
    const diag = await pageState();
    log(`ozon antibot: status=${result.status} url=${String(diag.url || '').slice(0, 120)} title=${String(diag.title || '').slice(0, 80)}`);
    if (/нет соединения/i.test(`${diag.title || ''} ${diag.text || ''}`)) throw new Error('ozon_antibot');

    // Let the page run the Variti challenge script and retry once.
    await browser.evaluate(page, () => location.reload()).catch(() => {});
    await browser.waitFor(
      page,
      () => document.readyState === 'complete' && !/challenge|antibot|проверк/i.test(`${document.title || ''} ${location.href}`),
      20000,
    ).catch(() => {});
    await sleep(4000);
    const diag2 = await pageState();
    if (/нет соединения/i.test(`${diag2.title || ''} ${diag2.text || ''}`)) throw new Error('ozon_antibot');

    result = await readPage();
    if (isOzonAntibot(result, tryParseOzon(result))) throw new Error('ozon_antibot');
  }

  return interpretOzonResult(result);
}

function tryParseOzon(result) {
  if (!result || result.status !== 200) return null;
  try {
    return JSON.parse(result.text);
  } catch (_) {
    return null;
  }
}

function isOzonAntibot(result, parsed) {
  if (!result || typeof result !== 'object') return false;
  return result.status === 403
    || result.status === 307
    || result.antibot === '1'
    || Boolean(parsed && (parsed.challengeURL || parsed.captchaURL || parsed.incidentId))
    || /abt-challenge|incidentId|нет соединения/i.test(String(result.text || ''));
}

function interpretOzonResult(result) {
  const res = result && typeof result === 'object' ? result : {};
  const parsed = tryParseOzon(res);
  if (isOzonAntibot(res, parsed)) throw new Error('ozon_antibot');

  if (!parsed) {
    if (res.status === 0) throw new Error('ozon_network');
    const text = String(res.text || '');
    if ((res.status === 200 && /ozonid|login|auth/i.test(text))
      || res.status === 401 || res.status === 302) {
      return { needLogin: true, orders: [] };
    }
    throw new Error(`ozon_http_${res.status}`);
  }

  const serialized = JSON.stringify(parsed.widgetStates || {});
  if (serialized.includes('profileMenuAnonymous')) return { needLogin: true, orders: [] };

  const widget = findWidget(parsed, 'orderList');
  if (!widget) {
    if (/ozonid|loginForm|authForm|signIn/i.test(serialized)) return { needLogin: true, orders: [] };
    return { needLogin: false, orders: [] };
  }
  return { needLogin: false, orders: parseOzonOrders(parsed) };
}

async function read(browser) {
  return withPage(
    browser,
    ORDERLIST_URL,
    35000,
    async (page) => {
      await browser.waitFor(page, () => document.readyState === 'complete' && (
        !/challenge|antibot|проверк/i.test(`${document.title || ''} ${location.href}`)
        || /нет соединения/i.test(document.title || '')
      ), 15000).catch(() => {});
      await sleep(2500);
    },
    (page) => fetchOzon(browser, page),
  );
}

module.exports = {
  id: 'ozon',
  label: 'Ozon',
  loginUrl: ORDERLIST_URL,
  parse: parseOzonOrders,
  interpret: interpretOzonResult,
  read,
};
