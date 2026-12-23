'use strict';

const { HTTP, LIMITS, NETWORK_STATUS, TIMEOUTS } = require('../../lib/constants');

const MARKET_ID = 'wildberries';
const LABEL = 'WB';
const SITE = 'https://www.wildberries.ru';
const HOME_URL = `${SITE}/`;
const PURCHASES_URL = `${SITE}/lk/mypurchases`;
const ACTIVE_ORDERS_PAGE = `${SITE}/lk/myorders/active`;
const MAX_ORDERS = LIMITS.MAX_ORDERS_PER_MARKET;
const ORDER_PAGE_LIMIT = MAX_ORDERS;
const EXCLUDED_DELIVERY_TYPES = '777,778';
const ORDERS_API = `https://wbxoofex.wildberries.ru/api/v2/orders?limit=${ORDER_PAGE_LIMIT}&exclude_delivery_types=${encodeURIComponent(EXCLUDED_DELIVERY_TYPES)}&exclude_b2b=true&offset=0`;
const STATUSES_API = 'https://wbx-status-tracker.wildberries.ru/api/v5/statuses';
const STATUS_API_LANG = 'ru';
const TOKEN_STORAGE_KEY = 'wbx__tokenData';
const SESSION_STORAGE_KEY = 'wbx__sessionID';
const POINTS_STORAGE_PREFIX = 'wb_delivery-points';
const DELIVERY_POINT_SECTIONS = Object.freeze(['self', 'courier']);
const WB_ANTIBOT_STATUS = 498;
const ANTIBOT_RESOURCE_PATTERN = '__wbaas/challenges/antibot/api/v1/create-token';
const ANTIBOT_TITLE_RE = /проверк|challenge/i;
const READY_RE = /приходите за товаром|готов к получению|можно забрать|ожидает в пункте|прибыл в пункт|готов к выдаче/i;
const DEFAULT_PRODUCT_TITLE = 'Товар';
const DEFAULT_STATUS = 'Активный заказ';
const DEFAULT_ORDER_PREFIX = 'Заказ';
const ID_PREFIX = 'wb';
const ANTIBOT_SETTLE_MS = 1500;
const MAX_DIAG_TEXT = LIMITS.MAX_ERROR_TEXT;
const BROWSER_CONFIG = Object.freeze({
  ordersUrl: ORDERS_API,
  statusesApi: STATUSES_API,
  siteUrl: SITE,
  tokenKey: TOKEN_STORAGE_KEY,
  sessionKey: SESSION_STORAGE_KEY,
  pointsPrefix: POINTS_STORAGE_PREFIX,
  pointSections: DELIVERY_POINT_SECTIONS,
  statusLang: STATUS_API_LANG,
  fetchTimeoutMs: TIMEOUTS.FETCH_MS,
  httpOk: HTTP.OK,
  httpUnauthorized: HTTP.UNAUTHORIZED,
  httpBadGateway: HTTP.BAD_GATEWAY,
  statusApiFailed: NETWORK_STATUS.STATUS_API_FAILED,
  requestFailed: NETWORK_STATUS.REQUEST_FAILED,
  errorSlice: MAX_DIAG_TEXT,
});

module.exports = {
  MARKET_ID,
  LABEL,
  SITE,
  HOME_URL,
  PURCHASES_URL,
  ACTIVE_ORDERS_PAGE,
  MAX_ORDERS,
  ORDERS_API,
  STATUSES_API,
  WB_ANTIBOT_STATUS,
  ANTIBOT_RESOURCE_PATTERN,
  ANTIBOT_TITLE_RE,
  READY_RE,
  DEFAULT_PRODUCT_TITLE,
  DEFAULT_STATUS,
  DEFAULT_ORDER_PREFIX,
  ID_PREFIX,
  ANTIBOT_SETTLE_MS,
  BROWSER_CONFIG,
};
