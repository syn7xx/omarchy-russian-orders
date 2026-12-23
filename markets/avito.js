'use strict';

const {
  MARKET_ID,
  LABEL,
  LABELS,
  ORDERS_PAGE,
} = require('./avito/constants');
const { parseAvitoOrders } = require('./avito/parse');
const { interpretAvitoResult } = require('./avito/interpret');
const { read } = require('./avito/read');

module.exports = {
  id: MARKET_ID,
  label: LABEL,
  labels: LABELS,
  loginUrl: ORDERS_PAGE,
  parse: parseAvitoOrders,
  interpret: interpretAvitoResult,
  read,
};
