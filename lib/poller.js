'use strict';

const { log } = require('./config');
const { provider, cleanOrder, capOrders } = require('./state');

async function pollMarket(browser, state, previous, market) {
  try {
    const result = await market.read(browser);
    if (result.needLogin) {
      state.providers[market.id] = provider(false, true, '', 0);
      return;
    }
    const fetched = result.orders.map(cleanOrder);
    const kept = capOrders(fetched);
    const truncated = Boolean(result.truncated) || kept.length < fetched.length;
    state.providers[market.id] = provider(true, false, '', kept.length, truncated);
    state.orders.push(...kept);
  } catch (error) {
    log(`${market.id} failed: ${error.message}`);
    const old = previous.providers && previous.providers[market.id];
    const kept = capOrders(previous.orders.filter((order) => order.market === market.id));
    state.orders.push(...kept);
    state.providers[market.id] = provider(
      false,
      Boolean(old && old.needLogin),
      error.message || 'error',
      kept.length,
      Boolean(old && old.truncated),
    );
  }
}

module.exports = { pollMarket };
