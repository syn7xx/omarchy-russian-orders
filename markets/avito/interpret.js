'use strict';

const { log } = require('../../lib/config');
const { HTTP, LIMITS, NETWORK_STATUS } = require('../../lib/constants');
const { needLoginResult, ordersResult, marketError } = require('../../lib/adapter');
const { parseAvitoOrders } = require('./parse');
const {
  MARKET_ID,
  AVITO_BLOCKED_STATUS,
  ANTIBOT_TITLE_RE,
  ANTIBOT_BODY_RE,
  LOGIN_BODY_RE,
} = require('./constants');

function isAntibotStatus(status) {
  return status === HTTP.TOO_MANY_REQUESTS || status === AVITO_BLOCKED_STATUS;
}

function isAntibotJson(json) {
  return Boolean(json && (Number(json.code) === HTTP.TOO_MANY_REQUESTS || json['too-many-requests']));
}

function interpretAvitoResult(result) {
  const first = (result && result.first) || {};
  const status = Number(first.status) || 0;
  const body = String(first.text || '');
  const json = first.json;
  const pageUrl = String((result && result.pageUrl) || '');
  const pageTitle = String((result && result.pageTitle) || '');
  const pageBlocked = ANTIBOT_TITLE_RE.test(pageTitle);
  const logBlocked = () => log(
    `avito blocked: status=${status} url=${pageUrl.slice(0, LIMITS.MAX_LOG_URL)} title=${pageTitle.slice(0, LIMITS.MAX_LOG_TITLE)}`,
  );

  if (isAntibotStatus(status) || isAntibotJson(json) || ANTIBOT_BODY_RE.test(body)) {
    logBlocked();
    throw marketError(MARKET_ID, 'antibot');
  }
  if (status === HTTP.UNAUTHORIZED || (json && Number(json.code) === HTTP.UNAUTHORIZED) || LOGIN_BODY_RE.test(body)) {
    return needLoginResult();
  }
  if (status === NETWORK_STATUS.FAILED) throw marketError(MARKET_ID, 'network');
  if (status !== HTTP.OK || !json) {
    if (pageBlocked) {
      logBlocked();
      throw marketError(MARKET_ID, 'antibot');
    }
    throw marketError(MARKET_ID, 'http', status || 0);
  }
  if (json.code && Number(json.code) >= 400) throw marketError(MARKET_ID, 'http', json.code);

  if (result && result.complete === false) {
    const failure = result.failed || {};
    const failureStatus = Number(failure.status) || 0;
    const failureText = String(failure.text || '');
    if (isAntibotStatus(failureStatus) || ANTIBOT_BODY_RE.test(failureText)) {
      log(`avito blocked on next page: status=${failureStatus}`);
      throw marketError(MARKET_ID, 'antibot');
    }
    if (failureStatus === HTTP.UNAUTHORIZED || LOGIN_BODY_RE.test(failureText)) {
      return needLoginResult();
    }
    if (failureStatus === NETWORK_STATUS.FAILED) throw marketError(MARKET_ID, 'network');
    throw marketError(MARKET_ID, 'http', failureStatus || 0);
  }

  return ordersResult(
    parseAvitoOrders((result && result.orders) || []),
    Boolean(result && result.hasMore),
  );
}

module.exports = { interpretAvitoResult };
