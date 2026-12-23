'use strict';

const {
  MARKET_ID,
  LABEL,
  PURCHASES_URL,
} = require('./wildberries/constants');
const { parseWildberriesOrders } = require('./wildberries/parse');
const { interpretWildberriesResult } = require('./wildberries/interpret');
const { read } = require('./wildberries/read');

module.exports = {
  id: MARKET_ID,
  label: LABEL,
  loginUrl: PURCHASES_URL,
  parse: parseWildberriesOrders,
  interpret: interpretWildberriesResult,
  read,
};
