'use strict';

const { HTTP, LIMITS, NETWORK_STATUS, TIMEOUTS } = require('../../lib/constants');

const MARKET_ID = 'yandex';
const LABEL = 'Yandex Market';
const LABELS = Object.freeze({ ru: 'Яндекс Маркет', en: 'Yandex Market' });
const SITE = 'https://market.yandex.ru';
const ORDERS_PATH = '/my/orders?track=menu';
const ORDERS_PAGE = `${SITE}${ORDERS_PATH}`;
const ORDER_URL_PREFIX = `${SITE}/my/order/`;
const ORDERS_API = '/api/web/market.offline.apphost.MarketOfflineApphost/GetOrdersListV2';
const MAX_PAGES = 5;
const PAGE_SIZE = 20;
const PAGE_TAB = 'ACTIVE';
const PAGE_DELAY_MS = 700;
const MAX_UNWRAP_DEPTH = 4;
const MAX_STATUS_LENGTH = 60;
const MAX_DETAIL_LENGTH = LIMITS.MAX_DETAIL;
const DEFAULT_STATUS = 'Активный заказ';
const ORDER_PREFIX = 'Заказ';
const RICH_TEXT_KEYS = Object.freeze(['value', 'text', 'label', 'title', 'name']);
const READY_RE = /готов[а-я]* к (?:выдаче|получению)|можно забрать|можно получить|приходите за товаром|ожидает в пункте|прибыл[а-я]* в пункт|доставлен[а-я]* в (?:пункт|пвз)|заберите/i;
const TERMINAL_RE = /^(?:получен|заверш[её]н|отмен[её]н|возврат|архив|доставлен покупател)/i;
const STATUS_RE = /(?:доставлен|в пути|ожидает|готов[а-я]* к|можно забрать|можно получить|прибыл|собирается|собираем|упакован|отправлен|передан|курьер|оформлен|обрабатыва|в пункте|получен|отмен[её]н|возврат|едет|доставляется|привез[её]м|доставим|задерживается|таможн)/i;
const ORDER_NUMBER_RE = /^заказ\s*№?\s*\d+/i;
const ANTIBOT_TITLE_RE = /captcha|робот|подтвердите/i;
const ANTIBOT_URL_RE = /smartcaptcha|showcaptcha/i;
const LOGIN_TEXT_RE = /login|auth|войдите|авториз/i;
const ANTIBOT_TEXT_RE = /captcha|робот|challenge/i;
const ERROR_AUTH_RE = /unauthor|not authorized|auth|login|session|войдите|авториз/i;
const ERROR_ANTIBOT_RE = /captcha|robot|робот|too many/i;
const DEFAULT_PAGE_ID = 'market:orders';
const DEFAULT_LANG = 'ru';
const CORE_SERVICE = 'mf-offline-desktop';
const APPHOST_TARGET = 'apphost-offline-backends';
const READY_TIMEOUT_MS = 20000;
const BROWSER_CONFIG = Object.freeze({
  api: ORDERS_API,
  pageSize: PAGE_SIZE,
  maxPages: MAX_PAGES,
  tab: PAGE_TAB,
  delayMs: PAGE_DELAY_MS,
  timeoutMs: TIMEOUTS.FETCH_MS,
  maxUnwrapDepth: MAX_UNWRAP_DEPTH,
  maxDiagText: LIMITS.MAX_DIAG_TEXT,
  defaultPageId: DEFAULT_PAGE_ID,
  defaultLang: DEFAULT_LANG,
  coreService: CORE_SERVICE,
  apphostTarget: APPHOST_TARGET,
  httpOk: HTTP.OK,
  badGateway: HTTP.BAD_GATEWAY,
  unauthorized: HTTP.UNAUTHORIZED,
  failedStatus: NETWORK_STATUS.FAILED,
});

module.exports = {
  MARKET_ID,
  LABEL,
  LABELS,
  SITE,
  ORDERS_PATH,
  ORDERS_PAGE,
  ORDER_URL_PREFIX,
  ORDERS_API,
  MAX_PAGES,
  PAGE_SIZE,
  PAGE_TAB,
  PAGE_DELAY_MS,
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
  ANTIBOT_TITLE_RE,
  ANTIBOT_URL_RE,
  LOGIN_TEXT_RE,
  ANTIBOT_TEXT_RE,
  ERROR_AUTH_RE,
  ERROR_ANTIBOT_RE,
  READY_TIMEOUT_MS,
  BROWSER_CONFIG,
};
