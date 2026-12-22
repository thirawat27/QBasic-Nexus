/**
 * QBasic Nexus - Multi-Workspace Analysis System
 * Workspace-aware symbol analysis with isolated caches per workspace
 */

import fs = require('fs');
import path = require('path');
import {
  getDocumentAnalysis,
  analyzeQBasicText,
  findIdentifierMatchesInAnalysis,
  type DocumentAnalysis,
} from './documentAnalysis';
import { BoundedCache } from './boundedCache';
import { findIncludeDirectives, resolveIncludePath } from './includeDirectives';

// Conditional vscode import: tests and workers run outside VS Code.
let vscode: typeof import('vscode') | null;
try {
  vscode = require('vscode');
} catch {
  vscode = null;
}

/** One file's analysis, keyed by its absolute path. */
export interface FileAnalysisEntry {
  file: string;
  analysis: DocumentAnalysis;
}

const WORKSPACE_PARSE_YIELD_INTERVAL = 25;

/**
 * Comparison key for a file path: Windows file names are case-insensitive, and
 * an $INCLUDE can be written in another case.
 */
function pathKey(filePath: string) {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** The open editor document for a file, whose text may be unsaved. */
function findOpenDocument(filePath: string) {
  const key = pathKey(filePath);
  return (vscode?.workspace?.textDocuments || []).find(
    (doc) => doc.uri?.scheme === 'file' && pathKey(doc.uri.fsPath) === key,
  );
}

function hasUnsavedEditsElsewhere(document: import('vscode').TextDocument) {
  return (vscode?.workspace?.textDocuments || []).some(
    (doc) => doc.isDirty && doc.uri.toString() !== document.uri.toString(),
  );
}

function yieldToEventLoop() {
  return new Promise((resolve) => setImmediate(resolve));
}

// Bound the per-analyzer memo caches so long editing sessions cannot grow
// without limit. Values are small (one merged view per document version).
const MERGED_ANALYSIS_CACHE_LIMIT = 32;
const WORKSPACE_MATCH_CACHE_LIMIT = 256;

class WorkspaceAnalysis {
  declare workspaceId: any;
  declare symbolCache: any;
  declare lastModified: any;
  /** The parse running for each file, see parseFileSymbols. */
  declare _runningParses: Map<string, Promise<DocumentAnalysis | null>>;
  declare isRefreshing: any;
  declare _refreshPromise: any;
  declare _hasParsedWorkspace: any;
  declare _generation: any;
  declare _mergedCache: any;
  declare _matchCache: any;

  constructor(workspaceId) {
    this.workspaceId = workspaceId;
    this.symbolCache = new Map();
    this.lastModified = new Map();
    this._runningParses = new Map();
    this.isRefreshing = false;
    this._refreshPromise = null;
    this._hasParsedWorkspace = false;

    // Bumped on every mutation of symbolCache. Every derived memo is keyed by
    // it, so a single counter invalidates all downstream caches at once.
    this._generation = 0;

    /** @type {InstanceType<typeof BoundedCache>} */
    this._mergedCache = new BoundedCache(MERGED_ANALYSIS_CACHE_LIMIT);
    /** @type {InstanceType<typeof BoundedCache>} */
    this._matchCache = new BoundedCache(WORKSPACE_MATCH_CACHE_LIMIT);
  }

  /** Invalidate every memo derived from symbolCache. */
  _bumpGeneration() {
    this._generation++;
    this._mergedCache.clear();
    this._matchCache.clear();
  }

  async parseWorkspaceSymbols() {
    if (this._refreshPromise) {
      return this._refreshPromise;
    }

    this.isRefreshing = true;
    this._refreshPromise = (async () => {
      try {
        if (vscode && vscode.workspace && vscode.workspace.workspaceFolders) {
          for (const folder of vscode.workspace.workspaceFolders) {
            // Only parse files in this workspace
            if (folder.uri.toString() !== this.workspaceId) continue;

            const files = await vscode.workspace.findFiles(
              new vscode.RelativePattern(folder, '**/*.{bas,bi,bm,inc}'),
              '**/{node_modules,.git}/**',
              1000
            );
            let processed = 0;
            for (const file of files) {
              await this.parseFileSymbols(file.fsPath);
              processed++;
              if (processed % WORKSPACE_PARSE_YIELD_INTERVAL === 0) {
                await yieldToEventLoop();
              }
            }
          }
        }
        this._hasParsedWorkspace = true;
      } catch (err) {
        console.error(`[WorkspaceAnalysis:${this.workspaceId}] Error parsing workspace symbols:`, err);
      } finally {
        this.isRefreshing = false;
        this._refreshPromise = null;
      }
    })();

    return this._refreshPromise;
  }

  /**
   * The analysis of a file on disk, read only when the file changed since. A
   * request made while the file is being parsed waits for that parse and then
   * checks the file again, so a save reported twice (by the editor and by the
   * file watcher) is read once.
   * @returns null when the file cannot be read
   */
  parseFileSymbols(filePath: string): Promise<DocumentAnalysis | null> {
    const running = this._runningParses.get(filePath) || Promise.resolve(null);
    const parse = running.then(() => this._readFileSymbols(filePath));
    this._runningParses.set(filePath, parse);
    void parse.then(() => {
      if (this._runningParses.get(filePath) === parse) this._runningParses.delete(filePath);
    });
    return parse;
  }

  /** Never rejects. */
  async _readFileSymbols(filePath) {
    try {
      const stat = await fs.promises.stat(filePath);
      const lastMod = `${stat.mtimeMs}:${stat.size}`;

      if (this.symbolCache.has(filePath) && this.lastModified.get(filePath) === lastMod) {
        return this.symbolCache.get(filePath);
      }

      const content = await fs.promises.readFile(filePath, 'utf8');
      const analysis = analyzeQBasicText(content);

      this.symbolCache.set(filePath, analysis);
      this.lastModified.set(filePath, lastMod);
      this._bumpGeneration();
      return analysis;
    } catch (_e) {
      this.invalidateFile(filePath);
      return null;
    }
  }

  prepareWorkspace() {
    if (!this._hasParsedWorkspace && !this._refreshPromise) {
      void this.parseWorkspaceSymbols();
    }

    return this._refreshPromise || Promise.resolve();
  }

  async warmFile(filePath) {
    if (!filePath) {
      return null;
    }

    return this.parseFileSymbols(filePath);
  }

  /**
   * Build a stable memo key for document-derived views.
   * `_generation` covers every symbolCache mutation, so one key invalidates all.
   * @param {import('vscode').TextDocument} document
   * @param {string} suffix
   * @returns {string|null} null when the document cannot be keyed safely
   */
  _memoKey(document, suffix = '') {
    const uri = document?.uri;
    if (!uri || typeof uri.toString !== 'function') return null;
    const version = Number(document.version);
    if (!Number.isFinite(version)) return null;
    return `${uri.toString()}\x00${version}\x00${this._hasParsedWorkspace ? 1 : 0}\x00${suffix}`;
  }

  async getWorkspaceAnalysis(
    document: import('vscode').TextDocument,
    options: { awaitWorkspace?: boolean } = {},
  ) {
    const awaitWorkspace = options.awaitWorkspace === true;

    // Settle workspace parsing before keying the memo. Parsing only populates
    // symbolCache (and bumps the generation), so hoisting it does not change
    // the merged result — it just makes the cache key accurate.
    if (awaitWorkspace && !this._hasParsedWorkspace) {
      await this.parseWorkspaceSymbols();
    } else if (!awaitWorkspace) {
      this.prepareWorkspace();
    }

    const memoKey = this._memoKey(document, 'merged');
    if (memoKey !== null) {
      const cached = this._mergedCache.get(memoKey);
      if (cached && cached.generation === this._generation) {
        return cached.merged;
      }
    }

    const localAnalysis = getDocumentAnalysis(document);

    // Get include files
    const includedFiles = [];
    const includedFileSet = new Set();
    const workspaceFolder = vscode && vscode.workspace
      ? vscode.workspace.getWorkspaceFolder(document.uri)
      : null;

    for (const directive of findIncludeDirectives(localAnalysis.lines)) {
      const fullPath = resolveIncludePath(directive.path, {
        documentDir: path.dirname(document.uri.fsPath),
        workspaceDir: workspaceFolder ? workspaceFolder.uri.fsPath : null,
      });
      if (fullPath && !includedFileSet.has(fullPath)) {
        includedFiles.push(fullPath);
        includedFileSet.add(fullPath);
      }
    }

    const variableSet = new Set(localAnalysis.variables);
    const mergedAnalysis = {
      symbols: [...localAnalysis.symbols],
      /** @type {string[]} */
      variables: [],
      definitions: new Map(localAnalysis.definitions)
    };

    // Merge include files
    for (const file of includedFiles) {
      const analysis = await this.parseFileSymbols(file);
      if (analysis) {
        for (const sym of analysis.symbols) mergedAnalysis.symbols.push({...sym, file});
        for (const v of analysis.variables) variableSet.add(v);
        for (const [k, v] of analysis.definitions.entries()) {
          if (!mergedAnalysis.definitions.has(k)) {
            mergedAnalysis.definitions.set(k, {...v, file});
          }
        }
      }
    }

    // Merge workspace files after initial workspace parse completes
    for (const [filePath, analysis] of this.symbolCache.entries()) {
      if (filePath === document.uri.fsPath || includedFileSet.has(filePath)) continue;
      
      for (const sym of analysis.symbols) {
        mergedAnalysis.symbols.push({...sym, file: filePath});
      }
      for (const v of analysis.variables) {
         variableSet.add(v);
      }
      for (const [k, v] of analysis.definitions.entries()) {
        if (!mergedAnalysis.definitions.has(k)) {
           mergedAnalysis.definitions.set(k, {...v, file: filePath});
        }
      }
    }

    mergedAnalysis.variables = Array.from(variableSet);

    if (memoKey !== null) {
      this._mergedCache.set(memoKey, {
        generation: this._generation,
        merged: mergedAnalysis,
      });
    }

    return mergedAnalysis;
  }

  /** A file's analysis for a search: its open document's text, else the disk's. */
  async _getSearchTarget(filePath: string) {
    const open = findOpenDocument(filePath);
    if (open) return { analysis: getDocumentAnalysis(open), uri: open.uri };
    const analysis: DocumentAnalysis | null =
      this.symbolCache.get(filePath) || (await this.parseFileSymbols(filePath));
    return { analysis, uri: null };
  }

  /**
   * The other files a rename of `identifier` in `document` must cover: the
   * files the document includes (recursively), and every program that includes
   * a file the rename changes, with that program's own includes. Programs that
   * merely use the same name are not related.
   */
  async _findRelatedFiles(
    document: import('vscode').TextDocument,
    identifier: string,
    token?: import('vscode').CancellationToken,
  ): Promise<string[]> {
    const selfKey = pathKey(document.uri.fsPath);
    const workspaceDir = vscode?.workspace?.getWorkspaceFolder?.(document.uri)?.uri.fsPath || null;
    const knownPaths = new Map<string, string>();
    for (const filePath of this.symbolCache.keys()) knownPaths.set(pathKey(filePath), filePath);

    const files = new Map<string, { includes: string[]; usesName: boolean }>();
    const describe = async (filePath: string) => {
      const key = pathKey(filePath);
      let file = files.get(key);
      if (!file) {
        const analysis =
          key === selfKey ? getDocumentAnalysis(document) : (await this._getSearchTarget(filePath)).analysis;
        const includes = findIncludeDirectives(analysis?.lines)
          .map((directive) =>
            resolveIncludePath(directive.path, { documentDir: path.dirname(filePath), workspaceDir }),
          )
          .filter(Boolean)
          .map((include) => knownPaths.get(pathKey(include)) || include);
        file = { includes, usesName: findIdentifierMatchesInAnalysis(analysis, identifier).length > 0 };
        files.set(key, file);
      }
      return file;
    };

    /** The file and everything it includes, by path key. */
    const collectProgram = async (root: string) => {
      const program = new Map<string, string>();
      const queue = [root];
      while (queue.length > 0) {
        const filePath = queue.pop();
        const key = pathKey(filePath);
        if (program.has(key)) continue;
        program.set(key, filePath);
        queue.push(...(await describe(filePath)).includes);
      }
      return program;
    };

    const related = await collectProgram(document.uri.fsPath);
    const others: Array<Map<string, string>> = [];
    for (const filePath of [...knownPaths.values()]) {
      if (token?.isCancellationRequested) return [];
      others.push(await collectProgram(filePath));
    }

    // A program that joins can bring in more changed files: repeat until stable.
    const isChanged = (key: string) => related.has(key) && (key === selfKey || files.get(key).usesName);
    for (let grew = true; grew; ) {
      grew = false;
      for (const program of others) {
        const keys = [...program.keys()];
        if (!keys.some(isChanged) || keys.every((key) => related.has(key))) continue;
        for (const [key, filePath] of program) related.set(key, filePath);
        grew = true;
      }
    }

    related.delete(selfKey);
    return [...related.values()];
  }

  /**
   * Every match of an identifier in the document's program (see
   * _findRelatedFiles), or null when canceled: a rename must never apply only
   * a part of its edits.
   */
  async findWorkspaceIdentifierMatches(
    document: import('vscode').TextDocument,
    identifier: string,
    options: {
      includeDeclaration?: boolean;
      awaitWorkspace?: boolean;
      token?: import('vscode').CancellationToken;
    } = {},
  ) {
    const awaitWorkspace = options.awaitWorkspace !== false;

    // Refresh workspace symbols to ensure cache is populated
    if (awaitWorkspace && !this._hasParsedWorkspace) {
      await this.parseWorkspaceSymbols();
    } else if (!awaitWorkspace) {
      this.prepareWorkspace();
    }

    const memoKey = this._memoKey(
      document,
      `matches\x00${String(identifier).toUpperCase()}\x00${
        options.includeDeclaration === false ? 0 : 1
      }`,
    );
    // Edits in other open documents do not bump the generation, so a result
    // that depends on them is neither reused nor stored.
    const isMemoUsable = () => memoKey !== null && !hasUnsavedEditsElsewhere(document);
    if (isMemoUsable()) {
      const cached = this._matchCache.get(memoKey);
      if (cached && cached.generation === this._generation) {
        return cached.matches;
      }
    }

    const allMatches = [];

    // Check the current document first
    const localMatches = findIdentifierMatchesInAnalysis(getDocumentAnalysis(document), identifier, options);
    for (const match of localMatches) {
        allMatches.push({ ...match, file: document.uri.fsPath, uri: document.uri });
    }

    const { token } = options;
    const isUntitled = document.uri.scheme === 'untitled';
    const relatedFiles = isUntitled ? [] : await this._findRelatedFiles(document, identifier, token);
    for (const filePath of relatedFiles) {
      const { analysis, uri } = await this._getSearchTarget(filePath);
      for (const match of findIdentifierMatchesInAnalysis(analysis, identifier, options)) {
        allMatches.push({ ...match, file: filePath, uri });
      }
    }

    if (token?.isCancellationRequested) return null;

    if (isMemoUsable()) {
      this._matchCache.set(memoKey, {
        generation: this._generation,
        matches: allMatches,
      });
    }

    return allMatches;
  }

  /**
   * Per-file analyses for the workspace, with `document` (live, possibly
   * unsaved) first and every other parsed file after it.
   */
  async getFileAnalyses(
    document: import('vscode').TextDocument | null,
    options: { awaitWorkspace?: boolean } = {},
  ): Promise<FileAnalysisEntry[]> {
    if (options.awaitWorkspace !== false && !this._hasParsedWorkspace) {
      await this.parseWorkspaceSymbols();
    } else {
      this.prepareWorkspace();
    }

    const result: FileAnalysisEntry[] = [];
    const currentPath = document?.uri?.fsPath || null;
    if (document) {
      result.push({ file: currentPath, analysis: getDocumentAnalysis(document) });
    }
    for (const [filePath, analysis] of this.symbolCache.entries()) {
      if (filePath !== currentPath) result.push({ file: filePath, analysis });
    }
    return result;
  }

  /**
   * Invalidate one cached file inside this workspace.
   * @param {string} filePath
   */
  invalidateFile(filePath) {
    if (!filePath) return;
    // Both deletes must run, so evaluate them before combining the results.
    const removedSymbols = this.symbolCache.delete(filePath);
    const removedTimestamp = this.lastModified.delete(filePath);
    // Nothing was cached for this path, so no derived memo can be stale.
    if (removedSymbols || removedTimestamp) this._bumpGeneration();
  }

  /**
   * Clear cache for this workspace
   */
  clear() {
    this.symbolCache.clear();
    this.lastModified.clear();
    this._hasParsedWorkspace = false;
    this._bumpGeneration();
  }

  /**
   * Dispose this workspace analyzer
   */
  dispose() {
    this.clear();
  }
}

/**
 * Multi-workspace manager
 */
class WorkspaceAnalysisManager {
  declare analyzers: any;

  constructor() {
    this.analyzers = new Map();
  }

  /**
   * Get or create analyzer for workspace
   * @param {import('vscode').Uri} documentUri
   * @returns {WorkspaceAnalysis}
   */
  getAnalyzer(documentUri) {
    if (!vscode || !vscode.workspace) {
      // Fallback for non-VS Code environment
      return this.analyzers.get('default') || (() => {
        const analyzer = new WorkspaceAnalysis('default');
        this.analyzers.set('default', analyzer);
        return analyzer;
      })();
    }

    const workspace = documentUri
      ? vscode.workspace.getWorkspaceFolder(documentUri)
      : null;
    const workspaceId = workspace ? workspace.uri.toString() : 'default';

    if (!this.analyzers.has(workspaceId)) {
      this.analyzers.set(workspaceId, new WorkspaceAnalysis(workspaceId));
    }

    return this.analyzers.get(workspaceId);
  }

  /**
   * Invalidate one cached file. If the workspace cannot be resolved, clear
   * matching entries from all analyzers as a safe fallback.
   * @param {string} filePath
   * @param {import('vscode').Uri} [documentUri]
   */
  invalidateFile(filePath, documentUri) {
    if (!filePath) return;

    if (documentUri) {
      this.getAnalyzer(documentUri).invalidateFile(filePath);
      return;
    }

    for (const analyzer of this.analyzers.values()) {
      analyzer.invalidateFile(filePath);
    }
  }

  /**
   * URIs of the open workspace folders (empty outside VS Code).
   * @returns {Array<import('vscode').Uri>}
   */
  getWorkspaceFolderUris() {
    return vscode?.workspace?.workspaceFolders
      ? vscode.workspace.workspaceFolders.map((folder) => folder.uri)
      : [];
  }

  /**
   * Remove analyzer for workspace
   * @param {string} workspaceId
   */
  removeAnalyzer(workspaceId) {
    const analyzer = this.analyzers.get(workspaceId);
    if (analyzer) {
      analyzer.dispose();
      this.analyzers.delete(workspaceId);
    }
  }

  /**
   * Clear all analyzers
   */
  clear() {
    for (const analyzer of this.analyzers.values()) {
      analyzer.dispose();
    }
    this.analyzers.clear();
  }

  /**
   * Dispose manager
   */
  dispose() {
    this.clear();
  }
}

// Singleton instance
const workspaceAnalysisManager = new WorkspaceAnalysisManager();

export {
  workspaceAnalysisManager,
  WorkspaceAnalysis,
  WorkspaceAnalysisManager,
};
