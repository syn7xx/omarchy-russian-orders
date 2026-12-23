'use strict';

const {
  MARKET_ID,
  LABEL,
  ORDERLIST_URL,
} = require('./ozon/constants');
const { parseOzonOrders } = require('./ozon/parse');
const { interpretOzonResult } = require('./ozon/interpret');
const { read } = require('./ozon/read');

module.exports = {
  id: MARKET_ID,
  label: LABEL,
  loginUrl: ORDERLIST_URL,
  parse: parseOzonOrders,
  interpret: interpretOzonResult,
  read,
};
