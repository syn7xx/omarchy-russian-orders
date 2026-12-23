'use strict';

const { HTTP, NETWORK_STATUS } = require('../../lib/constants');
const { needLoginResult, ordersResult, marketError } = require('../../lib/adapter');
const { parseOzonOrders, findWidget } = require('./parse');
const {
  MARKET_ID,
  WIDGET_PREFIX,
  ANONYMOUS_MARKER,
  ANTIBOT_HEADER_VALUE,
  ANTIBOT_TEXT_RE,
  LOGIN_PAGE_RE,
  LOGIN_WIDGET_RE,
} = require('./constants');

function tryParseOzon(result) {
  if (!result || result.status !== HTTP.OK) return null;
  try {
    return JSON.parse(result.text);
  } catch (_) {
    return null;
  }
}

function isOzonAntibot(result, parsed) {
  if (!result || typeof result !== 'object') return false;
  return result.status === HTTP.FORBIDDEN
    || result.status === HTTP.TEMPORARY_REDIRECT
    || result.antibot === ANTIBOT_HEADER_VALUE
    || Boolean(parsed && (parsed.challengeURL || parsed.captchaURL || parsed.incidentId))
    || ANTIBOT_TEXT_RE.test(String(result.text || ''));
}

function interpretOzonResult(result) {
  const res = result && typeof result === 'object' ? result : {};
  const parsed = tryParseOzon(res);
  if (isOzonAntibot(res, parsed)) throw marketError(MARKET_ID, 'antibot');

  if (!parsed) {
    if (res.status === NETWORK_STATUS.FAILED) throw marketError(MARKET_ID, 'network');
    const text = String(res.text || '');
    if ((res.status === HTTP.OK && LOGIN_PAGE_RE.test(text))
      || res.status === HTTP.UNAUTHORIZED || res.status === HTTP.MOVED) {
      return needLoginResult();
    }
    throw marketError(MARKET_ID, 'http', res.status);
  }

  const serialized = JSON.stringify(parsed.widgetStates || {});
  if (serialized.includes(ANONYMOUS_MARKER)) return needLoginResult();

  const widget = findWidget(parsed, WIDGET_PREFIX);
  if (!widget) {
    if (LOGIN_WIDGET_RE.test(serialized)) return needLoginResult();
    return ordersResult([]);
  }
  return ordersResult(parseOzonOrders(parsed));
}

module.exports = {
  tryParseOzon,
  isOzonAntibot,
  interpretOzonResult,
};
