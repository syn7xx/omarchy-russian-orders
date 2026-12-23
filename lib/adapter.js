'use strict';

// Small constructors shared by all marketplace adapters. They keep result
// shapes and error codes consistent across parsers and tests.

function needLoginResult() {
  return { needLogin: true, orders: [] };
}

function ordersResult(orders, truncated) {
  const result = {
    needLogin: false,
    orders: Array.isArray(orders) ? orders : [],
  };
  if (truncated !== undefined) result.truncated = Boolean(truncated);
  return result;
}

function marketError(marketId, kind, detail) {
  const parts = [String(marketId), String(kind)];
  if (detail !== undefined && detail !== null && detail !== '') {
    parts.push(String(detail));
  }
  return new Error(parts.join('_'));
}

module.exports = {
  needLoginResult,
  ordersResult,
  marketError,
};
