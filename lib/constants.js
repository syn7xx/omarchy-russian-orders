'use strict';

// Shared numeric limits, statuses and timeouts. Keeping them here avoids
// magic numbers drifting apart between adapters and browser helpers.

const HTTP = Object.freeze({
  OK: 200,
  MOVED: 302,
  TEMPORARY_REDIRECT: 307,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR: 500,
  BAD_GATEWAY: 502,
});

const NETWORK_STATUS = Object.freeze({
  FAILED: 0,
  STATUS_API_FAILED: 590,
  REQUEST_FAILED: 599,
});

const TIMEOUTS = Object.freeze({
  PAGE_OPEN_MS: 35000,
  PAGE_READY_MS: 15000,
  PAGE_READY_LONG_MS: 25000,
  PAGE_READY_SHORT_MS: 10000,
  SETTLE_MS: 2500,
  SETTLE_LONG_MS: 3500,
  FETCH_MS: 25000,
  EVALUATE_MS: 60000,
  MULTIPAGE_EVALUATE_MS: 150000,
  CDP_CONNECT_MS: 15000,
  DEVTOOLS_MS: 25000,
  DEVTOOLS_PROBE_MS: 1500,
  DEVTOOLS_POLL_MS: 200,
  CHROME_VERSION_MS: 5000,
  WAIT_POLL_MS: 300,
  STOP_POLL_MS: 100,
  ORPHAN_POLL_MS: 100,
  ANTIBOT_RETRY_MS: 4000,
});

const LIMITS = Object.freeze({
  MAX_ORDERS_PER_MARKET: 100,
  MAX_ERROR_TEXT: 200,
  MAX_LOG_URL: 120,
  MAX_LOG_TITLE: 80,
  MAX_DIAG_TEXT: 400,
  MAX_NOTIFICATION_TEXT: 180,
  MAX_ORDER_ID: 120,
  MAX_TITLE: 200,
  MAX_STATUS: 200,
  MAX_DETAIL: 200,
  MAX_PRICE: 40,
  MAX_ORDER_NUMBER: 60,
  MAX_DEADLINE: 40,
});

const DEADLINE = Object.freeze({
  // Ordered from the tightest window to the widest one so a late poll
  // reports a single, most urgent reminder.
  REMINDER_WINDOWS_MS: Object.freeze([2 * 60 * 60 * 1000, 24 * 60 * 60 * 1000]),
});

const SIGNALS = Object.freeze(['SIGTERM', 'SIGINT', 'SIGHUP']);
const SIGNAL_EXIT_CODE = 143;

const CLI = Object.freeze({
  FORCE: '--force',
  INTERVAL: '--interval',
  MARKETS: '--markets',
});

module.exports = {
  HTTP,
  NETWORK_STATUS,
  TIMEOUTS,
  LIMITS,
  DEADLINE,
  SIGNALS,
  SIGNAL_EXIT_CODE,
  CLI,
};
