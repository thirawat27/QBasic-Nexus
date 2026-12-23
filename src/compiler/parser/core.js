// Auto-extracted Mixin
'use strict';
const { BUILTIN_CONSTANTS } = require('../builtin-constants');
const { TokenType } = require('../constants');
const { fileRuntime } = require('./runtime-files');
/** A parameter that is the variable of the caller; see _collectLiveParams. */
const LIVE_PARAM_RE = /^_ref_\w+\.v$/;
const STATEMENT_END_KEYWORDS = new Set(['THEN', 'ELSE', 'ELSEIF']);

// Statements that give a value to the variables they name.
const CHANGING_KEYWORDS = new Set([
  'CALL', 'FOR', 'GET', 'INPUT', 'LET', 'LINE', 'LSET', 'MID$', 'READ', 'REDIM', 'RSET', 'SWAP',
  '_MEMGET',
]);

// Valid BASIC names that cannot be JavaScript variables, or that would hide a
// global the generated code relies on.
const RESERVED_JS_NAMES = new Set(
  (
    'arguments await break case catch class const continue debugger default delete do else enum ' +
    'eval export extends false finally for function if implements import in instanceof interface ' +
    'let new null package private protected public return static super switch this throw true try ' +
    'typeof var void while with yield ' +
    'undefined NaN Infinity isNaN parseInt parseFloat Array Boolean Date Error JSON Map Math ' +
    'Number Object Promise RegExp Set String Symbol console globalThis process require window'
  ).split(' '),
);

// -- Codegen helpers (module-level: pure, shared across every parse) ----------

// _emit runs once per generated line, and `'  '.repeat(n)` allocated a fresh
// string every time -- the single largest source of GC pressure in codegen.
// Indent strings are immutable and few, so build them once and reuse.
const INDENT_CACHE = [''];
function indentString(level) {
  if (!(level > 0)) return '';
  const cached = INDENT_CACHE[level];
  if (cached !== undefined) return cached;
  for (let i = INDENT_CACHE.length; i <= level; i++) {
    INDENT_CACHE[i] = INDENT_CACHE[i - 1] + '  ';
  }
  return INDENT_CACHE[level];
}

// _encodeStorageName is a pure function of its input and is called for
// practically every identifier reference, with names repeating constantly.
const STORAGE_SUFFIX = {
  '%': '_pct',
  '!': '_sgl',
  '#': '_dbl',
  '&': '_lng',
  $: '$',
};
const SAFE_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const SAFE_IDENTIFIER_START_RE = /^[A-Za-z_$]/;
const ENCODED_NAME_CACHE = new Map();
const SAFE_IDENTIFIER_CACHE = new Map();
// Cap the memos so a pathological source cannot grow them without bound.
const NAME_CACHE_LIMIT = 4096;

function cacheName(cache, key, value) {
  if (cache.size >= NAME_CACHE_LIMIT) cache.clear();
  cache.set(key, value);
  return value;
}

/** True when `ch` is one of A-Z a-z 0-9 _ $ -- checked without a regex. */
function isSafeNameChar(code) {
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    (code >= 48 && code <= 57) || // 0-9
    code === 95 || // _
    code === 36 // $
  );
}

function encodeStorageName(name) {
  const source = String(name || '');
  const cached = ENCODED_NAME_CACHE.get(source);
  if (cached !== undefined) return cached;

  // Fast path: every character already survives encoding unchanged, so the
  // per-character rebuild can be skipped entirely. This is the common case.
  let allSafe = source.length > 0;
  for (let i = 0; i < source.length; i++) {
    if (!isSafeNameChar(source.charCodeAt(i))) {
      allSafe = false;
      break;
    }
  }

  let encoded;
  if (allSafe) {
    encoded = source;
  } else {
    // Slow path iterates by code point, matching the original semantics for
    // astral characters (one `_x` escape per code point, not per code unit).
    encoded = '';
    for (const ch of source) {
      if (isSafeNameChar(ch.charCodeAt(0)) && ch.length === 1) {
        encoded += ch;
      } else {
        const suffix = STORAGE_SUFFIX[ch];
        encoded +=
          suffix !== undefined ? suffix : `_x${ch.charCodeAt(0).toString(16)}`;
      }
    }
  }

  if (!encoded || !SAFE_IDENTIFIER_START_RE.test(encoded)) {
    encoded = `_${encoded}`;
  }

  return cacheName(ENCODED_NAME_CACHE, source, `__qb_${encoded}`);
}

function isSafeJavaScriptIdentifier(name) {
  const source = String(name || '');
  const cached = SAFE_IDENTIFIER_CACHE.get(source);
  if (cached !== undefined) return cached;
  return cacheName(
    SAFE_IDENTIFIER_CACHE,
    source,
    SAFE_IDENTIFIER_RE.test(source),
  );
}
// Type suffixes of names, and the type words that mean the same.
const NAME_SUFFIX_RE = /^(.*?)(~?(?:&&|%%|&|%|`\d*)|##|[$!#])$/;
const SUFFIX_BY_TYPE = {
  INTEGER: '%', LONG: '&', SINGLE: '!', DOUBLE: '#', STRING: '$', _FLOAT: '##', _BYTE: '%%',
  _INTEGER64: '&&', _BIT: '`', _OFFSET: '%&',
  '_UNSIGNED INTEGER': '~%', '_UNSIGNED LONG': '~&', '_UNSIGNED _BYTE': '~%%',
  '_UNSIGNED _INTEGER64': '~&&', '_UNSIGNED _BIT': '~`', '_UNSIGNED _OFFSET': '~%&',
};
// Statements such as ON TIMER(1) GOSUB tick.
const EVENT_SOURCES = new Set(['TIMER', 'KEY', 'STRIG']);
const DEF_TYPE_KEYWORDS = {
  DEFINT: '%', DEFLNG: '&', DEFSNG: '!', DEFDBL: '#', DEFSTR: '$',
};

module.exports = {
  _init(tokens, target = 'node', _options = {}) {
    this.tokens = tokens;
    const normalizedTarget = String(target || 'node').toLowerCase();
    this.target = normalizedTarget.startsWith('web') ? 'web' : 'node';

    this.pos = 0;
    this.indent = 0;

    /** @type {string[]} Pre-allocate output array for better performance */
    this.output = [];
    // Estimate output size: ~3 lines per token on average
    const estimatedLines = Math.floor(tokens.length * 3);
    if (estimatedLines > 100) {
      this.output = new Array(estimatedLines);
      this.output.length = 0;
    }

    /** @type {Array<{line: number, message: string, column: number}>} */
    this.errors = [];
    this.compatWarnings = new Set();

    /** @type {Set<string>} Global SHARED variables */
    this.scopes = [new Set()];
    this.scopeMetadata = [new Map()];
    this.scopeStorageOverrides = [new Map()];
    this.scopeKinds = ['global'];
    this.sharedVars = new Set();
    /** @type {Map<Set<string>, Set<string>>} CONST names of each scope */
    this.constants = new Map();
    /** @type {Set<string>} FUNCTION and DEF FN names, callable without `()` */
    this.functionNames = new Set();
    /** Type of the expression parsed last, see numbers.js */
    this.exprType = null;
    /** @type {Map<string, any>} Types of CONST names, by storage name */
    this.constTypes = new Map();
    /** @type {string[]} Module-level lines that run before the program */
    this.declarations = [];
    /** @type {Map<string, boolean[]>} Parameters a SUB or FUNCTION may change */
    this.changedParams = new Map();
    this.liveParams = new Map();
    this.hasArrayParams = false;
    this.usesFields = false;
    /** True when ON ERROR is anywhere in the program. */
    this.hasErrorTrap = false;
    /** True inside `DEF FN ... END DEF`, which shares the module's variables. */
    this.inDefFn = false;
    this.typeDefinitions = new Map();
    this.defaultTypeMap = Object.create(null);
    this.optionBase = 0;

    /** @type {string[]} DATA statement values */
    this.dataValues = [];

    /** @type {{ name: string, resultVar: string } | null} Current FUNCTION context */
    this.currentFunction = null;
    this.currentProcedure = null;

    /** @type {Set<string>} Collected labels for GOTO/GOSUB support */
    this.labels = new Set();
    // Label (or line number) → index of the first DATA item after it, for RESTORE.
    this.dataLabelIndex = new Map();
    /** @type {string[]} `[line in the editor, number]` of each numbered line, for ERL */
    this.lineNumbers = [];
    /** @type {Map<string, string>} What CLEAR gives each variable of the module */
    this.moduleVariables = new Map();
    /** @type {number[]} Places of the DATA items in quotes, which are no numbers */
    this.quotedData = [];
    /** True when the program has ON TIMER, ON KEY or another event. */
    this.usesEvents = false;
    /** True after $ASSERTS: _ASSERT is checked. */
    this.hasAsserts = false;
    /** @type {Set<string>} Names from DECLARE LIBRARY */
    this.libraryNames = new Set();

    /** @type {Map<string, string[]>} Label code blocks for GOTO state machine */
    this.labelBlocks = new Map();

    this._insideRawCapture = false;
    this._rawCaptureContainsJump = false;
    this._pendingLoopClosures = [];
  },

  parse() {
    if (typeof this._parseWithAst === 'function') {
      return this._parseWithAst();
    }

    return this._parseLegacy();
  },

  _parseLegacy() {
    // Pre-pass: Collect all DATA values first
    // This is necessary because DATA statements can appear anywhere in QBasic
    // but must be available for READ statements from the start
    this._collectDataValues();

    this._emitHeader();

    while (!this._isEnd()) {
      this._skipNewlines();
      if (this._isEnd()) break;

      try {
        this._parseStatement();
      } catch (e) {
        this._recordError(e);
        this._sync();
      }
    }

    this._emitFooter();
    return this.output.join('\n');
  },

  get currentVars() {
    return this.scopes[this.scopes.length - 1];
  },

  get currentScopeKind() {
    return this.scopeKinds[this.scopeKinds.length - 1];
  },

  get currentMetadata() {
    return this.scopeMetadata[this.scopeMetadata.length - 1];
  },

  get currentStorageOverrides() {
    return this.scopeStorageOverrides[this.scopeStorageOverrides.length - 1];
  },

  /** A single underscore in front is for the names of QB64 itself. */
  _checkNewName(name, kind = 'name') {
    if (/^_[^_]/.test(name) && !/^_GL/i.test(name)) this._recordError(`Invalid ${kind} '${name}'`);
  },

  /** OPTION _EXPLICIT and OPTION _EXPLICITARRAY: a name needs a DIM first. */
  _requireDeclared(name, isArray = false) {
    if (!this._hasVar(name)) this._checkNewName(name, 'variable name');
    if (!(isArray ? this.isExplicitArray : this.isExplicit) || this._hasVar(name)) return;
    const typeName = this._defaultMetadataForName(name)?.typeName || 'STRING';
    this._recordError(`${isArray ? 'Array' : 'Variable'} '${name.replace(/[%&!#$~`]+$/, '')}' (${typeName}) not defined`);
  },

  _addVar(name) {
    this._useStaticStore(name);
    this.currentVars.add(name);
  },

  /** SUB name (...) STATIC: all variables of the SUB keep their values. */
  _useStaticStore(name) {
    if (!this.currentProcedure?.isStatic || this._hasVar(name)) return;
    this._setStorageOverride(name, `${this.currentProcedure.staticStore}[${JSON.stringify(name)}]`);
  },

  /**
   * Registers a CONST. Module-level constants are visible in every SUB and
   * FUNCTION, and `CONST Max% = 5` can also be read as `Max`.
   */
  _addConst(name) {
    const storageName = this._plainStorageName(name);
    const bareName = name.replace(/[^A-Za-z0-9_]+$/, '');
    const names = this.currentVars.has(bareName) ? [name] : [name, bareName];

    if (!this.constants.has(this.currentVars)) {
      this.constants.set(this.currentVars, new Set());
    }
    for (const constName of names) {
      this._addVar(constName);
      this._setStorageOverride(constName, storageName);
      this.constants.get(this.currentVars).add(constName);
      if (!this.currentProcedure) this.sharedVars.add(constName);
    }
  },

  /**
   * CONST, TYPE and DEF FN are declarations, not steps: they count for the
   * whole program or procedure, also when GOTO or IF skips the line.
   */
  _emitDeclaration(code) {
    const owner = this.currentProcedure || this;
    owner.declarations = owner.declarations || [];
    owner.declarations.push(code);
  },

  /**
   * Declares a variable at its first use. The value is kept when a GOTO jumps
   * back over this statement: `var` is hoisted, so only the first run sees
   * `undefined`.
   */
  _emitImplicitVariable(storageName, initializer, isArray = false) {
    this._noteModuleVariable(storageName, isArray ? null : initializer);
    if (this._isStaticStorage(storageName)) {
      this._emit(`if (${storageName} === undefined) ${storageName} = ${initializer};`);
    } else if (!this.inDefFn) {
      this._emit(`var ${storageName} = ${storageName} === undefined ? ${initializer} : ${storageName};`);
    } else if (isArray) {
      this._emitDeclaration(`var ${storageName};`);
      this._emit(`if (${storageName} === undefined) ${storageName} = ${initializer};`);
    } else {
      this._emitDeclaration(`var ${storageName} = ${initializer};`);
    }
  },

  /** Remembers what CLEAR does with a variable; null stands for an array. */
  _noteModuleVariable(storageName, initializer) {
    if (this.scopes.length === 1) this.moduleVariables.set(storageName, initializer);
  },

  /** True for a variable that keeps its value between calls of the SUB. */
  _isStaticStorage(storageName) {
    if (!this.currentProcedure) return false;
    return storageName.startsWith(`${this.currentProcedure.staticStore}[`) || LIVE_PARAM_RE.test(storageName);
  },

  _isConst(name) {
    const scope = this.currentVars.has(name) ? this.currentVars : this.scopes[0];
    return Boolean(this.constants.get(scope)?.has(name));
  },

  _setVarMetadata(name, metadata) {
    if (!metadata) return;
    this.currentMetadata.set(name, metadata);
  },

  _setStorageOverride(name, storageName) {
    if (!storageName) return;
    this.currentStorageOverrides.set(name, storageName);
  },

  _isCurrentFunctionName(name) {
    return this.currentFunction?.name === name;
  },

  _isSafeJavaScriptIdentifier(name) {
    return isSafeJavaScriptIdentifier(name);
  },

  _encodeStorageName(name) {
    return encodeStorageName(name);
  },

  _memberAccessFragment(member) {
    const name = String(member || '');
    return this._isSafeJavaScriptIdentifier(name)
      ? `.${name}`
      : `[${JSON.stringify(name)}]`;
  },

  _resolveLabelName(label) {
    return this._encodeStorageName(`label_${String(label || '')}`);
  },

  _plainStorageName(name) {
    return this._isSafeJavaScriptIdentifier(name) && !RESERVED_JS_NAMES.has(name)
      ? name
      : this._encodeStorageName(name);
  },

  /** TYPE names are apart from variables: `DIM player AS Player` is valid. */
  _typeStorageName(name) {
    return this._encodeStorageName(`type_${name}`);
  },

  _resolveStorageName(name) {
    const storageOverride = this._getStorageOverride(name);
    if (storageOverride) return storageOverride;

    return this._isCurrentFunctionName(name)
      ? this.currentFunction.resultVar
      : this._plainStorageName(name);
  },

  _hasVar(name) {
    if (this._isCurrentFunctionName(name)) return true;

    // Check current scope first
    if (this.currentVars.has(name)) return true;

    // If in global scope (depth 1), no upper scopes to check
    if (this.scopes.length === 1) return false;

    // Labels share the surrounding BASIC scope, so they can see outer vars.
    if (this.currentScopeKind === 'label') {
      for (let i = this.scopes.length - 2; i >= 0; i--) {
        if (this.scopes[i].has(name)) return true;
      }
      return false;
    }

    // If in SUB/FUNCTION, only access global variables if they are SHARED
    return this.sharedVars.has(name);
  },

  _getVarMetadata(name) {
    if (this.currentMetadata.has(name)) return this.currentMetadata.get(name);

    if (this.scopeMetadata.length === 1) {
      return null;
    }

    if (this.currentScopeKind === 'label') {
      for (let i = this.scopeMetadata.length - 2; i >= 0; i--) {
        const metadata = this.scopeMetadata[i].get(name);
        if (metadata) return metadata;
      }
      return null;
    }

    if (this.sharedVars.has(name)) {
      return this.scopeMetadata[0].get(name) || null;
    }

    return null;
  },

  _getStorageOverride(name) {
    if (this.currentStorageOverrides.has(name)) {
      return this.currentStorageOverrides.get(name);
    }

    if (this.scopeStorageOverrides.length === 1) {
      return null;
    }

    if (this.currentScopeKind === 'label') {
      for (let i = this.scopeStorageOverrides.length - 2; i >= 0; i--) {
        const storageName = this.scopeStorageOverrides[i].get(name);
        if (storageName) return storageName;
      }
      return null;
    }

    if (this.sharedVars.has(name)) {
      return this.scopeStorageOverrides[0].get(name) || null;
    }

    return null;
  },

  _getTypeDefinition(typeName) {
    if (!typeName) return null;
    return this.typeDefinitions.get(String(typeName).toUpperCase()) || null;
  },

  _initializerForMetadata(metadata, fallback = '0') {
    if (!metadata) return fallback;

    if (metadata.kind === 'fixedString') {
      return `"\\0".repeat(${metadata.length})`;
    }

    if (metadata.kind === 'string') {
      return '""';
    }

    if (metadata.kind === 'type') {
      return `${this._typeStorageName(metadata.typeName)}()`;
    }

    if (metadata.kind === 'array') {
      return '[]';
    }

    return fallback;
  },

  _metadataToRuntimeLiteral(metadata) {
    if (!metadata) {
      return 'undefined';
    }

    if (metadata.kind === 'fixedString') {
      return `{ kind: "fixedString", length: ${metadata.length} }`;
    }

    if (metadata.kind === 'string') {
      return '{ kind: "string" }';
    }

    if (metadata.kind === 'scalar') {
      return `{ kind: "scalar", typeName: "${String(metadata.typeName || 'SINGLE').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" }`;
    }

    if (metadata.kind === 'type') {
      return `{ kind: "type", typeName: "${String(metadata.typeName || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" }`;
    }

    if (metadata.kind === 'array') {
      return `{ kind: "array", element: ${this._metadataToRuntimeLiteral(metadata.element)} }`;
    }

    return 'undefined';
  },

  _getTargetMetadata(name, options = {}) {
    let metadata = this._getVarMetadata(name);
    if (!metadata) {
      return null;
    }

    if (options.arrayElement) {
      metadata = metadata.kind === 'array' ? metadata.element : metadata?.element;
    }

    const members = Array.isArray(options.members) ? options.members : [];
    for (const member of members) {
      if (!metadata || metadata.kind !== 'type') {
        return null;
      }

      const typeDefinition = this._getTypeDefinition(metadata.typeName);
      const fieldSpec = typeDefinition?.[String(member).toUpperCase()];
      if (!fieldSpec) {
        return null;
      }

      metadata = this._getTypeMetadata(fieldSpec);
      // A field that is an array is always used with an index.
      if (metadata?.kind === 'array') metadata = metadata.element;
    }

    return metadata || null;
  },

  /** The index of a field that is an array: `(2)` in `player.score(2)`. */
  _parseMemberIndices() {
    const indices = [];
    if (this._matchPunc('(')) {
      do {
        indices.push(this._parseExpr());
      } while (this._matchPunc(','));
      this._matchPunc(')');
    }
    return indices;
  },

  /** The field names in the tokens from `start` to `end`, without indices. */
  _membersBetween(start, end) {
    const members = [];
    let depth = 0;
    for (let index = start; index < end; index++) {
      const { type, value } = this.tokens[index];
      if (type !== TokenType.PUNCTUATION) continue;
      if (value === '(') depth++;
      else if (value === ')') depth--;
      else if (value === '.' && depth === 0) members.push(this.tokens[index + 1].value);
    }
    return members;
  },

  /** `.name`, `.pos.x` and `.score(2)` after the value `base`, for reading. */
  _parseMemberPath(base, isMemory = false) {
    let path = base;
    while (this._matchPunc('.')) {
      const member = this._consumeNameToken();
      if (!member) return path;
      path += this._memberAccessFragment(isMemory ? member.value.toUpperCase() : member.value);
      const indices = this._parseMemberIndices();
      if (indices.length > 0) path = `(_qbArrayGet(${path}, ${indices.join(', ')}))`;
    }
    return path;
  },

  _parseAssignableTarget(options = {}) {
    const contextLabel = options.contextLabel || 'assignment';
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) {
      this._raiseSyntaxError(`Expected variable after ${contextLabel}`);
    }

    const name = id.value;
    this._useStaticStore(name);
    const storageName = this._resolveStorageName(name);
    const indices = [];
    const members = [];
    const memberIndices = [];
    const baseMetadata = this._getVarMetadata(name);

    if (this._matchPunc('(')) {
      do {
        indices.push(this._parseExpr());
      } while (this._matchPunc(','));
      this._matchPunc(')');
    }

    while (this._matchPunc('.')) {
      const member = this._consumeNameToken();
      if (!member) {
        this._raiseSyntaxError(`Expected member name after "." in ${contextLabel}`);
      }
      members.push(member.value);
      memberIndices.push(this._parseMemberIndices());
    }

    const isArrayElement = indices.length > 0;
    if (!isArrayElement && members.length === 0 && this._isConst(name)) {
      this._raiseSyntaxError(`Cannot assign to constant "${name}".`, id);
    }
    const wrapOptions = {};
    if (isArrayElement) wrapOptions.arrayElement = true;
    if (members.length > 0) wrapOptions.members = members.slice();

    const inferredMetadata =
      !baseMetadata &&
      members.length === 0 &&
      typeof this._defaultMetadataForName === 'function'
        ? this._defaultMetadataForName(name, isArrayElement)
        : null;
    if (isArrayElement && inferredMetadata?.kind === 'array') {
      inferredMetadata.autoArray = true;
    }

    const resolvedMetadata = baseMetadata || inferredMetadata;
    const arrayElementMetadata =
      resolvedMetadata?.kind === 'array' ? resolvedMetadata.element : null;
    const arrayElementInitializer = this._initializerForMetadata(
      arrayElementMetadata,
      typeof this._defaultInitializerForName === 'function'
        ? this._defaultInitializerForName(name)
        : (name.endsWith('$') ? '""' : '0'),
    );

    if (!this._hasVar(name) && !this._isCurrentFunctionName(name)) {
      this._requireDeclared(name, isArrayElement);
      this._addVar(name);
      if (inferredMetadata) {
        this._setVarMetadata(name, inferredMetadata);
      }
      const initializer = isArrayElement
        ? `_autodimArray(${arrayElementInitializer}, ${this.optionBase}, ${indices.join(', ')})`
        : this._initializerForMetadata(
          resolvedMetadata,
          members.length > 0
            ? '{}'
            : (typeof this._defaultInitializerForName === 'function'
              ? this._defaultInitializerForName(name)
              : (name.endsWith('$') ? '""' : '0')),
        );
      this._emitImplicitVariable(storageName, initializer, isArrayElement);
      if (isArrayElement) this._emit(`_qbAssertArrayPath(${storageName}, ${indices.join(', ')});`);
    } else if (isArrayElement) {
      if (resolvedMetadata?.kind === 'array' && resolvedMetadata.autoArray) {
        this._emit(
          `${storageName} = _ensureAutoArrayBounds(${storageName}, ${arrayElementInitializer}, ${this.optionBase}, ${indices.join(', ')});`,
        );
      } else {
        this._emit(`_qbAssertArrayPath(${storageName}, ${indices.join(', ')});`);
      }
    }

    let targetExpr = storageName;
    if (isArrayElement) {
      for (let i = 0; i < indices.length - 1; i++) {
        const parentPath = `${storageName}${indices
          .slice(0, i + 1)
          .map((index) => `[${index}]`)
          .join('')}`;
        this._emit(`if (!Array.isArray(${parentPath})) ${parentPath} = [];`);
      }

      targetExpr = `${storageName}${indices.map((index) => `[${index}]`).join('')}`;
    }

    if (members.length > 0) {
      const baseTargetMetadata = this._getTargetMetadata(name, {
        arrayElement: isArrayElement,
      });
      const baseObjectInitializer = this._initializerForMetadata(baseTargetMetadata, '{}');
      this._emit(
        `if (${targetExpr} == null || typeof ${targetExpr} !== "object") ${targetExpr} = ${baseObjectInitializer};`,
      );

      const addMember = (owner, index) => {
        const path = `${owner}${this._memberAccessFragment(members[index])}`;
        const ownIndices = memberIndices[index];
        if (ownIndices.length === 0) return path;
        this._emit(`_qbAssertArrayPath(${path}, ${ownIndices.join(', ')});`);
        return `${path}${ownIndices.map((item) => `[${item}]`).join('')}`;
      };
      let ownerPath = targetExpr;
      for (let i = 0; i < members.length - 1; i++) {
        ownerPath = addMember(ownerPath, i);
        const memberMetadata = this._getTargetMetadata(name, {
          arrayElement: isArrayElement,
          members: members.slice(0, i + 1),
        });
        const memberInitializer = this._initializerForMetadata(memberMetadata, '{}');
        this._emit(
          `if (${ownerPath} == null || typeof ${ownerPath} !== "object") ${ownerPath} = ${memberInitializer};`,
        );
      }

      targetExpr = addMember(ownerPath, members.length - 1);
    }

    return {
      name,
      targetExpr,
      metadata: this._getTargetMetadata(name, wrapOptions),
      isStringLike: this._isStringLike(name, wrapOptions),
      wrapOptions,
      indices,
    };
  },

  _parseValueReference(options = {}) {
    const contextLabel = options.contextLabel || 'value';
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) {
      this._raiseSyntaxError(`Expected variable after ${contextLabel}`);
    }

    const name = id.value;
    const storageName = this._resolveStorageName(name);
    const indices = [];
    const members = [];
    const first = this.pos;

    if (this._matchPunc('(')) {
      do {
        indices.push(this._parseExpr());
      } while (this._matchPunc(','));
      this._matchPunc(')');
    }

    const base = indices.length > 0 ? `(_qbArrayGet(${storageName}, ${indices.join(', ')}))` : storageName;
    const expr = this._parseMemberPath(base);
    members.push(...this._membersBetween(first, this.pos));

    const wrapOptions = {};
    if (indices.length > 0) wrapOptions.arrayElement = true;
    if (members.length > 0) wrapOptions.members = members.slice();

    return {
      name,
      expr,
      metadata: this._getTargetMetadata(name, wrapOptions),
      wrapOptions,
    };
  },

  _wrapAssignmentValue(name, valueExpression, options = {}) {
    const targetMetadata = this._getTargetMetadata(name, options);
    if (!targetMetadata) {
      const defaultTypeSpec =
        typeof this._defaultTypeSpec === 'function'
          ? this._defaultTypeSpec(name)
          : null;
      if (defaultTypeSpec && typeof this._typeSpecToRuntimeLiteral === 'function') {
        return `_coerceTypedValue(${this._typeSpecToRuntimeLiteral(defaultTypeSpec)}, ${valueExpression})`;
      }
      return name.endsWith('$') ? `String(${valueExpression})` : valueExpression;
    }

    return `_coerceTypedValue(${this._metadataToRuntimeLiteral(targetMetadata)}, ${valueExpression})`;
  },

  _isStringLike(name, options = {}) {
    if (name.endsWith('$')) return true;

    const targetMetadata = this._getTargetMetadata(name, options);
    const defaultTypeSpec =
      !targetMetadata && typeof this._defaultTypeSpec === 'function'
        ? this._defaultTypeSpec(name)
        : null;

    return (
      targetMetadata?.kind === 'string' ||
      targetMetadata?.kind === 'fixedString' ||
      defaultTypeSpec?.kind === 'string'
    );
  },

  _enterScope(kind = 'local') {
    this.scopes.push(new Set());
    this.scopeMetadata.push(new Map());
    this.scopeStorageOverrides.push(new Map());
    this.scopeKinds.push(kind);
  },

  _exitScope() {
    this.scopes.pop();
    this.scopeMetadata.pop();
    this.scopeStorageOverrides.pop();
    this.scopeKinds.pop();
  },

  /**
   * An array and a variable may share a name: `DIM Score(3)` and `score = 5`.
   * Returns the spelling of each array, and another one for each variable that
   * has the name of an array, so that the two stay apart. `wholeArrays` holds
   * the places where an array stands without brackets, as in `ERASE Score`.
   */
  _collectArraySpellings() {
    const { tokens } = this;
    const spellings = new Map();
    const variables = new Map();
    const wholeArrays = new Set();
    const functions = new Set(
      tokens.filter((_token, i) => tokens[i - 1]?.value === 'FUNCTION').map(({ value }) => String(value).toUpperCase()),
    );
    let statement = '';
    let isImage = false;
    let atStart = true;
    let depth = 0;
    const isAssignedElement = (index) => {
      let level = 0;
      for (let i = index + 1; tokens[i] && tokens[i].type !== TokenType.NEWLINE; i++) {
        if (tokens[i].value === '(') level++;
        else if (tokens[i].value === ')' && --level === 0) return tokens[i + 1]?.value === '=';
      }
      return false;
    };

    for (let i = this.pos; i < tokens.length; i++) {
      const { type, value } = tokens[i];
      const next = tokens[i + 1]?.value;
      if (type === TokenType.NEWLINE || (type === TokenType.PUNCTUATION && value === ':')) {
        statement = '';
        atStart = true;
        depth = 0;
        continue;
      }
      if (type === TokenType.PUNCTUATION) {
        if (value === '(') depth++;
        else if (value === ')') depth--;
      }
      if (type === TokenType.KEYWORD) {
        if (atStart || !statement) {
          statement = value;
          isImage = (value === 'GET' || value === 'PUT') && (next === '(' || next === 'STEP');
        }
        atStart = value === 'THEN' || value === 'ELSE' || value === 'FOR' || value === 'LET';
        if (atStart) statement = '';
        continue;
      }
      if (type === TokenType.IDENTIFIER) {
        const previous = tokens[i - 1]?.value;
        const upper = value.toUpperCase();
        const inDim = statement === 'DIM' || statement === 'REDIM';
        if (functions.has(upper)) {
          // Its name without brackets is the result, or a call.
        } else if (next === '(') {
          const isWhole = tokens[i + 2]?.value === ')' && previous !== 'SUB' && previous !== 'CALL';
          if ((inDim && depth === 0) || isWhole || (atStart && isAssignedElement(i))) {
            if (!spellings.has(upper)) spellings.set(upper, value);
          }
        } else if (
          (atStart && next === '=') ||
          (inDim && depth === 0 && previous !== 'AS' && previous !== '.') ||
          (depth === 0 && (statement === 'READ' || statement === 'INPUT') && previous !== '.')
        ) {
          if (!variables.has(upper)) variables.set(upper, []);
          variables.get(upper).push(value);
        }
        const isBound = previous === '(' && /^[LU]BOUND$/.test(String(tokens[i - 2]?.value));
        const isWholeArray = isBound || statement === 'ERASE' || (depth === 0 && (isImage || statement === 'PALETTE'));
        if (isWholeArray) wholeArrays.add(i);
      }
      atStart = false;
    }

    const scalarSpellings = new Map();
    for (const [upper, names] of variables) {
      const array = spellings.get(upper);
      if (array === undefined || this._plainSubs.has(upper)) continue;
      const first = array[0] === array[0].toUpperCase() ? array[0].toLowerCase() : array[0].toUpperCase();
      const other = names.find((name) => name !== array) || first + array.slice(1);
      if (other !== array) scalarSpellings.set(upper, other);
    }
    return { spellings, scalarSpellings, wholeArrays };
  },

  /**
   * BASIC passes variables by reference. Finds, for each SUB and FUNCTION, the
   * parameters its code may change, so that only calls which need it copy the
   * new values back. Naming one too many is harmless.
   */
  _collectChangedParams() {
    const { tokens } = this;
    const isPunc = (token, value) =>
      token?.type === TokenType.PUNCTUATION && token.value === value;
    const isStart = (i) =>
      i === 0 || tokens[i - 1].type === TokenType.NEWLINE || isPunc(tokens[i - 1], ':');
    const isHeader = (i) =>
      tokens[i].type === TokenType.KEYWORD &&
      (tokens[i].value === 'SUB' || tokens[i].value === 'FUNCTION') &&
      tokens[i + 1]?.type === TokenType.IDENTIFIER &&
      isStart(i);

    const procedures = [];
    for (let i = 0; i < tokens.length; i++) {
      if (!isHeader(i)) continue;
      const params = [];
      let j = i + 2;
      if (isPunc(tokens[j], '(')) {
        let byValue = false;
        let depth = 1;
        for (j++; tokens[j] && tokens[j].type !== TokenType.NEWLINE && depth > 0; j++) {
          if (isPunc(tokens[j], '(')) depth++;
          else if (isPunc(tokens[j], ')')) depth--;
          const previous = tokens[j - 1];
          if (tokens[j].type === TokenType.KEYWORD && tokens[j].value === 'BYVAL') byValue = true;
          else if (
            tokens[j].type === TokenType.IDENTIFIER &&
            (isPunc(previous, '(') || isPunc(previous, ',') || previous.type === TokenType.KEYWORD) &&
            !(previous.type === TokenType.KEYWORD && previous.value === 'AS')
          ) {
            if (isPunc(tokens[j + 1], '(')) this.hasArrayParams = true;
            const isRecord = tokens[j + 1]?.value === 'AS' && tokens[j + 2]?.type === TokenType.IDENTIFIER;
            params.push({ name: tokens[j].value, byValue: byValue || isPunc(tokens[j + 1], '('), isRecord });
            byValue = false;
          }
        }
      }
      procedures.push({ name: tokens[i + 1].value, params, start: j });
    }
    const functions = new Set(procedures.map((procedure) => procedure.name));

    for (const { name, params, start } of procedures) {
      const changed = params.map(() => false);
      const mark = (token) => {
        params.forEach((param, index) => {
          if (param.name === token.value && !param.byValue) changed[index] = true;
        });
      };
      let first = start;
      for (let i = start; params.length > 0 && i < tokens.length; i++) {
        const token = tokens[i];
        const isEnd = token.type === TokenType.NEWLINE || token.type === TokenType.EOF;
        const isBreak =
          isPunc(token, ':') ||
          (token.type === TokenType.KEYWORD && STATEMENT_END_KEYWORDS.has(token.value));
        if (!isEnd && !isBreak) continue;

        const statement = tokens.slice(first, i);
        const [head, second] = statement;
        first = i + 1;
        if (head?.type === TokenType.KEYWORD) {
          if (head.value === 'END' && (second?.value === 'SUB' || second?.value === 'FUNCTION')) break;
          if (CHANGING_KEYWORDS.has(head.value)) statement.forEach(mark);
        } else if (head?.type === TokenType.IDENTIFIER) {
          if (second?.type === TokenType.OPERATOR && second.value === '=') mark(head);
          else if (functions.has(head.value)) statement.forEach(mark);
        }
        if (statement.some((item) => functions.has(item.value))) {
          statement.forEach((item, index) => {
            const [before, after] = [statement[index - 1], statement[index + 1]];
            if (
              (isPunc(before, '(') || isPunc(before, ',')) &&
              (isPunc(after, ')') || isPunc(after, ','))
            ) {
              mark(item);
            }
          });
        }
      }
      if (changed.includes(true)) this.changedParams.set(name, changed);
    }
    this._collectLiveParams(procedures);
  },

  /**
   * Finds the parameters that must be the variable of the caller itself and
   * not a copy of it: the procedure, or an error or event handler, can reach
   * that variable under another name while the procedure runs.
   */
  _collectLiveParams(procedures) {
    const { tokens } = this;
    const byName = new Map(procedures.map((procedure) => [procedure.name, procedure]));
    const main = { name: null, params: [], uses: new Set(), calls: [] };
    const shared = new Set();
    let hasHandlers = false;
    let owner = main;
    let isSharing = false;
    for (let i = 0; i < tokens.length; i++) {
      const { type, value } = tokens[i];
      if (type === TokenType.NEWLINE || value === ':') isSharing = false;
      if (type === TokenType.KEYWORD) {
        if (value === 'SHARED') isSharing = true;
        const before = tokens[i - 1]?.value;
        if (value === 'ON' && tokens[i + 1]?.type === TokenType.KEYWORD && before !== 'OPTION') hasHandlers = true;
        if ((value === 'SUB' || value === 'FUNCTION') && before === 'END') owner = main;
        const procedure = before === 'END' || before === 'EXIT' ? null : byName.get(tokens[i + 1]?.value);
        if ((value === 'SUB' || value === 'FUNCTION') && procedure && before !== 'DECLARE') {
          Object.assign(procedure, { uses: new Set(), calls: [] });
          owner = procedure;
          while (tokens[i + 1] && tokens[i + 1].type !== TokenType.NEWLINE && tokens[i + 1].value !== ':') i++;
        }
        continue;
      }
      if (type !== TokenType.IDENTIFIER) continue;
      if (isSharing) shared.add(value);
      if (byName.has(value)) owner.calls.push({ callee: value, args: this._argumentRoots(i + 1) });
      else owner.uses.add(value);
    }

    const all = [main, ...procedures.filter((procedure) => procedure.uses)];
    if (hasHandlers) for (const name of main.uses) shared.add(name);
    // What a procedure reaches, with the procedures that it calls.
    const reach = new Map(all.map((item) => [item.name, new Set(hasHandlers ? shared : item.uses)]));
    for (let isDone = false; !isDone;) {
      isDone = true;
      for (const item of all) {
        const own = reach.get(item.name);
        const { size } = own;
        for (const { callee } of item.calls) for (const name of reach.get(callee) || []) own.add(name);
        if (own.size !== size) isDone = false;
      }
    }

    const live = new Map(procedures.map(({ name, params }) => [name, params.map(() => false)]));
    for (let isDone = false; !isDone;) {
      isDone = true;
      for (const item of all) {
        for (const { callee, args } of item.calls) {
          const { params } = byName.get(callee);
          args.forEach((root, index) => {
            const param = params[index];
            if (!root || !param || param.byValue || param.isRecord || live.get(callee)[index]) return;
            const own = item.params.findIndex(({ name }) => name === root);
            const isTwice = args.some((other, place) => other === root && place !== index);
            const isReached = own < 0 && shared.has(root) && reach.get(callee).has(root);
            if (!isReached && !(isTwice && this.changedParams.has(callee)) && !live.get(item.name)?.[own]) return;
            live.get(callee)[index] = true;
            isDone = false;
          });
        }
      }
    }
    for (const [name, params] of live) if (params.includes(true)) this.liveParams.set(name, params);
  },

  /** The variable of each argument from a token on; null for an expression. */
  _argumentRoots(index) {
    const { tokens } = this;
    const hasBrackets = tokens[index]?.value === '(';
    const roots = [];
    let depth = 0;
    let root;
    for (let i = hasBrackets ? index + 1 : index; i < tokens.length; i++) {
      const { type, value } = tokens[i];
      const isPunc = type === TokenType.PUNCTUATION;
      const isEnd = type === TokenType.NEWLINE || type === TokenType.EOF || (isPunc && value === ':') || value === 'ELSE';
      if (isEnd || (isPunc && value === ')' && depth === 0)) break;
      if (isPunc && value === ',' && depth === 0) {
        roots.push(root ?? null);
        root = undefined;
      } else if (isPunc && value === '(') {
        if (root === undefined) root = null;
        depth++;
      } else if (isPunc && value === ')') {
        depth--;
      } else if (depth === 0) {
        if (root === undefined) root = type === TokenType.IDENTIFIER ? value : null;
        else if (!(isPunc && value === '.') && tokens[i - 1].value !== '.') root = null;
      }
    }
    roots.push(root ?? null);
    return roots;
  },

  /**
   * `x!` and `x` are one variable, and so are `n%` and `n` after
   * `DIM n AS INTEGER`. Gives such names the spelling without a suffix, and
   * every call of FUNCTION f% the name that its definition has.
   */
  _unifySuffixes() {
    const { tokens } = this;
    const bare = new Set();
    const suffixed = new Set();
    for (const { type, value } of tokens) {
      if (type !== TokenType.IDENTIFIER) continue;
      const match = NAME_SUFFIX_RE.exec(value);
      if (match) suffixed.add(match[1].toUpperCase());
      else bare.add(value.toUpperCase());
    }
    const shared = new Set([...suffixed].filter((name) => bare.has(name)));
    if (shared.size === 0) return;

    const isPunc = (token, value) => token?.type === TokenType.PUNCTUATION && token.value === value;
    const isEnd = (token) =>
      !token || token.type === TokenType.NEWLINE || token.type === TokenType.EOF || isPunc(token, ':');
    const isKeyword = (token, value) => token?.type === TokenType.KEYWORD && token.value === value;
    /** The suffix for the type words after AS, or '?' for another type. */
    const typeAt = (index) => {
      let words = String(tokens[index]?.value || '').toUpperCase();
      if (words === '_UNSIGNED') words += ` ${String(tokens[index + 1]?.value || '').toUpperCase()}`;
      return SUFFIX_BY_TYPE[words] || '?';
    };

    const functions = new Map();
    tokens.forEach((token, index) => {
      if (token.type !== TokenType.IDENTIFIER) return;
      const previous = tokens[index - 1];
      if (!isKeyword(previous, 'FUNCTION') && !(isKeyword(previous, 'DEF') && /^FN/i.test(token.value))) return;
      if (isKeyword(tokens[index - 2], 'END') || isKeyword(tokens[index - 2], 'EXIT')) return;
      const match = NAME_SUFFIX_RE.exec(token.value);
      functions.set((match ? match[1] : token.value).toUpperCase(), token.value);
    });

    // Types of the names of a scope: `NAME` for a variable, `NAME(` for an array.
    const globals = new Map();
    const sharedNames = new Set();
    let locals = null;
    const letters = {};

    /** Notes the types that DIM a AS LONG, b(5) AS STRING gives from `index`. */
    const noteDeclarations = (index, isParameterList) => {
      const target = locals || globals;
      let isShared = false;
      let depth = 0;
      let leading = null;
      for (let i = index; i < tokens.length; i++) {
        const token = tokens[i];
        if (isPunc(token, '(')) depth++;
        else if (isPunc(token, ')')) {
          depth--;
          if (isParameterList && depth < 0) return;
        } else if (isEnd(token)) return;
        if (isKeyword(token, 'SHARED')) isShared = true;
        const before = tokens[i - 1];
        if (depth === 0 && isKeyword(token, 'AS') && i > 0 && before.type === TokenType.KEYWORD) {
          leading = typeAt(i + 1);
        }
        if (depth !== 0 || token.type !== TokenType.IDENTIFIER) continue;
        if (before.type === TokenType.IDENTIFIER || isKeyword(before, 'AS')) continue;
        let j = i + 1;
        const isArray = isPunc(tokens[j], '(');
        if (isArray) {
          for (let open = 0; j < tokens.length && !isEnd(tokens[j]); j++) {
            if (isPunc(tokens[j], '(')) open++;
            else if (isPunc(tokens[j], ')') && --open === 0) {
              j++;
              break;
            }
          }
        }
        const type = isKeyword(tokens[j], 'AS') ? typeAt(j + 1) : leading;
        const key = token.value.toUpperCase() + (isArray ? '(' : '');
        if (type) target.set(key, type);
        if (isShared) sharedNames.add(key);
      }
    };

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.type === TokenType.KEYWORD) {
        const { value } = token;
        const previous = tokens[i - 1];
        if (value === 'SUB' || value === 'FUNCTION') {
          if (isKeyword(previous, 'END')) locals = null;
          else if (tokens[i + 1]?.type === TokenType.IDENTIFIER && isEnd(previous || null)) {
            locals = new Map();
            if (isPunc(tokens[i + 2], '(')) noteDeclarations(i + 3, true);
          }
        } else if (value === 'DIM' || value === 'REDIM' || value === 'STATIC' || value === 'COMMON') {
          noteDeclarations(i + 1, false);
        } else if (value === 'SHARED' && isEnd(previous) && locals) {
          for (let j = i + 1; !isEnd(tokens[j]); j++) {
            if (tokens[j].type !== TokenType.IDENTIFIER) continue;
            const key = tokens[j].value.toUpperCase() + (isPunc(tokens[j + 1], '(') ? '(' : '');
            if (globals.has(key)) locals.set(key, globals.get(key));
          }
        } else if (DEF_TYPE_KEYWORDS[value] || value === '_DEFINE') {
          let suffix = DEF_TYPE_KEYWORDS[value];
          const ranges = [];
          let j = i + 1;
          for (; !isEnd(tokens[j]); j++) {
            if (isKeyword(tokens[j], 'AS')) {
              suffix = typeAt(j + 1);
              break;
            }
            const letter = String(tokens[j].value)[0].toUpperCase();
            if (letter === '-') ranges.push('-');
            else if (/[A-Z]/.test(letter)) ranges.push(letter);
          }
          ranges.forEach((letter, index) => {
            if (letter === '-') return;
            const last = ranges[index + 1] === '-' ? ranges[index + 2] : letter;
            for (let code = letter.charCodeAt(0); code <= last?.charCodeAt(0); code++) {
              letters[String.fromCharCode(code)] = suffix;
            }
          });
        }
        continue;
      }
      if (token.type !== TokenType.IDENTIFIER || isPunc(tokens[i - 1], '.')) continue;

      const match = NAME_SUFFIX_RE.exec(token.value);
      const base = match ? match[1] : token.value;
      const upper = base.toUpperCase();
      if (!shared.has(upper)) continue;
      if (functions.has(upper)) {
        const name = functions.get(upper);
        const own = NAME_SUFFIX_RE.exec(name)?.[2] || letters[upper[0]] || '!';
        if (!match || match[2] === own) token.value = name;
        continue;
      }
      if (!match) continue;
      const key = upper + (isPunc(tokens[i + 1], '(') ? '(' : '');
      const type =
        locals?.get(key) ||
        (!locals || sharedNames.has(key) ? globals.get(key) : null) ||
        letters[upper[0]] ||
        '!';
      if (type === match[2]) token.value = base;
    }
  },

  /** Puts the value of _TRUE, _KEY_F1 and so on where the program uses them. */
  _insertBuiltinConstants() {
    const uses = [];
    const own = new Set();
    let isConst = false;
    for (let i = 0; i < this.tokens.length; i++) {
      const token = this.tokens[i];
      if (token.type === TokenType.NEWLINE || (token.type === TokenType.PUNCTUATION && token.value === ':')) isConst = false;
      else if (token.type === TokenType.KEYWORD && token.value === 'CONST') isConst = true;
      else if (token.type === TokenType.IDENTIFIER && token.value[0] === '_') {
        const name = token.value.toUpperCase().replace(/[^A-Z0-9_].*$/, '');
        if (!BUILTIN_CONSTANTS.has(name)) continue;
        uses.push([token, name]);
        if (isConst && this.tokens[i + 1]?.value === '=') own.add(name);
      }
    }
    for (const [token, name] of uses) {
      if (own.has(name)) continue;
      const { isText, value } = BUILTIN_CONSTANTS.get(name);
      token.type = isText ? TokenType.STRING : TokenType.NUMBER;
      token.value = value;
    }
  },

  /** Words that QB64 does not reserve are names in a program that uses them so. */
  _freeUnusedKeywords() {
    const { tokens } = this;
    const isWord = (token) =>
      token?.type === TokenType.KEYWORD && /^(?:CONTINUE|BYREF|BYVAL|PRESERVE|ANY|USR|CALLS)$/.test(token.value);
    const names = new Set();
    tokens.forEach((token, i) => {
      if (!isWord(token)) return;
      const before = tokens[i - 1];
      const isDeclared = ['SUB', 'FUNCTION', 'DIM', 'CONST'].includes(before?.value);
      const isFirst = !before || before.type === TokenType.NEWLINE || before.value === ':';
      if (isDeclared || (isFirst && tokens[i + 1]?.value === '=')) names.add(token.value);
    });
    if (names.size === 0) return;
    for (const token of tokens) if (isWord(token) && names.has(token.value)) token.type = TokenType.IDENTIFIER;
  },

  /** `my.var = 5`: without a TYPE, the dot is a part of the name. */
  _joinDottedNames() {
    const tokens = this.tokens;
    const isDot = (index) => tokens[index]?.type === TokenType.PUNCTUATION && tokens[index].value === '.';
    const isWord = (token) => token?.type === TokenType.IDENTIFIER || token?.type === TokenType.KEYWORD;
    if (!tokens.some((_token, index) => isDot(index))) return;

    // Names with a TYPE: `p AS Player`, `list(9) AS Player`, `DIM AS Player a, b`.
    const records = new Set();
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== TokenType.KEYWORD || tokens[i].value !== 'AS') continue;
      const type = tokens[i + 1];
      if (type?.type !== TokenType.IDENTIFIER && type?.value !== '_MEM') continue;
      let index = i - 1;
      if (tokens[index]?.value === ')') {
        for (let depth = 0; index >= 0; index--) {
          if (tokens[index].value === ')') depth++;
          else if (tokens[index].value === '(' && --depth === 0) break;
        }
        index--;
      }
      if (tokens[index]?.type === TokenType.IDENTIFIER) records.add(tokens[index].value.toUpperCase());
      for (let next = i + 2, depth = 0; tokens[next]?.type !== TokenType.NEWLINE && tokens[next]; next++) {
        const { value } = tokens[next];
        if (value === ':') break;
        if (value === '(') depth++;
        else if (value === ')') depth--;
        else if (depth === 0 && tokens[next].type === TokenType.IDENTIFIER) records.add(value.toUpperCase());
      }
    }

    let count = 0;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      tokens[count++] = token;
      const isName = token.type === TokenType.KEYWORD && isDot(i + 1) && isWord(tokens[i + 2]) && !isDot(i - 1);
      if (isName && /^[A-Z]/.test(token.value)) token.type = TokenType.IDENTIFIER;
      if (token.type !== TokenType.IDENTIFIER || records.has(token.value.toUpperCase())) continue;
      if (count > 1 && tokens[count - 2].type === TokenType.PUNCTUATION && tokens[count - 2].value === '.') continue;
      while (isDot(i + 1) && isWord(tokens[i + 2])) {
        token.value += `.${tokens[i + 2].value}`;
        i += 2;
      }
    }
    tokens.length = count;
  },

  /**
   * Pre-pass over the whole token stream to collect DATA values and GOTO/GOSUB
   * labels before the main parse. It also gives every spelling of a name (BASIC
   * ignores case) the first one used, and notes the FUNCTION names. It runs on every token, so it walks the array
   * directly instead of going through _check/_match/_advance -- those add three
   * call frames and a property load per token for no benefit here.
   */
  _collectDataValues() {
    this._freeUnusedKeywords();
    this._insertBuiltinConstants();
    this._joinDottedNames();
    this._unifySuffixes();
    const tokens = this.tokens;
    this._plainSubs = new Set();
    this.hasErrorTrap = tokens.some(({ value }, i) => value === 'ON' && tokens[i + 1]?.value === 'ERROR');
    this.usesFields = tokens.some(({ type, value }) => type === TokenType.KEYWORD && value === 'FIELD');
    for (let i = 1; i < tokens.length; i++) {
      const isDeclared = tokens[i - 1].value === 'SUB' && !['END', 'EXIT'].includes(tokens[i - 2]?.value);
      if (isDeclared && tokens[i + 1]?.value !== '(') this._plainSubs.add(String(tokens[i].value).toUpperCase());
    }
    // `title:` is a label and not a call when GOTO or ON ERROR refers to it.
    for (let i = 0; i < tokens.length; i++) {
      if (!['GOTO', 'GOSUB', 'RESTORE', 'RESUME'].includes(tokens[i].value)) continue;
      do i++;
      while (tokens[i] && this._plainSubs.delete(String(tokens[i].value).toUpperCase()) && tokens[i + 1]?.value === ',' && i++);
      i--;
    }
    const length = tokens.length;
    const labels = this.labels;
    const dataValues = this.dataValues;
    const dataLabelIndex = this.dataLabelIndex;
    const { spellings, scalarSpellings, wholeArrays } = this._collectArraySpellings();
    // Scans from the current position and leaves this.pos untouched, matching
    // the original save/restore behaviour without mutating parser state.
    let i = this.pos;

    while (i < length) {
      const token = tokens[i];
      if (token === undefined || token.type === TokenType.EOF) break;

      // Collect labels for GOTO/GOSUB support
      if (token.type === TokenType.IDENTIFIER) {
        const upper = token.value.toUpperCase();
        const scalar = scalarSpellings.get(upper);
        if (scalar !== undefined && tokens[i + 1]?.value !== '(' && !wholeArrays.has(i)) {
          token.value = scalar;
        } else {
          const spelling = spellings.get(upper);
          if (spelling === undefined) spellings.set(upper, token.value);
          else token.value = spelling;
        }

        const previous = tokens[i - 1];
        if (previous?.type === TokenType.KEYWORD) {
          if (
            previous.value === 'FUNCTION' ||
            (previous.value === 'DEF' && upper.startsWith('FN'))
          ) {
            this.functionNames.add(token.value);
          }
        }

        if (this._isLabelAt(i)) {
          labels.add(token.value);
          if (!dataLabelIndex.has(token.value)) {
            dataLabelIndex.set(token.value, dataValues.length);
          }
        }
      }

      // A line number at the start of a line is a RESTORE target too.
      if (
        token.type === TokenType.NUMBER &&
        /^\d+$/.test(String(token.value)) &&
        (i === 0 || tokens[i - 1]?.type === TokenType.NEWLINE)
      ) {
        const name = String(token.value);
        if (!dataLabelIndex.has(name)) dataLabelIndex.set(name, dataValues.length);
        this.lineNumbers.push(`[${token.line || 1}, ${Number(name)}]`);
      }

      if (token.type === TokenType.KEYWORD && token.value === 'ON') {
        const source = tokens[i + 1]?.value;
        if (EVENT_SOURCES.has(source) && tokens[i + 2]?.value === '(') this.usesEvents = true;
      }

      if (token.type !== TokenType.KEYWORD || token.value !== 'DATA') {
        i++;
        continue;
      }

      i++; // consume DATA
      for (;;) {
        const item = tokens[i];
        const type = item === undefined ? TokenType.EOF : item.type;

        let value;
        if (type === TokenType.STRING) {
          value = JSON.stringify(item.value);
          if (item.isQuoted) this.quotedData.push(dataValues.length);
          i++;
        } else if (type === TokenType.NUMBER) {
          // Keep the spelling of `1.50` or `007` for READ into a string.
          value =
            String(Number(item.value)) === item.value && Number.isSafeInteger(Math.trunc(Number(item.value)))
              ? item.value
              : JSON.stringify(item.value);
          i++;
        } else {
          break;
        }

        dataValues.push(value);

        // Continue only across a separating comma.
        const separator = tokens[i];
        if (
          separator === undefined ||
          separator.type !== TokenType.PUNCTUATION ||
          separator.value !== ','
        ) {
          break;
        }
        i++;
      }
    }

    this._collectChangedParams();
  },

  _recordError(errorOrMessage) {
    const tok = this._peek();
    const message =
      typeof errorOrMessage === 'string'
        ? errorOrMessage
        : errorOrMessage?.message || 'Unknown parser error';
    this.errors.push({
      line:
        typeof errorOrMessage?.line === 'number'
          ? errorOrMessage.line
          : (tok?.line || 1) - 1,
      message,
      column:
        typeof errorOrMessage?.column === 'number'
          ? errorOrMessage.column
          : tok?.col || 0,
      severity: errorOrMessage?.severity || 'error',
      category: errorOrMessage?.category || 'syntax',
    });
  },

  _recordWarning(message, token = this._peek(), category = 'semantic') {
    this.errors.push({
      line: (token?.line || 1) - 1,
      message,
      column: token?.col || 0,
      severity: 'warning',
      category,
    });
  },

  _recordCompatibilityWarning(feature, detail, token = this._peek()) {
    const key = `${feature}:${detail || ''}`;
    if (this.compatWarnings.has(key)) return;
    this.compatWarnings.add(key);
    const suffix = detail ? ` ${detail}` : '';
    this._recordWarning(
      `${feature} has partial compatibility in this runtime.${suffix}`,
      token,
      'semantic',
    );
  },

  _raiseSyntaxError(message, token = this._peek(), category = 'syntax') {
    const error = /** @type {Error & {line?: number, column?: number,
      severity?: string, category?: string}} */ (new Error(message));
    error.line = (token?.line || 1) - 1;
    error.column = token?.col || 0;
    error.severity = 'error';
    error.category = category;
    throw error;
  },

  _sync() {
    this._advance();
    while (!this._isEnd()) {
      if (this._prev()?.type === TokenType.NEWLINE) return;
      if (this._check(TokenType.KEYWORD)) return;
      this._advance();
    }
  },

  _emit(code) {
    this.output.push(indentString(this.indent) + code);
  },

  _emitSourceTrace(sourceLine) {
    if (!Number.isInteger(sourceLine) || sourceLine < 0) {
      return;
    }
    this._emit(`_qbTrackSourceLine(${sourceLine});`);
    if (this.usesEvents) this._emit('if (_xDue()) await _xRunEvents();');
  },

  _emitTracked(code, sourceLine) {
    this._emitSourceTrace(sourceLine);
    this._emit(code);
  },

  _emitHeader() {
    this.output.push(`// Generated by QBasic Nexus
'use strict';
`);

    // Runtime environment abstraction
    if (this.target === 'node') {
      this.output.push(`
const readline = require('readline');
const { spawn } = require('child_process');
const _nodeFs = require('fs');
const _nodePath = require('path');
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: process.stdin.isTTY || false,
  crlfDelay: Infinity,
});
let _isInputClosed = false;
rl.on('close', () => { _isInputClosed = true; });

function _print(text, newline) {
  // An image as _DEST takes the text; the screen itself is the terminal.
  if (_runtime.print?.(text, newline)) return;
  const content = _expandPrintCodes(text, _cursorCol);
  _cursorCol = newline ? 1 : _printColumn(content, _cursorCol);
  if (newline) console.log(_pcText(content));
  else process.stdout.write(_pcText(content));
}

// CHR$(128) to CHR$(255) as the PC shows them.
const _PC_SYMBOLS =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
function _pcText(text) {
  if (${this._usesLatinText()}) return text;
  return text.replace(/[\u0080-\u00ff]/g, (char) => _PC_SYMBOLS[char.charCodeAt(0) - 128]);
}

function _input(prompt) {
  return new Promise(resolve => {
    if (_isInputClosed) {
      process.stdout.write(prompt || '');
      return resolve(null);
    }
    rl.once('close', () => resolve(null));
    rl.question(prompt || '', answer => resolve(answer));
  });
}

function _cls(method, color) {
  if (_runtime.cls?.(method, color)) return;
  console.clear();
}
`);
    } else if (this.target === 'web') {
      this.output.push(`
// Web Runtime Environment (Optimized)
// Safe runtime reference — works in both browser and Node.js (pkg)
const _runtime = (typeof globalThis !== 'undefined' && globalThis.runtime) ? globalThis.runtime
               : (typeof window   !== 'undefined' && window.runtime)       ? window.runtime
               : {};
const _print = _runtime.print || console.log;
const _input = _runtime.input || (typeof prompt !== 'undefined' ? prompt : (() => ''));
const _cls = _runtime.cls || console.clear;
const _locate = _runtime.locate || (() => {});
const _color = _runtime.color || (() => {});
const _beep = _runtime.beep || (() => {});
const _sound = _runtime.sound || (() => {});
const _play = _runtime.play || (() => {});
const _screen = _runtime.screen || (() => {});
const _width = _runtime.width || (() => {});
const _graphicsPixels = new Map();
let _graphicsCursorX = 0;
let _graphicsCursorY = 0;
function _graphicsPixelKey(x, y) {
  return Math.trunc(Number(x) || 0) + ',' + Math.trunc(Number(y) || 0);
}
async function _defaultPset(x, y, c, isStep) {
  const absX = Math.trunc((isStep ? _graphicsCursorX : 0) + (Number(x) || 0));
  const absY = Math.trunc((isStep ? _graphicsCursorY : 0) + (Number(y) || 0));
  _graphicsPixels.set(_graphicsPixelKey(absX, absY), c === undefined ? 7 : Math.trunc(Number(c) || 0));
  _graphicsCursorX = absX;
  _graphicsCursorY = absY;
}
async function _defaultPreset(x, y, c, isStep) {
  const absX = Math.trunc((isStep ? _graphicsCursorX : 0) + (Number(x) || 0));
  const absY = Math.trunc((isStep ? _graphicsCursorY : 0) + (Number(y) || 0));
  _graphicsPixels.set(_graphicsPixelKey(absX, absY), c === undefined ? 0 : Math.trunc(Number(c) || 0));
  _graphicsCursorX = absX;
  _graphicsCursorY = absY;
}
function _defaultPoint(x, y) {
  if (y === undefined) {
    const selector = Math.trunc(Number(x) || 0);
    if (selector === 0) return _graphicsCursorX;
    if (selector === 1) return _graphicsCursorY;
    return 0;
  }
  return _graphicsPixels.get(_graphicsPixelKey(x, y)) ?? 0;
}
const _pset = _runtime.pset || _defaultPset;
const _preset = _runtime.preset || _defaultPreset;
const _point = _runtime.point || _defaultPoint;
const _line = _runtime.line || (() => {});
const _circle = _runtime.circle || (() => {});
const _get = _runtime.get || (() => {});
const _put = _runtime.put || (() => {});
const _paint = _runtime.paint || (() => {});
const _draw = _runtime.draw || (() => {});
const _view = _runtime.view || (() => {});
const _viewPrint = _runtime.viewPrint || (() => {});
const _window = _runtime.window || (() => {});
const _palette = _runtime.palette || (() => {});
const _paletteUsing = _runtime.paletteUsing || (() => {});
const _pcopy = _runtime.pcopy || (() => {});
const _fullscreen = _runtime.fullscreen || (() => {});
const _dest = _runtime.dest || (() => {});
const _source = _runtime.source || (() => {});
const _font = _runtime.font || (() => {});
const _setAlpha = _runtime.setAlpha || (() => {});
const _clearColor = _runtime.clearColor || (() => {});
const _controlchr = _runtime.getControlchr || (() => 0);
const _PAINT = _paint;
const _mouseinput = _runtime.mouseinput || (() => 0);
const _mousex = _runtime.mousex || (() => 0);
const _mousey = _runtime.mousey || (() => 0);
const _mousebutton = _runtime.mousebutton || (() => 0);
const _timer = _runtime.timer || (() => Date.now() / 1000);

// Advanced Image Functions
const _LOADIMAGE = _runtime.loadimage || (() => -1);
const _NEWIMAGE = _runtime.newimage || (() => -1);
const _COPYIMAGE = _runtime.copyimage || (() => -1);
const _FREEIMAGE = _runtime.freeimage || (() => {});
const _PUTIMAGE = _runtime.putimage || (() => {});
const _PRINTSTRING = _runtime.printstring || (() => {});

// Advanced Mouse Functions
const _MOUSEWHEEL = _runtime.mousewheel || (() => 0);
const _MOUSEHIDE = _runtime.mousehide || (() => {});
const _MOUSESHOW = _runtime.mouseshow || (() => {});

// Advanced Keyboard Functions
const _KEYDOWN = _runtime.keydown || (() => 0);
const _KEYHIT = _runtime.keyhit || (() => 0);
const _KEYCLEAR = _runtime.keyclear || (() => {});

// Advanced Sound Functions
const _SNDOPEN = _runtime.sndopen || (() => -1);
const _SNDPLAY = _runtime.sndplay || (() => {});
const _SNDLOOP = _runtime.sndloop || (() => {});
const _SNDCLOSE = _runtime.sndclose || (() => {});
const _SNDOPENRAW = _runtime.sndopenraw || (() => -1);
const _SNDRAW = _runtime.sndraw || (() => 0);
const _SNDRAWLEN = _runtime.sndrawlen || (() => 0);
const _SNDRATE = _runtime.sndrate || (() => 44100);
const _SNDRAWDONE = _runtime.sndrawdone || (() => -1);

// RGB Color Functions
const _RGB32 = _runtime.rgb32 || ((r, g, b, a) => (((a||255) << 24) | (r << 16) | (g << 8) | b) >>> 0);
const _RGBA32 = _runtime.rgba32 || _RGB32;
const _RED32 = _runtime.red32 || ((c) => (c >> 16) & 0xFF);
const _GREEN32 = _runtime.green32 || ((c) => (c >> 8) & 0xFF);
const _BLUE32 = _runtime.blue32 || ((c) => c & 0xFF);
const _ALPHA32 = _runtime.alpha32 || ((c) => (c >> 24) & 0xFF);

// Performance Functions
const _LIMIT = _runtime.limit || (async () => {});
const _DISPLAY = _runtime.display || (() => {});

// Advanced Math Functions
const _CEIL = _runtime.ceil || Math.ceil;
const _ROUND = _runtime.round || Math.round;
const _HYPOT = _runtime.hypot || Math.hypot;
const _D2R = _runtime.d2r || ((d) => d * (Math.PI / 180));
const _R2D = _runtime.r2d || ((r) => r * (180 / Math.PI));

// Extended Math Functions
const _ACOS = _runtime.acos || Math.acos;
const _ASIN = _runtime.asin || Math.asin;
const _ATAN2 = _runtime.atan2 || Math.atan2;
const _FIX = _runtime.fix || ((x) => x < 0 ? Math.ceil(x) : Math.floor(x));
const _SGN = _runtime.sgn || ((x) => x > 0 ? 1 : x < 0 ? -1 : 0);

// String Functions (for convenience)
const _INSTR = _runtime.instr || ((a, b, c) => {
  let start = 1, source, search;
  if (c !== undefined) { start = a; source = String(b); search = String(c); }
  else { source = String(a); search = String(b); }
  const idx = source.indexOf(search, start - 1);
  return idx < 0 ? 0 : idx + 1;
});

// System Functions
const _DESKTOPWIDTH = _runtime.desktopwidth || (() => (typeof screen !== 'undefined' ? screen.width : 1920));
const _DESKTOPHEIGHT = _runtime.desktopheight || (() => (typeof screen !== 'undefined' ? screen.height : 1080));

// Font System
const _LOADFONT = _runtime.loadfont || (async () => 0);
const _FREEFONT = _runtime.freefont || (() => {});
const _SETFONT  = _runtime.font     || (() => {});
const _FONTWIDTH  = _runtime.fontwidth  || (() => 8);
const _FONTHEIGHT = _runtime.fontheight || (() => 16);

// PRINT USING
const _PRINTUSING = _runtime.printusing || ((fmt, ...v) => String(v.join('')));

// WRITE helpers
const _writeQuoted   = _runtime.writeQuoted   || ((v) => typeof v === 'string' ? '"' + v + '"' : _qbBare(v));
const _writeFileLine = typeof _runtime.writeFileLine === 'function'
  ? _runtime.writeFileLine.bind(_runtime)
  : (async (filenum, line) => {
    await _printFile(filenum, String(line ?? '') + _FILE_NEWLINE);
  });

`);
    }

    this.output.push(`
function _sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Turns the marks of SPC, TAB and a comma in PRINT into spaces. */
function _expandPrintCodes(text, column, newline = '\\n') {
  let col = column;
  return String(text).split(/\\x01([STZM]-?\\d*)\\x01/).map((part, index) => {
    let added = part;
    if (index % 2 === 1) {
      const count = Number(part.slice(1));
      if (part[0] === 'M') added = '';
      else if (part[0] === 'Z') added = ' '.repeat(14 - ((col - 1) % 14));
      else if (part[0] === 'S') added = ' '.repeat(Math.max(0, count));
      else added = count >= col ? ' '.repeat(count - col) : newline + ' '.repeat(Math.max(0, count - 1));
    }
    col = _printColumn(added, col);
    return added;
  }).join('');
}

/** The column after a text that starts in \`column\`. */
function _printColumn(text, column) {
  const line = Math.max(text.lastIndexOf('\\n'), text.lastIndexOf('\\r'));
  return line < 0 ? column + text.length : text.length - line;
}

const _MAIN_MEMORY_SIZE = 1024 * 1024;
const _mainMemory = new Uint8Array(_MAIN_MEMORY_SIZE);
const _ioPorts = new Uint8Array(65536);
let _defSegBase = 0;
let _defSegDefault = 0; // the segment of the variables, once one has an address

function _normalizeByte(value) {
  return Math.trunc(Number(value) || 0) & 0xFF;
}

function _normalizeWord(value) {
  return Math.trunc(Number(value) || 0) & 0xFFFF;
}

function _resolveMemoryAddress(addr) {
  const numeric = Math.trunc(Number(addr) || 0);
  const absolute = _defSegBase + numeric;
  if (absolute < 0) return 0;
  if (absolute >= _mainMemory.length) return _mainMemory.length - 1;
  return absolute;
}

function _coerceMemoryView(target) {
  if (target && target._qbasicMem) {
    if (target.freed) return new Uint8Array(0);
    if (target.view instanceof Uint8Array) return target.view;
  }
  if (target === undefined || target === null || target === 0) {
    return _mainMemory;
  }
  if (target instanceof Uint8Array) return target;
  if (ArrayBuffer.isView(target)) {
    return new Uint8Array(
      target.buffer,
      target.byteOffset,
      target.byteLength,
    );
  }
  if (target instanceof ArrayBuffer) return new Uint8Array(target);
  if (target && target.buffer instanceof ArrayBuffer) {
    const byteOffset = Number(target.byteOffset) || 0;
    const byteLength = Number(target.byteLength) || target.buffer.byteLength;
    return new Uint8Array(target.buffer, byteOffset, byteLength);
  }
  return _mainMemory;
}

const _MEM_TYPE_CODES = {
  BYTE: 129, INTEGER: 130, LONG: 132, INTEGER64: 136, SINGLE: 260, DOUBLE: 264, FLOAT: 288, OFFSET: 8328, MEM: 4096,
};
/** The TYPE field of a _MEM block. */
function _memTypeCode(spec, isArray) {
  let code = isArray ? 65536 : 0;
  if (spec?.kind === 'type') return code + 32768;
  if (spec?.kind === 'fixedString' || spec?.kind === 'string') return code + 512;
  const [, sign, name] = /^(UNSIGNED )?_?(\\w+)/.exec(String(spec?.typeName).toUpperCase()) || [];
  return code + (_MEM_TYPE_CODES[name] ?? 0) + (sign ? 1024 : 0);
}

function _createMemBlock(view, metadata = {}) {
  const memView = _coerceMemoryView(view);
  return {
    _qbasicMem: true,
    view: memView,
    byteOffset: Number(metadata.byteOffset) || memView.byteOffset || 0,
    byteLength: Number(metadata.byteLength) || memView.length || 0,
    type: metadata.type || '_MEM',
    TYPE: metadata.typeCode || 0,
    imageHandle: metadata.imageHandle ?? null,
    sync: typeof metadata.sync === 'function' ? metadata.sync : null,
    freed: false,
    SIZE: Number(metadata.byteLength) || memView.length || 0,
    ELEMENTSIZE: metadata.elementSize || 1,
    OFFSET: 0,
  };
}

/** Reads the variable behind _MEM(variable) into the bytes about to be used. */
function _loadMemoryBlock(mem, offset, count) {
  mem?.load?.(Math.max(0, Math.trunc(Number(offset) || 0)), Math.max(0, Number(count) || 0));
}

function _memCells(size, cellCount, read, write, typeCode) {
  const view = new Uint8Array(size * cellCount);
  const eachCell = (offset, count, action) => {
    const last = Math.min(cellCount, Math.ceil((offset + count) / size));
    for (let cell = Math.floor(offset / size); cell < last; cell++) action(cell);
  };
  const block = _createMemBlock(view, { elementSize: size, typeCode });
  block.load = (offset, count) => eachCell(offset, count, (cell) => {
    view.set(_binaryStringToBytes(read(cell), size), cell * size);
  });
  block.store = (offset, count) => eachCell(offset, count, (cell) => {
    write(cell, _bytesToBinaryString(view.subarray(cell * size, (cell + 1) * size)));
  });
  return block;
}

/** _MEM(variable): the block and the variable share their value. */
function _memVariable(getValue, setValue, spec) {
  const size = _typedValueByteLength(spec);
  if (!size) return _mem(getValue());
  return _memCells(
    size,
    1,
    () => _serializeTypedValue(getValue(), spec),
    (cell, data) => setValue(_deserializeTypedValue(data, spec)),
    _memTypeCode(spec, false),
  );
}

/** _MEM(list()) or _MEM(list(2)): from that element to the last one. */
function _memArray(getArray, spec, ...indices) {
  const size = _typedValueByteLength(spec);
  const bounds = _arrayBounds(getArray());
  if (!size || !bounds) return _mem(getArray());

  // The first index moves fastest in memory.
  const lengths = bounds.map((bound) => bound.upper - bound.lower + 1);
  const total = lengths.reduce((product, length) => product * length, 1);
  let first = 0;
  if (indices.length > 0) {
    _qbAssertArrayPath(getArray(), ...indices);
    for (let depth = bounds.length - 1; depth >= 0; depth--) {
      first = first * lengths[depth] + (_coerceArrayIndex(indices[depth]) - bounds[depth].lower);
    }
  }
  const locate = (cell) => {
    let rest = first + cell;
    let parent = getArray();
    for (let depth = 0; ; depth++) {
      const index = bounds[depth].lower + (rest % lengths[depth]);
      if (depth === bounds.length - 1) return [parent, index];
      rest = Math.floor(rest / lengths[depth]);
      parent = parent[index];
    }
  };
  const source = getArray();
  const block = _memCells(
    size,
    total - first,
    (cell) => {
      const [parent, index] = locate(cell);
      return _serializeTypedValue(parent[index], spec);
    },
    (cell, data) => {
      const [parent, index] = locate(cell);
      parent[index] = _deserializeTypedValue(data, spec);
    },
    _memTypeCode(spec, true),
  );
  // REDIM makes a new array: the block of the old one is gone.
  block.isAlive = () => getArray() === source;
  return block;
}

/** _MEMELEMENT(list(2)): only that element. */
function _memElement(block) {
  return Object.assign(block, { SIZE: block.ELEMENTSIZE, byteLength: block.ELEMENTSIZE });
}

function _syncMemoryBlock(mem, offset, count) {
  if (mem && !mem.freed) mem.store?.(offset, count);
  if (mem && typeof mem.sync === 'function' && !mem.freed) {
    mem.sync();
  }
}

// Variables whose address the program asked for with VARSEG or VARPTR.
const _qbMemoryRegions = [];
// _OFFSET gives addresses from here on, which no index of a block reaches.
const _QB_ADDRESSES = 2 ** 40;
function _memoryRegion(addr) {
  if (_qbMemoryRegions.length === 0) return null;
  const absolute = _defSegBase + Math.trunc(Number(addr) || 0);
  const region = _qbMemoryRegions.find(({ base, block }) => absolute >= base && absolute < base + block.SIZE);
  return region ? { block: region.block, offset: absolute - region.base } : null;
}

function _peek(addr) {
  const region = _memoryRegion(addr);
  if (region) return _memread(region.block, region.offset, 1).charCodeAt(0);
  const absolute = _resolveMemoryAddress(addr);
  return _runtime.peekScreen?.(absolute) ?? _mainMemory[absolute];
}

function _poke(addr, value) {
  const region = _memoryRegion(addr);
  if (region) _memwrite(region.block, region.offset, String.fromCharCode(_normalizeByte(value)));
  else {
    const absolute = _resolveMemoryAddress(addr);
    _mainMemory[absolute] = _normalizeByte(value);
    _runtime.pokeScreen?.(absolute, _mainMemory[absolute]);
  }
}

let _lastFrame = 0;
/** The value of a port that QB64 has, or undefined. */
function _readPort(port) {
  // &H3DA: 8 once in every frame of the monitor.
  if (port !== 0x3DA) return _runtime.readPort?.(port);
  const frame = Math.floor(performance.now() * 0.06);
  if (frame === _lastFrame) return 0;
  _lastFrame = frame;
  return 8;
}

function _checkPort(port) {
  const number = _qbBankersRound(port);
  if (number > 65535 || number < -65536) throw _qbMakeRuntimeError(6, undefined, _currentSourceLine);
  return number & 0xFFFF;
}

function _inp(port) {
  const number = _checkPort(port);
  return _readPort(number) ?? _ioPorts[number];
}

function _out(port, value) {
  const number = _checkPort(port);
  _ioPorts[number] = _normalizeByte(value);
  _runtime.writePort?.(number, _ioPorts[number]);
}

async function _wait(port, andMask, xorMask) {
  const number = _checkPort(port);
  const andValue = _normalizeByte(andMask);
  const xorValue = _normalizeByte(xorMask);

  // A port that is not there never changes: the program goes on.
  for (let value; (value = _readPort(number)) !== undefined && ((value ^ xorValue) & andValue) === 0; ) {
    await _sleep(1);
  }
}

function _defSeg(segment) {
  if (segment === undefined || segment === null || segment === '') {
    _defSegBase = _defSegDefault;
    return;
  }
  _defSegBase = (_qbBankersRound(segment) & 0xFFFF) << 4;
}

function _memnew(bytes) {
  const byteLength = Math.max(0, Math.trunc(Number(bytes) || 0));
  return _createMemBlock(new Uint8Array(byteLength), {
    byteLength,
    type: '_MEMNEW',
  });
}

function _memIsAlive(mem) {
  return !mem.freed && (!mem.isAlive || mem.isAlive());
}

function _memexists(mem) {
  return mem && _memIsAlive(mem) ? -1 : 0;
}

function _offset(value) {
  if (typeof value === 'number' || typeof value === 'bigint') return value;
  if (value && value._qbasicMem) {
    return Number(value.byteOffset) || 0;
  }
  if (ArrayBuffer.isView(value)) {
    return Number(value.byteOffset) || 0;
  }
  if (value instanceof ArrayBuffer) {
    return 0;
  }
  if (value && value.buffer instanceof ArrayBuffer) {
    return Number(value.byteOffset) || 0;
  }
  return 0;
}

function _mem(value) {
  if (value && value._qbasicMem) {
    return value;
  }
  if (value === undefined || value === null || value === 0) {
    return _createMemBlock(_mainMemory, {
      byteLength: _mainMemory.length,
      type: '_MAINMEM',
    });
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value?.buffer instanceof ArrayBuffer) {
    const view = _coerceMemoryView(value);
    return _createMemBlock(view, {
      byteOffset: view.byteOffset || 0,
      byteLength: view.length || 0,
    });
  }
  if (typeof value === 'string') {
    const bytes = _binaryStringToBytes(value);
    return _createMemBlock(bytes, {
      byteLength: bytes.length,
      type: 'STRING',
    });
  }
  if (Array.isArray(value)) {
    const bytes = Uint8Array.from(value.map(_normalizeByte));
    return _createMemBlock(bytes, {
      byteLength: bytes.length,
      type: 'ARRAY',
    });
  }
  return _createMemBlock(_mainMemory, {
    byteLength: _mainMemory.length,
    type: '_MAINMEM',
  });
}

function _memimage(handle) {
  if (typeof _runtime !== 'undefined' && typeof _runtime.memimage === 'function') {
    const block = _runtime.memimage(handle);
    if (block && block._qbasicMem) {
      return block;
    }
  }
  return _memnew(0);
}

function _memfree(mem) {
  if (!mem || typeof mem !== 'object') _memFail(309);
  if (!_memIsAlive(mem)) _memFail(307);
  mem.freed = true;
}

function _memFail(code) {
  throw _qbMakeRuntimeError(code, undefined, _currentSourceLine);
}

/** The place in a block that _OFFSET(variable) or a number means. */
function _memIndex(off) {
  const index = Math.trunc(Number(off) || 0);
  if (index < _QB_ADDRESSES) return index;
  const region = _qbMemoryRegions.find(({ base, block }) =>
    index - _QB_ADDRESSES >= base && index - _QB_ADDRESSES <= base + block.SIZE);
  return region ? index - _QB_ADDRESSES - region.base : -1;
}

/** Checks a part of a block and returns where it starts. */
function _memRange(mem, off, bytes) {
  if (!mem || typeof mem !== 'object') _memFail(309);
  if (!_memIsAlive(mem)) _memFail(308);
  if (bytes < 0) _memFail(301);
  const offset = _memIndex(off);
  if (offset < 0 || offset + bytes > _coerceMemoryView(mem).length) _memFail(300);
  return offset;
}

function _memcopy(src, srcOff, bytes, dst, dstOff) {
  const isMissing = (mem) => !mem || typeof mem !== 'object';
  if (isMissing(src) || isMissing(dst)) _memFail(!isMissing(src) ? 311 : !isMissing(dst) ? 310 : 312);
  const isSourceFreed = !_memIsAlive(src);
  const isTargetFreed = !_memIsAlive(dst);
  if (isSourceFreed || isTargetFreed) _memFail(!isTargetFreed ? 305 : !isSourceFreed ? 306 : 313);
  const count = Math.trunc(Number(bytes) || 0);
  if (count < 0) _memFail(301);
  const sourceView = _coerceMemoryView(src);
  const destinationView = _coerceMemoryView(dst);
  const sourceOffset = _memIndex(srcOff);
  const destinationOffset = _memIndex(dstOff);
  const isSourceOut = sourceOffset < 0 || sourceOffset + count > sourceView.length;
  const isTargetOut = destinationOffset < 0 || destinationOffset + count > destinationView.length;
  if (isSourceOut || isTargetOut) _memFail(!isTargetOut ? 302 : !isSourceOut ? 303 : 304);
  if (count === 0) return;

  _loadMemoryBlock(src, sourceOffset, count);
  _loadMemoryBlock(dst, destinationOffset, count);
  destinationView.set(sourceView.slice(sourceOffset, sourceOffset + count), destinationOffset);
  _syncMemoryBlock(dst, destinationOffset, count);
}

function _memfill(mem, off, bytes, val, spec) {
  const count = Math.trunc(Number(bytes) || 0);
  const offset = _memRange(mem, off, count);
  const view = _coerceMemoryView(mem);
  // A number without AS fills every byte.
  const pattern = spec ? _binaryStringToBytes(_serializeTypedValue(val, spec)) : [_normalizeByte(val)];
  if (pattern.length === 0 || count === 0) return;

  _loadMemoryBlock(mem, offset, count);
  for (let index = 0; index < count; index++) {
    view[offset + index] = pattern[index % pattern.length];
  }
  _syncMemoryBlock(mem, offset, count);
}

function _memread(mem, off, bytes) {
  const count = Math.max(0, Math.trunc(Number(bytes) || 0));
  const offset = _memRange(mem, off, count);
  _loadMemoryBlock(mem, offset, count);
  return _bytesToBinaryString(_coerceMemoryView(mem).slice(offset, offset + count));
}

function _memwrite(mem, off, data) {
  const payload = data instanceof Uint8Array ? data : _binaryStringToBytes(String(data ?? ''));
  const offset = _memRange(mem, off, payload.length);
  if (payload.length === 0) return;
  _loadMemoryBlock(mem, offset, payload.length);
  _coerceMemoryView(mem).set(payload, offset);
  _syncMemoryBlock(mem, offset, payload.length);
}

function _memget(mem, off, spec, sampleValue) {
  const fixedLength = _typedValueByteLength(spec);
  const fallbackLength =
    typeof sampleValue === 'string'
      ? sampleValue.length
      : Math.max(0, Math.trunc(Number(sampleValue?.byteLength) || 0));

  if (spec?.kind === 'string' || fixedLength == null) {
    return _memread(mem, off, fallbackLength);
  }

  return _deserializeTypedValue(_memread(mem, off, fixedLength), spec);
}

function _memput(mem, off, value, spec) {
  if (spec?.kind === 'string' || !spec || typeof spec !== 'object') {
    _memwrite(mem, off, String(value ?? ''));
    return;
  }

  _memwrite(mem, off, _serializeTypedValue(value, spec));
}

const _TYPE_REGISTRY = Object.create(null);

function _fixedString(value, length) {
  const maxLength = Math.max(0, Math.trunc(Number(length) || 0));
  const text = String(value ?? '');
  if (text.length >= maxLength) {
    return text.slice(0, maxLength);
  }
  return text.padEnd(maxLength, ' ');
}

function _defaultTypeFieldValue(spec) {
  if (!spec || typeof spec !== 'object') return 0;

  if (spec.kind === 'fixedString') {
    return '\\0'.repeat(spec.length);
  }

  if (spec.kind === 'string') {
    return '';
  }

  if (spec.kind === 'type') {
    return _createTypeInstance(spec.typeName);
  }

  if (spec.kind === 'array') return _makeArray(() => _defaultTypeFieldValue(spec.element), ...spec.bounds);

  return 0;
}

function _normalizeTypeFieldValue(spec, value) {
  return _coerceTypedValue(spec, value);
}

function _createTypeInstance(typeName, initialValues) {
  const spec = _TYPE_REGISTRY[String(typeName || '').toUpperCase()];

  if (!spec) {
    return initialValues && typeof initialValues === 'object'
      ? { ...initialValues }
      : {};
  }

  const instance = {};
  const values = initialValues && typeof initialValues === 'object'
    ? initialValues
    : {};

  for (const fieldName of Object.keys(spec)) {
    const fieldSpec = spec[fieldName];
    let currentValue = _defaultTypeFieldValue(fieldSpec);

    Object.defineProperty(instance, fieldName, {
      enumerable: true,
      configurable: true,
      get() {
        return currentValue;
      },
      set(value) {
        currentValue = _normalizeTypeFieldValue(fieldSpec, value);
      },
    });

    if (Object.prototype.hasOwnProperty.call(values, fieldName)) {
      currentValue = _normalizeTypeFieldValue(fieldSpec, values[fieldName]);
    }
  }

  return instance;
}

function _defineType(typeName, spec) {
  _TYPE_REGISTRY[String(typeName || '').toUpperCase()] = spec;
  return function(initialValues) {
    return _createTypeInstance(typeName, initialValues);
  };
}

function _bytesToBinaryString(bytes) {
  return Array.from(bytes || [], (value) => String.fromCharCode(value & 0xFF)).join('');
}

function _binaryStringToBytes(data, length) {
  const source = String(data ?? '');
  const size = Math.max(length || 0, source.length);
  const bytes = new Uint8Array(size);
  for (let i = 0; i < source.length && i < size; i++) {
    bytes[i] = source.charCodeAt(i) & 0xFF;
  }
  return bytes;
}

function _scalarTypeName(typeName) {
  return String(typeName || 'SINGLE').toUpperCase().trim();
}

function _normalizeConversionType(typeName) {
  const normalized = _scalarTypeName(typeName).replace(/^_/, '');

  switch (normalized) {
    case 'I':
    case 'INTEGER':
      return 'INTEGER';
    case 'L':
    case 'LONG':
      return 'LONG';
    case 'S':
    case 'SINGLE':
      return 'SINGLE';
    case 'D':
    case 'DOUBLE':
      return 'DOUBLE';
    default:
      return normalized || 'SINGLE';
  }
}

function _typedValueByteLength(spec) {
  if (!spec || typeof spec !== 'object') return null;

  if (spec.kind === 'array') {
    const size = _typedValueByteLength(spec.element);
    return size == null ? null : size * _arraySpecCount(spec);
  }

  if (spec.kind === 'fixedString') {
    return Math.max(0, Math.floor(Number(spec.length) || 0));
  }

  if (spec.kind === 'string') {
    return null;
  }

  if (spec.kind === 'scalar') {
    const typeName = _normalizeConversionType(spec.typeName);
    const bits = /BIT (\\d+)$/.exec(typeName);
    if (bits) return bits[1] > 32 ? 8 : bits[1] > 16 ? 4 : bits[1] > 8 ? 2 : 1;
    switch (typeName) {
      case 'BIT':
      case 'BYTE':
      case '_BIT':
      case '_BYTE':
      case 'BYTE':
      case 'UNSIGNED BYTE':
        return 1;
      case 'INTEGER':
      case 'UNSIGNED INTEGER':
        return 2;
      case 'LONG':
      case 'UNSIGNED LONG':
      case 'SINGLE':
        return 4;
      case 'FLOAT':
        return 32;
      case 'MEM':
        return 56;
      case 'DOUBLE':
      case 'INTEGER64':
      case 'OFFSET':
      case 'UNSIGNED':
      case '_UNSIGNED':
      case 'ANY':
      default:
        return 8;
    }
  }

  if (spec.kind === 'type') {
    const typeSpec = _TYPE_REGISTRY[String(spec.typeName || '').toUpperCase()];
    if (!typeSpec) return null;
    let total = 0;
    for (const fieldName of Object.keys(typeSpec)) {
      const fieldLength = _typedValueByteLength(typeSpec[fieldName]);
      if (fieldLength == null) return null;
      total += fieldLength;
    }
    return total;
  }

  return null;
}

/** How many elements an array inside a TYPE has. */
function _arraySpecCount(spec) {
  return spec.bounds.reduce((total, bound) => total * (bound.upper - bound.lower + 1), 1);
}

/** Calls \`visit\` for each element of such an array, the first index fastest. */
function _eachArrayElement(array, bounds, visit) {
  const walk = (dimension, indices) => {
    if (dimension < 0) {
      const parent = indices.slice(0, -1).reduce((items, index) => items[index], array);
      visit(parent, indices[indices.length - 1]);
      return;
    }
    for (let index = bounds[dimension].lower; index <= bounds[dimension].upper; index++) {
      walk(dimension - 1, [index, ...indices]);
    }
  };
  walk(bounds.length - 1, []);
}

function _serializeScalarValue(typeName, value) {
  const normalizedType = _normalizeConversionType(typeName);
  const width = _typedValueByteLength({ kind: 'scalar', typeName: normalizedType }) || 8;
  const buffer = new ArrayBuffer(width);
  const view = new DataView(buffer);
  const numericValue = Number(_coerceScalarValue(normalizedType, value)) || 0;

  if (normalizedType.includes('BIT ')) {
    new Uint8Array(buffer).set(_bigIntBytes(_coerceScalarValue(normalizedType, value), width));
    return _bytesToBinaryString(new Uint8Array(buffer));
  }

  switch (normalizedType) {
    case 'BIT':
    case 'BYTE':
    case '_BIT':
    case '_BYTE':
    case 'UNSIGNED BYTE':
      view.setInt8(0, Math.trunc(numericValue));
      break;
    case 'INTEGER':
    case 'UNSIGNED INTEGER':
      view.setInt16(0, Math.trunc(numericValue), true);
      break;
    case 'LONG':
    case 'UNSIGNED LONG':
      view.setInt32(0, Math.trunc(numericValue), true);
      break;
    case 'SINGLE':
      view.setFloat32(0, numericValue, true);
      break;
    case 'UNSIGNED INTEGER64':
    case 'INTEGER64':
    case '_INTEGER64':
      if (typeof view.setBigInt64 === 'function') {
        view.setBigInt64(0, BigInt(_coerceScalarValue(normalizedType, value) || 0), true);
        break;
      }
      view.setFloat64(0, numericValue, true);
      break;
    case 'FLOAT':
      // An 80-bit number of the processor, in 32 bytes.
      _writeExtended(view, numericValue);
      break;
    case 'OFFSET':
      view.setBigInt64(0, BigInt(Math.trunc(numericValue)), true);
      break;
    case 'DOUBLE':
    case 'MEM':
    case 'UNSIGNED':
    case 'ANY':
    default:
      view.setFloat64(0, numericValue, true);
      break;
  }

  return _bytesToBinaryString(new Uint8Array(buffer));
}

function _bigIntBytes(value, count) {
  const bits = BigInt.asUintN(64, BigInt(value));
  return Array.from({ length: count }, (_item, index) => Number((bits >> BigInt(index * 8)) & 255n));
}

function _writeExtended(view, number) {
  if (number === 0) return;
  const double = new DataView(new ArrayBuffer(8));
  double.setFloat64(0, number);
  const bits = double.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 2047n);
  view.setBigUint64(0, (1n << 63n) | ((bits & 0xFFFFFFFFFFFFFn) << 11n), true);
  view.setUint16(8, (number < 0 ? 32768 : 0) + exponent - 1023 + 16383, true);
}

function _readExtended(view) {
  const mantissa = view.getBigUint64(0, true);
  const head = view.getUint16(8, true);
  return (head & 32768 ? -1 : 1) * Number(mantissa) * 2 ** ((head & 32767) - 16383 - 63);
}

function _deserializeScalarValue(typeName, data) {
  const normalizedType = _normalizeConversionType(typeName);
  const width = _typedValueByteLength({ kind: 'scalar', typeName: normalizedType }) || 8;
  const bytes = _binaryStringToBytes(data, width);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (normalizedType.includes('BIT ')) {
    const bits = bytes.reduceRight((total, byte) => (total << 8n) | BigInt(byte), 0n);
    return _coerceScalarValue(normalizedType, bits);
  }

  switch (normalizedType) {
    case 'BIT':
    case 'BYTE':
    case '_BIT':
    case '_BYTE':
      return view.getInt8(0);
    case 'UNSIGNED BYTE':
      return view.getUint8(0);
    case 'UNSIGNED INTEGER':
      return view.getUint16(0, true);
    case 'UNSIGNED LONG':
      return view.getUint32(0, true);
    case 'INTEGER':
      return view.getInt16(0, true);
    case 'LONG':
      return view.getInt32(0, true);
    case 'SINGLE':
      return view.getFloat32(0, true);
    case 'UNSIGNED INTEGER64':
      return _qbPlainInteger(view.getBigUint64(0, true));
    case 'INTEGER64':
    case '_INTEGER64':
      if (typeof view.getBigInt64 === 'function') {
        return _qbPlainInteger(view.getBigInt64(0, true));
      }
      return view.getFloat64(0, true);
    case 'FLOAT':
      return width >= 10 ? _readExtended(view) : view.getFloat64(0, true);
    case 'OFFSET':
      return Number(view.getBigInt64(0, true));
    case 'DOUBLE':
    case 'MEM':
    case 'UNSIGNED':
    case 'ANY':
    default:
      return view.getFloat64(0, true);
  }
}

function _serializeTypedValue(value, spec) {
  if (!spec || typeof spec !== 'object') {
    return String(value ?? '');
  }

  if (spec.kind === 'fixedString') {
    return _fixedString(value, spec.length);
  }

  if (spec.kind === 'string' || spec.kind === 'bytes') {
    return String(value ?? '');
  }

  if (spec.kind === 'scalar') {
    return _serializeScalarValue(spec.typeName, value);
  }

  if (spec.kind === 'type') {
    const typeSpec = _TYPE_REGISTRY[String(spec.typeName || '').toUpperCase()];
    if (!typeSpec) {
      return '';
    }

    const source = value && typeof value === 'object' ? value : {};
    return Object.keys(typeSpec)
      .map((fieldName) => _serializeTypedValue(source[fieldName], typeSpec[fieldName]))
      .join('');
  }

  if (spec.kind === 'array') {
    const parts = [];
    _eachArrayElement(value, spec.bounds, (items, index) => {
      parts.push(_serializeTypedValue(items[index], spec.element));
    });
    return parts.join('');
  }

  return String(value ?? '');
}

function _deserializeTypedValue(data, spec) {
  if (!spec || typeof spec !== 'object') {
    return String(data ?? '');
  }

  if (spec.kind === 'fixedString') {
    return _fixedString(data, spec.length);
  }

  if (spec.kind === 'string') {
    return String(data ?? '');
  }

  if (spec.kind === 'scalar') {
    return _deserializeScalarValue(spec.typeName, data);
  }

  if (spec.kind === 'type') {
    const typeSpec = _TYPE_REGISTRY[String(spec.typeName || '').toUpperCase()];
    if (!typeSpec) {
      return _createTypeInstance(spec.typeName);
    }

    let offset = 0;
    const source = String(data ?? '');
    const values = {};
    for (const fieldName of Object.keys(typeSpec)) {
      const fieldSpec = typeSpec[fieldName];
      const fieldLength = _typedValueByteLength(fieldSpec);
      const chunk = fieldLength == null
        ? source.slice(offset)
        : source.slice(offset, offset + fieldLength);
      values[fieldName] = _deserializeTypedValue(chunk, fieldSpec);
      offset += fieldLength == null ? chunk.length : fieldLength;
    }
    return _createTypeInstance(spec.typeName, values);
  }

  if (spec.kind === 'array') {
    const array = _defaultTypeFieldValue(spec);
    const size = _typedValueByteLength(spec.element) ?? 0;
    let offset = 0;
    _eachArrayElement(array, spec.bounds, (items, index) => {
      items[index] = _deserializeTypedValue(String(data ?? '').slice(offset, offset + size), spec.element);
      offset += size;
    });
    return array;
  }

  return String(data ?? '');
}

function _mki$(value) {
  return _serializeScalarValue('INTEGER', value);
}

function _mkl$(value) {
  return _serializeScalarValue('LONG', value);
}

function _mks$(value) {
  return _serializeScalarValue('SINGLE', value);
}

function _mkd$(value) {
  return _serializeScalarValue('DOUBLE', value);
}

/** CVI and its family need all bytes of the number. */
function _convertBytes(typeName, data) {
  if (String(data).length < _typedValueByteLength({ kind: 'scalar', typeName })) {
    throw _qbMakeRuntimeError(5, undefined, _currentSourceLine);
  }
  return _deserializeScalarValue(typeName, data);
}

function _cvi(data) {
  return _convertBytes('INTEGER', data);
}

function _cvl(data) {
  return _convertBytes('LONG', data);
}

function _cvs(data) {
  return _convertBytes('SINGLE', data);
}

function _cvd(data) {
  return _convertBytes('DOUBLE', data);
}

function _mk$(typeName, value) {
  return _serializeScalarValue(typeName, value);
}

function _cv(typeName, data) {
  return _convertBytes(_normalizeConversionType(typeName), data);
}

const _QB_ARRAY_BOUNDS = Symbol.for('qbArrayBounds');
const _QB_IS_DYNAMIC = Symbol.for('qbIsDynamic');

/** An array of REDIM, or of DIM with a size that is worked out: ERASE frees it. */
function _dynamicArray(array) {
  Object.defineProperty(array, _QB_IS_DYNAMIC, { value: true, configurable: true });
  return array;
}

function _normalizeArrayDescriptor(descriptor, fallbackLower = 0) {
  if (descriptor && typeof descriptor === 'object' && !Array.isArray(descriptor)) {
    return {
      lower: Math.trunc(Number(descriptor.lower ?? fallbackLower) || 0),
      upper: Math.trunc(Number(descriptor.upper ?? 0) || 0),
    };
  }

  return {
    lower: Math.trunc(Number(fallbackLower) || 0),
    upper: Math.trunc(Number(descriptor) || 0),
  };
}

function _setArrayBounds(target, bounds) {
  Object.defineProperty(target, _QB_ARRAY_BOUNDS, {
    value: bounds,
    writable: true,
    configurable: true,
  });
  return target;
}

function _arrayBounds(arr) {
  if (!Array.isArray(arr)) return null;
  const bounds = arr[_QB_ARRAY_BOUNDS];
  if (Array.isArray(bounds) && bounds.length > 0) {
    return bounds;
  }

  if ((arr.length || 0) === 0) {
    return null;
  }

  return [{
    lower: 0,
    upper: Math.max(-1, (arr.length || 0) - 1),
  }];
}

function _arrayBoundsForDimension(arr, dim) {
  const bounds = _arrayBounds(arr);
  if (!bounds) {
    throw _qbMakeRuntimeError(Array.isArray(arr) ? 9 : 13, undefined, _currentSourceLine);
  }

  const dimension = dim === undefined ? 1 : Math.trunc(Number(dim) || 0);
  if (dimension < 1 || dimension > bounds.length) {
    throw _qbMakeRuntimeError(9, undefined, _currentSourceLine);
  }

  return bounds[dimension - 1];
}

function _coerceArrayIndex(index) {
  const numeric = Number(index);
  if (!Number.isFinite(numeric)) {
    throw _qbMakeRuntimeError(9, undefined, _currentSourceLine);
  }
  return Math.trunc(numeric);
}

function _autoArrayDescriptor(optionBase) {
  const base = _coerceArrayIndex(optionBase);
  // An array without DIM has the elements up to 10.
  return { lower: base, upper: 10 };
}

function _makeArrayRecursive(init, dims, depth) {
  if (depth >= dims.length) {
    return typeof init === 'function' ? init() : init;
  }

  const descriptor = dims[depth];
  if (descriptor.upper < descriptor.lower) {
    throw _qbMakeRuntimeError(9, undefined, _currentSourceLine);
  }

  const arrayValue = _setArrayBounds(
    [],
    dims.slice(depth).map((bound) => ({ lower: bound.lower, upper: bound.upper })),
  );

  for (let index = descriptor.lower; index <= descriptor.upper; index++) {
    arrayValue[index] = _makeArrayRecursive(init, dims, depth + 1);
  }

  return arrayValue;
}

// Helper for QB-style multi-dimensional arrays with preserved lower/upper bounds
function _makeArray(init, ...dims) {
  if (dims.length === 0) return typeof init === 'function' ? init() : init;
  return _makeArrayRecursive(
    init,
    dims.map((descriptor) => _normalizeArrayDescriptor(descriptor)),
    0,
  );
}

function _mergeArrayDescriptors(bounds, optionBase, indices) {
  return indices.map((index, depth) => {
    const fallback = _autoArrayDescriptor(optionBase);
    const current = Array.isArray(bounds) ? bounds[depth] : null;
    if (!current) {
      return fallback;
    }
    return {
      lower: Math.min(current.lower, fallback.lower),
      upper: Math.max(current.upper, fallback.upper),
    };
  });
}

function _copyArrayOverlap(source, target) {
  const sourceBounds = _arrayBounds(source);
  const targetBounds = _arrayBounds(target);
  if (!sourceBounds || !targetBounds) return;

  const sourceHead = sourceBounds[0];
  const targetHead = targetBounds[0];
  const overlapLower = Math.max(sourceHead.lower, targetHead.lower);
  const overlapUpper = Math.min(sourceHead.upper, targetHead.upper);
  if (overlapUpper < overlapLower) return;

  for (let index = overlapLower; index <= overlapUpper; index++) {
    if (
      sourceBounds.length > 1 &&
      targetBounds.length > 1 &&
      Array.isArray(source[index]) &&
      Array.isArray(target[index])
    ) {
      _copyArrayOverlap(source[index], target[index]);
    } else if (Object.prototype.hasOwnProperty.call(source, index)) {
      target[index] = source[index];
    }
  }
}

function _resizeArrayToBounds(source, init, ...dims) {
  const next = _makeArray(init, ...dims);
  if (Array.isArray(source)) {
    _copyArrayOverlap(source, next);
  }
  return next;
}

/** REDIM _PRESERVE keeps the order of the elements, also with new bounds. */
function _redimArrayPreserve(source, init, ...dims) {
  const next = _makeArray(init, ...dims);
  const copy = (from, to) => {
    const fromHead = _arrayBounds(from)?.[0];
    const toHead = _arrayBounds(to)?.[0];
    if (!fromHead || !toHead) return;
    const count = Math.min(fromHead.upper - fromHead.lower, toHead.upper - toHead.lower);
    for (let index = 0; index <= count; index++) {
      const value = from[fromHead.lower + index];
      if (Array.isArray(value) && Array.isArray(to[toHead.lower + index])) copy(value, to[toHead.lower + index]);
      else if (value !== undefined) to[toHead.lower + index] = value;
    }
  };
  if (Array.isArray(source)) copy(source, next);
  return next;
}

// REDIM of an array that a SUB may have as a parameter: the array itself gets
// the new elements, as every name of it has to see them.
function _redimInPlace(array, next) {
  if (!Array.isArray(array) || array === next) return next;
  const bounds = _arrayBounds(array);
  for (let index = bounds ? bounds[0].lower : 0; index < 0; index++) delete array[index];
  array.length = 0;
  const own = _arrayBounds(next);
  if (own) for (let index = own[0].lower; index <= own[0].upper; index++) array[index] = next[index];
  if (next[_QB_IS_DYNAMIC]) _dynamicArray(array);
  return _setArrayBounds(array, own);
}

function _autodimArray(init, optionBase, ...indices) {
  return _resizeArrayToBounds(
    null,
    init,
    ..._mergeArrayDescriptors(null, optionBase, indices),
  );
}

function _ensureAutoArrayBounds(source, init, optionBase, ...indices) {
  if (Array.isArray(source) && _arrayBounds(source).length === indices.length) {
    _qbAssertArrayPath(source, ...indices);
    return source;
  }
  return _resizeArrayToBounds(
    source,
    init,
    ..._mergeArrayDescriptors(_arrayBounds(source), optionBase, indices),
  );
}

function _qbAssertArrayPath(root, ...indices) {
  if (!Array.isArray(root)) {
    throw _qbMakeRuntimeError(9, undefined, _currentSourceLine);
  }

  let current = root;
  for (let depth = 0; depth < indices.length; depth++) {
    const index = _coerceArrayIndex(indices[depth]);
    const bounds = _arrayBoundsForDimension(current, 1);
    if (index < bounds.lower || index > bounds.upper) {
      throw _qbMakeRuntimeError(9, undefined, _currentSourceLine);
    }
    current = current[index];
  }

  return current;
}

function _qbArrayGet(root, ...indices) {
  return _qbAssertArrayPath(root, ...indices);
}

// ERASE: every element gets its first value again; the bounds stay.
// A dynamic array has no elements and no bounds until the next REDIM.
function _eraseArray(value, initial = 0) {
  if (!Array.isArray(value)) return [];
  if (value[_QB_IS_DYNAMIC]) return _redimInPlace(value, _dynamicArray([]));
  const reset = (items) => {
    for (const index of Object.keys(items)) {
      if (Array.isArray(items[index])) reset(items[index]);
      else items[index] = typeof initial === 'function' ? initial() : initial;
    }
  };
  reset(value);
  return value;
}

/** CLEAR: the array keeps its size and loses its values. */
function _clearArray(value) {
  const clear = (item) => {
    if (typeof item === 'string') return '';
    if (typeof item === 'bigint') return 0n;
    if (Array.isArray(item)) {
      for (const key of Object.keys(item)) item[key] = clear(item[key]);
      return item;
    }
    if (item && typeof item === 'object') {
      for (const key of Object.keys(item)) item[key] = clear(item[key]);
      return item;
    }
    return 0;
  };
  return clear(value);
}

function _lbound(arr, dim) {
  return _arrayBoundsForDimension(arr, dim).lower;
}

function _ubound(arr, dim) {
  return _arrayBoundsForDimension(arr, dim).upper;
}

// Screen position tracking (for LOCATE)
let _cursorRow = 1, _cursorCol = 1;
`);
    // Node.js specific I/O functions
    if (this.target === 'node') {
      this.output.push(`
function _locate(row, col) {
  if (_runtime.locate?.(row, col)) return;
  if (row === undefined && col === undefined) return;
  _cursorRow = row ?? _cursorRow;
  _cursorCol = col ?? _cursorCol;
  process.stdout.write(\`\\x1b[\${_cursorRow};\${_cursorCol}H\`);
}

function _color(fg, bg) {
  if (_runtime.color?.(fg, bg)) return;
  const colors = [0, 12, 10, 14, 9, 13, 11, 7, 8, 12, 10, 14, 9, 13, 11, 15];
  const ansiFg = colors[fg % 16] || 7;
  const ansiBg = colors[bg % 16] || 0;
  process.stdout.write(\`\\x1b[38;5;\${ansiFg}m\\x1b[48;5;\${ansiBg}m\`);
}

const _play = () => {}; // a terminal has no notes
const _beep = () => _sound(800, 1.82); // Standard BEEP: 800Hz, ~100ms

// High-performance cross-platform sound implementation
// Uses native OS features for fastest possible audio playback
function _sound(freq, duration) {
  // Clamp and validate values
  freq = Math.max(37, Math.min(32767, freq || 800));
  const qbDuration = Math.max(0.01, duration || 1);
  const ms = Math.floor((qbDuration / 18.2) * 1000);
  if (ms <= 0) return Promise.resolve();

  return new Promise(resolve => {
    const timeout = setTimeout(resolve, ms + 100); // Safety timeout
    
    if (process.platform === 'win32') {
      // Windows: Use mshta for instant JavaScript audio (much faster than PowerShell)
      // mshta is pre-installed on all Windows versions and starts instantly
      const jsCode = \`
        var ctx = new (window.AudioContext || window.webkitAudioContext)();
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = \${Math.floor(freq)};
        gain.gain.setValueAtTime(0, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.15, ctx.currentTime + 0.005);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        setTimeout(function() { 
          gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.01);
          setTimeout(function() { window.close(); }, 20); 
        }, \${ms});
      \`;
      
      const mshta = spawn('mshta', [
        \`javascript:var d=document;d.write('<html><head><script>\${jsCode.replace(/\\n/g, '')}</script></head></html>');d.close();\`
      ], { 
        detached: true, 
        stdio: 'ignore',
        windowsHide: true 
      });
      
      mshta.unref();
      mshta.on('error', () => {
        // Fallback to system bell
        process.stdout.write('\\x07');
        clearTimeout(timeout);
        resolve();
      });
      
      // Don't wait for mshta - it handles its own timing
      setTimeout(() => {
        clearTimeout(timeout);
        resolve();
      }, ms);
      
    } else if (process.platform === 'darwin') {
      // macOS: Use afplay with system sounds or sox if available
      // First try sox for frequency control, then fallback to system beep
      const sox = spawn('play', ['-n', 'synth', (ms/1000).toString(), 'square', freq.toString()], {
        stdio: 'ignore'
      });
      
      sox.on('error', () => {
        // sox not available, use system beep
        process.stdout.write('\\x07');
        clearTimeout(timeout);
        setTimeout(resolve, ms);
      });
      
      sox.on('close', () => {
        clearTimeout(timeout);
        resolve();
      });
      
    } else {
      // Linux: Try multiple methods in order of preference
      // 1. paplay with generated audio (PulseAudio)
      // 2. beep command
      // 3. System bell
      
      const beep = spawn('beep', ['-f', freq.toString(), '-l', ms.toString()], {
        stdio: 'ignore'
      });
      
      beep.on('error', () => {
        // beep not available, try speaker-test briefly or fall back to bell
        process.stdout.write('\\x07');
        clearTimeout(timeout);
        setTimeout(resolve, ms);
      });
      
      beep.on('close', (code) => {
        clearTimeout(timeout);
        if (code !== 0) {
          process.stdout.write('\\x07');
          setTimeout(resolve, ms);
        } else {
          resolve();
        }
      });
    }
  });
}
`);
    }

    this.output.push(`
const _DATA = [${this.dataValues.join(', ')}];
const _QUOTED_DATA = new Set([${this.quotedData.join(', ')}]);
let _DATA_PTR = 0;

function _read() {
  if (_DATA_PTR >= _DATA.length) throw _qbMakeRuntimeError(4, undefined, _currentSourceLine);
  return _DATA[_DATA_PTR++];
}

function _restore(index = 0) {
  _DATA_PTR = index;
}

// RND of QB64: the same numbers for the same RANDOMIZE.
const _RND_START = 0x50000;
let _rndSeed = _RND_START;
function _rndBits(value, isDouble) {
  const view = new DataView(new ArrayBuffer(8));
  if (isDouble) view.setFloat64(0, value);
  else view.setFloat32(0, value);
  return view.getUint32(0);
}
function _randomize(value, isUsing) {
  if (value === undefined) value = (Date.now() / 1000) % 86400;
  const bits = _rndBits(_qbNumber(value), true);
  const low = (isUsing ? _RND_START : _rndSeed) & 0xFF;
  _rndSeed = (((bits ^ (bits >>> 16)) & 0xFFFF) << 8) | low;
}
function _rnd(value) {
  const number = value === undefined ? 1 : _qbNumber(value);
  if (number < 0) {
    const bits = _rndBits(number, false);
    _rndSeed = (bits & 0xFFFFFF) + (bits >>> 24);
  }
  if (number !== 0) _rndSeed = Number((BigInt(_rndSeed) * 16598013n + 12820163n) & 0xFFFFFFn);
  return _rndSeed / 0x1000000;
}
`);

    // Screen/Width stubs - only for Node.js (web has them from runtime)
    if (this.target === 'node') {
      this.output.push(`
// The screen of a program that draws; see _xTerminalScreen.
const _runtime = (typeof globalThis !== 'undefined' && globalThis.runtime) ? globalThis.runtime
               : (typeof window   !== 'undefined' && window.runtime)       ? window.runtime
               : typeof _xTerminalScreen === 'function' ? _xTerminalScreen()
               : {};
const _mouseinput = _runtime.mouseinput || (() => 0);
const _mousex = _runtime.mousex || (() => 0);
const _mousey = _runtime.mousey || (() => 0);
const _mousebutton = _runtime.mousebutton || (() => 0);
const _screen = _runtime.screen || (() => {});
const _width = _runtime.width || (() => {});
const _pset = _runtime.pset || (() => {});
const _preset = _runtime.preset || (() => {});
const _point = _runtime.point || (() => 0);
const _line = _runtime.line || (() => {});
const _circle = _runtime.circle || (() => {});
const _get = _runtime.get || (() => {});
const _put = _runtime.put || (() => {});
const _draw = _runtime.draw || (() => {});
const _paint = _runtime.paint || (() => {});
const _view = _runtime.view || (() => {});
const _viewPrint = _runtime.viewPrint || (() => {});
const _window = _runtime.window || (() => {});
const _palette = _runtime.palette || (() => {});
const _paletteUsing = _runtime.paletteUsing || (() => {});
const _pcopy = _runtime.pcopy || (() => {});
const _fullscreen = () => {};
const _dest = _runtime.dest || (() => {});
const _source = _runtime.source || (() => {});
const _font = _runtime.font || (() => {});
const _setAlpha = _runtime.setAlpha || (() => {});
const _clearColor = _runtime.clearColor || (() => {});
const _controlchr = _runtime.getControlchr || (() => 0);
const _FONTWIDTH = _runtime.fontwidth || (() => 8);
const _FONTHEIGHT = _runtime.fontheight || (() => 16);
const _LOADFONT = _runtime.loadfont || (() => 0);
`);
    }

    // Common code for both targets
    this.output.push(`

// INKEY$ support
let _inkeyBuffer = '';
function INKEY() {
  if (typeof _runtime['inkey$'] === 'function') {
      return _runtime['inkey$']();
  }
  const key = _inkeyBuffer;
  _inkeyBuffer = '';
  return key;
}

// File and system helpers
${fileRuntime(this.target)}
const _commandFunc = typeof _runtime['command$'] === 'function' ? _runtime['command$'].bind(_runtime) : null;
const _environFunc = typeof _runtime['environ$'] === 'function' ? _runtime['environ$'].bind(_runtime) : null;
const _shellFunc = typeof _runtime.shell === 'function' ? _runtime.shell.bind(_runtime) : null;

function _command$() {
  try {
    if (_commandFunc) return String(_commandFunc());
    ${this.target === 'node'
      ? 'return process.argv ? process.argv.slice(2).join(" ") : "";'
      : 'return "";'}
  } catch (e) {
    return "";
  }
}

// The environment of the program; the CRT starts with an empty one.
const _environment = ${this.target === 'node' ? 'process.env' : '{}'};
function _environ$(key) {
  if (typeof key !== 'string') {
    const number = _qbBankersRound(key);
    if (number <= 0) throw _qbMakeRuntimeError(5, undefined, _currentSourceLine);
    const entry = Object.entries(_environment)[number - 1];
    return entry ? entry.join('=') : '';
  }
  return String(_environment[key] ?? _environFunc?.(key) ?? '');
}

async function _resetFiles() {
  _closeAll();
}

async function _shell(cmd, isBackground = false) {
  _flushFiles();
  if (_shellFunc) {
    await _shellFunc(cmd);
    return;
  }
  ${this.target === 'node'
    ? `await new Promise((resolve, reject) => {
    if (cmd === undefined) {
      const shellBinary =
        process.platform === 'win32'
          ? process.env.ComSpec || 'cmd.exe'
          : process.env.SHELL || '/bin/sh';
      const shellProcess = spawn(shellBinary, {
        cwd: _currentDir,
        stdio: 'inherit',
      });
      shellProcess.on('error', reject);
      shellProcess.on('exit', () => resolve());
      return;
    }

    const shellProcess = spawn(String(cmd), {
      cwd: _currentDir,
      stdio: 'inherit',
      shell: true,
    });
    shellProcess.on('error', reject);
    shellProcess.on('exit', () => resolve());
    if (isBackground) resolve();
  });`
    : `console.log('SHELL', cmd || '(interactive)', '- not supported in web');
  if (typeof _runtime.error === 'function') {
    _runtime.error('SHELL command not available in web mode');
  }`}
}

// PRINT a; b -- numbers next to each other stay apart, as in QBasic, where a
// number is printed with a space after it and a space or minus sign before it.
function _printItems(...items) {
  return items.join('');
}

/** A number as QB64 writes it: 7 digits of a SINGLE, 16 digits of a DOUBLE. */
function _qbNumberText(value, type) {
  if (typeof value === 'bigint') return String(value);
  const number = _qbNumber(value);
  if (!Number.isFinite(number)) {
    return Number.isNaN(number) ? 'NAN' : number < 0 ? '-INF' : 'INF';
  }
  if (type ? type[0] !== 'f' : Number.isSafeInteger(number)) return String(number);
  // Without a known type, a value that only a SINGLE can hold shows as one.
  const isSingle = type
    ? type === 'f32'
    : Math.fround(number) === number && String(Math.abs(number)).length > 10;
  const size = isSingle ? 7 : 16;
  const single = Math.fround(number);
  const shown = Math.abs(isSingle && Number.isFinite(single) ? single : number);
  let [mantissa, power] = shown.toExponential(size - 1).split('e');
  // QB64 rounds a DOUBLE once more when its 16th digit is a 9.
  if (!isSingle && /^\\d\\.\\d*9$/.test(mantissa)) [mantissa, power] = shown.toExponential(14).split('e');
  const digits = mantissa.replace('.', '').replace(/0+$/, '');
  const exponent = Number(power);
  const sign = number < 0 ? '-' : '';
  if (!digits) return '0';
  if (exponent >= size || (exponent < 0 && digits.length - exponent - 1 > size)) {
    return sign + digits[0] + (digits.length > 1 ? '.' + digits.slice(1) : '') +
      (isSingle ? 'E' : 'D') + (exponent < 0 ? '-' : '+') + String(Math.abs(exponent)).padStart(2, '0');
  }
  if (exponent < 0) return sign + '.' + '0'.repeat(-exponent - 1) + digits;
  const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, '0');
  const fraction = digits.slice(exponent + 1);
  return sign + whole + (fraction ? '.' + fraction : '');
}

/** STR$: a space stands where the minus sign would be. */
function _qbStr(value, type) {
  const text = _qbNumberText(value, type);
  return text[0] === '-' ? text : ' ' + text;
}

/** A value of PRINT: a number has a space on both sides. */
function _qbItem(value, type) {
  if (typeof value !== 'number' && typeof value !== 'bigint' && !type) return String(value ?? '');
  const isFinite = typeof value !== 'number' || Number.isFinite(value);
  return _qbStr(value, type) + (isFinite ? ' ' : '');
}

/** A number of WRITE: no spaces. */
function _qbBare(value, type) {
  return _qbNumberText(value, type);
}

/** A DOUBLE for PRINT USING, with the letter that its exponent gets. */
function _qbUsing(value, letter) {
  if (typeof value === 'bigint') return value;
  return Object.assign(new Number(_qbNumber(value)), { exponentLetter: letter });
}

// TRUE/FALSE constants
const TRUE = -1;
const FALSE = 0;

// ========== Additional QBasic Functions ==========

// CLEAR closes the files; the program itself resets its variables.
async function _clear() {
  await _closeAll();
  _DATA_PTR = 0;
}

// FRE - returns bytes of free memory
function _fre(expr) {
  if (expr === undefined || expr === -1 || expr === '-1') {
    return _MAIN_MEMORY_SIZE;
  }
  if (typeof expr === 'string') {
    return _MAIN_MEMORY_SIZE - (expr.length || 0);
  }
  return _MAIN_MEMORY_SIZE;
}

// _err - returns last error number
let _lastError = 0;
let _lastErrorLine = 0;
let _currentSourceLine = 0;
function _err() {
  return _lastError;
}

// ERL - the number of the last numbered line before the error, or 0
const _LINE_NUMBERS = [${this.lineNumbers.join(', ')}];
function _erl() {
  // Without line numbers: the line in the editor, where QB64 gives 0.
  if (_LINE_NUMBERS.length === 0) return _lastErrorLine;
  let number = 0;
  for (const [line, value] of _LINE_NUMBERS) if (line <= _lastErrorLine) number = value;
  return number;
}
function _qbNormalizeSourceLine(sourceLine) {
  const numericLine = Number(sourceLine);
  if (Number.isFinite(numericLine) && numericLine > 0) {
    return Math.max(1, Math.trunc(numericLine));
  }

  const currentLine = Number(_currentSourceLine);
  if (Number.isFinite(currentLine) && currentLine > 0) {
    return Math.max(1, Math.trunc(currentLine));
  }

  return 0;
}
function _qbRememberRuntimeError(errorCode, sourceLine) {
  const numericCode = Math.max(0, Math.trunc(Number(errorCode) || 0));
  const normalizedLine = _qbNormalizeSourceLine(sourceLine);
  _lastError = numericCode;
  _lastErrorLine = normalizedLine;
  return { numericCode, normalizedLine };
}
function _qbInferRuntimeErrorCode(error) {
  const directCode = Number(error?.qbasicErrorCode);
  if (Number.isFinite(directCode)) {
    return Math.max(0, Math.trunc(directCode));
  }

  const rawText =
    error instanceof Error
      ? error.message
      : error === undefined || error === null
        ? ''
        : String(error);

  const explicitCode = rawText.match(/\\bError\\s+(\\d+)\\b/i);
  if (explicitCode) {
    return Math.max(0, Math.trunc(Number(explicitCode[1]) || 0));
  }

  const patterns = [
    [/NEXT without FOR/i, 1],
    [/syntax error/i, 2],
    [/RETURN without GOSUB/i, 3],
    [/(READ without DATA|Out of DATA)/i, 4],
    [/illegal function call/i, 5],
    [/overflow/i, 6],
    [/out of memory/i, 7],
    [/subscript out of range/i, 9],
    [/duplicate definition/i, 10],
    [/division by zero/i, 11],
    [/type mismatch/i, 13],
    [/RESUME without (?:active )?error/i, 20],
    [/(bad file (?:name\\/number|number)|file (?:is )?not open)/i, 52],
    [/file already open/i, 55],
    [/input past end of file/i, 62],
    [/file not found/i, 53],
    [/(directory not found|path not found)/i, 76],
  ];

  for (const [pattern, code] of patterns) {
    if (pattern.test(rawText)) {
      return code;
    }
  }

  return 0;
}
function _qbMakeRuntimeError(errorCode, message, sourceLine) {
  const { numericCode, normalizedLine } = _qbRememberRuntimeError(
    errorCode,
    sourceLine,
  );
  const text =
    message !== undefined && message !== null && String(message).length > 0
      ? String(message)
      : numericCode > 0
        ? _errormessage$(numericCode)
        : 'Unknown runtime error';

  const runtimeError = new Error(text);
  runtimeError.isQBasicRuntimeError = true;
  runtimeError.qbasicErrorCode = numericCode;
  runtimeError.qbasicSourceLine = normalizedLine;
  runtimeError.qbasicMessage = text;
  return runtimeError;
}
function _qbNormalizeRuntimeError(error, fallbackLine) {
  if (error === "__END__" || error === "STOP" || error?.type === "RUN" || error?.type === "CHAIN") {
    return error;
  }

  const normalizedError =
    error instanceof Error
      ? error
      : new Error(
          error === undefined || error === null
            ? 'Unknown runtime error'
            : String(error),
        );
  const numericCode = _qbInferRuntimeErrorCode(error);
  const message =
    normalizedError.message ||
    (numericCode > 0 ? _errormessage$(numericCode) : 'Unknown runtime error');
  const sourceLine = _qbNormalizeSourceLine(
    error?.qbasicSourceLine ?? fallbackLine,
  );

  normalizedError.message = message;
  normalizedError.isQBasicRuntimeError = true;
  normalizedError.qbasicErrorCode = numericCode;
  normalizedError.qbasicSourceLine = sourceLine;
  normalizedError.qbasicMessage = message;
  _qbRememberRuntimeError(numericCode, sourceLine);
  return normalizedError;
}
function _qbNumber(value) {
  if (typeof value === 'boolean') {
    return value ? -1 : 0;
  }
  if (value === undefined || value === null) {
    return 0;
  }
  const numeric = Number(value);
  if (Number.isNaN(numeric) && typeof value !== 'number') {
    throw _qbMakeRuntimeError(13, undefined, _currentSourceLine);
  }
  return numeric;
}
function _qbBooleanValue(value) {
  return value ? -1 : 0;
}
function _qbCond(value) {
  return _qbNumber(value) !== 0;
}
/** Both numbers in 32 bits, or null when one of them needs 64. */
function _qbBitwiseOperands(left, right) {
  const a = _qbBankersRound(left);
  const b = _qbBankersRound(right);
  return typeof a === 'number' && typeof b === 'number' && (a | 0) === a && (b | 0) === b ? [a, b] : null;
}

function _qbBitwise64(left, right, operation) {
  return _qbWrap(operation(BigInt(_qbBankersRound(left)), BigInt(_qbBankersRound(right))), 64, false);
}
function _qbPrepareComparison(left, right) {
  const leftIsString = typeof left === 'string';
  const rightIsString = typeof right === 'string';

  if (leftIsString || rightIsString) {
    if (!leftIsString || !rightIsString) {
      throw _qbMakeRuntimeError(13, undefined, _currentSourceLine);
    }

    return {
      kind: 'string',
      left,
      right,
    };
  }

  return {
    kind: 'number',
    left: typeof left === 'bigint' ? left : _qbNumber(left),
    right: typeof right === 'bigint' ? right : _qbNumber(right),
  };
}
function _qbStringEq(left, right) {
  return left.length === right.length && left === right;
}
function _qbStringLt(left, right) {
  return left < right;
}
function _qbStringGt(left, right) {
  return left > right;
}
function _qbBankersRound(value) {
  if (typeof value === 'bigint') return value;
  const numeric = _qbNumber(value);
  const sign = numeric < 0 ? -1 : 1;
  const absolute = Math.abs(numeric);
  const rounded = Math.round(absolute);
  return (absolute % 1 === 0.5 ? rounded - (rounded % 2) : rounded) * sign;
}
function _qbOverflowIfOutside(value, min, max) {
  if (value < min || value > max) {
    throw _qbMakeRuntimeError(6, undefined, _currentSourceLine);
  }
  return value;
}
function _qbInt32(value) {
  const rounded = _qbBankersRound(value);
  return typeof rounded === 'bigint' ? Number(BigInt.asIntN(32, rounded)) : rounded | 0;
}

function _coerceScalarValue(typeName, value) {
  const normalizedType = _normalizeConversionType(typeName);

  if (normalizedType === '_MEM' || normalizedType === 'MEM') {
    if (value === undefined || value === null || value === '') {
      return 0;
    }
    return value && typeof value === 'object' ? value : _mem(value);
  }

  if (normalizedType === '_OFFSET' || normalizedType === 'OFFSET') {
    if (value === undefined || value === null || value === '') {
      return 0;
    }
    return _offset(value);
  }

  if (value === undefined || value === null || value === '') {
    return 0;
  }

  const bits = /^(UNSIGNED )?BIT (\\d+)$/.exec(normalizedType);
  if (bits) return _qbWrap(value, Number(bits[2]), Boolean(bits[1]));

  switch (normalizedType) {
    case 'INTEGER':
      return (_qbInt32(value) << 16) >> 16;
    case 'LONG':
      return _qbInt32(value);
    case 'SINGLE':
      return Math.fround(_qbNumber(value));
    case 'DOUBLE':
      return _cdbl(value);
    case 'UNSIGNED INTEGER':
      return _qbInt32(value) & 0xFFFF;
    case 'UNSIGNED LONG':
      return _qbInt32(value) >>> 0;
    case 'BYTE':
      return (_qbInt32(value) << 24) >> 24;
    case 'UNSIGNED BYTE':
      return _qbInt32(value) & 0xFF;
    case 'INTEGER64':
      return _qbInteger64(value, 0, '+', false);
    case 'UNSIGNED INTEGER64':
      return _qbInteger64(value, 0, '+', true);
    default: {
      const numericValue = Number(value);
      return typeof value === 'number' || Number.isFinite(numericValue) ? numericValue : 0;
    }
  }
}
function _coerceTypedValue(spec, value) {
  if (!spec || typeof spec !== 'object') {
    return value;
  }

  if (spec.kind === 'fixedString') {
    return _fixedString(value, spec.length);
  }

  if (spec.kind === 'string') {
    return String(value ?? '');
  }

  if (spec.kind === 'scalar') {
    return _coerceScalarValue(spec.typeName, value);
  }

  if (spec.kind === 'type') {
    if (value && typeof value === 'object') {
      return _createTypeInstance(spec.typeName, value);
    }
    return _createTypeInstance(spec.typeName);
  }

  return value;
}
function _fix(value) {
  return Math.trunc(_qbNumber(value));
}
function _int(value) {
  return Math.floor(_qbNumber(value));
}
function _cint(value) {
  return _qbOverflowIfOutside(_qbBankersRound(value), -32768, 32767);
}
function _clng(value) {
  return _qbOverflowIfOutside(_qbBankersRound(value), -2147483648, 2147483647);
}
function _csng(value) {
  const single = Math.fround(_qbNumber(value));
  if (!Number.isFinite(single)) {
    throw _qbMakeRuntimeError(6, undefined, _currentSourceLine);
  }
  return single;
}

/** Keeps the low bits of a whole number, as an assignment in QB64 does. */
function _qbWrap(value, bits, isUnsigned) {
  const rounded = _qbBankersRound(value);
  const wrapped = BigInt[isUnsigned ? 'asUintN' : 'asIntN'](bits, BigInt(rounded));
  return _qbPlainInteger(wrapped);
}

/** 64-bit integers are numbers while they fit, and BigInt beyond 2^53. */
function _qbPlainInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
}

/** + - * of 64-bit integers. */
function _qbInteger64(left, right, op, isUnsigned) {
  const a = _qbBankersRound(left);
  const b = _qbBankersRound(right);
  if (typeof a === 'number' && typeof b === 'number') {
    const result = op === '+' ? a + b : op === '-' ? a - b : a * b;
    if (Number.isSafeInteger(result) && (result >= 0 || !isUnsigned)) return result;
  }
  const x = BigInt(a);
  const y = BigInt(b);
  return _qbWrap(op === '+' ? x + y : op === '-' ? x - y : x * y, 64, isUnsigned);
}

/** The low 32 bits of a product, which a JavaScript number may round away. */
function _qbMul32(left, right) {
  return Math.imul(_qbNumber(left), _qbNumber(right));
}

function _qbABS64(value) {
  return value < 0 ? _qbPlainInteger(-BigInt(value)) : value;
}

function _qbSGN64(value) {
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

/** The processor counts a shift within 64 bits: 65 places are 1. */
function _qbShift(value, count) {
  return _qbWrap(BigInt(_qbBankersRound(value)) << (BigInt(_qbBankersRound(count)) & 63n), 64, true);
}

function _qbShiftRight(value, count) {
  return _qbWrap(BigInt.asUintN(64, BigInt(_qbBankersRound(value))) >> (BigInt(_qbBankersRound(count)) & 63n), 64, true);
}
function _cdbl(value) {
  return _qbNumber(value);
}
function _qbEq(left, right) {
  const comparison = _qbPrepareComparison(left, right);
  return comparison.kind === 'string'
    ? _qbBooleanValue(_qbStringEq(comparison.left, comparison.right))
    : _qbBooleanValue(comparison.left === comparison.right);
}
function _qbNe(left, right) {
  return _qbBooleanValue(_qbEq(left, right) === 0);
}
function _qbLt(left, right) {
  const comparison = _qbPrepareComparison(left, right);
  return comparison.kind === 'string'
    ? _qbBooleanValue(_qbStringLt(comparison.left, comparison.right))
    : _qbBooleanValue(comparison.left < comparison.right);
}
function _qbLe(left, right) {
  return _qbBooleanValue(_qbLt(left, right) !== 0 || _qbEq(left, right) !== 0);
}
function _qbGt(left, right) {
  const comparison = _qbPrepareComparison(left, right);
  return comparison.kind === 'string'
    ? _qbBooleanValue(_qbStringGt(comparison.left, comparison.right))
    : _qbBooleanValue(comparison.left > comparison.right);
}
function _qbGe(left, right) {
  return _qbBooleanValue(_qbGt(left, right) !== 0 || _qbEq(left, right) !== 0);
}
function _qbNot(value) {
  return _qbXor(value, -1);
}
function _qbAnd(left, right) {
  const small = _qbBitwiseOperands(left, right);
  return small ? small[0] & small[1] : _qbBitwise64(left, right, (a, b) => a & b);
}
function _qbOr(left, right) {
  const small = _qbBitwiseOperands(left, right);
  return small ? small[0] | small[1] : _qbBitwise64(left, right, (a, b) => a | b);
}
function _qbXor(left, right) {
  const small = _qbBitwiseOperands(left, right);
  return small ? small[0] ^ small[1] : _qbBitwise64(left, right, (a, b) => a ^ b);
}
// Values that a SUB or FUNCTION gave to its parameters, for the caller's
// variables. The caller reads them as soon as the call returns.
let _qbChangedArgs = [];
async function _qbCallByRef(procedure, args, setters, types) {
  const result = await procedure(...args);
  const changed = _qbChangedArgs;
  _qbChangedArgs = [];
  setters.forEach((setter, index) => {
    // A variable of another type than the parameter gives only its value.
    if (setter && index in changed && _qbIsSameType(types[index], procedure.qbTypes?.[index])) setter(changed[index]);
  });
  return result;
}
function _qbIsSameType(left, right) {
  return !left || !right || left === right;
}
// The variable of a caller, for a parameter that has to be that variable.
class _QbRef {
  constructor(read, write, type) {
    Object.assign(this, { read, write, type });
    read(); // a subscript out of range fails before the call
  }
  get v() {
    return this.read();
  }
  set v(value) {
    this.write(value);
  }
}
function _qbParam(ref, spec, type) {
  const isRef = ref instanceof _QbRef || ref?.isQbCell;
  if (isRef && _qbIsSameType(ref.type, type)) return ref;
  return { v: _coerceTypedValue(spec, isRef ? ref.v : ref), type, isQbCell: true };
}
// LEN: characters of a string, bytes of a TYPE variable or a number.
function _qbLen(value, spec) {
  if (typeof value === 'string') return value.length;
  return _typedValueByteLength(spec) ?? 4;
}
// HEX$ and OCT$: a negative number shows the bits of its INTEGER or LONG.
function _qbDigits(value, radix, bits) {
  if (typeof value === 'number' && Math.abs(value) >= 2 ** 63) throw _qbMakeRuntimeError(6, undefined, _currentSourceLine);
  let number = BigInt(_qbBankersRound(value));
  if (number < 0n) {
    const size = [8, 16, 32].find((width) => width >= (bits || 16) && number >= -(2n ** BigInt(width - 1)));
    number += 2n ** BigInt(size || 64);
  }
  return number.toString(radix).toUpperCase();
}
function _qbEqv(left, right) {
  return _qbNot(_qbXor(left, right));
}
function _qbImp(left, right) {
  return _qbOr(_qbNot(left), right);
}
function _qbAdd(left, right) {
  if (typeof left === 'string' || typeof right === 'string') {
    return String(left ?? '') + String(right ?? '');
  }
  return _qbNumber(left) + _qbNumber(right);
}
function _qbSub(left, right) {
  return _qbNumber(left) - _qbNumber(right);
}
function _qbMul(left, right) {
  return _qbNumber(left) * _qbNumber(right);
}
function _qbPow(left, right) {
  return Math.pow(_qbNumber(left), _qbNumber(right));
}
function _val(value) {
  // Spaces between the digits do not count.
  const source = String(value ?? '').replace(/[ \\t\\r\\n]+/g, '').toUpperCase();
  const based = /^&([HOB]?)([0-9A-F]*)/.exec(source);
  if (based) {
    const radix = { H: 16, B: 2 }[based[1]] || 8;
    const digits = { 16: /^[0-9A-F]*/, 8: /^[0-7]*/, 2: /^[01]*/ }[radix].exec(based[2])[0];
    if (!digits) return 0;
    return _qbPlainInteger(BigInt.asIntN(64, BigInt({ 16: '0x', 8: '0o', 2: '0b' }[radix] + digits)));
  }
  const number = /^[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[ED][+-]?\\d+)?/.exec(source);
  return number ? Number(number[0].replace('D', 'E')) : 0;
}
/** VAL for a 64-bit variable: every digit of a whole number counts. */
function _exactNumber(text, type) {
  const digits = /^\\s*([+-]?)(\\d+)\\s*[%&~]*\\s*$/.exec(text);
  const isExact = digits && (type === 'i64' || type === 'u64');
  return isExact ? _qbPlainInteger(BigInt(digits[2]) * (digits[1] === '-' ? -1n : 1n)) : _val(text);
}
function _qbDiv(left, right) {
  const divisor = _qbNumber(right);
  if (divisor === 0) {
    throw _qbMakeRuntimeError(11, undefined, _currentSourceLine);
  }
  return _qbNumber(left) / divisor;
}
function _qbIntDiv(left, right) {
  const dividend = _qbBankersRound(left);
  const divisor = _qbBankersRound(right);
  if (typeof dividend === 'bigint' && Number(divisor) !== 0) {
    return _qbPlainInteger(dividend / BigInt(divisor));
  }
  return Math.trunc(_qbDiv(dividend, divisor));
}
function _qbMod(left, right) {
  const divisor = _qbBankersRound(right);
  if (Number(divisor) === 0) {
    throw _qbMakeRuntimeError(11, undefined, _currentSourceLine);
  }
  const dividend = _qbBankersRound(left);
  return typeof dividend === typeof divisor
    ? _qbPlainInteger(dividend % divisor)
    : _qbPlainInteger(BigInt(dividend) % BigInt(divisor));
}
// Loops give the screen, the keyboard and the mouse a turn now and then.
const _qbRunId = typeof _runtime !== 'undefined' ? _runtime.runId?.() : undefined;
let _qbLastYield = Date.now();
// Runs the handlers of ON TIMER and ON KEY, when the program has them.
let _qbOnYield = null;
// What a SUB needs from the module: its error handler and its GOSUB labels.
let _qbSetErrorHandler = () => {};
let _qbLastErrorHandler = () => {};
let _qbHandleError = async (error) => { throw error; };
let _qbRunGosub = async () => {};
function _qbShouldYield() {
  return Date.now() - _qbLastYield > 25;
}
async function _qbYield() {
  if (_qbOnYield) await _qbOnYield();
  await new Promise((resolve) => setTimeout(resolve, 0));
  _qbLastYield = Date.now();
  // Another program was started meanwhile: this one ends.
  if (_qbRunId !== undefined && _runtime.runId() !== _qbRunId) throw "__END__";
}
// INPUT of numbers or of several values: one line, a comma between the values.
async function _inputItems(prompt, isNumber, staysOnLine) {
  for (;;) {
    const answer = await _input(prompt, staysOnLine);
    // The input has ended: nobody can answer again.
    if (answer === null) return isNumber.map((type) => (type ? 0 : ''));
    const line = String(answer);
    const items = (line.match(/\\s*"[^"]*"[^,]*|[^,]+|(?<=^|,)(?=,|$)/g) || []).map((item) =>
      item.trim().replace(/^"([^"]*)"$/, '$1'),
    );
    const isValid = (item, index) =>
      !isNumber[index] || item === '' || /^([+-]?(\\d+\\.?\\d*|\\.\\d+)([ED][+-]?\\d+)?|&[HOB][0-9A-F]+)[%&!#]*$/i.test(item);
    if (items.length === isNumber.length && items.every(isValid)) {
      return items.map((item, index) => (isNumber[index] ? _exactNumber(item, isNumber[index]) : item));
    }
    _print('Redo from start', true);
  }
}
// INPUT$(n) without a file waits for n keys.
async function _inputKeys(count) {
  let keys = '';
  while (keys.length < count) {
    const key = INKEY();
    if (key) keys += key;
    else await _qbYield();
  }
  return keys;
}
function _qbTrackSourceLine(sourceLine) {
  const numericLine = Number(sourceLine);
  if (!Number.isFinite(numericLine)) return;
  const editorLine = Math.max(1, Math.trunc(numericLine) + 1);
  _currentSourceLine = editorLine;
  if (typeof _runtime !== 'undefined' && typeof _runtime.setSourceLine === 'function') {
    _runtime.setSourceLine(editorLine);
  }
}

// _environ - set environment variable
function _environ(envstring) {
  const text = String(envstring);
  const separator = text.includes(' ') ? text.indexOf(' ') : text.indexOf('=');
  if (separator < 0) throw _qbMakeRuntimeError(5, undefined, _currentSourceLine);
  const key = text.slice(0, separator);
  const value = text.slice(separator + 1);
  if (value === '') delete _environment[key];
  else _environment[key] = value;
}

// ========== QB64 Additional Functions ==========

// _console - console control
function _console(mode) {
  if (typeof _runtime.console === 'function') {
    _runtime.console(mode === 'ON');
  }
}

// _consoletitle - console title
function _consoletitle(title) {
  if (typeof _runtime.consoletitle === 'function') {
    _runtime.consoletitle(title);
  }
}

// _shellhide - shell hide
function _shellhide(cmd) {
  return _shell(cmd);
}

// _acceptfiledrop - file drop control
function _acceptfiledrop(mode) {
  if (typeof _runtime.acceptfiledrop === 'function') {
    _runtime.acceptfiledrop(mode === 'ON');
  }
}

// _newimage - create new image
function _newimage(width, height, mode) {
  if (typeof _runtime.newimage === 'function') {
    return _runtime.newimage(width, height, mode);
  }
  return -1;
}

// _loadimage - load image from file
function _loadimage(filename, mode) {
  if (typeof _runtime.loadimage === 'function') {
    return _runtime.loadimage(filename, mode);
  }
  return -1;
}

// _copyimage - copy existing image
function _copyimage(handle, mode) {
  if (typeof _runtime.copyimage === 'function') {
    return _runtime.copyimage(handle, mode);
  }
  return -1;
}

// _sndopen - open sound file
function _sndopen(filename, flags) {
  if (typeof _runtime.sndopen === 'function') {
    return _runtime.sndopen(filename, flags);
  }
  return -1;
}

// _sndplayfile - play sound file
function _sndplayfile(filename, volume) {
  if (typeof _runtime.sndplayfile === 'function') {
    return _runtime.sndplayfile(filename, volume);
  }
}

// _sndlen - get sound length
function _sndlen(handle) {
  if (typeof _runtime.sndlen === 'function') {
    return _runtime.sndlen(handle);
  }
  return 0;
}

// _sndgetpos - get sound playback position
function _sndgetpos(handle) {
  if (typeof _runtime.sndgetpos === 'function') {
    return _runtime.sndgetpos(handle);
  }
  return 0;
}

// _sndplaying - check if sound is playing
function _sndplaying(handle) {
  if (typeof _runtime.sndplaying === 'function') {
    return _runtime.sndplaying(handle);
  }
  return 0;
}

function _sndopenraw(sampleRate) {
  return typeof _runtime.sndopenraw === 'function'
    ? _runtime.sndopenraw(sampleRate)
    : -1;
}

function _sndraw(left, right) {
  return typeof _runtime.sndraw === 'function'
    ? _runtime.sndraw(left, right)
    : 0;
}

function _sndrawlen(handle) {
  return typeof _runtime.sndrawlen === 'function'
    ? _runtime.sndrawlen(handle)
    : 0;
}

function _sndrate(handle) {
  return typeof _runtime.sndrate === 'function'
    ? _runtime.sndrate(handle)
    : 44100;
}

function _sndrawdone(handle) {
  return typeof _runtime.sndrawdone === 'function'
    ? _runtime.sndrawdone(handle)
    : -1;
}

// _openhost - open TCP host
function _openhost(protocol) {
  if (typeof _runtime.openhost === 'function') {
    return _runtime.openhost(protocol);
  }
  return -1;
}

// _openclient - open TCP client
function _openclient(protocol, address) {
  if (typeof _runtime.openclient === 'function') {
    return _runtime.openclient(protocol, address);
  }
  return -1;
}

// _openconnection - open network connection
function _openconnection(handle) {
  if (typeof _runtime.openconnection === 'function') {
    return _runtime.openconnection(handle);
  }
  return -1;
}

// _keydown - check if key is pressed
function _keydown(keycode) {
  if (typeof _runtime.keydown === 'function') {
    return _runtime.keydown(keycode);
  }
  return 0;
}

// _keyhit - get key hit
function _keyhit() {
  if (typeof _runtime.keyhit === 'function') {
    return _runtime.keyhit();
  }
  return 0;
}

// _resize - window resize control
function _resize(mode) {
  if (typeof _runtime.resize === 'function') {
    _runtime.resize(mode);
  }
}

// _mousewheel - get mouse wheel value
function _mousewheel() {
  if (typeof _runtime.mousewheel === 'function') {
    return _runtime.mousewheel();
  }
  return 0;
}

// _screenexists - check if screen exists
function _screenexists() {
  if (typeof _runtime.screenexists === 'function') {
    return _runtime.screenexists();
  }
  return -1;
}

// _resizewidth / _resizeheight - current CRT viewport size
function _resizewidth() {
  if (typeof _runtime.resizewidth === 'function') {
    return _runtime.resizewidth();
  }
  return 640;
}

function _resizeheight() {
  if (typeof _runtime.resizeheight === 'function') {
    return _runtime.resizeheight();
  }
  return 400;
}

// _os$ - get OS name
function _os$() {
  ${this.target === 'node'
    ? 'return process.platform === \'win32\' ? \'WINDOWS\' : process.platform === \'darwin\' ? \'MACOSX\' : \'LINUX\';'
    : 'return \'WEB\';'}
}

const _ERROR_MESSAGES = {
  0: 'No error',
  1: 'NEXT without FOR',
  2: 'Syntax error',
  3: 'RETURN without GOSUB',
  4: 'Out of DATA',
  5: 'Illegal function call',
  6: 'Overflow',
  7: 'Out of memory',
  8: 'Label not defined',
  9: 'Subscript out of range',
  10: 'Duplicate definition',
  11: 'Division by zero',
  12: 'Illegal in direct mode',
  13: 'Type mismatch',
  14: 'Out of string space',
  16: 'String formula too complex',
  17: 'Cannot continue',
  18: 'Function not defined',
  19: 'No RESUME',
  20: 'RESUME without error',
  24: 'Device timeout',
  25: 'Device fault',
  26: 'FOR without NEXT',
  27: 'Out of paper',
  29: 'WHILE without WEND',
  30: 'WEND without WHILE',
  33: 'Duplicate label',
  35: 'Subprogram not defined',
  37: 'Argument-count mismatch',
  38: 'Array not defined',
  40: 'Variable required',
  50: 'FIELD overflow',
  51: 'Internal error',
  52: 'Bad file name or number',
  53: 'File not found',
  54: 'Bad file mode',
  55: 'File already open',
  56: 'FIELD statement active',
  57: 'Device I/O error',
  58: 'File already exists',
  59: 'Bad record length',
  61: 'Disk full',
  62: 'Input past end of file',
  63: 'Bad record number',
  64: 'Bad file name',
  67: 'Too many files',
  68: 'Device unavailable',
  69: 'Communication-buffer overflow',
  70: 'Permission denied',
  71: 'Disk not ready',
  72: 'Disk-media error',
  73: 'Feature unavailable',
  74: 'Rename across disks',
  75: 'Path/File access error',
  76: 'Path not found',
  258: 'Invalid handle',
  300: 'Memory region out of range',
  301: 'Invalid size',
  302: 'Source memory region out of range',
  303: 'Destination memory region out of range',
  304: 'Source and destination memory regions out of range',
  305: 'Source memory has been freed',
  306: 'Destination memory has been freed',
  307: 'Memory already freed',
  308: 'Memory has been freed',
  309: 'Memory not initialized',
  310: 'Source memory not initialized',
  311: 'Destination memory not initialized',
  312: 'Source and destination memory not initialized',
  313: 'Source and destination memory have been freed',
  314: '_ASSERT failed',
  315: '_ASSERT failed (check console for description)',
};

// _errormessage$ - get error message
function _errormessage$(errnum) {
  return _ERROR_MESSAGES[errnum === undefined ? _lastError : _qbBankersRound(errnum)] || 'Unprintable error';
}

// _environcount - get environment variable count
function _environcount() {
  return Object.keys(_environment).length;
}

// _files$ - get file list
function _files$(spec) {
  if (spec !== undefined) _filesLeft = _listEntries(String(spec));
  if (!_filesLeft) throw _qbMakeRuntimeError(5, undefined, _currentSourceLine);
  if (_filesLeft.length > 0) return _filesLeft.shift();
  _filesLeft = null;
  return '';
}

// _fullpath$ - get full path
async function _fullpath$(name) {
  const path = _normalizeBasicPath(name);
  if (!path) return '';
  if (_fileStore.isFolder(path)) return _folderPath(path);
  if (!(await _fileexists(name))) throw _qbMakeRuntimeError(76, undefined, _currentSourceLine);
  return path;
}

// _capslock - get caps lock state (stub)
function _capslock() {
  return _runtime.getCapslock?.() ?? 0;
}

// _numlock - get num lock state (stub)
function _numlock() {
  return _runtime.getNumlock?.() ?? 0;
}

// _scrolllock - get scroll lock state (stub)
function _scrolllock() {
  return _runtime.getScrolllock?.() ?? 0;
}

// _devices - get input devices
function _devices() {
  if (typeof _runtime.devices === 'function') {
    return _runtime.devices();
  }
  return 0;
}

// _device$ - get device info
function _device$(num) {
  if (typeof _runtime.device === 'function') {
    return _runtime.device(num);
  }
  return '';
}

// _axis - get joystick axis value
function _axis(device, axis) {
  if (typeof _runtime.axis === 'function') {
    return _runtime.axis(device, axis);
  }
  return 0;
}

// _button - get joystick button state
function _button(device, button) {
  if (typeof _runtime.button === 'function') {
    return _runtime.button(device, button);
  }
  return 0;
}

// _buttonchange - get joystick button change
function _buttonchange(device, button) {
  if (typeof _runtime.buttonchange === 'function') {
    return _runtime.buttonchange(device, button);
  }
  return 0;
}

// _lastbutton - get last button pressed
function _lastbutton(device) {
  if (typeof _runtime.lastbutton === 'function') {
    return _runtime.lastbutton(device);
  }
  return 0;
}

// _lastaxis - get last axis value
function _lastaxis(device) {
  if (typeof _runtime.lastaxis === 'function') {
    return _runtime.lastaxis(device);
  }
  return 0;
}

// _lastwheel - get last wheel value
function _lastwheel(device) {
  if (typeof _runtime.lastwheel === 'function') {
    return _runtime.lastwheel(device);
  }
  return 0;
}

// _totaldroppedfiles - get total dropped files
function _totaldroppedfiles() {
  if (typeof _runtime.totaldroppedfiles === 'function') {
    return _runtime.totaldroppedfiles();
  }
  return 0;
}

// _droppedfile$ - get dropped file name
function _droppedfile$(index) {
  if (typeof _runtime.droppedfile === 'function') {
    return _runtime.droppedfile(index);
  }
  return '';
}

function _finishdrop() {
  if (typeof _runtime.finishdrop === 'function') {
    _runtime.finishdrop();
  }
  return '';
}

function _consoleinput() {
  if (typeof _runtime.consoleinput === 'function') {
    return _runtime.consoleinput();
  }
  return '';
}

function _connected(handle) {
  if (typeof _runtime.connected === 'function') {
    return _runtime.connected(handle);
  }
  return 0;
}

function _connectionaddress$(handle) {
  if (typeof _runtime.connectionaddress === 'function') {
    return _runtime.connectionaddress(handle);
  }
  return '';
}

// _instrrev - reverse instr
function _instrrev(str, find, start) {
  str = String(str);
  find = String(find);
  if (start === undefined) {
    return str.lastIndexOf(find) + 1;
  }
  return str.lastIndexOf(find, start - 1) + 1;
}

// ========== Additional String Functions ==========

// _trim$ - trim string
function _trim$(str) {
  return String(str).trim();
}

// _leftof$ - get left of string
function _leftof$(str, delim) {
  str = String(str);
  delim = String(delim);
  const idx = str.indexOf(delim);
  return idx >= 0 ? str.slice(0, idx) : str;
}

// _rightof$ - get right of string
function _rightof$(str, delim) {
  str = String(str);
  delim = String(delim);
  const idx = str.indexOf(delim);
  return idx >= 0 ? str.slice(idx + delim.length) : '';
}

// _leftoflast$ - get left of last occurrence
function _leftoflast$(str, delim) {
  str = String(str);
  delim = String(delim);
  const idx = str.lastIndexOf(delim);
  return idx >= 0 ? str.slice(0, idx) : str;
}

// _rightoflast$ - get right of last occurrence
function _rightoflast$(str, delim) {
  str = String(str);
  delim = String(delim);
  const idx = str.lastIndexOf(delim);
  return idx >= 0 ? str.slice(idx + delim.length) : str;
}
`);
    // The helpers of runtime-extra.js that the program turns out to need.
    this.helpersIndex = this.output.length;
    this.output.push('');
    this.output.push(`
let _qbStartLabel; // of RUN label
// COMMON: how to read each variable, in order, for the program that CHAIN starts.
const _qbCommons = [];
function _qbCommon(value, read) {
  _qbCommons.push(read);
  const given = _runtime.takeCommon?.();
  const kind = (item) => (typeof item === 'bigint' ? 'number' : typeof item);
  return given !== undefined && kind(given) === kind(value) && Array.isArray(given) === Array.isArray(value) ? given : value;
}
async function _qbRunProgram(type, name) {
  if (!_runtime.loadProgram) throw new Error(type + ' of another program works only in the Retro CRT.');
  const program = await _runtime.loadProgram(name);
  if (!program) throw _qbMakeRuntimeError(53, undefined, _currentSourceLine);
  if (program.error) throw new Error(program.name + ': ' + program.error);
  throw { type, program, common: type === 'CHAIN' ? _qbCommons.map((read) => read()) : [] };
}
(async () => {
try {
_qbRestart: while (true) {
try {
await (async () => { // with new variables at each RUN
`);
  },

  _emitFooter() {
    this.output.push(`
})();
} catch (e) {
  if (e && e.type === "RUN" && e.restart) {
    _restore();
    _closeAll();
    _qbCommons.length = 0;
    _qbStartLabel = e.label;
    continue _qbRestart;
  }
  if (e?.program) {
    _closeAll();
    _runtime.startProgram(e.program, e.common, e.type === "CHAIN");
    break _qbRestart;
  }
  throw e;
}
break _qbRestart;
}
} catch (e) {
  if (e === "__END__" || e === "STOP") {
    // Normal program termination — do nothing, fall through to finally
  } else if (typeof e === 'string' && e.startsWith('GOTO_')) {
    // GOTO jumped out of main body — normal for top-level GOTOs
  } else if (e && e.message) {
    const _runtimeError = _qbNormalizeRuntimeError(e, _currentSourceLine);
    const _runtimeLine = _runtimeError.qbasicSourceLine || _currentSourceLine;
    if (typeof process !== 'undefined' && process.stderr?.write) {
      process.stderr.write('\\nRuntime Error: ' + _runtimeError.message + '\\n');
    } else {
      console.error('Runtime Error:', _runtimeError.message);
    }
    if (typeof _runtime !== 'undefined' && typeof _runtime.error === 'function') {
      _runtime.error(_runtimeError.message, {
        line: _runtimeLine,
        code: _runtimeError.qbasicErrorCode,
      });
    }
  } else if (e !== undefined && e !== null) {
    if (typeof process !== 'undefined' && process.stderr?.write) {
      process.stderr.write('\\nError: ' + String(e) + '\\n');
    } else {
      console.error('Error:', String(e));
    }
  }
} finally {
  ${
    this.target === 'node'
      ? `
  // Exit once everything written before has gone out: a pipe may still hold it.
  process.stdout.write('', () => { rl.close(); process.exit(0); });`
      : ''
  }
}
})();
`);
  },

  _matchPunc(c) {
    const t = this.tokens[this.pos];
    if (t !== undefined && t.type === TokenType.PUNCTUATION && t.value === c) {
      this._advance();
      return true;
    }
    return false;
  },

  _consume(type) {
    if (this._check(type)) return this._advance();
    return null;
  },

  _consumeNameToken() {
    if (this._check(TokenType.IDENTIFIER) || this._check(TokenType.KEYWORD)) {
      return this._advance();
    }
    return null;
  },

  _consumeKw(kw) {
    this._matchKw(kw);
  },

  _consumeOp(op) {
    this._matchOp(op);
  },

  _consumeToken() {
    if (this._isEnd()) {
      const lastToken = this._prev();
      return {
        type: 'EOF',
        value: '',
        line: lastToken?.line || 1,
        col: lastToken?.col || 0,
      };
    }
    const token = this._advance();
    return (
      token || {
        type: 'UNKNOWN',
        value: '',
        line: this._prev()?.line || 1,
        col: 0,
      }
    );
  },

  _decIndent() {
    this.indent = Math.max(0, this.indent - 1);
  },

  _matchKw(kw) {
    if (this._checkKw(kw)) {
      this._advance();
      return true;
    }
    return false;
  },

  _checkKw(kw) {
    const t = this.tokens[this.pos];
    return t !== undefined && t.type === TokenType.KEYWORD && t.value === kw;
  },

  _advance() {
    const token = this.tokens[this.pos];
    if (token !== undefined && token.type !== TokenType.EOF) {
      this.pos++;
    }
    return this._prev();
  },

  /** A program with letters such as é in its texts means them, and not CP437. */
  _usesLatinText() {
    return this.tokens.some((token) => token.type === TokenType.STRING && /[\u0080-\u00ff]/.test(token.value));
  },

  _checkPunc(value) {
    const token = this._peek();
    return token?.type === TokenType.PUNCTUATION && token.value === value;
  },

  /** Matches a word that may be a keyword or not, such as B in LINE. */
  _matchWord(word) {
    if (!this._checkWord(word)) return false;
    this._advance();
    return true;
  },

  _checkWord(word) {
    const token = this._peek();
    const isName = token?.type === TokenType.IDENTIFIER || token?.type === TokenType.KEYWORD;
    return isName && token.value.toUpperCase() === word;
  },

  /** An argument that may be left out, e.g. the colour in `LINE ..., , BF`. */
  _parseOptionalExpr() {
    const token = this._peek();
    const isOmitted =
      this._isStmtEnd() || (token?.type === TokenType.PUNCTUATION && token.value === ',');
    return isOmitted ? 'undefined' : this._parseExpr();
  },

  _isEnd() {
    const token = this.tokens[this.pos];
    return token === undefined || token.type === TokenType.EOF;
  },

  /** Skips what separates statements: line breaks and colons. */
  _skipNewlines() {
    while (true) {
      const word = this.tokens[this.pos]?.value;
      // A comment for BASIC, so it may stand anywhere, also before the first CASE.
      if (word === '$DYNAMIC' || word === '$STATIC') {
        this.hasDynamicArrays = word === '$DYNAMIC';
        this._advance();
      } else if (this._check(TokenType.NEWLINE)) this._advance();
      else if (!this._matchPunc(':')) return;
    }
  },

  _isLineEnd() {
    const t = this.tokens[this.pos];
    return !t || t.type === TokenType.EOF || t.type === TokenType.NEWLINE;
  },

  _isStmtEnd() {
    if (this._isLineEnd()) return true;
    const t = this.tokens[this.pos];
    return (
      (t.type === TokenType.PUNCTUATION && t.value === ':') ||
      (t.type === TokenType.KEYWORD && STATEMENT_END_KEYWORDS.has(t.value))
    );
  },

  /** A label is the first name of a line, before a colon. */
  _isLabelAt(index) {
    const next = this.tokens[index + 1];
    if (
      this.tokens[index]?.type !== TokenType.IDENTIFIER ||
      next?.type !== TokenType.PUNCTUATION ||
      next.value !== ':' ||
      // `Setup: PRINT 1` calls the SUB.
      this._plainSubs.has(this.tokens[index].value.toUpperCase())
    ) {
      return false;
    }
    let before = index - 1;
    if (this.tokens[before]?.type === TokenType.NUMBER) before--;
    return before < 0 || this.tokens[before].type === TokenType.NEWLINE;
  },

  _skipToEndOfLine() {
    while (!this._isLineEnd()) {
      const t = this.tokens[this.pos];
      if (t.type === TokenType.KEYWORD && STATEMENT_END_KEYWORDS.has(t.value)) return;
      this._advance();
    }
  },

  _check(type) {
    const token = this.tokens[this.pos];
    return token !== undefined && token.type === type;
  },

  _matchOp(op) {
    const t = this.tokens[this.pos];
    if (t !== undefined && t.type === TokenType.OPERATOR && t.value === op) {
      this._advance();
      return true;
    }
    return false;
  },

  // Indexing a packed array is cheaper than the manual one-slot memo this used
  // to keep: that memo cost two loads plus a compare here and an extra store in
  // every _advance(), for a value V8 already fetches in a single operation.
  _peek() {
    const token = this.tokens[this.pos];
    return token === undefined ? null : token;
  },

  _prev() {
    return this.pos > 0 ? this.tokens[this.pos - 1] : null;
  },
};
