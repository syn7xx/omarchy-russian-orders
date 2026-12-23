'use strict';

const { log } = require('../../lib/config');
const { HTTP, LIMITS, NETWORK_STATUS } = require('../../lib/constants');
const { needLoginResult, ordersResult, marketError } = require('../../lib/adapter');
const { parseYandexOrders } = require('./parse');
const {
  MARKET_ID,
  ANTIBOT_TITLE_RE,
  ANTIBOT_URL_RE,
  LOGIN_TEXT_RE,
  ANTIBOT_TEXT_RE,
  ERROR_AUTH_RE,
  ERROR_ANTIBOT_RE,
} = require('./constants');

function interpretYandexResult(result) {
  const res = result && typeof result === 'object' ? result : {};
  const pageTitle = String(res.pageTitle || '');
  const pageUrl = String(res.pageUrl || '');
  if (ANTIBOT_TITLE_RE.test(pageTitle) || ANTIBOT_URL_RE.test(pageUrl)) {
    log(`yandex antibot: url=${pageUrl.slice(0, LIMITS.MAX_LOG_URL)} title=${pageTitle.slice(0, LIMITS.MAX_LOG_TITLE)}`);
    throw marketError(MARKET_ID, 'antibot');
  }
  if (res.needLogin || res.status === HTTP.UNAUTHORIZED) return needLoginResult();
  if (res.status === NETWORK_STATUS.FAILED
    || res.status === NETWORK_STATUS.STATUS_API_FAILED
    || res.status === NETWORK_STATUS.REQUEST_FAILED) {
    throw marketError(MARKET_ID, 'network');
  }
  if (res.status === HTTP.FORBIDDEN || res.status === HTTP.TOO_MANY_REQUESTS) {
    log(`yandex blocked: status=${res.status} url=${pageUrl.slice(0, LIMITS.MAX_LOG_URL)}`);
    throw marketError(MARKET_ID, 'antibot');
  }
  if (res.status !== HTTP.OK) throw marketError(MARKET_ID, 'http', res.status || 0);

  if (!res.failed && Array.isArray(res.groups)) {
    return ordersResult(
      parseYandexOrders({ ordersGroups: res.groups }),
      Boolean(res.hasMore),
    );
  }

  let payload = null;
  try {
    payload = JSON.parse(String(res.text || ''));
  } catch (_) {}
  if (!payload) {
    const text = String(res.text || '');
    if (LOGIN_TEXT_RE.test(text)) return needLoginResult();
    if (ANTIBOT_TEXT_RE.test(text)) throw marketError(MARKET_ID, 'antibot');
    throw marketError(MARKET_ID, 'bad_response');
  }
  if (payload.error) {
    const error = payload.error || {};
    const rawCode = error.status || error.code || 0;
    const code = Number.isFinite(Number(rawCode)) ? Number(rawCode) : 0;
    const message = String(error.message || '');
    if (code === HTTP.UNAUTHORIZED || ERROR_AUTH_RE.test(message)) return needLoginResult();
    if (code === HTTP.FORBIDDEN || code === HTTP.TOO_MANY_REQUESTS || ERROR_ANTIBOT_RE.test(message)) {
      log(`yandex blocked: code=${code} message=${message.slice(0, LIMITS.MAX_LOG_TITLE)}`);
      throw marketError(MARKET_ID, 'antibot');
    }
    throw marketError(MARKET_ID, 'http', code || res.status || 0);
  }
  return ordersResult(parseYandexOrders(payload), false);
}

module.exports = { interpretYandexResult };
