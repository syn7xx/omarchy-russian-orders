'use strict';

// Returns true when an automatic poll is due. A missing timestamp means the
// helper has never completed a poll; a timestamp in the future is clamped to
// "just polled" so a clock jump cannot trigger early requests.
function pollDue(state, intervalMin, now = Date.now()) {
  const interval = Number(intervalMin);
  if (!Number.isFinite(interval) || interval <= 0) return true;
  const updated = Date.parse(state && state.updatedAt ? state.updatedAt : '');
  if (!Number.isFinite(updated)) return true;
  const elapsed = Math.max(0, now - updated);
  return elapsed >= interval * 60 * 1000;
}

module.exports = { pollDue };
