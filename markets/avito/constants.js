'use strict';

const { HTTP, LIMITS, NETWORK_STATUS, TIMEOUTS } = require('../../lib/constants');

const MARKET_ID = 'avito';
const LABEL = 'Avito';
const LABELS = Object.freeze({ ru: 'Авито', en: 'Avito' });
const SITE = 'https://www.avito.ru';
const ORDERS_PATH = '/orders/purchases';
const ORDERS_PAGE = `${SITE}${ORDERS_PATH}`;
const ORDERS_API = `${SITE}/web/1/orders`;
const PAGE_SIZE = 20;
const MAX_ORDERS = LIMITS.MAX_ORDERS_PER_MARKET;
const MAX_PAGES = 5;
const PAGE_DELAY_MS = 1000;
const AVITO_BLOCKED_STATUS = 439;
const READY_VALUES = new Set(['delivered_in_pvz', 'ready_for_pickup', 'waiting_pickup']);
const READY_RE = /доставлен[а-я]* в (?:пункт|пвз)|готов[а-я]* к (?:выдаче|получению)|можно забирать|прибыл[а-я]* в пункт|ожидает получения/i;
const TERMINAL_VALUES = /^(?:finished|canceled|cancelled|completed|delivered|archived|closed)$/i;
const TERMINAL_LABELS = /^(?:заверш[её]н|отмен[её]н|получен|доставлен покупател|архив)/i;
const ANTIBOT_TITLE_RE = /доступ ограничен|проблема с ip|проверка безопасности/i;
const ANTIBOT_BODY_RE = /too-many-requests|firewall|доступ с вашего ip/i;
const LOGIN_BODY_RE = /user id is missing|unauthorized|не авториз/i;
const ABSOLUTE_URL_RE = /^https:\/\/www\.avito\.ru\//;
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;
const NUMERIC_TIMESTAMP_RE = /^\d{10,13}$/;
const BEFORE_PREFIX_RE = /^до(?:\s|$)/i;
const DEFAULT_STATUS = 'Активный заказ';
const DEFAULT_ORDER_PREFIX = 'Заказ';
const ID_PREFIX = 'avito';
const TEXT_VALUE_KEYS = Object.freeze(['label', 'title', 'name', 'value', 'address', 'text', 'alt']);
const COST_KEYS = Object.freeze(['total', 'value', 'amount']);
const ADDRESS_PATHS = Object.freeze([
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
]);
const DEADLINE_PATHS = Object.freeze([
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
]);
const ERROR_SLICE = LIMITS.MAX_DIAG_TEXT;
const BROWSER_CONFIG = Object.freeze({
  api: ORDERS_API,
  limit: PAGE_SIZE,
  maxOrders: MAX_ORDERS,
  maxPages: MAX_PAGES,
  pageDelayMs: PAGE_DELAY_MS,
  fetchTimeoutMs: TIMEOUTS.FETCH_MS,
  httpOk: HTTP.OK,
  failedStatus: NETWORK_STATUS.FAILED,
  errorSlice: ERROR_SLICE,
});

module.exports = {
  MARKET_ID,
  LABEL,
  LABELS,
  SITE,
  ORDERS_PAGE,
  ORDERS_API,
  PAGE_SIZE,
  MAX_ORDERS,
  MAX_PAGES,
  PAGE_DELAY_MS,
  AVITO_BLOCKED_STATUS,
  READY_VALUES,
  READY_RE,
  TERMINAL_VALUES,
  TERMINAL_LABELS,
  ANTIBOT_TITLE_RE,
  ANTIBOT_BODY_RE,
  LOGIN_BODY_RE,
  ABSOLUTE_URL_RE,
  DATE_ONLY_RE,
  ISO_DATE_RE,
  NUMERIC_TIMESTAMP_RE,
  BEFORE_PREFIX_RE,
  DEFAULT_STATUS,
  DEFAULT_ORDER_PREFIX,
  ID_PREFIX,
  TEXT_VALUE_KEYS,
  COST_KEYS,
  ADDRESS_PATHS,
  DEADLINE_PATHS,
  BROWSER_CONFIG,
};
