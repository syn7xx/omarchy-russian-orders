'use strict';

const { log } = require('../../lib/config');
const { LIMITS, NETWORK_STATUS, TIMEOUTS } = require('../../lib/constants');
const { sleep, withPage } = require('../../lib/browser');
const { needLoginResult, marketError } = require('../../lib/adapter');
const { tryParseOzon, isOzonAntibot, interpretOzonResult } = require('./interpret');
const {
  MARKET_ID,
  ORDERLIST_URL,
  API_URL,
  COOKIE_URL,
  USER_COOKIE,
  ANTIBOT_HEADER,
  REQUEST_HEADERS,
  NO_CONNECTION_RE,
  CHALLENGE_URL_RE,
  MAX_DIAG_TEXT,
  ANTIBOT_RETRY_DELAY_MS,
  FETCH_TIMEOUT_MS,
} = require('./constants');

function banError() {
  return marketError(MARKET_ID, 'antibot');
}

async function pageState(browser, page) {
  return browser.evaluate(page, (maxText) => ({
    url: location.href,
    title: document.title || '',
    text: document.body ? document.body.innerText.slice(0, maxText) : '',
  }), MAX_DIAG_TEXT).catch(() => ({}));
}

async function isSignedIn(browser, page) {
  try {
    const result = await browser.send(page, 'Network.getCookies', { urls: [COOKIE_URL] });
    const cookies = (result && result.cookies) || [];
    const user = cookies.find((cookie) => cookie.name === USER_COOKIE);
    if (user) return Boolean(user.value && user.value !== '0');
  } catch (_) {}
  return null;
}

async function requestOzonPage(browser, page) {
  return browser.evaluate(page, async (url, headers, timeoutMs, antibotHeader, failedStatus) => {
    try {
      const response = await fetch(url, {
        headers,
        credentials: 'include',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return {
        status: response.status,
        antibot: response.headers.get(antibotHeader) || '',
        text: await response.text(),
      };
    } catch (error) {
      return { status: failedStatus, antibot: '', text: String(error) };
    }
  }, API_URL, REQUEST_HEADERS, FETCH_TIMEOUT_MS, ANTIBOT_HEADER, NETWORK_STATUS.FAILED);
}

async function reloadWithoutChallenge(browser, page) {
  await browser.evaluate(page, () => location.reload()).catch(() => {});
  await browser.waitFor(
    page,
    (pattern) => document.readyState === 'complete'
      && !new RegExp(pattern, 'i').test(`${document.title || ''} ${location.href}`),
    TIMEOUTS.PAGE_READY_MS,
    CHALLENGE_URL_RE.source,
  ).catch(() => {});
  await sleep(ANTIBOT_RETRY_DELAY_MS);
}

async function fetchOzon(browser, page) {
  const before = await pageState(browser, page);
  if (NO_CONNECTION_RE.test(`${before.title || ''} ${before.text || ''}`)) {
    log(`ozon blocked: url=${String(before.url || '').slice(0, LIMITS.MAX_LOG_URL)} title=${String(before.title || '').slice(0, LIMITS.MAX_LOG_TITLE)}`);
    throw banError();
  }

  const signed = await isSignedIn(browser, page);
  if (signed === false) return needLoginResult();

  let result = await requestOzonPage(browser, page);
  if (isOzonAntibot(result, tryParseOzon(result))) {
    const diag = await pageState(browser, page);
    log(`ozon antibot: status=${result.status} url=${String(diag.url || '').slice(0, LIMITS.MAX_LOG_URL)} title=${String(diag.title || '').slice(0, LIMITS.MAX_LOG_TITLE)}`);
    if (NO_CONNECTION_RE.test(`${diag.title || ''} ${diag.text || ''}`)) throw banError();

    await reloadWithoutChallenge(browser, page);
    const diag2 = await pageState(browser, page);
    if (NO_CONNECTION_RE.test(`${diag2.title || ''} ${diag2.text || ''}`)) throw banError();

    result = await requestOzonPage(browser, page);
    if (isOzonAntibot(result, tryParseOzon(result))) throw banError();
  }

  return interpretOzonResult(result);
}

async function read(browser) {
  return withPage(
    browser,
    ORDERLIST_URL,
    TIMEOUTS.PAGE_OPEN_MS,
    async (page) => {
      await browser.waitFor(
        page,
        (challengePattern, noConnectionPattern) => document.readyState === 'complete' && (
          !new RegExp(challengePattern, 'i').test(`${document.title || ''} ${location.href}`)
          || new RegExp(noConnectionPattern, 'i').test(document.title || '')
        ),
        TIMEOUTS.PAGE_READY_MS,
        CHALLENGE_URL_RE.source,
        NO_CONNECTION_RE.source,
      ).catch(() => {});
      await sleep(TIMEOUTS.SETTLE_MS);
    },
    (page) => fetchOzon(browser, page),
  );
}

module.exports = { read };
