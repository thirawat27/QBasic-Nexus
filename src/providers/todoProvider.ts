import vscode = require('vscode');
import { KEYWORD_RANK, scanTodoComments } from '../shared/todoComments';
const UTF8_DECODER = new TextDecoder('utf-8');
const CRITICAL_TODO_KEYWORDS = new Set(['FIXME', 'FIXIT', 'HACK', 'BUG']);

class TodoItem extends vscode.TreeItem {
  declare range: any;
  declare uri: any;
  declare keyword: any;
  declare sortRank: any;
  declare sortFilePath: any;
  declare sortLine: any;
  declare iconPath: any;
  declare tooltip: any;
  declare description: any;
  declare command: any;

  constructor(label, collapsibleState, range, uri, keyword) {
    super(label, collapsibleState);
    this.range = range;
    this.uri = uri;
    this.keyword = keyword;
    this.sortRank = KEYWORD_RANK[keyword] || 4;
    this.sortFilePath = uri.fsPath || uri.toString();
    this.sortLine = range.start.line;
    
    // Set icons based on keyword
    if (keyword === 'TODO') {
      this.iconPath = new vscode.ThemeIcon('checklist');
    } else if (CRITICAL_TODO_KEYWORDS.has(keyword)) {
      this.iconPath = new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground'));
    } else if (keyword === 'NOTE') {
      this.iconPath = new vscode.ThemeIcon('info', new vscode.ThemeColor('infoForeground'));
    } else {
      this.iconPath = new vscode.ThemeIcon('comment');
    }

    this.tooltip = `${this.label} in ${vscode.workspace.asRelativePath(uri)}`;
    this.description = `Line ${range.start.line + 1}`;
    
    this.command = {
      command: 'vscode.open',
      title: 'Open File',
      arguments: [this.uri, { selection: this.range }]
    };
  }
}

class QBasicTodoProvider {
  declare _onDidChangeTreeData: any;
  declare onDidChangeTreeData: any;
  declare todos: any;
  declare _fileTodoCache: any;
  declare _initialScanComplete: any;
  declare _scanPromise: any;
  /** Files changed since they were last read; re-read on the next request. */
  declare _pendingRefreshes: any;
  /** Bumped by a full refresh, which makes a running scan stale. */
  declare _scanGeneration: any;

  constructor() {
    /** @type {vscode.EventEmitter<void>} */
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    this.todos = [];
    this._fileTodoCache = new Map();
    this._initialScanComplete = false;
    this._scanPromise = null;
    this._pendingRefreshes = new Map();
    this._scanGeneration = 0;
  }

  refresh(target?: vscode.Uri | vscode.TextDocument) {
    if (target) {
      this._pendingRefreshes.set(target.toString(), target);
    } else {
      this._scanGeneration++;
      this._initialScanComplete = false;
      this._fileTodoCache.clear();
      this._pendingRefreshes.clear();
      this.todos = [];
    }

    this._onDidChangeTreeData.fire();
  }

  remove(target) {
    if (!target) {
      this.refresh();
      return;
    }

    const key = target.toString();
    if (this._scanPromise) {
      // The running scan may have read the file already: check it again after.
      this._pendingRefreshes.set(key, target);
    } else {
      this._pendingRefreshes.delete(key);
    }
    this._fileTodoCache.delete(key);
    this._rebuildTodos();
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element) {
    return element;
  }

  async getChildren(element) {
    if (element) {
      return Promise.resolve([]);
    } else {
      await this._ensureTodos();
      return Promise.resolve(this.todos);
    }
  }

  async scanWorkspace() {
    if (this._scanPromise) {
      return this._scanPromise;
    }

    const generation = this._scanGeneration;
    this._scanPromise = (async () => {
      const nextCache = new Map();

      if (!vscode.workspace.workspaceFolders) {
        this._fileTodoCache = nextCache;
        this._initialScanComplete = true;
        this._pendingRefreshes.clear();
        this.todos = [];
        return;
      }

      const files = new Map();
      for (const folder of vscode.workspace.workspaceFolders) {
        const folderFiles = await vscode.workspace.findFiles(
          new vscode.RelativePattern(folder, '**/*.{bas,bi,bm,inc}'),
          '**/{node_modules,.git}/**'
        );
        for (const file of folderFiles) {
          files.set(file.toString(), file);
        }
      }

      for (const file of files.values()) {
        const fileTodos = await this._readTodosFromFile(file);
        if (fileTodos.length > 0) {
          nextCache.set(file.toString(), {
            uri: file,
            todos: fileTodos,
          });
        }
      }

      if (generation !== this._scanGeneration) return;

      // Pending refreshes stay: those files changed during the scan, which may
      // have read them before.
      this._fileTodoCache = nextCache;
      this._initialScanComplete = true;
      this._rebuildTodos();
    })().finally(() => {
      this._scanPromise = null;
    });

    return this._scanPromise;
  }

  async _ensureTodos() {
    // Again when a full refresh made the scan stale.
    while (!this._initialScanComplete) {
      await this.scanWorkspace();
    }

    if (this._pendingRefreshes.size === 0) {
      return;
    }

    const pendingFiles = Array.from(this._pendingRefreshes.values());
    this._pendingRefreshes.clear();

    for (const file of pendingFiles) {
      await this._refreshFile(file);
    }

    this._rebuildTodos();
  }

  async _refreshFile(file) {
    const key = file.toString();
    const fileTodos = await this._readTodosFromFile(file);

    if (fileTodos.length > 0) {
      this._fileTodoCache.set(key, { uri: file, todos: fileTodos });
    } else {
      this._fileTodoCache.delete(key);
    }
  }

  async _readTodosFromFile(file) {
    try {
      const textStr = await vscode.workspace.fs.readFile(file);
      const text = UTF8_DECODER.decode(textStr);
      return this._extractTodos(text, file);
    } catch (e) {
      // A file deleted since it was listed simply has no TODOs.
      if (e?.code !== 'FileNotFound' && e?.code !== 'ENOENT') {
        console.error(`Error scanning file for TODOs: ${file.fsPath}`, e);
      }
      return [];
    }
  }

  _extractTodos(text, file) {
    return scanTodoComments(text).map((match) => {
      const startPos = new vscode.Position(match.line, match.start);
      const endPos = new vscode.Position(match.line, match.end);
      const range = new vscode.Range(startPos, endPos);

      return new TodoItem(
          match.label,
          vscode.TreeItemCollapsibleState.None,
          range,
          file,
          match.keyword
        );
    });
  }

  _rebuildTodos() {
    const todos = [];

    for (const entry of this._fileTodoCache.values()) {
      for (const todo of entry.todos) {
        todos.push(todo);
      }
    }

    todos.sort((a, b) => {
      if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;

      const fileCompare = a.sortFilePath.localeCompare(b.sortFilePath);
      if (fileCompare !== 0) return fileCompare;

      return a.sortLine - b.sortLine;
    });

    this.todos = todos;
  }
}

export {
  QBasicTodoProvider,
  TodoItem,
};
