/**
 * QBasic Nexus - Utility Functions
 * Shared utility functions used throughout the extension
 */

import vscode = require('vscode');
const fs = require('fs').promises;
import os = require('os');
import path = require('path');
import { execFile } from 'child_process';
import { defu } from 'defu';
import { CONFIG } from './constants';
import { state } from './state';

// Default values for every known config key
const CONFIG_DEFAULTS = Object.freeze({
  [CONFIG.COMPILER_PATH]: null,
  [CONFIG.COMPILER_ARGS]: '',
  [CONFIG.COMPILE_WORKER_MAX_QUEUE_SIZE]: 64,
  [CONFIG.COMPILE_WORKER_REQUEST_TIMEOUT_MS]: 30000,
  [CONFIG.LINT_WORKER_MAX_QUEUE_SIZE]: 96,
  [CONFIG.LINT_WORKER_REQUEST_TIMEOUT_MS]: 15000,
  [CONFIG.EXTERNAL_BUILD_TIMEOUT_MS]: 300000,
  [CONFIG.ENABLE_LINT]: true,
  [CONFIG.LINT_DELAY]: 500,
  [CONFIG.AUTO_FORMAT]: true,
  [CONFIG.LINE_NUMBER_START]: 1,
  [CONFIG.LINE_NUMBER_STEP]: 1,
});

/**
 * Create a debounced version of a function with cancel support
 */
function debounce(fn, delay) {
  let timer = null;
  const debounced = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, delay);
  };
  // Allow cancellation to prevent stale callbacks
  debounced.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return debounced;
}

/**
 * Create a throttled version of a function with trailing call support
 */
function throttle(fn, limit) {
  let inThrottle = false;
  let lastArgs = null;
  let timeoutId = null;

  const throttled = (...args) => {
    if (!inThrottle) {
      fn(...args);
      inThrottle = true;
      timeoutId = setTimeout(() => {
        inThrottle = false;
        if (lastArgs) {
          fn(...lastArgs);
          lastArgs = null;
        }
      }, limit);
    } else {
      lastArgs = args; // Save latest args for trailing call
    }
  };
  // Allow cancellation
  throttled.cancel = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    inThrottle = false;
    lastArgs = null;
  };
  return throttled;
}

/**
 * Get or create the output channel
 */
function getOutputChannel() {
  if (!state.outputChannel) {
    state.outputChannel = vscode.window.createOutputChannel(
      CONFIG.OUTPUT_CHANNEL,
    );
  }
  return state.outputChannel;
}

/**
 * Get or create a terminal instance
 */
function getTerminal(
  options: { cwd?: string; shellPath?: string; shellArgs?: string[] } = {},
) {
  const cwd = options.cwd || null;
  const shellPath = options.shellPath || null;
  const shellArgs = Array.isArray(options.shellArgs) ? options.shellArgs : [];
  const terminalKey = JSON.stringify({
    cwd,
    shellPath,
    shellArgs,
  });
  const needsNewTerminal =
    !state.terminal ||
    state.terminal.exitStatus !== undefined ||
    state.terminalKey !== terminalKey;

  if (needsNewTerminal) {
    state.terminal = vscode.window.createTerminal({
      name: CONFIG.TERMINAL_NAME,
      iconPath: new vscode.ThemeIcon('terminal'),
      cwd: cwd || undefined,
      shellPath: shellPath || undefined,
      shellArgs: shellArgs.length > 0 ? shellArgs : undefined,
    });
    state.terminalCwd = cwd;
    state.terminalKey = terminalKey;
  }
  return state.terminal;
}

/**
 * Check if a file exists
 */
async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Expand a user-provided path such as ~/qb64/qb64 into an absolute path.
 * @param {string|null|undefined} filePath
 * @returns {string|null}
 */
function expandHomePath(filePath) {
  if (filePath === null || filePath === undefined) return null;

  const value = String(filePath).trim();
  if (!value) return null;

  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(os.homedir(), value.slice(2));
  }

  return value;
}

/**
 * Split a shell-like argument string while preserving quoted segments.
 * Handles the common QB64 settings cases without shell evaluation.
 * @param {string|null|undefined} value
 * @returns {string[]}
 */
function splitCommandLineArgs(value) {
  if (!value || typeof value !== 'string') return [];

  const args = [];
  let current = '';
  let quote = null;
  let escapeNext = false;

  for (const char of value.trim()) {
    if (escapeNext) {
      current += char;
      escapeNext = false;
      continue;
    }

    if (char === '\\' && quote === '"') {
      escapeNext = true;
      continue;
    }

    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }

    if (/\s/.test(char)) {
      if (current) {
        args.push(current);
        current = '';
      }
      continue;
    }

    current += char;
  }

  if (escapeNext) current += '\\';
  if (current) args.push(current);

  return args;
}

const KILL_GRACE_MS = 3000;

/**
 * Windows: end a process and its descendants, looking again until none is
 * left. `taskkill /T` looks only once, so a child that is started at that
 * moment (QB64 starts one program after another) survives it, and can no longer
 * be found once its parent is gone. Processes are told apart by pid and
 * creation time, because Windows reuses pids. No double quotes: the script is
 * passed as an argument.
 */
function windowsKillTreeScript(pid: number) {
  return `
$tree = @{}
$since = $null
$quiet = 0
$clock = [Diagnostics.Stopwatch]::StartNew()
while ($quiet -lt 2 -and $clock.ElapsedMilliseconds -lt 10000) {
  $all = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate -ErrorAction Stop)
  if ($null -eq $since) {
    $root = $all | Where-Object { $_.ProcessId -eq ${pid} }
    if (-not $root) { exit 0 }
    $since = $root.CreationDate
    $tree[$root.ProcessId] = $since
  }
  do {
    $new = @($all | Where-Object {
      $_.CreationDate -ge $since -and $tree.ContainsKey($_.ParentProcessId) -and -not $tree.ContainsKey($_.ProcessId)
    })
    foreach ($p in $new) { $tree[$p.ProcessId] = $p.CreationDate }
  } while ($new.Count -gt 0)
  $alive = @($all | Where-Object { $tree.ContainsKey($_.ProcessId) -and $tree[$_.ProcessId] -eq $_.CreationDate } | Sort-Object CreationDate)
  foreach ($p in $alive) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  if ($alive.Count -gt 0) { $quiet = 0 } else { $quiet++ }
}
exit 0`;
}

/**
 * Send a signal to a process and everything it started: QB64 runs the C++
 * compiler through a shell, and killing only QB64 leaves that running.
 * - Windows has no signals; the whole tree is ended by force. The system tools
 *   are run by their absolute path, never looked up on PATH.
 * - Elsewhere the signal goes to the process group, which exists when the
 *   process was spawned with `detached`.
 *
 * @param {import('child_process').ChildProcess} proc
 * @param {'SIGTERM' | 'SIGKILL'} signal
 */
function killProcessTree(proc, signal) {
  const killOnly = () => {
    try {
      proc.kill(signal);
    } catch {
      // Process may already be gone; nothing else to do.
    }
  };

  if (!proc.pid) {
    killOnly();
    return;
  }

  if (process.platform === 'win32') {
    // Once it has exited, its pid can belong to another program.
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
    execFile(
      path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', windowsKillTreeScript(proc.pid)],
      { windowsHide: true },
      (error) => {
        if (!error || proc.exitCode !== null) return;
        // PowerShell is missing or not allowed to do this.
        execFile(
          path.join(system32, 'taskkill.exe'),
          ['/PID', String(proc.pid), '/T', '/F'],
          { windowsHide: true },
          (taskkillError) => {
            if (taskkillError) killOnly();
          },
        );
      },
    );
    return;
  }

  try {
    process.kill(-proc.pid, signal);
  } catch {
    // Not a group leader, or the whole group is gone.
    killOnly();
  }
}

/**
 * Stop a process and everything it started: SIGTERM now, SIGKILL after a short
 * grace period.
 *
 * @param {import('child_process').ChildProcess} proc
 * @returns {() => void} call when the process has exited
 */
function terminateProcess(proc) {
  killProcessTree(proc, 'SIGTERM');
  const forceTimer = setTimeout(() => killProcessTree(proc, 'SIGKILL'), KILL_GRACE_MS);
  forceTimer.unref?.();
  return () => {
    // The process ending does not mean its group ended: a child can ignore
    // SIGTERM. So the SIGKILL still goes out, except on Windows, where the
    // first call has already ended everything by force.
    if (process.platform === 'win32') clearTimeout(forceTimer);
  };
}

/**
 * Guard a spawned child process against hanging forever.
 *
 * External build tools (QB64, the packager CLI) can wedge — waiting on a
 * prompt, stuck in a backend compile, or deadlocked. Without a guard the
 * wrapping Promise never settles, which leaves state.isCompiling === true and
 * disables Compile/Run until the window is reloaded.
 *
 * Attaches a timer that stops the process and everything it started (see
 * terminateProcess). The process 'close'/'error' handler must call the returned
 * canceller so a normal, fast build never gets killed.
 *
 * @param {import('child_process').ChildProcess} proc
 * @param {number} timeoutMs  0 (or non-positive) disables the guard
 * @param {() => void} [onTimeout] invoked once, right before SIGTERM
 * @returns {() => void} cancel — ends the guard; safe to call repeatedly
 */
function attachProcessTimeout(proc, timeoutMs, onTimeout) {
  const normalized = Math.trunc(Number(timeoutMs));
  if (!proc || !Number.isFinite(normalized) || normalized <= 0) {
    return () => {};
  }

  let onExit = null;
  let killTimer = setTimeout(() => {
    killTimer = null;
    try {
      onTimeout?.();
    } catch {
      // Ignore reporting failures; killing the process is what matters.
    }
    onExit = terminateProcess(proc);
  }, normalized);
  killTimer.unref?.();

  return () => {
    if (killTimer) {
      clearTimeout(killTimer);
      killTimer = null;
    }
    onExit?.();
    onExit = null;
  };
}

// ── Configuration snapshot cache ─────────────────────────────────────────────
// getConfig() sits on the keystroke path (lintDocument calls it per edit).
// vscode.workspace.getConfiguration() plus a defu deep-merge per call is pure
// overhead there, so the merged snapshot is cached until VS Code reports a
// configuration change. invalidateConfigCache() is wired to
// onDidChangeConfiguration in extension.js.
/** @type {Record<string, any> | null} */
let _configSnapshot = null;

/**
 * Drop the cached configuration snapshot so the next read re-queries VS Code.
 * Must be called whenever extension settings may have changed.
 */
function invalidateConfigCache() {
  _configSnapshot = null;
}

/**
 * Build (or reuse) the merged configuration snapshot.
 * @returns {Record<string, any>}
 */
function _getConfigSnapshot() {
  if (_configSnapshot) return _configSnapshot;

  const section = vscode.workspace.getConfiguration(CONFIG.SECTION);
  const raw = {};
  for (const key of Object.keys(CONFIG_DEFAULTS)) {
    raw[key] = section.get(key);
  }
  // Frozen: the snapshot is shared by every reader, so accidental mutation
  // must fail loudly instead of silently corrupting other call sites.
  _configSnapshot = Object.freeze(defu(raw, CONFIG_DEFAULTS));
  return _configSnapshot;
}

/**
 * Get a single configuration value, merged with defaults via defu.
 * defu ensures: user setting → default (never null/undefined for known keys).
 * @param {string} key
 * @param {*} [fallback] - override fallback (optional, CONFIG_DEFAULTS used if omitted)
 */
function getConfig(key, fallback = undefined) {
  let value;

  if (Object.prototype.hasOwnProperty.call(CONFIG_DEFAULTS, key)) {
    value = _getConfigSnapshot()[key];
  } else {
    // Unknown key: no default to merge with, so read straight through.
    value = vscode.workspace.getConfiguration(CONFIG.SECTION).get(key);
  }

  // If still undefined/null AND a manual fallback was given, use it
  if ((value === undefined || value === null) && fallback !== undefined)
    return fallback;
  return value;
}

/**
 * Get ALL extension configuration values at once, merged with defaults.
 * Useful when multiple settings are needed in one call.
 * @returns {Record<string, any>}
 */
function getAllConfig() {
  return _getConfigSnapshot();
}

/**
 * Log message to output channel
 */
function log(message, type = 'info') {
  const channel = getOutputChannel();
  const prefix =
    {
      info: 'ℹ️',
      success: '✅',
      error: '❌',
      warning: '⚠️',
      debug: '🔍',
    }[type] || '';
  channel.appendLine(`${prefix} ${message}`);
}

export {
  debounce,
  throttle,
  attachProcessTimeout,
  terminateProcess,
  getOutputChannel,
  getTerminal,
  fileExists,
  expandHomePath,
  splitCommandLineArgs,
  getConfig,
  getAllConfig,
  invalidateConfigCache,
  log,
};
