'use strict';

process.env.TZ = 'UTC';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  MARKET_IDS,
  normalizeMarkets,
  marketsFromArgs,
} = require('../markets');
const ozon = require('../markets/ozon.js');
const wildberries = require('../markets/wildberries.js');
const avito = require('../markets/avito.js');
const yandex = require('../markets/yandex.js');
const { loginTargets, parsePollOptions } = require('../orders.js');
const { neutralizeNotificationText } = require('../lib/notify.js');

test('parseOzonOrders keeps active rows, reads product, pickup and deadline', () => {
  const pageData = {
    widgetStates: {
      'orderList-1': JSON.stringify({
        ordersV2: [
          {
            leftBlock: {
              title: { text: 'Пункт выдачи, Тверская 1' },
              subtitle: { text: 'Сегодня до 21:00' },
              textIcon: {
                text: {
                  text: 'Можно забирать',
                  testInfo: { automatizationId: 'tileStatus' },
                },
              },
            },
            rightBlock: {
              products: {
                products: [
                  {
                    title: { name: { text: 'Наушники <b>X</b>' } },
                    image: {
                      productMedia: {
                        common: { action: { link: '/my/orderdetails/?order=111111-0001' } },
                      },
                    },
                    expiry: {
                      text: {
                        text: 'Хранится до 25.12',
                        testInfo: { automatizationId: 'postingPvzExpiration' },
                      },
                    },
                  },
                  {
                    title: { name: { text: 'Чехол' } },
                    image: {
                      productMedia: {
                        common: { action: { link: '/my/orderdetails/?order=111111-0001' } },
                      },
                    },
                  },
                ],
              },
            },
          },
          {
            leftBlock: {
              textIcon: {
                text: { text: 'Получен 11 августа', testInfo: { automatizationId: 'tileStatus' } },
              },
            },
            rightBlock: { products: { products: [] } },
          },
          {
            leftBlock: {
              title: { text: 'Курьер' },
              subtitle: { text: 'Завтра' },
              textIcon: {
                text: { text: 'В пути', testInfo: { automatizationId: 'tileStatus' } },
              },
            },
            rightBlock: { products: { products: [] } },
          },
        ],
      }),
    },
  };

  const orders = ozon.parse(pageData, Date.parse('2026-12-23T10:00:00.000Z'));
  assert.equal(orders.length, 2);

  assert.equal(orders[0].id, 'ozon-111111-0001');
  assert.equal(orders[0].title, 'Наушники <b>X</b> +1');
  assert.equal(orders[0].status, 'Можно забирать');
  assert.equal(orders[0].ready, true);
  assert.equal(orders[0].orderNumber, '111111-0001');
  assert.equal(orders[0].url, 'https://www.ozon.ru/my/orderdetails/?orderNumber=111111-0001');
  assert.match(orders[0].detail, /2 шт\./);
  assert.match(orders[0].detail, /Пункт выдачи, Тверская 1/);
  assert.match(orders[0].detail, /Сегодня до 21:00/);
  assert.match(orders[0].detail, /Хранится до 25\.12/);
  assert.equal(orders[0].deadlineAt, '2026-12-25T23:59:59.000Z');

  assert.equal(orders[1].title, 'Курьер');
  assert.equal(orders[1].status, 'В пути');
  assert.equal(orders[1].ready, false);
  assert.match(orders[1].detail, /Завтра/);
});

test('parseOzonOrders reads orderNumber links, sums prices and strips caption arrows', () => {
  const pageData = {
    widgetStates: {
      'orderList-1': JSON.stringify({
        ordersV2: [
          {
            leftBlock: {
              subtitle: { text: 'Пункт Ozon: Пример, 1' },
              textIcon: { text: { text: 'Доставим сегодня', testInfo: { automatizationId: 'tileStatus' } } },
            },
            rightBlock: {
              products: {
                products: [
                  {
                    image: { productMedia: { common: { action: { link: '/my/orderdetails/?orderNumber=11728532-0401&postingId=1' } } } },
                    price: { price: [{ text: '717 ₽' }], testInfo: { automatizationId: 'payMoney' } },
                    caption: { text: 'В\u00a0пути\u00a0>', testInfo: { automatizationId: 'postingPvzExpiration' } },
                  },
                  {
                    image: { productMedia: { common: { action: { link: '/my/orderdetails/?orderNumber=11728532-0401&postingId=2' } } } },
                    price: { price: [{ text: '1\u00a0283 ₽' }], testInfo: { automatizationId: 'payMoney' } },
                  },
                ],
              },
            },
          },
        ],
      }),
    },
  };
  const orders = ozon.parse(pageData);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].orderNumber, '11728532-0401');
  assert.equal(orders[0].title, 'Заказ 11728532-0401');
  assert.equal(orders[0].price, '2 000 ₽');
  assert.equal(orders[0].id, 'ozon-11728532-0401-1-2');
  assert.equal(orders[0].url, 'https://www.ozon.ru/my/orderdetails/?orderNumber=11728532-0401&postingId=1');
  assert.match(orders[0].detail, /2 шт\./);
  assert.match(orders[0].detail, /Пункт Ozon: Пример, 1/);
  assert.match(orders[0].detail, /В пути$/);
});

test('parseWildberriesOrders picks the ready item, address and storage deadline', () => {
  const expiry = Date.UTC(2026, 11, 25, 12, 0, 0) / 1000;
  const expected = Date.UTC(2026, 11, 28, 12, 0, 0) / 1000;
  const orders = wildberries.parse(
    [
      {
        id: 987654,
        rids: [
          { uid: 'u1', brand: 'Brand', name: 'Куртка', dst_office_id: 42, delivery_time: expected },
          { uid: 'u2', brand: 'Brand', name: 'Шарф', dst_office_id: 42, expiry_dt: expiry },
        ],
      },
    ],
    {
      u1: [{ date: '2026-12-20T10:00:00.000Z', status: 'В пути', place: 'Склад' }],
      u2: [{ date: '2026-12-22T10:00:00.000Z', status: 'Приходите за товаром', place: 'ПВЗ' }],
    },
    { 42: { address: 'ПВЗ, ул. Пример, 1' } },
  );

  assert.equal(orders.length, 1);
  assert.equal(orders[0].id, 'wb-987654');
  assert.equal(orders[0].title, 'Brand Куртка +1');
  assert.equal(orders[0].status, 'Приходите за товаром');
  assert.equal(orders[0].ready, true);
  assert.match(orders[0].detail, /2 шт\./);
  assert.match(orders[0].detail, /ПВЗ, ул\. Пример, 1/);
  assert.match(orders[0].detail, /до 25\.12/);
  assert.equal(orders[0].deadlineAt, '2026-12-25T12:00:00.000Z');
});

test('parseWildberriesOrders shows expected delivery for an order in transit', () => {
  const expected = Date.UTC(2026, 11, 28, 12, 0, 0) / 1000;
  const orders = wildberries.parse(
    [{ id: 1, rids: [{ uid: 'u1', name: 'Книга', delivery_time: expected }] }],
    { u1: [{ date: '2026-12-20T10:00:00.000Z', status: 'В пути', place: 'Склад' }] },
    {},
  );
  assert.equal(orders[0].ready, false);
  assert.match(orders[0].detail, /ожидается 28\.12/);
});

test('parseAvitoOrders keeps active orders, marks pickup-ready and skips finished ones', () => {
  const orders = avito.parse({
    hasMore: false,
    orders: [
      {
        orderId: '70000000162810840',
        imgSet: [{ src: 'https://img.avito.st/1.jpg', alt: 'Наушники беспроводные' }],
        status: { value: 'delivered_in_pvz', label: 'Доставлен в пункт выдачи' },
        cost: { total: 4990 },
        totalItemsCount: 1,
        provider: { label: 'СДЭК', trackingNumber: '1234567890' },
        delivery: { address: 'ПВЗ, ул. Тверская, 1', expiresAt: '2026-12-25T12:00:00.000Z' },
      },
      {
        orderId: '70000000162810841',
        imgSet: [{ alt: 'Куртка зимняя' }],
        status: { value: 'in_transit', label: 'В пути' },
        cost: { total: '8 990 ₽' },
        totalItemsCount: 2,
        provider: { label: 'Почта России', trackingNumber: '987654321' },
      },
      {
        orderId: '70000000162810842',
        imgSet: [{ alt: 'Старый заказ' }],
        status: { value: 'finished', label: 'Завершён' },
      },
    ],
  });

  assert.equal(orders.length, 2);
  assert.equal(orders[0].id, 'avito-70000000162810840');
  assert.equal(orders[0].title, 'Наушники беспроводные');
  assert.equal(orders[0].status, 'Доставлен в пункт выдачи');
  assert.equal(orders[0].price, '4 990 ₽');
  assert.equal(orders[0].ready, true);
  assert.equal(orders[0].url, 'https://www.avito.ru/orders/70000000162810840');
  assert.match(orders[0].detail, /ПВЗ, ул\. Тверская, 1/);
  assert.match(orders[0].detail, /СДЭК/);
  assert.match(orders[0].detail, /до 25\.12/);
  assert.equal(orders[0].deadlineAt, '2026-12-25T12:00:00.000Z');

  assert.equal(orders[1].id, 'avito-70000000162810841');
  assert.equal(orders[1].title, 'Куртка зимняя +1');
  assert.equal(orders[1].status, 'В пути');
  assert.equal(orders[1].price, '8 990 ₽');
  assert.equal(orders[1].ready, false);
  assert.match(orders[1].detail, /2 шт\./);
  assert.match(orders[1].detail, /Почта России/);
});

test('parseAvitoOrders falls back to order id and order url', () => {
  const orders = avito.parse([
    {
      orderId: 'deliveryC2C-500',
      status: { value: 'waiting_shipment', label: 'Ожидает отправки' },
      cost: 1290,
      url: '/orders/deliveryC2C-500',
    },
  ]);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].title, 'Заказ deliveryC2C-500');
  assert.equal(orders[0].price, '1 290 ₽');
  assert.equal(orders[0].url, 'https://www.avito.ru/orders/deliveryC2C-500');
});

test('parseAvitoOrders formats text and numeric deadlines without doubling "до"', () => {
  const orders = avito.parse([
    {
      orderId: '1',
      status: { value: 'delivered_in_pvz', label: 'Доставлен в пункт выдачи' },
      delivery: { address: 'ПВЗ', expiresAt: 'до 25.12' },
    },
    {
      orderId: '2',
      status: { value: 'delivered_in_pvz', label: 'Доставлен в пункт выдачи' },
      delivery: { address: 'ПВЗ', expiresAt: '2026-12-26T12:00:00.000Z' },
    },
    {
      orderId: '3',
      status: { value: 'delivered_in_pvz', label: 'Доставлен в пункт выдачи' },
      delivery: { address: 'ПВЗ', expiresAt: 1798300000 },
    },
    {
      orderId: '4',
      status: { value: 'delivered_in_pvz', label: 'Доставлен в пункт выдачи' },
      delivery: { address: 'ПВЗ', expiresAt: '2026-12-25' },
    },
  ]);
  assert.match(orders[0].detail, /до 25\.12/);
  assert.doesNotMatch(orders[0].detail, /до до/);
  assert.match(orders[1].detail, /до 26\.12/);
  assert.match(orders[2].detail, /до \d{2}\.\d{2}/);
  assert.match(orders[3].detail, /до 25\.12/);
});

test('date-only Avito deadlines do not shift in negative UTC offsets', () => {
  const script = `
    const avito = require('./markets/avito.js');
    const orders = avito.parse([{
      orderId: '1',
      status: { value: 'delivered_in_pvz', label: 'Доставлен в пункт выдачи' },
      delivery: { address: 'ПВЗ', expiresAt: '2026-12-25' }
    }]);
    process.stdout.write(orders[0].detail);
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, { TZ: 'America/New_York' }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /до 25\.12/);
});

test('parseOzonOrders uses postingId as fallback row key', () => {
  const pageData = {
    widgetStates: {
      'orderList-1': JSON.stringify({
        ordersV2: [{
          leftBlock: {
            textIcon: { text: { text: 'В пути', testInfo: { automatizationId: 'tileStatus' } } },
          },
          rightBlock: {
            products: {
              products: [{
                title: { name: { text: 'Товар' } },
                image: { productMedia: { common: { action: { link: '/my/orderdetails/?postingId=555' } } } },
              }],
            },
          },
        }],
      }),
    },
  };
  const orders = ozon.parse(pageData);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].id, 'ozon-555');
});

test('interpretAvitoResult rejects incomplete pagination instead of returning partial orders', () => {
  const result = {
    pageUrl: 'https://www.avito.ru/orders/purchases',
    pageTitle: 'Заказы',
    first: { status: 200, json: { orders: [], hasMore: true }, text: '{}' },
    orders: [{ orderId: '1', status: { value: 'in_transit', label: 'В пути' } }],
    complete: false,
    failed: { status: 502, text: '' },
  };
  assert.throws(() => avito.interpret(result), /avito_http_502/);
  assert.throws(
    () => avito.interpret(Object.assign({}, result, { failed: { status: 0, text: 'timeout' } })),
    /avito_network/,
  );
  assert.deepEqual(
    avito.interpret(Object.assign({}, result, { complete: true, failed: null, hasMore: false, orders: [] })),
    { needLogin: false, orders: [], truncated: false },
  );
  assert.deepEqual(
    avito.interpret(Object.assign({}, result, { complete: true, failed: null, hasMore: true, orders: [] })),
    { needLogin: false, orders: [], truncated: true },
  );
});

test('interpretOzonResult maps antibot, network, login and HTTP failures', () => {
  assert.throws(() => ozon.interpret({ status: 403, text: '' }), /ozon_antibot/);
  assert.throws(() => ozon.interpret({ status: 307, text: '' }), /ozon_antibot/);
  assert.throws(() => ozon.interpret({ status: 200, text: 'abt-challenge' }), /ozon_antibot/);
  assert.throws(() => ozon.interpret({ status: 0, text: 'TypeError' }), /ozon_network/);
  assert.deepEqual(ozon.interpret({ status: 401, text: '' }), { needLogin: true, orders: [] });
  assert.deepEqual(ozon.interpret({ status: 302, text: '' }), { needLogin: true, orders: [] });
  assert.throws(() => ozon.interpret({ status: 500, text: '' }), /ozon_http_500/);
  assert.deepEqual(
    ozon.interpret({ status: 200, text: JSON.stringify({ widgetStates: { 'profileMenuAnonymous-1': '{}' } }) }),
    { needLogin: true, orders: [] },
  );
  assert.deepEqual(
    ozon.interpret({ status: 200, text: JSON.stringify({ widgetStates: {} }) }),
    { needLogin: false, orders: [] },
  );
});

test('interpretAvitoResult reports mid-pagination 401 as needLogin', () => {
  const result = {
    pageUrl: 'https://www.avito.ru/orders/purchases',
    pageTitle: 'Заказы',
    first: { status: 200, json: { orders: [], hasMore: true }, text: '{}' },
    orders: [{ orderId: '1', status: { value: 'in_transit', label: 'В пути' } }],
    complete: false,
    failed: { status: 401, text: '{"code":401,"message":"user id is missing"}' },
  };
  assert.deepEqual(avito.interpret(result), { needLogin: true, orders: [] });
});

test('interpretWildberriesResult fails when the status tracker failed', () => {
  assert.throws(
    () => wildberries.interpret({ status: 590, text: 'statuses_http_502' }),
    /wildberries_network/,
  );
  assert.deepEqual(wildberries.interpret({ status: 401 }), { needLogin: true, orders: [] });
  assert.deepEqual(wildberries.interpret({ status: 200, orders: [], statuses: {}, points: {} }), {
    needLogin: false,
    orders: [],
    truncated: false,
  });
  const many = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, rids: [] }));
  assert.equal(
    wildberries.interpret({ status: 200, orders: many, statuses: {}, points: {} }).truncated,
    true,
  );
});

test('parsePollOptions reads --interval and --force', () => {
  assert.deepEqual(parsePollOptions([]), { force: false, intervalMin: 0 });
  assert.deepEqual(parsePollOptions(['--interval', '30']), { force: false, intervalMin: 30 });
  assert.deepEqual(parsePollOptions(['--interval=0', '--force']), { force: true, intervalMin: 0 });
  assert.deepEqual(parsePollOptions(['--interval', 'nope']), { force: false, intervalMin: 0 });
  assert.deepEqual(parsePollOptions(['--interval', '--force']), { force: true, intervalMin: 0 });
  assert.deepEqual(parsePollOptions(['--interval', '30', '--force']), { force: true, intervalMin: 30 });
});

test('loginTargets skips marketplaces that are already signed in', () => {
  const state = {
    providers: {
      ozon: { ok: true, needLogin: false, error: '', count: 2 },
      wildberries: { ok: true, needLogin: true, error: '', count: 0 },
      avito: { ok: false, needLogin: false, error: 'avito_antibot', count: 1 },
    },
  };
  assert.deepEqual(loginTargets(['ozon', 'wildberries', 'avito'], state), ['wildberries', 'avito']);
  assert.deepEqual(loginTargets(['ozon'], state), []);
  assert.deepEqual(loginTargets(['ozon', 'avito'], { providers: {} }), ['ozon', 'avito']);
});

test('notification text neutralizes markup, control characters and option-like prefixes', () => {
  const value = 'Заказ <img src="https://example.invalid/x"> & "test"\u0007';
  const safe = neutralizeNotificationText(value);
  assert.equal(safe, 'Заказ &lt;img src="https://example.invalid/x"&gt; &amp; "test"');
  assert.equal(neutralizeNotificationText('a'.repeat(300)).length, 180);
  assert.equal(neutralizeNotificationText('--icon=foo').startsWith('-'), false);
  assert.equal(neutralizeNotificationText('--urgency=critical').startsWith('-'), false);
});

test('parseYandexOrders keeps active orders, product, pickup and deadline', () => {
  const rich = (value) => [{ type: 'TEXT', value }];
  const payload = {
    result: {
      data: {
        ordersGroups: [
          {
            id: 'group-1',
            title: rich('Заказ № 12345678'),
            subtitle1: rich('Оформлен 20 декабря'),
            orders: [
              {
                id: 12345678,
                title: rich('Доставлен в пункт выдачи'),
                subtitle1: rich('Пункт выдачи: Москва, ул. Тверская, 1'),
                subtitle2: rich('Заберите до 25 декабря'),
                items: [
                  { title: rich('Наушники беспроводные'), subtitle: rich('1 шт. · 4 990 ₽') },
                  { title: rich('Чехол'), subtitle: rich('1 шт.') },
                ],
              },
              {
                id: 12345679,
                title: rich('В пути'),
                subtitle1: rich('Ожидается 28 декабря'),
                items: [{ title: rich('Книга') }],
              },
              {
                id: 12345680,
                title: rich('Получен'),
                items: [{ title: rich('Старый заказ') }],
              },
            ],
          },
        ],
      },
    },
  };

  const orders = yandex.parse(payload, Date.parse('2026-12-23T10:00:00.000Z'));
  assert.equal(orders.length, 2);
  assert.equal(orders[0].market, 'yandex');
  assert.equal(orders[0].id, 'yandex-12345678');
  assert.equal(orders[0].title, 'Наушники беспроводные +1');
  assert.equal(orders[0].status, 'Доставлен в пункт выдачи');
  assert.equal(orders[0].ready, true);
  assert.equal(orders[0].price, '4 990 ₽');
  assert.equal(orders[0].orderNumber, '12345678');
  assert.equal(orders[0].url, 'https://market.yandex.ru/my/order/12345678');
  assert.match(orders[0].detail, /Пункт выдачи: Москва, ул\. Тверская, 1/);
  assert.match(orders[0].detail, /Заберите до 25 декабря/);
  assert.equal(orders[0].deadlineAt, '2026-12-25T23:59:59.000Z');

  assert.equal(orders[1].id, 'yandex-12345679');
  assert.equal(orders[1].title, 'Книга');
  assert.equal(orders[1].status, 'В пути');
  assert.equal(orders[1].ready, false);
  assert.match(orders[1].detail, /Ожидается 28 декабря/);
  assert.equal(orders[1].deadlineAt, '');
});

test('parseYandexOrders reads status from the group and order id from an action', () => {
  const rich = (value) => [{ type: 'TEXT', value }];
  const orders = yandex.parse({
    ordersGroups: [
      {
        id: 'group-2',
        title: rich('Готов к получению'),
        orders: [
          {
            title: rich('Заказ № 555'),
            onClick: { name: 'SHOW_ORDER', params: { orderId: 987654 } },
            items: [],
          },
        ],
      },
    ],
  });
  assert.equal(orders.length, 1);
  assert.equal(orders[0].id, 'yandex-987654');
  assert.equal(orders[0].title, 'Заказ 987654');
  assert.equal(orders[0].status, 'Готов к получению');
  assert.equal(orders[0].ready, true);
  assert.equal(orders[0].url, 'https://market.yandex.ru/my/order/987654');
});

test('interpretYandexResult maps login, antibot, network and HTTP failures', () => {
  assert.deepEqual(yandex.interpret({ needLogin: true, status: 401, text: '', groups: [] }), {
    needLogin: true,
    orders: [],
  });
  assert.deepEqual(yandex.interpret({ status: 401, text: '', groups: [] }), { needLogin: true, orders: [] });
  assert.throws(() => yandex.interpret({ status: 0, text: 'timeout' }), /yandex_network/);
  assert.throws(() => yandex.interpret({ status: 403, text: '' }), /yandex_antibot/);
  assert.throws(() => yandex.interpret({ status: 429, text: '' }), /yandex_antibot/);
  assert.throws(() => yandex.interpret({ status: 500, text: '' }), /yandex_http_500/);
  assert.throws(
    () => yandex.interpret({ status: 200, pageTitle: 'Подтвердите, что вы не робот' }),
    /yandex_antibot/,
  );
  assert.deepEqual(
    yandex.interpret({ status: 200, text: JSON.stringify({ error: { status: 401, message: 'unauthorized' } }) }),
    { needLogin: true, orders: [] },
  );
  assert.throws(
    () => yandex.interpret({ status: 200, text: JSON.stringify({ error: { status: 500, code: 'APPHOST_ERROR' } }) }),
    /yandex_http_500/,
  );
  assert.deepEqual(
    yandex.interpret({ status: 200, text: JSON.stringify({ result: { data: { ordersGroups: [] } } }) }),
    { needLogin: false, orders: [], truncated: false },
  );
  assert.deepEqual(
    yandex.interpret({ status: 200, groups: [], hasMore: true }),
    { needLogin: false, orders: [], truncated: true },
  );
});

test('avito and yandex read pass browser config as an argument array', async () => {
  const makeBrowser = (result) => ({
    openPage: async () => ({ id: 1 }),
    closePage: async () => {},
    waitFor: async () => true,
    evaluateWithTimeout: async (page, fn, args, timeoutMs) => {
      assert.ok(Array.isArray(args), 'evaluateWithTimeout expects an array of arguments');
      assert.equal(args.length, 1);
      assert.ok(timeoutMs > 0);
      return result;
    },
  });

  const avitoResult = await avito.read(makeBrowser({
    pageUrl: 'https://www.avito.ru/orders/purchases',
    pageTitle: '',
    first: { status: 200, text: '', json: [] },
    orders: [],
    complete: true,
    hasMore: false,
  }));
  assert.deepEqual(avitoResult, { needLogin: false, orders: [], truncated: false });

  const yandexResult = await yandex.read(makeBrowser({
    status: 200,
    pageUrl: 'https://market.yandex.ru/my/orders',
    pageTitle: '',
    groups: [],
    hasMore: false,
  }));
  assert.deepEqual(yandexResult, { needLogin: false, orders: [], truncated: false });
});

test('marketplace registry keeps one adapter per domain', () => {
  assert.deepEqual(MARKET_IDS, ['ozon', 'wildberries', 'avito', 'yandex']);
});

test('normalizeMarkets and marketsFromArgs default to all and accept selected lists', () => {
  assert.deepEqual(normalizeMarkets(undefined), ['ozon', 'wildberries', 'avito', 'yandex']);
  assert.deepEqual(normalizeMarkets([]), ['ozon', 'wildberries', 'avito', 'yandex']);
  assert.deepEqual(normalizeMarkets('ozon'), ['ozon']);
  assert.deepEqual(normalizeMarkets('ozon,unknown,ozon'), ['ozon']);
  assert.deepEqual(normalizeMarkets(['wildberries']), ['wildberries']);
  assert.deepEqual(normalizeMarkets('avito'), ['avito']);
  assert.deepEqual(normalizeMarkets('yandex'), ['yandex']);
  assert.deepEqual(marketsFromArgs([]), ['ozon', 'wildberries', 'avito', 'yandex']);
  assert.deepEqual(marketsFromArgs(['--markets', 'ozon']), ['ozon']);
  assert.deepEqual(marketsFromArgs(['--markets=wildberries']), ['wildberries']);
  assert.deepEqual(marketsFromArgs(['--markets', 'avito']), ['avito']);
  assert.deepEqual(marketsFromArgs(['--markets', 'yandex']), ['yandex']);
  assert.deepEqual(marketsFromArgs(['--markets', '']), ['ozon', 'wildberries', 'avito', 'yandex']);
});
