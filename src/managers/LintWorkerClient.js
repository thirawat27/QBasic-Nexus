'use strict';

const path = require('path');

const {
  PooledWorkerClient,
  detectDefaultWorkerCount,
} = require('./PooledWorkerClient');

const SETTINGS_SECTION = 'qbasic-nexus';
const LINT_WORKER_MAX_QUEUE_SIZE = 'lintWorkerMaxQueueSize';
const LINT_WORKER_REQUEST_TIMEOUT_MS = 'lintWorkerRequestTimeoutMs';

function readIntegerSetting(value, fallback, minimum = 0) {
  const normalized = Math.trunc(Number(value));
  if (!Number.isFinite(normalized) || normalized < minimum) {
    return fallback;
  }

  return normalized;
}

function getExtensionConfiguration() {
  try {
    const vscode = require('vscode');
    return vscode?.workspace?.getConfiguration?.(SETTINGS_SECTION) || null;
  } catch {
    return null;
  }
}

function getLintWorkerRuntimeOptions() {
  const config = getExtensionConfiguration();
  const defaultMaxWorkers = detectDefaultWorkerCount(6);

  return {
    maxQueueSize: readIntegerSetting(
      config?.get(LINT_WORKER_MAX_QUEUE_SIZE),
      Math.max(32, defaultMaxWorkers * 16),
      1,
    ),
    requestTimeoutMs: readIntegerSetting(
      config?.get(LINT_WORKER_REQUEST_TIMEOUT_MS),
      15_000,
      0,
    ),
  };
}

class LintWorkerClient extends PooledWorkerClient {
  constructor(options = {}) {
    super({
      ...options,
      workerPath:
        options.workerPath ||
        path.join(__dirname, '..', 'workers', 'lintWorker.js'),
      maxWorkers: Math.max(
        1,
        Math.trunc(Number(options.maxWorkers) || detectDefaultWorkerCount(6)),
      ),
    });

    this._fallbackTranspiler = options.fallbackTranspiler || null;
  }

  lint(source, options = {}) {
    const cancelKey =
      options.cancelKey || options.sourcePath || null;
    const priority = Number(options.priority) || 0;
    return this._dispatch(
      { source, options },
      { source, options, cancelKey, priority },
    );
  }

  _beforeDispatch(pendingData) {
    if (!pendingData?.cancelKey) {
      return;
    }

    this._restartWorkersForPending(
      (pending) => pending.cancelKey === pendingData.cancelKey,
      (pending, isDirectMatch) =>
        isDirectMatch ? [] : this._runFallbackForPending(pending),
    );
  }

  _resolveWorkerMessage(pending, message) {
    if (message.error) {
      return { useFallback: true, pending };
    }

    return {
      value: Array.isArray(message.errors) ? message.errors : [],
    };
  }

  _runFallbackForPending(pending) {
    if (!this._fallbackTranspiler) {
      // Loaded here only: the worker has a copy of its own.
      const InternalTranspiler = require('../compiler/parser');
      this._fallbackTranspiler = new InternalTranspiler();
    }

    return this._fallbackTranspiler.lint(pending.source, pending.options);
  }
}

let _instance = null;

function getLintWorkerClient() {
  if (!_instance || _instance._disposed) {
    _instance = new LintWorkerClient(getLintWorkerRuntimeOptions());
  }

  return _instance;
}

module.exports = {
  LintWorkerClient,
  detectDefaultWorkerCount,
  getLintWorkerClient,
};
