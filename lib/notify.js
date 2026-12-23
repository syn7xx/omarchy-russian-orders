'use strict';

const fs = require('fs');
const { spawn } = require('child_process');
const { log } = require('./config');
const { DEADLINE, LIMITS } = require('./constants');
const { formatDeadlineDate } = require('./format');
const { MARKET_BY_ID, normalizeMarkets } = require('../markets');

const SAFE_NOTIFICATION_URL_RE = /^https:\/\/(www\.)?(ozon\.ru|wildberries\.ru|avito\.ru|market\.yandex\.ru)\//;

function notificationLocale() {
  const raw = String(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '');
  return /^ru(?:[_.-]|$)/i.test(raw) ? 'ru' : 'en';
}

const NOTIFY_TEXT = {
  ru: {
    statusChanged: (market, ready) => `${market}: ${ready ? 'заказ готов к получению' : 'статус заказа изменился'}`,
    newOrder: (market) => `${market}: новый заказ`,
    deadlineSoon: (market) => `${market}: истекает срок хранения`,
    deadlineBody: (title, date) => `${title}: забрать до ${date}`,
    needLogin: (market) => `${market}: требуется вход`,
    needLoginBody: 'Откройте виджет «Заказы» и нажмите «Войти»',
  },
  en: {
    statusChanged: (market, ready) => `${market}: ${ready ? 'order ready for pickup' : 'order status changed'}`,
    newOrder: (market) => `${market}: new order`,
    deadlineSoon: (market) => `${market}: storage deadline is approaching`,
    deadlineBody: (title, date) => `${title}: pick up by ${date}`,
    needLogin: (market) => `${market}: sign-in required`,
    needLoginBody: 'Open the Orders widget and press Sign in',
  },
};

function neutralizeNotificationText(value) {
  let text = String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LIMITS.MAX_NOTIFICATION_TEXT);
  // omarchy-notification-send parses arguments beginning with "--" as
  // options, so untrusted marketplace titles must not start with a dash.
  if (text.startsWith('-')) text = `\u200b${text}`;
  return text;
}

function safeNotificationUrl(url) {
  return typeof url === 'string' && SAFE_NOTIFICATION_URL_RE.test(url) ? url : '';
}

function sendNotification(headline, body, options = {}) {
  try {
    const title = neutralizeNotificationText(headline);
    const text = neutralizeNotificationText(body);
    if (!title) return;

    const url = safeNotificationUrl(options.url);
    const urgency = options.urgency === 'critical' ? 'critical' : options.urgency === 'low' ? 'low' : 'normal';
    const omarchy = '/usr/share/omarchy/bin/omarchy-notification-send';
    let tool;
    let args;

    if (fs.existsSync(omarchy)) {
      tool = omarchy;
      args = ['--app-name', 'Orders', '-g', options.glyph || '󰏖', '-u', urgency, title, text];
      if (url) args.push('--exec', 'xdg-open', url);
    } else {
      tool = 'notify-send';
      args = ['-a', 'Orders', '-u', urgency, '-i', 'package', title, text];
    }

    const child = spawn(tool, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch (_) {}
}

function marketLabel(id, locale) {
  const market = MARKET_BY_ID[id];
  if (market && market.labels && market.labels[locale]) return market.labels[locale];
  return (market && market.label) || id;
}

function buildNotifications(previous, state, selectedMarkets, locale = notificationLocale(), now = Date.now()) {
  const events = [];
  if (!previous || !previous.updatedAt) return events;
  const previousTime = Date.parse(previous.updatedAt);
  const text = NOTIFY_TEXT[locale] || NOTIFY_TEXT.en;
  const markets = normalizeMarkets(selectedMarkets);
  const prevOrders = Array.isArray(previous.orders) ? previous.orders : [];
  const nextOrders = Array.isArray(state && state.orders) ? state.orders : [];
  const prevProviders = previous.providers && typeof previous.providers === 'object' ? previous.providers : {};
  const nextProviders = state && state.providers && typeof state.providers === 'object' ? state.providers : {};

  for (const market of markets) {
    const label = marketLabel(market, locale);
    const before = prevOrders.filter((order) => order.market === market);
    const after = nextOrders.filter((order) => order.market === market);
    const prevProvider = prevProviders[market];
    const nextProvider = nextProviders[market];
    const wasOk = Boolean(prevProvider && prevProvider.ok);
    // When a marketplace had more orders than the per-market cap, an order
    // moving into the stored slice is not necessarily new; skip new-order
    // notifications to avoid repeated alerts for hidden orders.
    const truncated = Boolean((prevProvider && prevProvider.truncated) || (nextProvider && nextProvider.truncated));

    if (after.length) {
      const beforeById = new Map(before.map((order) => [order.id, order]));
      for (const order of after) {
        const old = beforeById.get(order.id);
        if (!old) {
          if (!wasOk || truncated) continue;
          events.push({
            kind: 'new',
            market,
            orderId: order.id,
            headline: text.newOrder(label),
            body: `${order.title} — ${order.status}`,
            url: safeNotificationUrl(order.url),
            urgency: order.ready ? 'normal' : 'low',
            log: `notify new order ${order.id}`,
          });
          continue;
        }
        if (old.status === order.status) {
          // A ready order can stay in the same status for days; remind once
          // when it enters the 24 h and 2 h windows before its storage deadline.
          if (old.ready && order.ready && order.deadlineAt && Number.isFinite(previousTime)) {
            const deadline = Date.parse(order.deadlineAt);
            if (Number.isFinite(deadline) && deadline > now) {
              for (const windowMs of DEADLINE.REMINDER_WINDOWS_MS) {
                if (deadline - now > windowMs) continue;
                if (deadline - previousTime <= windowMs) continue;
                const urgent = windowMs <= DEADLINE.REMINDER_WINDOWS_MS[0];
                events.push({
                  kind: 'deadline',
                  market,
                  orderId: order.id,
                  headline: text.deadlineSoon(label),
                  body: text.deadlineBody(order.title, formatDeadlineDate(deadline, now)),
                  url: safeNotificationUrl(order.url),
                  urgency: urgent ? 'critical' : 'normal',
                  glyph: '󰔛',
                  log: `notify deadline ${order.id}`,
                });
                break;
              }
            }
          }
          continue;
        }

        const ready = Boolean(order.ready);
        events.push({
          kind: 'status',
          market,
          orderId: order.id,
          headline: text.statusChanged(label, ready),
          body: `${order.title}: ${old.status} → ${order.status}`,
          url: safeNotificationUrl(order.url),
          urgency: ready ? 'critical' : 'normal',
          glyph: ready ? '󰏖' : '󰑐',
          log: `notify status ${order.id}: ${old.status} -> ${order.status}`,
        });
      }
    }

    if (nextProvider && nextProvider.needLogin && prevProvider && !prevProvider.needLogin) {
      events.push({
        kind: 'login',
        market,
        headline: text.needLogin(label),
        body: text.needLoginBody,
        url: '',
        urgency: 'normal',
        glyph: '󰍂',
        log: `notify needLogin ${market}`,
      });
    }
  }
  return events;
}

function notifyChanges(previous, state, selectedMarkets) {
  for (const event of buildNotifications(previous, state, selectedMarkets)) {
    sendNotification(event.headline, event.body, event);
    log(event.log);
  }
}

module.exports = {
  neutralizeNotificationText,
  safeNotificationUrl,
  buildNotifications,
  sendNotification,
  notifyChanges,
};
