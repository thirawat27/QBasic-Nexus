'use strict';

/**
 * Compilation result
 */
class CompilationResult {
  constructor(code, diagnostics, metadata = {}) {
    this.code = code;
    this.diagnostics = diagnostics;
    this.metadata = metadata;
    this.success = !diagnostics.hasErrors();
  }

  /** Check if compilation was successful */
  isSuccess() {
    return this.success;
  }

  /** Get generated code */
  getCode() {
    return this.code;
  }

  /** Get all diagnostics */
  getDiagnostics() {
    return this.diagnostics.getAll();
  }

  /** Get errors only */
  getErrors() {
    return this.diagnostics.getBySeverity('error');
  }

  /** Get warnings only */
  getWarnings() {
    return this.diagnostics.getBySeverity('warning');
  }

  /** Format diagnostics for display */
  formatDiagnostics() {
    return this.diagnostics.format();
  }

  /** Get compilation metadata */
  getMetadata() {
    return this.metadata;
  }
}

module.exports = { CompilationResult };
