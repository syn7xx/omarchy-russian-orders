'use strict';

const { TIMEOUTS } = require('../../lib/constants');
const { sleep, withPage } = require('../../lib/browser');
const { interpretYandexResult } = require('./interpret');
const {
  ORDERS_PAGE,
  READY_TIMEOUT_MS,
  BROWSER_CONFIG,
} = require('./constants');

async function read(browser) {
  return withPage(
    browser,
    ORDERS_PAGE,
    TIMEOUTS.PAGE_OPEN_MS,
    async (page) => {
      await browser.waitFor(page, () => document.readyState === 'complete', READY_TIMEOUT_MS).catch(() => {});
      await sleep(TIMEOUTS.SETTLE_MS);
    },
    async (page) => {
      // Runs inside market.yandex.ru and uses its cookies and page state.
      const result = await browser.evaluateWithTimeout(page, async (config) => {
        const state = window.state || {};
        const user = state.user || {};
        const signed = Boolean((user.uid && String(user.uid)) || (user.login && String(user.login)));
        const base = {
          pageUrl: location.href,
          pageTitle: document.title || '',
        };
        if (!signed) {
          return Object.assign({}, base, {
            needLogin: true,
            status: config.unauthorized,
            text: '',
            groups: [],
            hasMore: false,
          });
        }

        const headers = {
          'X-Requested-With': 'XMLHttpRequest',
          'X-Retpath-Y': location.href,
          'Content-Type': 'application/json',
          'X-Market-Core-Service': config.coreService,
          'X-Market-App-Version': state.version || '',
          'X-Market-Front-Glue': state.marketFrontGlue || '',
          'X-Market-Page-Id': state.pageId || config.defaultPageId,
          'Accept-Language': state.lang || config.defaultLang,
          sk: user.sk || '',
          'X-Market-Apphost-Target': config.apphostTarget,
        };

        const unwrap = (payload) => {
          let current = payload;
          for (let depth = 0; depth < config.maxUnwrapDepth; depth++) {
            if (!current || typeof current !== 'object') break;
            if (Array.isArray(current) || Array.isArray(current.ordersGroups)) return current;
            if (current.result && typeof current.result === 'object') {
              current = current.result;
              continue;
            }
            if (current.data && typeof current.data === 'object') {
              current = current.data;
              continue;
            }
            break;
          }
          return current;
        };

        const request = async (params) => {
          try {
            const response = await fetch(config.api, {
              method: 'POST',
              headers,
              credentials: 'include',
              body: JSON.stringify({ path: location.pathname + location.search, params }),
              signal: AbortSignal.timeout(config.timeoutMs),
            });
            return { status: response.status, text: await response.text() };
          } catch (error) {
            return { status: config.failedStatus, text: String(error) };
          }
        };

        const groups = [];
        let pageToken;
        let hasMore = false;
        let first = null;

        for (let page = 0; page < config.maxPages; page++) {
          const params = { tab: config.tab, pageSize: config.pageSize };
          if (pageToken) params.pageToken = pageToken;
          const response = await request(params);
          if (page === 0) first = response;
          if (response.status !== config.httpOk) {
            return Object.assign({}, base, {
              status: response.status,
              text: response.text,
              groups: [],
              hasMore: false,
              failed: page > 0,
            });
          }
          let parsed;
          try {
            parsed = JSON.parse(response.text);
          } catch (_) {
            return Object.assign({}, base, {
              status: config.badGateway,
              text: response.text.slice(0, config.maxDiagText),
              groups: [],
              hasMore: false,
              failed: true,
            });
          }
          if (parsed && parsed.error) {
            return Object.assign({}, base, {
              status: response.status,
              text: response.text,
              groups: [],
              hasMore: false,
              failed: true,
            });
          }
          const data = unwrap(parsed);
          const pageGroups = data && Array.isArray(data.ordersGroups) ? data.ordersGroups : [];
          groups.push(...pageGroups);
          const token = data && typeof data.pageToken === 'string' ? data.pageToken : '';
          if (!data || data.isLastPage || !token || token === pageToken) break;
          pageToken = token;
          if (page + 1 >= config.maxPages) {
            hasMore = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, config.delayMs));
        }

        return Object.assign({}, base, {
          status: first ? first.status : config.failedStatus,
          text: first ? first.text : '',
          groups,
          hasMore,
        });
      }, [BROWSER_CONFIG], TIMEOUTS.MULTIPAGE_EVALUATE_MS);

      return interpretYandexResult(result);
    },
  );
}

module.exports = { read };
