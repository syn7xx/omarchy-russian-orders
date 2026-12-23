'use strict';

const { HTTP, TIMEOUTS } = require('../../lib/constants');
const { sleep, withPage } = require('../../lib/browser');
const { marketError } = require('../../lib/adapter');
const { interpretWildberriesResult } = require('./interpret');
const {
  MARKET_ID,
  HOME_URL,
  WB_ANTIBOT_STATUS,
  ANTIBOT_RESOURCE_PATTERN,
  ANTIBOT_TITLE_RE,
  ANTIBOT_SETTLE_MS,
  BROWSER_CONFIG,
} = require('./constants');

async function passAntibot(browser) {
  let tab = null;
  try {
    tab = await browser.openPage(HOME_URL, TIMEOUTS.PAGE_OPEN_MS);
    await browser.waitFor(
      tab,
      (pattern) => performance.getEntriesByType('resource')
        .some((entry) => entry.name.includes(pattern)),
      TIMEOUTS.PAGE_READY_SHORT_MS,
      ANTIBOT_RESOURCE_PATTERN,
    ).catch(() => {});
    await sleep(ANTIBOT_SETTLE_MS);
  } catch (_) {
  } finally {
    if (tab) await browser.closePage(tab);
  }
}

async function fetchWildberries(browser, page) {
  // Runs inside the wildberries.ru page and uses its cookies, deviceid and token.
  const read = () => browser.evaluate(page, async (config) => {
    let token = null;
    try {
      const raw = JSON.parse(localStorage.getItem(config.tokenKey) || '{}');
      token = raw.token || null;
    } catch (_) {}
    if (!token) return { status: config.httpUnauthorized, needLogin: true };

    const isSameOrigin = (url) => url.startsWith('/') || url.startsWith(`${config.siteUrl}/`);
    const headersFor = (url, extra) => {
      const headers = { Accept: 'application/json' };
      const sid = localStorage.getItem(config.sessionKey) || '';
      if (sid && isSameOrigin(url)) {
        headers.deviceid = sid;
        headers['x-requested-with'] = 'XMLHttpRequest';
      }
      if (extra) Object.assign(headers, extra);
      headers.Authorization = `Bearer ${token}`;
      return headers;
    };
    const fromNano = (ns) => {
      if (!ns) return null;
      const ms = Number(String(ns).slice(0, 13));
      if (!Number.isFinite(ms) || ms <= 0) return null;
      const date = new Date(ms);
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    };

    try {
      const response = await fetch(config.ordersUrl, {
        headers: headersFor(config.ordersUrl),
        credentials: 'include',
        signal: AbortSignal.timeout(config.fetchTimeoutMs),
      });
      const text = await response.text();
      if (response.status !== config.httpOk) {
        return { status: response.status, text: text.slice(0, config.errorSlice) };
      }

      let data;
      try {
        data = JSON.parse(text);
      } catch (_) {
        return { status: config.httpBadGateway, text: text.slice(0, config.errorSlice) };
      }
      const orders = Array.isArray(data.data) ? data.data : [];

      const points = {};
      try {
        const key = Object.keys(localStorage).find((name) => name.startsWith(config.pointsPrefix));
        if (key) {
          const stored = JSON.parse(localStorage.getItem(key) || '{}');
          const list = config.pointSections.flatMap((section) => stored[section] || []);
          for (const point of list) {
            if (!point || point.is_deleted || point.id == null) continue;
            points[String(point.id)] = {
              address: point.address || '',
              workTime: point.workTime || '',
              type: point.pointTypeName || point.deliveryType || '',
            };
          }
        }
      } catch (_) {}

      const uids = [];
      for (const order of orders) {
        for (const rid of order.rids || []) {
          if (rid && rid.uid && !uids.includes(rid.uid)) uids.push(rid.uid);
        }
      }

      const statuses = {};
      if (uids.length) {
        let shard = '';
        try {
          const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
          const payload = JSON.parse(atob(b64 + '='.repeat((4 - b64.length % 4) % 4)));
          shard = encodeURIComponent(payload.shard_key || '');
        } catch (_) {}

        const statusUrl = `${config.statusesApi}?shard=${shard}&lang=${config.statusLang}`;
        let trackerRes;
        try {
          trackerRes = await fetch(statusUrl, {
            method: 'POST',
            headers: headersFor(statusUrl, { 'Content-Type': 'application/json' }),
            credentials: 'include',
            body: JSON.stringify({ ids: uids }),
            signal: AbortSignal.timeout(config.fetchTimeoutMs),
          });
        } catch (_) {
          return { status: config.statusApiFailed, text: 'statuses_unreachable' };
        }
        if (!trackerRes.ok) {
          return { status: config.statusApiFailed, text: `statuses_http_${trackerRes.status}` };
        }
        let lists;
        try {
          lists = await trackerRes.json();
        } catch (_) {
          return { status: config.statusApiFailed, text: 'statuses_invalid_json' };
        }
        for (const list of Array.isArray(lists) ? lists : []) {
          for (const entry of list || []) {
            if (!entry || !entry.rid) continue;
            (statuses[entry.rid] = statuses[entry.rid] || []).push({
              date: fromNano(entry.date),
              status: String(entry.status_name || '').trim(),
              place: String(entry.place_name || '').trim(),
              final: Boolean(entry.is_final),
            });
          }
        }
        for (const key of Object.keys(statuses)) {
          statuses[key].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        }
      }

      return { status: config.httpOk, orders, statuses, points };
    } catch (error) {
      return { status: config.requestFailed, text: String(error) };
    }
  }, BROWSER_CONFIG);

  let result = await read();
  if (result.status === WB_ANTIBOT_STATUS || result.status === HTTP.FORBIDDEN) {
    // Refresh the __wbaas token by loading the site, then retry once.
    await passAntibot(browser);
    result = await read();
    if (result.status === WB_ANTIBOT_STATUS || result.status === HTTP.FORBIDDEN) {
      throw marketError(MARKET_ID, 'antibot');
    }
  }
  return interpretWildberriesResult(result);
}

async function read(browser) {
  return withPage(
    browser,
    HOME_URL,
    TIMEOUTS.PAGE_OPEN_MS,
    async (page) => {
      await browser.waitFor(
        page,
        (challengePattern) => document.readyState !== 'loading'
          && Boolean(document.title)
          && !new RegExp(challengePattern, 'i').test(document.title),
        TIMEOUTS.PAGE_READY_LONG_MS,
        ANTIBOT_TITLE_RE.source,
      ).catch(() => {});
      await sleep(TIMEOUTS.SETTLE_LONG_MS);
    },
    (page) => fetchWildberries(browser, page),
  );
}

module.exports = { read };
