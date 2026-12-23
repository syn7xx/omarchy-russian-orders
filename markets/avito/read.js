'use strict';

const { TIMEOUTS } = require('../../lib/constants');
const { sleep, withPage } = require('../../lib/browser');
const { interpretAvitoResult } = require('./interpret');
const {
  ORDERS_PAGE,
  BROWSER_CONFIG,
} = require('./constants');

async function read(browser) {
  return withPage(
    browser,
    ORDERS_PAGE,
    TIMEOUTS.PAGE_OPEN_MS,
    async (page) => {
      await browser.waitFor(page, () => document.readyState !== 'loading', TIMEOUTS.PAGE_READY_MS).catch(() => {});
      await sleep(TIMEOUTS.SETTLE_MS);
    },
    async (page) => {
      // Up to five sequential requests with 25 s timeouts each can take about
      // 130 s, so the CDP call gets a larger budget than the 60 s default.
      const result = await browser.evaluateWithTimeout(page, async (config) => {
        const requestPage = async (number) => {
          try {
            const response = await fetch(`${config.api}?page=${number}&limit=${config.limit}&action=buy`, {
              credentials: 'include',
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(config.fetchTimeoutMs),
            });
            const text = await response.text();
            let json = null;
            try { json = JSON.parse(text); } catch (_) {}
            return {
              status: response.status,
              text: text.slice(0, config.errorSlice),
              json,
            };
          } catch (error) {
            return { status: config.failedStatus, text: String(error), json: null };
          }
        };

        const collect = (body) => {
          if (Array.isArray(body)) return body;
          return body && Array.isArray(body.orders) ? body.orders : [];
        };

        const first = await requestPage(1);
        const out = {
          pageUrl: location.href,
          pageTitle: document.title || '',
          first,
          orders: [],
          complete: true,
          failed: null,
          hasMore: false,
        };
        if (first.status !== config.httpOk || !first.json) return out;

        out.orders.push(...collect(first.json));
        let hasMore = Boolean(first.json && first.json.hasMore);
        for (let number = 2; hasMore && number <= config.maxPages && out.orders.length < config.maxOrders; number++) {
          await new Promise((resolve) => setTimeout(resolve, config.pageDelayMs));
          const next = await requestPage(number);
          if (next.status !== config.httpOk || !next.json) {
            out.complete = false;
            out.hasMore = hasMore;
            out.failed = { status: next.status, text: String(next.text || '').slice(0, config.errorSlice) };
            break;
          }
          out.orders.push(...collect(next.json));
          hasMore = Boolean(next.json && next.json.hasMore);
        }
        out.hasMore = hasMore;
        return out;
      }, [BROWSER_CONFIG], TIMEOUTS.MULTIPAGE_EVALUATE_MS);

      return interpretAvitoResult(result);
    },
  );
}

module.exports = { read };
