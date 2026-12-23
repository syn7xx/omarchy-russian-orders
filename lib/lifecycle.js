'use strict';

const { SIGNALS, SIGNAL_EXIT_CODE } = require('./constants');

function once(fn) {
  let called = false;
  return (...args) => {
    if (called) return undefined;
    called = true;
    return fn(...args);
  };
}

function installSignalHandlers(handler) {
  for (const signal of SIGNALS) process.once(signal, handler);
  return () => {
    for (const signal of SIGNALS) process.removeListener(signal, handler);
  };
}

module.exports = {
  once,
  installSignalHandlers,
  SIGNALS,
  SIGNAL_EXIT_CODE,
};
