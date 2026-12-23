'use strict';

const { CLI } = require('../lib/constants');
const ozon = require('./ozon');
const wildberries = require('./wildberries');
const avito = require('./avito');
const yandex = require('./yandex');

const MARKETS = [ozon, wildberries, avito, yandex];
const MARKET_IDS = MARKETS.map((market) => market.id);
const MARKET_BY_ID = Object.fromEntries(MARKETS.map((market) => [market.id, market]));
const MARKETS_PREFIX = `${CLI.MARKETS}=`;
const MARKETS_SPLIT_RE = /[,\s]+/;

function normalizeMarkets(value) {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string' ? value.split(MARKETS_SPLIT_RE) : [];
  const wanted = new Set(source.map((item) => String(item || '').trim()));
  const picked = MARKET_IDS.filter((id) => wanted.has(id));
  return picked.length ? picked : [...MARKET_IDS];
}

function marketsFromArgs(args) {
  let raw = null;
  for (let i = 0; i < args.length; i++) {
    const arg = String(args[i] || '');
    if (arg === CLI.MARKETS) raw = args[i + 1] ?? '';
    else if (arg.startsWith(MARKETS_PREFIX)) raw = arg.slice(MARKETS_PREFIX.length);
  }
  return normalizeMarkets(raw);
}

module.exports = { MARKETS, MARKET_IDS, MARKET_BY_ID, normalizeMarkets, marketsFromArgs };
