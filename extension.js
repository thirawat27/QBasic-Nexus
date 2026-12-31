/**
 * QBasic Nexus - The Ultimate QBasic/QB64 Environment for VS Code
 * A professional-grade development suite designed to bring QBasic and QB64
 * into the modern era. Features a powerful transpiler, real-time visualization,
 * and comprehensive language support including graphics, sound, and file I/O.
 *
 * Key Capabilities:
 * - Intelligent Code Analysis: Real-time linting, IntelliSense, and symbol navigation
 * - Dual-Engine Execution: Native QB64 compilation + High-performance Web Transpiler
 * - Advanced Visualization: Neon CRT aesthetic with GPU-accelerated graphics
 * - Virtual File System: Persistent file I/O support within the web runtime
 * - Rich Tooling: Formatting, refactoring, and extensive debugging helpers
 *
 * Entry point — wires everything together and delegates to focused sub-modules.
 */

'use strict';

const vscode = require('vscode');

// ── Sub-modules ──────────────────────────────────────────────────────────────
const { CONFIG, COMMANDS } = require('./src/extension/constants');
const { state } = require('./src/extension/state');
const {
  debounce,
  throttle,
  invalidateConfigCache,
} = require('./src/extension/utils');
const { getCompileWorkerClient } = require('./src/managers/CompileWorkerClient');
const { getLintWorkerClient } = require('./src/managers/LintWorkerClient');
const {
  updateStatusBar,
  updateCodeStats,
} = require('./src/extension/statusBar');
const { lintDocument } = require('./src/extension/linting');
const { showCodeStatsDetail } = require('./src/extension/codeStats');
const { executeCompile } = require('./src/extension/compileCommand');
const { runInCrt } = require('./src/extension/crtRunner');
const {
  maybeAutoConfigureQB64,
  refreshCompilerIdentity,
} = require('./src/extension/qb64Compiler');
const {
  selectCompileWorkerResilience,
  selectLintWorkerResilience,
} = require('./src/extension/workerSettings');
const {
  showSystemQuickActions,
  selectAutoFormat,
  selectCompilerArgs,
  selectCompilerPath,
  selectEnableLinting,
  selectLineNumberSettings,
  selectLintDelay,
} = require('./src/extension/systemSettings');
const {
  removeLineNumbers,
  renumberLines,
} = require('./src/commands/lineNumbers');
const {
  showAsciiChart,
  insertChrFromAsciiChart,
} = require('./src/extension/asciiChart');
const { openHelp } = require('./src/extension/helpCommand');
const { getWebviewManager } = require('./src/extension/lazyModules');
const { getIncrementalLinter } = require('./src/managers/IncrementalLinter');
const { workspaceAnalyzer } = require('./src/shared/workspaceAnalysis');

// ── Language Providers ───────────────────────────────────────────────────────
const {
  invalidateCache,
  QBasicDocumentSymbolProvider,
  QBasicDefinitionProvider,
  QBasicCompletionItemProvider,
  QBasicHoverProvider,
  QBasicSignatureHelpProvider,
  QBasicDocumentSemanticTokenProvider,
  QBasicSemanticTokensLegend,
  invalidateSemanticTokenCache,
  QBasicDocumentFormattingEditProvider,
  QBasicFoldingRangeProvider,
  QBasicDocumentHighlightProvider,
  QBasicRenameProvider,
  QBasicCodeActionProvider,
  QBasicReferenceProvider,
  QBasicOnTypeFormattingEditProvider,
  QBasicColorProvider,
  activateDecorators,
  QBasicTodoProvider,
  QBasicDocumentLinkProvider,
  QBasicWorkspaceSymbolProvider,
  QBasicCodeLensProvider,
  QBasicCallHierarchyProvider,
  QBasicInlayHintsProvider,
} = require('./src/providers/index');
const {
  updateCompatDiagnostics,
  removeCompatDiagnostics,
  disposeCompatDiagnostics,
} = require('./src/extension/compatDiagnostics');
const { QB64TaskProvider } = require('./src/extension/buildTask');
const {
  updateInsightDiagnostics,
  removeInsightDiagnostics,
  disposeInsightDiagnostics,
} = require('./src/extension/codeInsightDiagnostics');
const { registerDebugger } = require('./src/debug/debugAdapter');

// ── Lazy-loaded modules ──────────────────────────────────────────────────────
let _TutorialManager = null;

function getTutorialManager() {
  if (!_TutorialManager)
    _TutorialManager = require('./src/managers/TutorialManager');
  return _TutorialManager;
}

/** Forget a document's lint state and take its problems off the list. */
function stopLinting(uri) {
  getIncrementalLinter().removeDocument(uri.toString());
  state.diagnosticCollection?.delete(uri);
}

/** Look for problems in a document that came into view. */
function checkDocument(document) {
  lintDocument(document);
  updateCompatDiagnostics(document, { immediate: true });
  updateInsightDiagnostics(document);
}

function isQBasicTarget(target) {
  const fsPath = target?.fsPath || target?.uri?.fsPath || '';
  return /\.(?:bas|bi|bm|inc)$/i.test(fsPath);
}

// ============================================================================
// EXTENSION ACTIVATION
// ============================================================================

async function activate(context) {
  console.log('[QBasic Nexus] ⚡ Extension activated');
  const startTime = Date.now();

  state.extensionContext = context;

  const workerResilienceKeys = [
    CONFIG.COMPILE_WORKER_MAX_QUEUE_SIZE,
    CONFIG.COMPILE_WORKER_REQUEST_TIMEOUT_MS,
    CONFIG.LINT_WORKER_MAX_QUEUE_SIZE,
    CONFIG.LINT_WORKER_REQUEST_TIMEOUT_MS,
  ];

  // The next request starts a worker with the new settings.
  function recycleWorkerClients() {
    try {
      getCompileWorkerClient().dispose();
    } catch {
      // Ignore failures and let compile path fallback safely.
    }

    try {
      getLintWorkerClient().dispose();
    } catch {
      // Ignore failures and let lint path fallback safely.
    }
  }

  // Initialize diagnostic collection
  state.diagnosticCollection =
    vscode.languages.createDiagnosticCollection('qbasic-nexus');
  context.subscriptions.push(state.diagnosticCollection);
  // Apart from the linter's, so that neither removes the problems of the other.
  state.buildDiagnosticCollection =
    vscode.languages.createDiagnosticCollection('qbasic-nexus-build');
  context.subscriptions.push(state.buildDiagnosticCollection);
  state.compatDiagnosticCollection =
    vscode.languages.createDiagnosticCollection('qbasic-nexus-compat');
  context.subscriptions.push(state.compatDiagnosticCollection);
  state.insightDiagnosticCollection =
    vscode.languages.createDiagnosticCollection('qbasic-nexus-insights');
  context.subscriptions.push(state.insightDiagnosticCollection);

  // Initialize status bars
  state.statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100,
  );
  state.statusBarItem.command = COMMANDS.COMPILE_RUN;
  context.subscriptions.push(state.statusBarItem);

  state.internalBuildBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    99,
  );
  state.internalBuildBarItem.command = COMMANDS.SHOW_SYSTEM_QUICK_ACTIONS;
  context.subscriptions.push(state.internalBuildBarItem);

  state.statsBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  state.statsBarItem.command = COMMANDS.SHOW_STATS;
  context.subscriptions.push(state.statsBarItem);

  // ── Register language providers ──────────────────────────────────────────
  const selector = { language: CONFIG.LANGUAGE_ID };
  const codeLensProvider = new QBasicCodeLensProvider();
  const inlayHintsProvider = new QBasicInlayHintsProvider();

  context.subscriptions.push(
    // Core providers
    vscode.languages.registerDocumentSymbolProvider(
      selector,
      new QBasicDocumentSymbolProvider(),
    ),
    vscode.languages.registerDefinitionProvider(
      selector,
      new QBasicDefinitionProvider(),
    ),
    vscode.languages.registerDocumentFormattingEditProvider(
      selector,
      new QBasicDocumentFormattingEditProvider(),
    ),
    vscode.languages.registerCompletionItemProvider(
      selector,
      new QBasicCompletionItemProvider(),
    ),
    vscode.languages.registerHoverProvider(selector, new QBasicHoverProvider()),
    vscode.languages.registerSignatureHelpProvider(
      selector,
      new QBasicSignatureHelpProvider(),
      '(',
      ',',
      ' ',
    ),
    vscode.languages.registerDocumentSemanticTokensProvider(
      selector,
      new QBasicDocumentSemanticTokenProvider(),
      QBasicSemanticTokensLegend,
    ),

    // Enhanced providers
    vscode.languages.registerFoldingRangeProvider(
      selector,
      new QBasicFoldingRangeProvider(),
    ),
    vscode.languages.registerDocumentHighlightProvider(
      selector,
      new QBasicDocumentHighlightProvider(),
    ),
    vscode.languages.registerRenameProvider(
      selector,
      new QBasicRenameProvider(),
    ),
    vscode.languages.registerCodeActionsProvider(
      selector,
      new QBasicCodeActionProvider(),
      {
        providedCodeActionKinds: [
          vscode.CodeActionKind.QuickFix,
          vscode.CodeActionKind.RefactorExtract,
          vscode.CodeActionKind.RefactorRewrite,
        ],
      },
    ),
    vscode.languages.registerReferenceProvider(
      selector,
      new QBasicReferenceProvider(),
    ),
    vscode.languages.registerOnTypeFormattingEditProvider(
      selector,
      new QBasicOnTypeFormattingEditProvider(),
      '\n',
    ),
    vscode.languages.registerColorProvider(
      selector,
      new QBasicColorProvider(),
    ),
    vscode.languages.registerDocumentRangeFormattingEditProvider(
      selector,
      new QBasicDocumentFormattingEditProvider(),
    ),
    vscode.languages.registerDocumentLinkProvider(
      selector,
      new QBasicDocumentLinkProvider(),
    ),
    vscode.languages.registerWorkspaceSymbolProvider(
      new QBasicWorkspaceSymbolProvider(),
    ),
    vscode.languages.registerCodeLensProvider(selector, codeLensProvider),
    vscode.languages.registerCallHierarchyProvider(
      selector,
      new QBasicCallHierarchyProvider(),
    ),
    vscode.languages.registerInlayHintsProvider(selector, inlayHintsProvider),
    vscode.tasks.registerTaskProvider(CONFIG.TASK_TYPE, new QB64TaskProvider()),
  );
  registerDebugger(context);

  // ── Activate custom internal decorators ──────────────────────────────────
  activateDecorators(context);

  // ── Register Todo Tree View ──────────────────────────────────────────────
  const todoProvider = new QBasicTodoProvider();
  const qbasicFileWatcher = vscode.workspace.createFileSystemWatcher(
    '**/*.{bas,bi,bm,inc}',
  );
  context.subscriptions.push(
    qbasicFileWatcher,
    vscode.window.registerTreeDataProvider('qbasic-todo', todoProvider),
    vscode.commands.registerCommand('qbasic-nexus.refreshTodo', () => todoProvider.refresh()),
    qbasicFileWatcher.onDidChange((uri) => {
      // Reads the file only when its time stamp changed: a save in the editor
      // is reported here too.
      void workspaceAnalyzer.warmFile(uri);
      todoProvider.refresh(uri);
    }),
    qbasicFileWatcher.onDidCreate((uri) => {
      void workspaceAnalyzer.warmFile(uri);
      todoProvider.refresh(uri);
    }),
    qbasicFileWatcher.onDidDelete((uri) => {
      workspaceAnalyzer.invalidateFile(uri);
      todoProvider.remove(uri);
    }),
  );

  // ── Register commands ────────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.COMPILE, () =>
      executeCompile(false),
    ),
    vscode.commands.registerCommand(COMMANDS.COMPILE_RUN, () =>
      executeCompile(true),
    ),
    vscode.commands.registerCommand(COMMANDS.RUN_CRT, runInCrt),
    vscode.commands.registerCommand(COMMANDS.START_TUTORIAL, () => {
      // Lazy-wire on first use: load both modules and connect them
      const tm = getTutorialManager();
      tm.setWebviewManager(getWebviewManager());
      return tm.startTutorial(state.extensionContext);
    }),
    vscode.commands.registerCommand(COMMANDS.OPEN_HELP, openHelp),
    vscode.commands.registerCommand(COMMANDS.SHOW_STATS, showCodeStatsDetail),
    vscode.commands.registerCommand(
      COMMANDS.REMOVE_LINE_NUMBERS,
      removeLineNumbers,
    ),
    vscode.commands.registerCommand(COMMANDS.RENUMBER_LINES, renumberLines),
    vscode.commands.registerCommand(COMMANDS.SHOW_ASCII_CHART, () =>
      showAsciiChart(context.extensionUri),
    ),
    vscode.commands.registerCommand(
      COMMANDS.INSERT_CHR_FROM_ASCII,
      insertChrFromAsciiChart,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SHOW_SYSTEM_QUICK_ACTIONS,
      showSystemQuickActions,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SELECT_COMPILER_PATH,
      selectCompilerPath,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SELECT_COMPILER_ARGS,
      selectCompilerArgs,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SELECT_COMPILE_WORKER_RESILIENCE,
      selectCompileWorkerResilience,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SELECT_LINT_WORKER_RESILIENCE,
      selectLintWorkerResilience,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SELECT_ENABLE_LINTING,
      selectEnableLinting,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SELECT_LINT_DELAY,
      selectLintDelay,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SELECT_AUTO_FORMAT,
      selectAutoFormat,
    ),
    vscode.commands.registerCommand(
      COMMANDS.SELECT_LINE_NUMBER_SETTINGS,
      selectLineNumberSettings,
    ),
  );

  // ── Event handlers ───────────────────────────────────────────────────────
  const throttledStatsUpdate = throttle(updateCodeStats, 500);
  const debouncedStatusUpdate = debounce(updateStatusBar, 200);

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      debouncedStatusUpdate();
      if (editor) {
        void maybeAutoConfigureQB64(editor);
        if (editor.document.languageId === CONFIG.LANGUAGE_ID) {
          void workspaceAnalyzer.prepareWorkspace(editor.document);
        }
        checkDocument(editor.document);
        throttledStatsUpdate(editor.document);
      } else {
        if (state.statsBarItem) state.statsBarItem.hide();
      }
    }),
    // A file can come into view without becoming the active one: in a split
    // editor, or while the Output panel has the focus.
    vscode.window.onDidChangeVisibleTextEditors((editors) => {
      for (const editor of editors) {
        if (editor !== vscode.window.activeTextEditor) checkDocument(editor.document);
      }
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      // Invalidate cache
      invalidateCache(e.document.uri);
      invalidateSemanticTokenCache(e.document.uri);

      // Lint and update stats
      lintDocument(e.document);
      updateCompatDiagnostics(e.document);
      updateInsightDiagnostics(e.document);
      throttledStatsUpdate(e.document);
    }),
    vscode.workspace.onWillSaveTextDocument((e) => {
      const autoFormat = vscode.workspace
        .getConfiguration(CONFIG.SECTION)
        .get(CONFIG.AUTO_FORMAT, true);
      if (autoFormat && e.document.languageId === CONFIG.LANGUAGE_ID) {
        try {
          const editor = vscode.window.activeTextEditor;
          const tabSize =
            editor && editor.document === e.document
              ? editor.options.tabSize
              : 4;
          const insertSpaces =
            editor && editor.document === e.document
              ? editor.options.insertSpaces
              : true;

          const formatter = new QBasicDocumentFormattingEditProvider();
          const edits = formatter.provideDocumentFormattingEdits(e.document, {
            tabSize,
            insertSpaces,
          });
          if (edits && edits.length > 0) {
            e.waitUntil(Promise.resolve(edits));
          }
        } catch (err) {
          console.error('Format on save failed:', err);
        }
      }
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.languageId === CONFIG.LANGUAGE_ID) {
        workspaceAnalyzer.invalidateFile(doc);
        void workspaceAnalyzer.warmFile(doc);
        todoProvider.refresh(doc.uri);
        invalidateSemanticTokenCache(doc.uri);
        // Unused-procedure and duplicate results depend on other files.
        for (const editor of vscode.window.visibleTextEditors) {
          updateInsightDiagnostics(editor.document);
        }
      }
      lintDocument(doc);
      updateCodeStats(doc);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      // Drop the cached settings snapshot first so every downstream handler
      // below reads post-change values.
      invalidateConfigCache();

      const workerResilienceChanged = workerResilienceKeys.some((key) =>
        e.affectsConfiguration(`${CONFIG.SECTION}.${key}`),
      );

      if (workerResilienceChanged) {
        recycleWorkerClients();
      }

      if (e.affectsConfiguration(CONFIG.SECTION)) {
        updateStatusBar();
        codeLensProvider.refresh();
        inlayHintsProvider.refresh();
        for (const doc of vscode.workspace.textDocuments) {
          updateInsightDiagnostics(doc);
        }
      }

      if (e.affectsConfiguration(`${CONFIG.SECTION}.${CONFIG.ENABLE_LINT}`)) {
        // Turned on, the visible files are checked; turned off, none is shown.
        for (const doc of vscode.workspace.textDocuments) stopLinting(doc.uri);
        for (const editor of vscode.window.visibleTextEditors) {
          lintDocument(editor.document);
        }
      }

      if (
        e.affectsConfiguration(`${CONFIG.SECTION}.${CONFIG.COMPILER_PATH}`) ||
        e.affectsConfiguration(`${CONFIG.SECTION}.${CONFIG.WARN_QB64PE_ONLY}`)
      ) {
        void refreshCompilerIdentity().then(() => {
          for (const doc of vscode.workspace.textDocuments) {
            updateCompatDiagnostics(doc, { immediate: true });
          }
        });
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      workspaceAnalyzer.clear();
      todoProvider.refresh();
    }),
    vscode.workspace.onDidCreateFiles((event) => {
      for (const file of event.files) {
        if (!isQBasicTarget(file)) continue;
        void workspaceAnalyzer.warmFile(file);
        todoProvider.refresh(file);
      }
    }),
    vscode.workspace.onDidDeleteFiles((event) => {
      for (const file of event.files) {
        if (!isQBasicTarget(file)) continue;
        workspaceAnalyzer.invalidateFile(file);
        todoProvider.remove(file);
        invalidateSemanticTokenCache(file);
      }
    }),
    vscode.workspace.onDidRenameFiles((event) => {
      for (const { oldUri, newUri } of event.files) {
        if (isQBasicTarget(oldUri)) {
          workspaceAnalyzer.invalidateFile(oldUri);
          todoProvider.remove(oldUri);
          invalidateSemanticTokenCache(oldUri);
        }
        if (isQBasicTarget(newUri)) {
          void workspaceAnalyzer.warmFile(newUri);
          todoProvider.refresh(newUri);
          invalidateSemanticTokenCache(newUri);
        }
      }
    }),
    vscode.window.onDidCloseTerminal((t) => {
      if (t === state.terminal) {
        state.terminal = null;
        state.terminalCwd = null;
      }
    }),
    // Memory leak fix: remove incremental linter state when doc is closed
    vscode.workspace.onDidCloseTextDocument((doc) => {
      stopLinting(doc.uri);
      removeCompatDiagnostics(doc.uri);
      removeInsightDiagnostics(doc.uri);
      invalidateCache(doc.uri);
      invalidateSemanticTokenCache(doc.uri);
    }),
  );

  // ── Initial setup ────────────────────────────────────────────────────────
  updateStatusBar();
  if (vscode.window.activeTextEditor) {
    const doc = vscode.window.activeTextEditor.document;
    void maybeAutoConfigureQB64(vscode.window.activeTextEditor);
    if (doc.languageId === CONFIG.LANGUAGE_ID) {
      void workspaceAnalyzer.prepareWorkspace(doc);
    }
    updateCodeStats(doc);
  }
  for (const { document } of vscode.window.visibleTextEditors) lintDocument(document);

  void refreshCompilerIdentity();

  const activationTime = Date.now() - startTime;
  console.log(`[QBasic Nexus] ✅ Ready in ${activationTime}ms`);
}

// ============================================================================
// EXTENSION DEACTIVATION
// ============================================================================

function deactivate() {
  console.log('[QBasic Nexus] Extension deactivated');

  // Drop cached settings so a later reactivation starts from a clean read
  invalidateConfigCache();

  // Dispose the incremental linter (cancels all pending timers)
  getIncrementalLinter().dispose();
  disposeCompatDiagnostics();
  disposeInsightDiagnostics();
  getCompileWorkerClient().dispose();
  workspaceAnalyzer.dispose();

  // Dispose VS Code resources
  state.statusBarItem?.dispose();
  state.internalBuildBarItem?.dispose();
  state.statsBarItem?.dispose();
  state.outputChannel?.dispose();
  state.diagnosticCollection?.dispose();
  state.buildDiagnosticCollection?.dispose();
  state.compatDiagnosticCollection?.dispose();
  state.insightDiagnosticCollection?.dispose();
  state.terminal?.dispose();

  // Clear references
  state.statusBarItem = null;
  state.internalBuildBarItem = null;
  state.statsBarItem = null;
  state.outputChannel = null;
  state.diagnosticCollection = null;
  state.buildDiagnosticCollection = null;
  state.compatDiagnosticCollection = null;
  state.insightDiagnosticCollection = null;
  state.terminal = null;
  state.terminalCwd = null;
  state.extensionContext = null;
}

module.exports = { activate, deactivate };
