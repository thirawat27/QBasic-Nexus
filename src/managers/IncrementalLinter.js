/**
 * QBasic Nexus - Incremental Linter
 *
 * optimisation pass:
 *  - Caches last diagnostics per document URI
 *  - Adaptive debounce: responds faster on small edits (< 150 chars changed)
 *  - Version guard: skips work when document.version hasn't changed
 *  - Pending-version guard: skips re-scheduling for the same version
 *  - Lint result is compared against previous to avoid redundant VS Code
 *    diagnostic updates (reduces UI repaint pressure)
 *  - Lint execution can run inside a shared worker thread with safe fallback
 *  - Uses IncrementalTracker from cache.js for future incremental expansion
 *  - Cancel-all on deactivate() via dispose()
 */

'use strict';

const vscode = require('vscode');
const { getLintWorkerClient } = require('./LintWorkerClient');

/** How long a newer version of a file waits for a check that is running. */
const MAX_WAIT_FOR_RUNNING_MS = 2000;

/**
 * Per-document linting state.
 * @typedef {{
 *   lastDiags: Array,
 *   lastLintVersion: number,
 *   pendingVersion: number | null,
 *   lastLength: number,
 *   lastDiagKey: string,
 *   lastLintMs: number,
 *   runningSince: number,
 *   rerun: (() => void) | null
 * }} DocState
 */

class IncrementalLinter {
  constructor() {
    /** @type {Map<string, DocState>} */
    this._docStates = new Map();

    /** @type {Map<string, NodeJS.Timeout>} */
    this._pendingTimers = new Map();

    // Prewarm the lint worker pool so the first interactive lint does not
    // pay the entire worker startup cost on the hot path.
    setTimeout(() => {
      try {
        getLintWorkerClient().prepare?.();
      } catch {
        // Ignore warmup failures and keep the safe fallback path.
      }
    }, 0);
  }

  /**
   * Schedule a lint for the given document.
   * @param {import('vscode').TextDocument} document
   * @param {import('vscode').DiagnosticCollection} diagnosticCollection
   * @param {number} baseDelay  - default delay in ms from settings
   */
  schedule(document, diagnosticCollection, baseDelay = 500) {
    if (!document || document.languageId !== 'qbasic') return;

    const key = document.uri.toString();
    const existing = this._pendingTimers.get(key);
    const state = this._getOrCreateState(key);
    const newLength = getDocumentLength(document);
    const lengthDiff = Math.abs((state.lastLength || 0) - newLength);
    state.lastLength = newLength;

    // ── Version guards ──────────────────────────────────────────────────────
    // 1. Already linted this exact version → serve from cache immediately
    if (state.lastLintVersion === document.version) {
      diagnosticCollection.set(document.uri, state.lastDiags);
      return;
    }

    // 2. A timer is already queued for this exact version → no-op
    if (existing && state.pendingVersion === document.version) {
      return;
    }

    if (existing) clearTimeout(existing);

    // ── Adaptive delay ──────────────────────────────────────────────────────
    // Optimized thresholds for better responsiveness
    // Small edits (tiny keystrokes) get a shorter delay for snappier feedback.
    // Large pastes / structural changes get the full baseDelay.
    const editDelay =
      lengthDiff <= 100
        ? Math.min(baseDelay, 100) // tiny edit → respond even faster
        : lengthDiff <= 500
        ? Math.min(baseDelay, 250) // medium edit → moderate delay
        : baseDelay; // large edit → full delay
    // A large file takes a while to check: wait at least that long, so that
    // checks do not take up all the time while someone types.
    const adaptiveDelay = Math.max(
      editDelay,
      Math.min(baseDelay, state.lastLintMs),
    );

    const scheduledVersion = document.version;
    state.pendingVersion = scheduledVersion;

    const timerId = setTimeout(() => {
      this._pendingTimers.delete(key);
      if (state.pendingVersion !== scheduledVersion) return;
      void this._runLint(document, diagnosticCollection, state, scheduledVersion);
    }, adaptiveDelay);

    this._pendingTimers.set(key, timerId);
  }

  /**
   * Cancel and remove state for a document that is closed or no longer linted.
   * Called from extension.js to prevent memory leaks.
   * @param {string} uriKey
   */
  removeDocument(uriKey) {
    const timer = this._pendingTimers.get(uriKey);
    if (timer) clearTimeout(timer);
    this._pendingTimers.delete(uriKey);
    this._docStates.delete(uriKey);
  }

  /** Cancel all pending timers (call on deactivate). */
  dispose() {
    for (const t of this._pendingTimers.values()) clearTimeout(t);
    this._pendingTimers.clear();
    this._docStates.clear();
    getLintWorkerClient().dispose();
  }

  // ── Private ──────────────────────────────────────────────────────────────

  _getOrCreateState(key) {
    if (!this._docStates.has(key)) {
      this._docStates.set(key, {
        lastDiags: [],
        lastLintVersion: -1,
        pendingVersion: null,
        lastLength: 0,
        lastDiagKey: '',
        lastLintMs: 0,
        runningSince: 0,
        rerun: null,
      });
    }
    return this._docStates.get(key);
  }

  /**
   * Run the actual lint request for the scheduled document version.
   * @param {import('vscode').TextDocument} document
   * @param {import('vscode').DiagnosticCollection} collection
   * @param {DocState} state
   */
  async _runLint(document, collection, state, scheduledVersion) {
    // A new request stops the worker, and starting another one takes longer
    // than the rest of the running check: let that finish, then check the
    // newest text. Only a check that takes very long is stopped.
    const startedAt = Date.now();
    if (state.runningSince && startedAt - state.runningSince < MAX_WAIT_FOR_RUNNING_MS) {
      state.rerun = () => {
        const isCurrent = this._docStates.get(document.uri.toString()) === state;
        if (!isCurrent || state.pendingVersion !== scheduledVersion) return;
        void this._runLint(document, collection, state, scheduledVersion);
      };
      return;
    }
    state.runningSince = startedAt;
    state.rerun = null;

    try {
      const source = document.getText();
      const lineCount = document.lineCount;

      const errors = await getLintWorkerClient().lint(source, {
        sourcePath: document.uri.fsPath,
        cancelKey: document.uri.toString(),
        priority: 100,
      });
      state.lastLintMs = Date.now() - startedAt;

      // The file was closed, or linting was turned off, in the meantime.
      if (this._docStates.get(document.uri.toString()) !== state) return;

      if (
        document.version !== scheduledVersion ||
        (state.pendingVersion !== null &&
          state.pendingVersion !== scheduledVersion)
      ) {
        return;
      }

      const diagnostics = errors.map((err) => {
        const line = Math.max(0, Math.min(err.line, lineCount - 1));
        const lineText = document.lineAt(line).text;
        const startColumn = Math.max(
          0,
          Math.min(Number(err.column) || 0, lineText.length),
        );
        const endColumn = Math.max(
          startColumn + 1,
          Math.min(
            lineText.length,
            startColumn + Math.max(1, Number(err.length) || 1),
          ),
        );
        const range = new vscode.Range(line, startColumn, line, endColumn);
        const severity = _getSeverity(err.severity || 'error');
        const diag = new vscode.Diagnostic(range, err.message, severity);
        diag.source = 'QBasic Nexus';
        diag.code = err.code || err.category?.toUpperCase() || 'E001';
        return diag;
      });

      // ── Redundancy guard ──────────────────────────────────────────────────
      // Build a lightweight fingerprint. If diagnostics haven't changed,
      // skip calling collection.set() to avoid VS Code's repaint overhead.
      const diagKey = _fingerprintDiags(diagnostics);
      if (diagKey !== state.lastDiagKey) {
        state.lastDiags = diagnostics;
        state.lastDiagKey = diagKey;
        collection.set(document.uri, diagnostics);
      }

      state.lastLintVersion = scheduledVersion;
      if (state.pendingVersion === scheduledVersion) {
        state.pendingVersion = null;
      }
    } catch (err) {
      // Never let linting crash the extension
      console.error('[IncrementalLinter] Error:', err.message);
      if (state.pendingVersion === scheduledVersion) {
        state.pendingVersion = null;
      }
    } finally {
      if (state.runningSince === startedAt) {
        state.runningSince = 0;
        state.rerun?.();
      }
    }
  }
}

function getDocumentLength(document) {
  if (
    document &&
    typeof document.offsetAt === 'function' &&
    typeof document.lineAt === 'function' &&
    document.lineCount > 0
  ) {
    const lastLineNumber = document.lineCount - 1;
    const lastLine = document.lineAt(lastLineNumber);
    return document.offsetAt(
      new vscode.Position(lastLineNumber, lastLine.text.length),
    );
  }

  if (!document || typeof document.getText !== 'function') {
    return 0;
  }

  return document.getText().length;
}

// Severity lookup — maps directly to vscode enum
function _getSeverity(level) {
  switch (level) {
    case 'warning':
      return vscode.DiagnosticSeverity.Warning;
    case 'info':
      return vscode.DiagnosticSeverity.Information;
    case 'hint':
      return vscode.DiagnosticSeverity.Hint;
    default:
      return vscode.DiagnosticSeverity.Error;
  }
}

/**
 * Compute a cheap string fingerprint of a diagnostic array.
 * Used to detect whether VS Code diagnostics actually changed before
 * invoking collection.set() (which triggers a repaint + editor decoration).
 * @param {import('vscode').Diagnostic[]} diags
 * @returns {string}
 */
function _fingerprintDiags(diags) {
  if (diags.length === 0) return '';
  let s = '';
  for (const d of diags) {
    s += `${d.range.start.line}:${d.range.start.character}:${d.severity}:${d.message}|`;
  }
  return s;
}

// Global singleton – one linter shared across the extension lifecycle
let _instance = null;

/**
 * Get (or create) the global IncrementalLinter singleton.
 * @returns {IncrementalLinter}
 */
function getIncrementalLinter() {
  if (!_instance) _instance = new IncrementalLinter();
  return _instance;
}

module.exports = { IncrementalLinter, getIncrementalLinter };
