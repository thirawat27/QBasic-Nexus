/**
 * QBasic Nexus - Lazy Module Loader
 * Centralizes all lazy-loaded heavy modules to avoid circular dependencies.
 *
 * Pattern: load on first use, cache reference, never re-require.
 * This is the single source of truth for deferred module access.
 */

let _WebviewManager = null;

/**
 * Lazy-load and cache the WebviewManager class.
 * @returns {typeof import("../managers/WebviewManager")}
 */
function getWebviewManager() {
  if (!_WebviewManager) _WebviewManager = require('../managers/WebviewManager');
  return _WebviewManager;
}

export {
  getWebviewManager,
};
