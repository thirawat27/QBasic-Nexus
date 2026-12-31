/**
 * QBasic Nexus - Compile Command
 * Entry point for compile / compile-and-run commands
 */

import vscode = require('vscode');
import { CONFIG } from './constants';
import { state } from './state';
import { runQB64Compiler } from './qb64Compiler';

/**
 * Execute compile (and optionally run) command
 * @param {boolean} shouldRun
 */
async function executeCompile(shouldRun) {
  // Prevent concurrent compilations (race condition fix)
  if (state.isCompiling) {
    vscode.window.showInformationMessage(
      '⏳ Compilation already in progress...',
    );
    return;
  }

  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== CONFIG.LANGUAGE_ID) {
    vscode.window.showWarningMessage('📄 Please open a QBasic file first.');
    return;
  }

  let document = editor.document;

  if (document.isUntitled) {
    // Saving a new file opens another document, with the chosen name.
    const savedUri = await vscode.workspace.save(document.uri);
    if (!savedUri) {
      vscode.window.showWarningMessage(
        '💾 File must be saved before compiling.',
      );
      return;
    }
    document = await vscode.workspace.openTextDocument(savedUri);
  } else if (document.isDirty) {
    // Auto-save if dirty
    const saved = await document.save();
    if (!saved) {
      vscode.window.showWarningMessage(
        '💾 File must be saved before compiling.',
      );
      return;
    }
  }

  // Set compilation flag to prevent concurrent runs
  state.isCompiling = true;

  try {
    await runQB64Compiler(document, shouldRun);
  } finally {
    // Always reset flag, even if compilation fails
    state.isCompiling = false;
  }
}

export {
  executeCompile,
};
