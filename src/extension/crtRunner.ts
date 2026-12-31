/**
 * QBasic Nexus - CRT Runner
 * Runs QBasic code in the Retro CRT Webview
 *
 * Performance 
 *  - Routes through the high-level Compiler wrapper which uses the tiered
 *    L1/L2 compilation cache (FNV-1a keyed).
 *  - Repeated runs on the same source skip re-tokenisation entirely.
 *  - The screen opens while the program compiles.
 */

import vscode = require('vscode');
import path = require('path');
import { CONFIG } from './constants';
import { state } from './state';
import { log } from './utils';
import { getWebviewManager } from './lazyModules';
import { getCompileWorkerClient } from '../managers/CompileWorkerClient';

async function runInCrt() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== CONFIG.LANGUAGE_ID) {
    vscode.window.showWarningMessage('📄 Please open a QBasic file first.');
    return;
  }

  const document = editor.document;
  const sourceCode = document.getText();
  const fileName = path.basename(document.uri.fsPath);

  // Start the worker and the screen now, while the file is saved and compiled.
  getCompileWorkerClient().prepare();

  // Save if dirty. A new file, such as a lesson, runs without asking for a name.
  if (document.isDirty && !document.isUntitled) await document.save();

  const webviewManager = getWebviewManager();
  let openedPanel = null;
  try {
    log('Transpiling for CRT Webview...', 'info');

    // A program with known errors does not run, so it gets no empty screen.
    const hasErrors = state.diagnosticCollection
      ?.get(document.uri)
      ?.some(({ severity }) => severity === vscode.DiagnosticSeverity.Error);
    let opening = null;
    if (!webviewManager.currentPanel && !hasErrors) {
      opening = webviewManager.createOrShow(state.extensionContext.extensionUri);
      openedPanel = webviewManager.currentPanel;
    }

    // Falls back to the compiler in this process when no worker can start.
    const result = await getCompileWorkerClient().compile(
      sourceCode,
      {
        sourcePath: document.uri.fsPath,
        priority: 100,
      },
      {
        target: 'web',
        cache: true,
        optimizationLevel: 2,
      },
    );

    if (!result.isSuccess()) {
      const msg = result.getErrors().map((e) => e.message).join('; ');
      throw new Error(msg || 'Compilation failed');
    }

    const meta = result.getMetadata();
    if (meta.cached) {
      log(`CRT: cache hit (age ${meta.cacheAge}ms)`, 'info');
    } else {
      log(`CRT: compiled in ${(meta.totalTime || 0).toFixed(1)}ms`, 'info');
    }

    // Launch Webview
    await opening;
    openedPanel = null;
    await webviewManager.runCode(
      result.getCode(),
      fileName,
      state.extensionContext.extensionUri,
      document.uri.fsPath,
    );

    log('Launched Retro CRT 📺', 'success');
  } catch (error) {
    if (openedPanel && webviewManager.currentPanel === openedPanel) openedPanel.dispose();
    vscode.window.showErrorMessage(`❌ Failed to run in CRT: ${error.message}`);
    log(`CRT Error: ${error.message}`, 'error');
  }
}

export {
  runInCrt,
};
