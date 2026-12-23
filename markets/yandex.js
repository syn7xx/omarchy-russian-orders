'use strict';

const {
  MARKET_ID,
  LABEL,
  LABELS,
  ORDERS_PAGE,
} = require('./yandex/constants');
const { parseYandexOrders } = require('./yandex/parse');
const { interpretYandexResult } = require('./yandex/interpret');
const { read } = require('./yandex/read');

module.exports = {
  id: MARKET_ID,
  label: LABEL,
  labels: LABELS,
  loginUrl: ORDERS_PAGE,
  parse: parseYandexOrders,
  interpret: interpretYandexResult,
  read,
};
