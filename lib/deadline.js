'use strict';

// Parses storage/pickup deadlines from marketplace payloads. Marketplaces
// expose deadlines in different shapes: unix seconds, ISO strings, date-only
// values and human text such as "Хранится до 5 января".

const { normalizeText } = require('./text');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const YEAR_ROLLOVER_THRESHOLD_MS = 30 * MS_PER_DAY;

const RU_MONTHS = Object.freeze({
  'января': 1,
  'январь': 1,
  'февраля': 2,
  'февраль': 2,
  'марта': 3,
  'март': 3,
  'апреля': 4,
  'апрель': 4,
  'мая': 5,
  'май': 5,
  'июня': 6,
  'июнь': 6,
  'июля': 7,
  'июль': 7,
  'августа': 8,
  'август': 8,
  'сентября': 9,
  'сентябрь': 9,
  'октября': 10,
  'октябрь': 10,
  'ноября': 11,
  'ноябрь': 11,
  'декабря': 12,
  'декабрь': 12,
});

const MONTH_PATTERN = Object.keys(RU_MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');
const KEYWORD_MONTH_RE = new RegExp(
  `(?:^|\\s)(?:до|по)\\s+(\\d{1,2})\\s+(${MONTH_PATTERN})(?:\\s+(\\d{4}))?`,
);
const KEYWORD_DOT_RE = /(?:^|\s)(?:до|по)\s+(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/;
const KEYWORD_ISO_RE = /(?:^|\s)(?:до|по)\s+(\d{4})-(\d{2})-(\d{2})/;
const KEYWORD_RELATIVE_RE = /(?:^|\s)(?:до|по)\s+(сегодня|завтра)/;
const EXACT_DOT_RE = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/;
const EXACT_MONTH_RE = new RegExp(`^(\\d{1,2})\\s+(${MONTH_PATTERN})(?:\\s+(\\d{4}))?$`);
const EXACT_ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[t ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(z|[+-]\d{2}:?\d{2})?)?$/i;
const NUMERIC_RE = /^\d{10,13}$/;

function resolveNow(now) {
  if (typeof now === 'number' && Number.isFinite(now)) return now;
  const parsed = Date.parse(now);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function toIso(date) {
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString() : '';
}

function endOfLocalDay(year, month, day) {
  const date = new Date(year, month - 1, day, 23, 59, 59, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

function dateFromParts(day, month, year, nowMs) {
  if (!Number.isInteger(day) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  if (year) {
    const numericYear = year < 100 ? year + 2000 : year;
    return endOfLocalDay(numericYear, month, day);
  }
  let candidate = endOfLocalDay(new Date(nowMs).getFullYear(), month, day);
  if (!candidate) return null;
  if (candidate.getTime() < nowMs - YEAR_ROLLOVER_THRESHOLD_MS) {
    candidate = endOfLocalDay(candidate.getFullYear() + 1, month, day);
  }
  return candidate;
}

function dateFromTimestamp(value) {
  if (!Number.isFinite(value) || value < 1000000000) return null;
  const ms = value < 1e12 ? value * 1000 : value;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseExactDate(text, nowMs) {
  if (NUMERIC_RE.test(text)) return dateFromTimestamp(Number(text));

  const iso = text.match(EXACT_ISO_RE);
  if (iso) {
    if (iso[4] !== undefined) {
      const raw = text.replace(' ', 'T');
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return dateFromParts(Number(iso[3]), Number(iso[2]), Number(iso[1]), nowMs);
  }

  const dot = text.match(EXACT_DOT_RE);
  if (dot) {
    return dateFromParts(Number(dot[1]), Number(dot[2]), dot[3] ? Number(dot[3]) : 0, nowMs);
  }

  const month = text.match(EXACT_MONTH_RE);
  if (month) {
    const number = RU_MONTHS[month[2]];
    if (number) {
      return dateFromParts(Number(month[1]), number, month[3] ? Number(month[3]) : 0, nowMs);
    }
  }
  return null;
}

function parseDeadlineText(text, nowMs) {
  const relative = text.match(KEYWORD_RELATIVE_RE);
  if (relative) {
    const base = new Date(nowMs);
    const dayOffset = relative[1] === 'завтра' ? 1 : 0;
    const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, 23, 59, 59, 0);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const iso = text.match(KEYWORD_ISO_RE);
  if (iso) return dateFromParts(Number(iso[3]), Number(iso[2]), Number(iso[1]), nowMs);

  const month = text.match(KEYWORD_MONTH_RE);
  if (month) {
    const number = RU_MONTHS[month[2]];
    if (number) {
      return dateFromParts(Number(month[1]), number, month[3] ? Number(month[3]) : 0, nowMs);
    }
  }

  const dot = text.match(KEYWORD_DOT_RE);
  if (dot) {
    return dateFromParts(Number(dot[1]), Number(dot[2]), dot[3] ? Number(dot[3]) : 0, nowMs);
  }
  return null;
}

function parseDeadlineAt(value, now = Date.now()) {
  const nowMs = resolveNow(now);
  if (value === undefined || value === null || value === '') return '';
  if (value instanceof Date) return toIso(value);
  if (typeof value === 'number') return toIso(dateFromTimestamp(value));

  const text = normalizeText(value).toLowerCase();
  if (!text) return '';
  const date = parseExactDate(text, nowMs) || parseDeadlineText(text, nowMs);
  return date ? toIso(date) : '';
}

function deadlineMs(value) {
  if (!value) return NaN;
  const parsed = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : NaN;
}

module.exports = {
  parseDeadlineAt,
  deadlineMs,
};
