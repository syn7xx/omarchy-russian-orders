'use strict';

const { HTTP, NETWORK_STATUS } = require('../../lib/constants');
const { needLoginResult, ordersResult, marketError } = require('../../lib/adapter');
const { parseWildberriesOrders } = require('./parse');
const { MARKET_ID, MAX_ORDERS } = require('./constants');

function interpretWildberriesResult(result) {
  if (!result || typeof result !== 'object') throw marketError(MARKET_ID, 'network');
  if (result.status === HTTP.UNAUTHORIZED || result.needLogin) return needLoginResult();
  if (result.status === NETWORK_STATUS.STATUS_API_FAILED
    || result.status === NETWORK_STATUS.REQUEST_FAILED
    || result.status === NETWORK_STATUS.FAILED) {
    throw marketError(MARKET_ID, 'network');
  }
  if (result.status !== HTTP.OK) throw marketError(MARKET_ID, 'http', result.status || 0);

  const rawOrders = Array.isArray(result.orders) ? result.orders : [];
  return ordersResult(
    parseWildberriesOrders(result.orders, result.statuses, result.points),
    Boolean(result.hasMore) || rawOrders.length >= MAX_ORDERS,
  );
}

module.exports = { interpretWildberriesResult };
