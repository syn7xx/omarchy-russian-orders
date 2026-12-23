'use strict';

const { TIMEOUTS } = require('../../lib/constants');

const MARKET_ID = 'ozon';
const LABEL = 'Ozon';
const SITE = 'https://www.ozon.ru';
const ORDERLIST_PATH = '/my/orderlist';
const ORDERLIST_URL = `${SITE}${ORDERLIST_PATH}`;
const DETAILS_URL = `${SITE}/my/orderdetails/`;
const API_PATH = '/api/composer-api.bx/page/json/v2';
const API_URL = `${API_PATH}?url=${encodeURIComponent(ORDERLIST_PATH)}`;
const COOKIE_URL = `${SITE}/`;
const USER_COOKIE = '__Secure-user-id';
const ANTIBOT_HEADER = 'ozon-antibot';
const ANTIBOT_HEADER_VALUE = '1';
const REQUEST_HEADERS = Object.freeze({
  accept: 'application/json',
  'x-o3-app-name': 'dweb_client',
});
const WIDGET_PREFIX = 'orderList';
const TAG_STATUS = 'tileStatus';
const TAG_PRICE = 'payMoney';
const TAG_EXPIRATION = 'postingPvzExpiration';
const ANONYMOUS_MARKER = 'profileMenuAnonymous';
const DEFAULT_STATUS = 'Активный заказ';
const DEFAULT_TITLE = 'Заказ Ozon';
const ORDER_LINK_RE = /[?&]order(?:Number)?=(\d{6,}-\d{3,})/i;
const POSTING_LINK_RE = /[?&]postingId=(\d+)/;
const TERMINAL_STATUS_RE = /^(получен|отменен|отменён)/i;
const READY_RE = /можно забирать|готов к выдаче|ожидает в пункте|прибыл в пункт|готов к получению|жд[её]т вас|можно получить/i;
const ANTIBOT_TEXT_RE = /abt-challenge|incidentId|нет соединения/i;
const NO_CONNECTION_RE = /нет соединения/i;
const CHALLENGE_URL_RE = /challenge|antibot|проверк/i;
const LOGIN_PAGE_RE = /ozonid|login|auth/i;
const LOGIN_WIDGET_RE = /ozonid|loginForm|authForm|signIn/i;
const TRAILING_ARROW_RE = /\s*[>›»]\s*$/;
const MAX_DIAG_TEXT = 400;
const ANTIBOT_RETRY_DELAY_MS = TIMEOUTS.ANTIBOT_RETRY_MS;
const FETCH_TIMEOUT_MS = TIMEOUTS.FETCH_MS;

module.exports = {
  MARKET_ID,
  LABEL,
  SITE,
  ORDERLIST_PATH,
  ORDERLIST_URL,
  DETAILS_URL,
  API_URL,
  COOKIE_URL,
  USER_COOKIE,
  ANTIBOT_HEADER,
  ANTIBOT_HEADER_VALUE,
  REQUEST_HEADERS,
  WIDGET_PREFIX,
  TAG_STATUS,
  TAG_PRICE,
  TAG_EXPIRATION,
  ANONYMOUS_MARKER,
  DEFAULT_STATUS,
  DEFAULT_TITLE,
  ORDER_LINK_RE,
  POSTING_LINK_RE,
  TERMINAL_STATUS_RE,
  READY_RE,
  ANTIBOT_TEXT_RE,
  NO_CONNECTION_RE,
  CHALLENGE_URL_RE,
  LOGIN_PAGE_RE,
  LOGIN_WIDGET_RE,
  TRAILING_ARROW_RE,
  MAX_DIAG_TEXT,
  ANTIBOT_RETRY_DELAY_MS,
  FETCH_TIMEOUT_MS,
};
