'use strict';

process.env.TZ = 'UTC';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { MARKET_IDS } = require('../markets');
const { MAX_ORDERS_PER_MARKET, capOrders } = require('../lib/state');
const { pollMarket } = require('../lib/poller');
const { pollDue } = require('../lib/schedule');
const { buildNotifications, safeNotificationUrl } = require('../lib/notify');
const { parseDeadlineAt } = require('../lib/deadline');
const { Cdp } = require('../lib/browser');

test('pollDue enforces the interval and waits on future timestamps', () => {
  const now = Date.parse('2026-12-22T12:00:00.000Z');
  assert.equal(pollDue({ updatedAt: '2026-12-22T11:30:00.000Z' }, 30, now), true);
  assert.equal(pollDue({ updatedAt: '2026-12-22T11:31:00.000Z' }, 30, now), false);
  assert.equal(pollDue({ updatedAt: '2026-12-22T12:10:00.000Z' }, 30, now), false);
  assert.equal(pollDue({ updatedAt: '' }, 30, now), true);
  assert.equal(pollDue({ updatedAt: 'invalid' }, 30, now), true);
  assert.equal(pollDue({ updatedAt: '2026-12-22T11:59:00.000Z' }, 0, now), true);
});

test('capOrders applies the per-marketplace limit without starving other sites', () => {
  const orders = [
    ...Array.from({ length: MAX_ORDERS_PER_MARKET + 20 }, (_, index) => ({ market: 'ozon', id: `o${index}` })),
    { market: 'wildberries', id: 'w1' },
    { market: 'avito', id: 'a1' },
  ];
  const capped = capOrders(orders);
  assert.equal(capped.filter((order) => order.market === 'ozon').length, MAX_ORDERS_PER_MARKET);
  assert.equal(capped[0].id, 'o0');
  assert.ok(capped.some((order) => order.market === 'wildberries' && order.id === 'w1'));
  assert.ok(capped.some((order) => order.market === 'avito' && order.id === 'a1'));
  assert.deepEqual(capOrders('nope'), []);
});

test('pollMarket keeps previous orders on error and drops them on needLogin', async () => {
  const previous = {
    orders: [
      {
        market: 'ozon',
        id: 'o1',
        title: 'Old order',
        status: 'Ready',
        detail: '',
        price: '',
        url: 'https://www.ozon.ru/order/1',
        ready: true,
      },
    ],
    providers: { ozon: { ok: true, needLogin: false, error: '', count: 1 } },
  };

  const failed = { orders: [], providers: {} };
  await pollMarket(null, failed, previous, {
    id: 'ozon',
    async read() { throw new Error('ozon_antibot'); },
  });
  assert.equal(failed.providers.ozon.ok, false);
  assert.equal(failed.providers.ozon.error, 'ozon_antibot');
  assert.equal(failed.orders.length, 1);
  assert.equal(failed.orders[0].id, 'o1');

  const loggedOut = { orders: [], providers: {} };
  await pollMarket(null, loggedOut, previous, {
    id: 'ozon',
    async read() { return { needLogin: true, orders: [] }; },
  });
  assert.equal(loggedOut.providers.ozon.needLogin, true);
  assert.equal(loggedOut.providers.ozon.ok, false);
  assert.equal(loggedOut.orders.length, 0);

  const ok = { orders: [], providers: {} };
  await pollMarket(null, ok, previous, {
    id: 'ozon',
    async read() {
      return {
        needLogin: false,
        orders: [{ market: 'ozon', id: 'o2', title: 'New order', status: 'In transit', ready: false }],
      };
    },
  });
  assert.equal(ok.providers.ozon.ok, true);
  assert.equal(ok.providers.ozon.count, 1);
  assert.equal(ok.providers.ozon.truncated, false);
  assert.equal(ok.orders.length, 1);
  assert.equal(ok.orders[0].id, 'o2');
  assert.equal(ok.orders[0].detail, '');

  const many = { orders: [], providers: {} };
  await pollMarket(null, many, { orders: [], providers: {} }, {
    id: 'ozon',
    async read() {
      return {
        needLogin: false,
        orders: Array.from({ length: MAX_ORDERS_PER_MARKET + 5 }, (_, index) => ({
          market: 'ozon',
          id: `m${index}`,
          title: 'Item',
          status: 'In transit',
          ready: false,
        })),
      };
    },
  });
  assert.equal(many.orders.length, MAX_ORDERS_PER_MARKET);
  assert.equal(many.providers.ozon.count, MAX_ORDERS_PER_MARKET);
  assert.equal(many.providers.ozon.truncated, true);

  const loginPrevious = {
    orders: [],
    providers: { ozon: { ok: true, needLogin: true, error: '', count: 0 } },
  };
  const loginFailed = { orders: [], providers: {} };
  await pollMarket(null, loginFailed, loginPrevious, {
    id: 'ozon',
    async read() { throw new Error('ozon_network'); },
  });
  assert.equal(loginFailed.providers.ozon.needLogin, true);
  assert.equal(loginFailed.providers.ozon.error, 'ozon_network');
});

test('buildNotifications reports new orders, status changes and login transitions', () => {
  const previous = {
    updatedAt: '2026-12-22T10:00:00.000Z',
    orders: [
      {
        market: 'ozon',
        id: 'o1',
        title: 'Old',
        status: 'In transit',
        url: 'https://www.ozon.ru/order/1',
        ready: false,
      },
    ],
    providers: {
      ozon: { ok: true, needLogin: false },
      avito: { ok: false, needLogin: false },
    },
  };
  const state = {
    updatedAt: '2026-12-22T11:00:00.000Z',
    orders: [
      {
        market: 'ozon',
        id: 'o1',
        title: 'Old',
        status: 'Ready for pickup',
        url: 'https://www.ozon.ru/order/1',
        ready: true,
      },
      {
        market: 'ozon',
        id: 'o2',
        title: 'New',
        status: 'In transit',
        url: 'https://evil.example/order',
        ready: false,
      },
      {
        market: 'avito',
        id: 'a1',
        title: 'First after error',
        status: 'In transit',
        url: 'https://www.avito.ru/orders/1',
        ready: false,
      },
    ],
    providers: {
      ozon: { ok: true, needLogin: false },
      avito: { ok: true, needLogin: true },
    },
  };

  const events = buildNotifications(previous, state, ['ozon', 'avito'], 'en');
  assert.equal(events.length, 3);
  assert.equal(events[0].kind, 'status');
  assert.equal(events[0].urgency, 'critical');
  assert.equal(events[0].orderId, 'o1');
  assert.equal(events[1].kind, 'new');
  assert.equal(events[1].orderId, 'o2');
  assert.equal(events[1].url, '');
  assert.equal(events[2].kind, 'login');
  assert.equal(events[2].market, 'avito');

  const recovered = buildNotifications(
    { updatedAt: previous.updatedAt, orders: [], providers: { avito: { ok: true, needLogin: false } } },
    { orders: state.orders.filter((order) => order.market === 'avito'), providers: { avito: { ok: true, needLogin: false } } },
    ['avito'],
    'en',
  );
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].kind, 'new');
  assert.equal(recovered[0].market, 'avito');

  assert.deepEqual(buildNotifications(previous, previous, ['ozon', 'avito'], 'en'), []);
  assert.deepEqual(buildNotifications({ updatedAt: '', orders: [], providers: {} }, state, ['ozon'], 'en'), []);

  const truncated = buildNotifications(
    {
      updatedAt: previous.updatedAt,
      orders: [],
      providers: { ozon: { ok: true, needLogin: false, truncated: true } },
    },
    {
      orders: [{ market: 'ozon', id: 'hidden', title: 'Was hidden', status: 'In transit', ready: false }],
      providers: { ozon: { ok: true, needLogin: false, truncated: true } },
    },
    ['ozon'],
    'en',
  );
  assert.deepEqual(truncated, []);
});

test('parseDeadlineAt understands marketplace date formats and ignores non-deadlines', () => {
  const now = Date.parse('2026-12-23T10:00:00.000Z');
  assert.equal(parseDeadlineAt('Хранится до 25.12', now), '2026-12-25T23:59:59.000Z');
  assert.equal(parseDeadlineAt('Заберите до 5 января', now), '2027-01-05T23:59:59.000Z');
  assert.equal(parseDeadlineAt('2026-12-25', now), '2026-12-25T23:59:59.000Z');
  assert.equal(parseDeadlineAt('2026-12-25T12:00:00.000Z', now), '2026-12-25T12:00:00.000Z');
  const expiry = Date.UTC(2026, 11, 25, 12, 0, 0) / 1000;
  assert.equal(parseDeadlineAt(expiry, now), '2026-12-25T12:00:00.000Z');
  assert.equal(parseDeadlineAt('до 25.12', now), '2026-12-25T23:59:59.000Z');
  assert.equal(parseDeadlineAt('Сегодня, 9:00 – 21:00', now), '');
  assert.equal(parseDeadlineAt('Ожидается 28 декабря', now), '');
  assert.equal(parseDeadlineAt('', now), '');
});

test('buildNotifications reminds once before a storage deadline', () => {
  const deadlineAt = '2026-12-25T12:00:00.000Z';
  const order = {
    market: 'ozon',
    id: 'o1',
    title: 'Item',
    status: 'Ready for pickup',
    ready: true,
    url: 'https://www.ozon.ru/order/1',
    deadlineAt,
  };
  const providers = { ozon: { ok: true, needLogin: false } };
  const state = { updatedAt: '2026-12-24T14:00:00.000Z', orders: [order], providers };
  const now = Date.parse('2026-12-24T14:00:00.000Z');

  const first = buildNotifications(
    { updatedAt: '2026-12-24T11:00:00.000Z', orders: [order], providers },
    state,
    ['ozon'],
    'en',
    now,
  );
  assert.equal(first.length, 1);
  assert.equal(first[0].kind, 'deadline');
  assert.equal(first[0].orderId, 'o1');
  assert.equal(first[0].urgency, 'normal');
  assert.equal(first[0].url, 'https://www.ozon.ru/order/1');
  assert.match(first[0].body, /25\.12/);

  assert.deepEqual(
    buildNotifications(
      { updatedAt: '2026-12-24T13:00:00.000Z', orders: [order], providers },
      state,
      ['ozon'],
      'en',
      now,
    ),
    [],
  );

  const urgent = buildNotifications(
    { updatedAt: '2026-12-25T09:00:00.000Z', orders: [order], providers },
    { updatedAt: '2026-12-25T11:00:00.000Z', orders: [order], providers },
    ['ozon'],
    'en',
    Date.parse('2026-12-25T11:00:00.000Z'),
  );
  assert.equal(urgent.length, 1);
  assert.equal(urgent[0].kind, 'deadline');
  assert.equal(urgent[0].urgency, 'critical');
});

test('Cdp.send cleans up pending state when the socket write throws', async () => {
  const ws = {
    addEventListener() {},
    close() {},
    send() { throw new Error('socket closing'); },
  };
  const cdp = new Cdp(ws);
  await assert.rejects(() => cdp.send('Test.method', {}, undefined, 1000), /cdp_send_socket closing/);
  assert.equal(cdp.pending.size, 0);
  cdp.close();
});

test('safeNotificationUrl allows only marketplace https links', () => {
  assert.equal(safeNotificationUrl('https://www.avito.ru/orders/1'), 'https://www.avito.ru/orders/1');
  assert.equal(safeNotificationUrl('https://ozon.ru/order/1'), 'https://ozon.ru/order/1');
  assert.equal(safeNotificationUrl('https://market.yandex.ru/my/order/123'), 'https://market.yandex.ru/my/order/123');
  assert.equal(safeNotificationUrl('http://www.ozon.ru/order/1'), '');
  assert.equal(safeNotificationUrl('https://evil.example/order'), '');
  assert.equal(safeNotificationUrl('javascript:alert(1)'), '');
});

test('manifest, QML and i18n stay in sync with the marketplace registry', () => {
  const root = path.join(__dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const marketsOption = manifest.barWidget.schema.find((option) => option.key === 'markets');
  assert.ok(marketsOption);
  assert.deepEqual(marketsOption.options.map((option) => option.value), MARKET_IDS);
  assert.deepEqual(manifest.barWidget.defaults.markets, MARKET_IDS);

  const qml = fs.readFileSync(path.join(root, 'BarWidget.qml'), 'utf8');
  const match = qml.match(/readonly property var supportedMarkets:\s*\[([^\]]*)\]/);
  assert.ok(match, 'supportedMarkets declaration is missing');
  const qmlMarkets = [...match[1].matchAll(/"([a-z]+)"/g)].map((item) => item[1]);
  assert.deepEqual(qmlMarkets, MARKET_IDS);

  const requiredKeys = [
    'title', 'tooltip', 'tooltipReady', 'refreshing', 'updated', 'never', 'empty',
    'refresh', 'login', 'loginHint', 'signingIn', 'needLogin', 'providerError', 'busy', 'loginBusy',
    'ozon', 'wildberries', 'wildberriesFull', 'avito', 'yandex', 'yandexFull', 'marketsTitle',
    'summaryActive', 'summaryReady', 'summaryActiveReady', 'readyBadge',
    'intervalOff', 'intervalMinutes', 'intervalHour', 'intervalHours', 'intervalTooltip',
    'errOzonAntibot', 'errWbAntibot', 'errAvitoAntibot', 'errYandexAntibot', 'errNetwork', 'errTimeout',
    'errChrome', 'errChromeStart', 'errHttp', 'errGeneric',
    'settings', 'back', 'autoRefresh', 'autoRefreshHint', 'settingsHint',
  ];
  const qmlObjectKeys = (name) => {
    const objectMatch = qml.match(new RegExp(`readonly property var ${name}:\\s*\\(\\{([\\s\\S]*?)\\n\\s*\\}\\)`));
    assert.ok(objectMatch, `${name} declaration is missing`);
    return [...objectMatch[1].matchAll(/^\s*([a-z]+)\s*:/gm)].map((item) => item[1]);
  };
  assert.deepEqual(qmlObjectKeys('marketLabels'), MARKET_IDS);
  assert.deepEqual(qmlObjectKeys('marketFullLabels'), MARKET_IDS);
  assert.deepEqual(qmlObjectKeys('marketColors'), MARKET_IDS);

  for (const option of marketsOption.options) {
    assert.equal(typeof option.label, 'string');
    assert.ok(option.label.trim().length > 0, `${option.value} has no manifest label`);
  }

  for (const locale of ['ru', 'en']) {
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'i18n', `${locale}.json`), 'utf8'));
    for (const key of requiredKeys) {
      assert.equal(typeof catalog[key], 'string', `${locale}.json is missing ${key}`);
    }
    for (const key of [...qmlObjectKeys('marketLabels'), ...qmlObjectKeys('marketFullLabels')]) {
      assert.equal(typeof catalog[key], 'string', `${locale}.json is missing ${key}`);
    }
  }
});
