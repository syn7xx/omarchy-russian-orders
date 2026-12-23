'use strict';

const { normalizeText } = require('./text');

const PRICE_SYMBOL = '₽';
const DIGIT_GROUP_RE = /\B(?=(\d{3})+(?!\d))/g;
const PRICE_RE = /\d[\d\s\u00a0\u202f]*\s*(?:₽|руб\.?)/i;
const RUBLE_TEXT_RE = /₽|руб/i;

function formatNumber(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '';
  return String(Math.round(numeric)).replace(DIGIT_GROUP_RE, ' ');
}

function formatMoney(value, symbol = PRICE_SYMBOL) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const unit = normalizeText(symbol) || PRICE_SYMBOL;
  return `${formatNumber(value)} ${unit}`.trim();
}

function extractPrice(value) {
  const text = normalizeText(value);
  if (!text) return '';
  const match = text.match(PRICE_RE);
  return match ? normalizeText(match[0]) : '';
}

function formatRubles(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? formatMoney(value) : '';
  }
  const text = normalizeText(value);
  if (!text) return '';
  return RUBLE_TEXT_RE.test(text) ? text : `${text} ${PRICE_SYMBOL}`;
}

function formatDayMonth(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatUnixDay(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return '';
  return formatDayMonth(new Date(value * 1000));
}

function formatDeadlineDate(value, now = Date.now()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const base = formatDayMonth(date);
  const nowDate = new Date(now);
  return date.getFullYear() === nowDate.getFullYear() ? base : `${base}.${date.getFullYear()}`;
}

module.exports = {
  PRICE_SYMBOL,
  formatNumber,
  formatMoney,
  extractPrice,
  formatRubles,
  formatDayMonth,
  formatUnixDay,
  formatDeadlineDate,
};
