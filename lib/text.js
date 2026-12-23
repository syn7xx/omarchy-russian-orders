'use strict';

const DETAIL_SEPARATOR = ' · ';
const NBSP_RE = /[\u00a0\u202f]/g;
const WHITESPACE_RE = /\s+/g;

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function normalizeText(value) {
  if (value === undefined || value === null) return '';
  return String(value).replace(NBSP_RE, ' ').replace(WHITESPACE_RE, ' ').trim();
}

function joinDetail(parts) {
  return asArray(parts).filter(Boolean).join(DETAIL_SEPARATOR);
}

function compactTexts(values) {
  return asArray(values).map(normalizeText).filter(Boolean);
}

module.exports = {
  DETAIL_SEPARATOR,
  asArray,
  asObject,
  normalizeText,
  joinDetail,
  compactTexts,
};
