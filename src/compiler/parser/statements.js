// Auto-extracted Mixin
'use strict';
const { TokenType } = require('../constants');
const { CLEAR_MARK } = require('./runtime-extra');

const ON_OFF = ['ON', 'OFF'];
const TOGGLE = ['ON', 'OFF', '_TOGGLE'];
/**
 * Statements that the CRT carries out: the name, the method of the runtime and
 * the words that stand for themselves. The other arguments are expressions.
 */
const HOST_STATEMENTS = [
  ['_AUTODISPLAY', 'autodisplay'],
  ['_BLINK', 'blink', ON_OFF],
  ['_PRINTIMAGE', 'printimage'],
  ['_SCREENPRINT', 'screenprintText'],
  ['_SCREENCLICK', 'screenclick'],
  ['_ALLOWFULLSCREEN', 'allowfullscreen', ['_OFF', 'OFF', '_STRETCH', '_SQUAREPIXELS', '_SMOOTH', '_ALL']],
  ['_CLIPBOARDIMAGE', 'clipboardimage'],
  ['_FPS', 'fps', ['_AUTO']],
  ['_FINISHDROP', 'finishdrop'],
  ['_BLEND', 'blend'],
  ['_DONTBLEND', 'dontblend'],
  ['_PALETTECOLOR', 'setPaletteColor'],
  ['_COPYPALETTE', 'copypalette'],
  ['_FREEFONT', 'freefont'],
  ['_PRINTMODE', 'printmode', ['_FILLBACKGROUND', '_KEEPBACKGROUND', '_ONLYBACKGROUND']],
  ['_DISPLAYORDER', 'displayorder', ['_SOFTWARE', '_HARDWARE', '_HARDWARE1', '_GLRENDER']],
  ['_DEPTHBUFFER', 'depthbuffer', ['ON', 'OFF', 'LOCK', '_CLEAR']],
  ['_GLRENDER', 'glrender', ['_BEHIND', '_ONTOP', '_ONLY']],
  ['_SNDRAWDONE', 'sndrawdone'],
  ['_SNDPLAYCOPY', 'sndplaycopy'],
  ['_SNDLIMIT', 'sndlimit'],
  ['_SNDBAL', 'sndbal'],
  ['_MIDISOUNDBANK', 'midisoundbank'],
  ['_WAVE', 'wave'],
  ['_SNDRAWBATCH', 'sndrawbatch'],
  ['_CAPSLOCK', 'setCapslock', TOGGLE],
  ['_NUMLOCK', 'setNumlock', TOGGLE],
  ['_SCROLLLOCK', 'setScrolllock', TOGGLE],
  ['_CONSOLEFONT', 'consolefont'],
  ['_CONSOLECURSOR', 'consolecursor', ['_SHOW', '_HIDE']],
  ['_WINDOWSIZELIMIT', 'windowsizelimit'],
  ['_SAVEIMAGE', 'saveimage'],
  ['_UPRINTSTRING', 'uprintstring'],
  ['_MOUSECURSOR', 'mousecursor'],
  ['_MOUSEHIDE', 'mousehide', ['_DISABLE']],
];

const STATEMENT_DISPATCH = Object.freeze({
  DECLARE: (parser) => { parser._advance(); return parser._parseDeclare(); },
  PRINT: (parser) => { parser._advance(); return parser._parsePrint(); },
  INPUT: (parser) => { parser._advance(); return parser._parseInput(); },
  LINE(parser) {
    parser._advance();
    if (parser._matchKw('INPUT')) return parser._parseLineInput();
    return parser._parseLine();
  },
  CIRCLE: (parser) => { parser._advance(); return parser._parseCircle(); },
  PSET: (parser) => { parser._advance(); return parser._parsePset(); },
  PRESET: (parser) => { parser._advance(); return parser._parsePreset(); },
  PAINT: (parser) => { parser._advance(); return parser._parsePaint(); },
  GET(parser) {
    parser._advance();
    return parser._isFileTransfer()
      ? parser._parseGetFile()
      : parser._parseGet();
  },
  PUT(parser) {
    parser._advance();
    return parser._isFileTransfer()
      ? parser._parsePutFile()
      : parser._parsePut();
  },
  IF: (parser) => { parser._advance(); return parser._parseIf(); },
  ELSEIF: (parser) => { parser._advance(); return parser._parseElseIf(); },
  ELSE: (parser) => { parser._advance(); return parser._parseElse(); },
  END: (parser) => { parser._advance(); return parser._parseEnd(); },
  FOR: (parser) => { parser._advance(); return parser._parseFor(); },
  NEXT: (parser) => { parser._advance(); return parser._parseNext(); },
  DO: (parser) => { parser._advance(); return parser._parseDo(); },
  LOOP: (parser) => { parser._advance(); return parser._parseLoop(); },
  WHILE: (parser) => { parser._advance(); return parser._parseWhile(); },
  WEND: (parser) => { parser._advance(); return parser._parseWend(); },
  SELECT: (parser) => { parser._advance(); return parser._parseSelect(); },
  EXIT: (parser) => { parser._advance(); return parser._parseExit(); },
  STOP(parser) {
    parser._advance();
    return parser._emit('throw "__END__"; // STOP');
  },
  COMMON: (parser) => { parser._advance(); return parser._parseCommon(); },
  OPTION: (parser) => { parser._advance(); return parser._parseOption(); },
  DIM: (parser) => { parser._advance(); return parser._parseDim(); },
  REDIM: (parser) => { parser._advance(); return parser._parseRedim(); },
  STATIC: (parser) => { parser._advance(); return parser._parseStatic(); },
  CONST: (parser) => { parser._advance(); return parser._parseConst(); },
  TYPE: (parser) => { parser._advance(); return parser._parseType(); },
  DATA: (parser) => { parser._advance(); return parser._parseData(); },
  READ: (parser) => { parser._advance(); return parser._parseRead(); },
  RESTORE: (parser) => { parser._advance(); return parser._parseRestore(); },
  FIELD: (parser) => { parser._advance(); return parser._parseField(); },
  SWAP: (parser) => { parser._advance(); return parser._parseSwap(); },
  ERASE: (parser) => { parser._advance(); return parser._parseErase(); },
  LSET: (parser) => { parser._advance(); return parser._parseLsetStatement(); },
  RSET: (parser) => { parser._advance(); return parser._parseRsetStatement(); },
  LET: (parser) => { parser._advance(); return parser._parseAssignment(); },
  CLS: (parser) => { parser._advance(); return parser._parseCls(); },
  LOCATE: (parser) => { parser._advance(); return parser._parseLocate(); },
  COLOR: (parser) => { parser._advance(); return parser._parseColor(); },
  SCREEN: (parser) => { parser._advance(); return parser._parseScreen(); },
  WIDTH: (parser) => { parser._advance(); return parser._parseWidth(); },
  BEEP(parser) {
    parser._advance();
    return parser._emit('await _beep();');
  },
  SOUND: (parser) => { parser._advance(); return parser._parseSound(); },
  PLAY: (parser) => { parser._advance(); return parser._parsePlay(); },
  SLEEP: (parser) => { parser._advance(); return parser._parseSleep(); },
  _DELAY: (parser) => { parser._advance(); return parser._parseDelay(); },
  _LIMIT: (parser) => { parser._advance(); return parser._parseLimit(); },
  CONTINUE(parser) {
    parser._advance();
    return parser._emit('continue;');
  },
  _CONTINUE(parser) {
    parser._advance();
    return parser._emit('continue;');
  },
  GOTO: (parser) => { parser._advance(); return parser._parseGoto(); },
  GOSUB: (parser) => { parser._advance(); return parser._parseGosub(); },
  RETURN(parser) {
    parser._advance();
    if (parser._insideRawCapture) {
      parser._rawCaptureContainsJump = true;
    }
    return parser._emit('return;');
  },
  ON: (parser) => { parser._advance(); return parser._parseOnStatement(); },
  RESUME: (parser) => { parser._advance(); return parser._parseResume(); },
  CALL: (parser) => { parser._advance(); return parser._parseCall(); },
  INTERRUPT: (parser) => parser._parseInterrupt(),
  INTERRUPTX: (parser) => parser._parseInterrupt(),
  ABSOLUTE: (parser) => parser._parseCallAbsolute(),
  SHARED: (parser) => { parser._advance(); return parser._parseSharedStatement(); },
  SUB: (parser) => { parser._advance(); return parser._parseSub(); },
  FUNCTION: (parser) => { parser._advance(); return parser._parseFunction(); },
  RANDOMIZE: (parser) => { parser._advance(); return parser._parseRandomize(); },
  DEF(parser) {
    parser._advance();
    if (parser._matchKw('SEG')) return parser._parseDefSeg();
    return parser._parseDefFn();
  },
  OPEN: (parser) => { parser._advance(); return parser._parseOpen(); },
  CLOSE: (parser) => { parser._advance(); return parser._parseClose(); },
  DRAW: (parser) => { parser._advance(); return parser._parseDraw(); },
  VIEW: (parser) => { parser._advance(); return parser._parseView(); },
  WINDOW: (parser) => { parser._advance(); return parser._parseWindow(); },
  PALETTE: (parser) => { parser._advance(); return parser._parsePalette(); },
  PCOPY: (parser) => { parser._advance(); return parser._parsePcopy(); },
  NAME: (parser) => { parser._advance(); return parser._parseName(); },
  KILL: (parser) => { parser._advance(); return parser._parseKill(); },
  MKDIR: (parser) => { parser._advance(); return parser._parseMkdir(); },
  RMDIR: (parser) => { parser._advance(); return parser._parseRmdir(); },
  CHDIR: (parser) => { parser._advance(); return parser._parseChdir(); },
  FILES: (parser) => { parser._advance(); return parser._parseFiles(); },
  SEEK: (parser) => { parser._advance(); return parser._parseSeek(); },
  LOCK: (parser) => { parser._advance(); return parser._parseLock(); },
  UNLOCK: (parser) => { parser._advance(); return parser._parseUnlock(); },
  RESET(parser) {
    parser._advance();
    return parser._emit('await _resetFiles();');
  },
  DEFINT: (parser) => { parser._advance(); return parser._parseDefType('INTEGER'); },
  DEFLNG: (parser) => { parser._advance(); return parser._parseDefType('LONG'); },
  DEFSNG: (parser) => { parser._advance(); return parser._parseDefType('SINGLE'); },
  DEFDBL: (parser) => { parser._advance(); return parser._parseDefType('DOUBLE'); },
  DEFSTR: (parser) => { parser._advance(); return parser._parseDefType('STRING'); },
  LPRINT: (parser) => { parser._advance(); return parser._parseLprint(); },
  WRITE: (parser) => { parser._advance(); return parser._parseWrite(); },
  OUT: (parser) => { parser._advance(); return parser._parseOut(); },
  WAIT: (parser) => { parser._advance(); return parser._parseWait(); },
  POKE: (parser) => { parser._advance(); return parser._parsePoke(); },
  SYSTEM(parser) {
    parser._advance();
    return parser._emit('throw "__END__"; // SYSTEM');
  },
  RUN: (parser) => { parser._advance(); return parser._parseRun(); },
  CHAIN: (parser) => { parser._advance(); return parser._parseChain(); },
  SHELL: (parser) => { parser._advance(); return parser._parseShell(); },
  _SHELL: (parser) => { parser._advance(); return parser._parseShell(); },
  _TITLE: (parser) => { parser._advance(); return parser._parseTitle(); },
  _SCREENMOVE: (parser) => { parser._advance(); return parser._parseScreenMove(); },
  _SCREENICON: (parser) => { parser._advance(); return parser._parseScreenIcon(); },
  _SCREENHIDE: (parser) => { parser._advance(); return parser._parseScreenHide(); },
  _SCREENSHOW: (parser) => { parser._advance(); return parser._parseScreenShow(); },
  _ICON: (parser) => { parser._advance(); return parser._parseIcon(); },
  _DEST: (parser) => { parser._advance(); return parser._parseDest(); },
  _SOURCE: (parser) => { parser._advance(); return parser._parseSource(); },
  _FONT: (parser) => { parser._advance(); return parser._parseFont(); },
  _SNDSTOP: (parser) => { parser._advance(); return parser._parseSndStop(); },
  _SNDVOL: (parser) => { parser._advance(); return parser._parseSndVol(); },
  _SNDPAUSE: (parser) => { parser._advance(); return parser._parseSndPause(); },
  _SNDSETPOS: (parser) => { parser._advance(); return parser._parseSndSetPos(); },
  _SNDRAW: (parser) => { parser._advance(); return parser._parseSndRaw(); },
  _MEMGET: (parser) => { parser._advance(); return parser._parseMemGet(); },
  _MEMPUT: (parser) => { parser._advance(); return parser._parseMemPut(); },
  _MEMFREE: (parser) => { parser._advance(); return parser._parseMemFree(); },
  _MEMCOPY: (parser) => { parser._advance(); return parser._parseMemCopy(); },
  _MEMFILL: (parser) => { parser._advance(); return parser._parseMemFill(); },
  _CLIPBOARD$: (parser) => { parser._advance(); return parser._parseClipboard(); },
  _CLIPBOARD: (parser) => { parser._advance(); return parser._parseClipboard(); },
  _PUTIMAGE: (parser) => { parser._advance(); return parser._parsePutImage(); },
  _MAPTRIANGLE: (parser) => { parser._advance(); return parser._parseMapTriangle(); },
  _PRINTSTRING: (parser) => { parser._advance(); return parser._parsePrintString(); },
  _FREEIMAGE: (parser) => { parser._advance(); return parser._parseFreeImage(); },
  _SETALPHA: (parser) => { parser._advance(); return parser._parseSetAlpha(); },
  _CLEARCOLOR: (parser) => { parser._advance(); return parser._parseClearColor(); },
  _MOUSESHOW: (parser) => { parser._advance(); return parser._parseMouseShow(); },
  _MOUSEMOVE: (parser) => { parser._advance(); return parser._parseMouseMove(); },
  _KEYCLEAR(parser) {
    parser._advance();
    return parser._parseKeyClear();
  },
  _SNDPLAY: (parser) => { parser._advance(); return parser._parseSndPlay(); },
  _SNDLOOP: (parser) => { parser._advance(); return parser._parseSndLoop(); },
  _SNDCLOSE: (parser) => { parser._advance(); return parser._parseSndClose(); },
  _DISPLAY(parser) {
    parser._advance();
    return parser._emit('_runtime.display?.();');
  },
  ERROR: (parser) => { parser._advance(); return parser._parseError(); },
  CLEAR: (parser) => { parser._advance(); return parser._parseClear(); },
  KEY: (parser) => { parser._advance(); return parser._parseKey(); },
  STRIG: (parser) => { parser._advance(); return parser._parseStrig(); },
  TIMER: (parser) => { parser._advance(); return parser._parseTimer(); },
  ENVIRON: (parser) => { parser._advance(); return parser._parseEnviron(); },
  'DATE$': (parser) => { parser._advance(); return parser._parseDate$(); },
  'TIME$': (parser) => { parser._advance(); return parser._parseTime$(); },
  _CONSOLE: (parser) => { parser._advance(); return parser._parseConsole(); },
  _CONSOLETITLE: (parser) => { parser._advance(); return parser._parseConsoleTitle(); },
  _SHELLHIDE: (parser) => { parser._advance(); return parser._parseShellHide(); },
  _ACCEPTFILEDROP: (parser) => { parser._advance(); return parser._parseAcceptFileDrop(); },
  _NEWIMAGE: (parser) => { parser._advance(); return parser._parseNewImage(); },
  _LOADIMAGE: (parser) => { parser._advance(); return parser._parseLoadImage(); },
  _COPYIMAGE: (parser) => { parser._advance(); return parser._parseCopyImage(); },
  _SNDOPEN: (parser) => { parser._advance(); return parser._parseSndOpen(); },
  _SNDPLAYFILE: (parser) => { parser._advance(); return parser._parseSndPlayFile(); },
  _SNDGETPOS: (parser) => { parser._advance(); return parser._parseSndGetPos(); },
  _SNDLEN: (parser) => { parser._advance(); return parser._parseSndLen(); },
  _SNDPLAYING: (parser) => { parser._advance(); return parser._parseSndPlaying(); },
  _MOUSEWHEEL: (parser) => { parser._advance(); return parser._parseMouseWheel(); },
  _MOUSEINPUT: (parser) => { parser._advance(); return parser._parseMouseInput(); },
  _OPENHOST: (parser) => { parser._advance(); return parser._parseOpenHost(); },
  _OPENCLIENT: (parser) => { parser._advance(); return parser._parseOpenClient(); },
  _OPENCONNECTION: (parser) => { parser._advance(); return parser._parseOpenConnection(); },
  _CLOSE: (parser) => { parser._advance(); return parser._parseClose(); },
  _KEYDOWN: (parser) => { parser._advance(); return parser._parseKeyDown(); },
  _KEYHIT: (parser) => { parser._advance(); return parser._parseKeyHit(); },
  _RESIZE: (parser) => { parser._advance(); return parser._parseResize(); },
  'MID$': (parser) => { parser._advance(); return parser._parseMidAssignment(); },
  ASC: (parser) => { parser._advance(); return parser._parseAscAssignment(); },
  _DEFINE: (parser) => { parser._advance(); return parser._parseDefine(); },
  _FULLSCREEN(parser) {
    parser._advance();
    const args = parser._parseHostArguments(['_OFF', 'OFF', '_STRETCH', '_SQUAREPIXELS', '_SMOOTH']);
    return parser._emit(`_fullscreen(${args.join(', ') || '0'});`);
  },
  _ECHO: (parser) => { parser._advance(); return parser._emit(`console.log(${parser._parseExpr()});`); },
  _CONTROLCHR: (parser) => parser._parseHostStatement('controlchr', ['ON', 'OFF']),
  _MAPUNICODE: (parser) => { parser._advance(); return parser._parseMapUnicode(); },
  _ASSERT: (parser) => { parser._advance(); return parser._parseAssert(); },
  _LOGTRACE: (parser) => parser._parseHelperCall('_xWriteLog', '"TRACE"'),
  _LOGINFO: (parser) => parser._parseHelperCall('_xWriteLog', '"INFO"'),
  _LOGWARN: (parser) => parser._parseHelperCall('_xWriteLog', '"WARN"'),
  _LOGERROR: (parser) => parser._parseHelperCall('_xWriteLog', '"ERROR"'),
  _WRITEFILE: (parser) => parser._parseHelperCall('await _xWriteWholeFile'),
  _ARRAYCOPY: (parser) => { parser._advance(); return parser._parseArrayCopy(); },
  _EMBEDDATA: (parser) => parser._parseHelperCall('_xEmbed'),
  _MESSAGEBOX: (parser) => parser._parseHelperCall('await _xMessageBox'),
  _NOTIFYPOPUP: (parser) => parser._parseHelperCall('await _xNotify'),
  BSAVE: (parser) => parser._parseHelperCall('await _xBsave'),
  BLOAD: (parser) => parser._parseHelperCall('await _xBload'),
  // The console takes the output where it is a window of its own.
  $DYNAMIC: (parser) => { parser._advance(); parser.hasDynamicArrays = true; },
  $STATIC: (parser) => { parser._advance(); parser.hasDynamicArrays = false; },
  '$CONSOLE:ONLY': (parser) => {
    parser._advance();
    parser._emit('_runtime.consoleOnly?.();');
  },
  $ASSERTS(parser) {
    parser._advance();
    parser.hasAsserts = true;
    return parser._skipToEndOfLine();
  },
  ...Object.fromEntries(
    HOST_STATEMENTS.map(([name, method, words]) => [name, (parser) => parser._parseHostStatement(method, words)]),
  ),
});

module.exports = {
/** The arguments up to the end of the statement; `undefined` for a gap. */
_parseHostArguments(words = []) {
    const args = [];
    while (!this._isStmtEnd()) {
      const word = String(this._peek()?.value || '').toUpperCase();
      if (words.includes(word)) {
        this._advance();
        args.push(JSON.stringify(word));
      } else if (this._checkPunc(',')) {
        args.push('undefined');
      } else if (this._checkPunc('(') && this._isPointArgument()) {
        // `(x, y)` or `(x, y)-(x, y)`: two or four arguments.
        do {
          this._matchPunc('(');
          args.push(this._parseExpr());
          this._matchPunc(',');
          args.push(this._parseExpr());
          this._matchPunc(')');
        } while (this._matchOp('-'));
      } else {
        this._matchOp('=');
        args.push(this._parseExpr());
      }
      if (!this._matchPunc(',')) break;
    }
    return args;
  },

  /** True for `(a, b)`: parentheses with a comma of their own. */
  _isPointArgument() {
    let depth = 0;
    for (let index = this.pos; index < this.tokens.length; index++) {
      const token = this.tokens[index];
      if (token.type === TokenType.NEWLINE || token.type === TokenType.EOF) return false;
      if (token.type !== TokenType.PUNCTUATION) continue;
      if (token.value === '(') depth++;
      else if (token.value === ',' && depth === 1) return true;
      else if (token.value === ')' && --depth === 0) return false;
    }
    return false;
  },

_parseHostStatement(method, words) {
    this._advance();
    this._emit(`await _runtime.${method}?.(${this._parseHostArguments(words).join(', ')});`);
  },

_parseHelperCall(helper, ...first) {
    this._advance();
    this._emit(`${helper}(${[...first, ...this._parseHostArguments()].join(', ')});`);
  },

/** `_ASSERT test, message$`, which only counts after $ASSERTS. */
_parseAssert() {
    const args = this._parseHostArguments();
    if (this.hasAsserts) this._emit(`_xAssert(${args.join(', ')});`);
  },

_parseMapUnicode() {
    const unicode = this._parseExpr();
    this._matchKw('TO');
    this._emit(`_xSetUnicode(${unicode}, ${this._parseExpr()});`);
  },

/** `_DEFINE A-C, X AS LONG`: DEFINT for every type. */
_parseDefine() {
    const start = this.pos;
    while (!this._isStmtEnd() && !this._checkKw('AS')) this._advance();
    if (!this._matchKw('AS')) return;
    const spec = this._parseTypeSpec('');
    const end = this.pos;
    this.pos = start;
    this._parseDefType(spec.kind === 'string' ? 'STRING' : spec.typeName);
    this.pos = end;
  },

_parseAscAssignment() {
    this._matchPunc('(');
    const target = this._parseAssignableTarget({ contextLabel: 'ASC assignment target' });
    const position = this._matchPunc(',') ? this._parseExpr() : '1';
    this._matchPunc(')');
    this._consumeOp('=');
    this._emit(`${target.targetExpr} = _xAscAssign(${target.targetExpr}, ${position}, ${this._parseExpr()});`);
  },

_parseCls() {
    // CLS [method] [, background colour] [, image]
    this._emit(`_cls(${this._parseHostArguments().join(', ')});`);
  },

/**
 * `DECLARE SUB x (...)` says nothing new. DECLARE LIBRARY names functions of a
 * C library, which cannot run here: a call of one is error 73.
 */
_parseDeclare() {
    const words = [];
    while (!this._isLineEnd()) words.push(String(this._advance().value).toUpperCase());
    if (!words.includes('LIBRARY')) return;
    this._recordCompatibilityWarning(
      'DECLARE LIBRARY',
      'Functions of C libraries cannot run in the CRT. Calling one gives error 73.',
    );
    while (!this._isEnd() && !(this._checkKw('END') && this.tokens[this.pos + 1]?.value === 'DECLARE')) {
      if (this._matchKw('SUB') || this._matchKw('FUNCTION')) {
        const id = this._consume(TokenType.IDENTIFIER);
        const name = this._resolveStorageName(id?.value);
        if (id && !this.libraryNames.has(name)) {
          this.libraryNames.add(name);
          this._emitDeclaration(`var ${name} = async () => { throw _qbMakeRuntimeError(73, undefined, _currentSourceLine); };`);
        }
      }
      this._skipToEndOfLine();
      if (this._advance() === undefined) break;
    }
    this._matchKw('END');
    this._matchKw('DECLARE');
  },

_parseStatement() {
    const token = this._peek();
    if (!token) return;

    if (token.type === TokenType.KEYWORD) {
      const handler = STATEMENT_DISPATCH[token.value];
      if (handler) return handler(this);
      this._raiseSyntaxError(`${token.value} cannot start a statement.`, token);
    }

    if (token.type === TokenType.IDENTIFIER) {
      if (this._isLabelAt(this.pos)) return this._parseLabel();
      // `DrawBoard 3, "x"` calls a SUB without CALL, as QBasic allows.
      if (this._isImplicitSubCall()) {
        return this._parseCall({ implicit: true });
      }
      return this._parseAssignment();
    }

    this._advance();
  },

  /**
   * Parse `(a, BYVAL b AS INTEGER, c$, arr() AS SINGLE)` after a SUB or
   * FUNCTION name. Returns each parameter with the metadata of its declared
   * scalar or string type (null when untyped or a UDT), or array metadata for
   * `name()` parameters, which are passed through without coercion.
   * @returns {Array<{name: string, metadata: object|null, isArray: boolean}>}
   */
  _parseProcedureParameterList() {
    const params = [];
    if (!this._matchPunc('(')) return params;
    if (this._matchPunc(')')) return params;

    const isComma = () => this._peek()?.type === TokenType.PUNCTUATION && this._peek().value === ',';
    const isClose = () => this._peek()?.type === TokenType.PUNCTUATION && this._peek().value === ')';

    do {
      if (!this._matchKw('BYVAL')) this._matchKw('BYREF');
      const arg = this._consume(TokenType.IDENTIFIER);
      if (!arg) break;

      let isArray = false;
      if (this._matchPunc('(')) {
        this._matchPunc(')');
        isArray = true;
      }

      let metadata = null;
      const hasType = this._checkKw('AS');
      const typeSpec = this._parseDeclaredTypeSpec(arg.value);
      // Skip what is left of a multi-word type such as _UNSIGNED LONG.
      while (!this._isStmtEnd() && !isComma() && !isClose()) this._advance();

      if (isArray) {
        metadata = this._getTypeMetadata(typeSpec, true);
      } else if (hasType) {
        const declared = this._getTypeMetadata(typeSpec, false);
        if (
          declared &&
          (declared.kind === 'scalar' ||
            declared.kind === 'string' ||
            declared.kind === 'fixedString' ||
            declared.kind === 'type')
        ) {
          metadata = declared;
        }
      }

      params.push({ name: arg.value, metadata, isArray });
    } while (this._matchPunc(','));

    this._matchPunc(')');
    return params;
  },

  /**
   * `SHARED a, b() AS INTEGER` inside a SUB / FUNCTION: use the module-level
   * variables of those names instead of new locals.
   */
  _parseSharedStatement() {
    if (this._matchKw('AS')) this._parseTypeSpec('');
    do {
      const id = this._consume(TokenType.IDENTIFIER);
      if (!id) break;
      const isArray = this._matchPunc('(');
      if (isArray) this._matchPunc(')');
      const isUnknown = !isArray && !this.scopes[0].has(id.value);
      if (isUnknown) this._declareForModule(id.value, this._parseDeclaredTypeSpec(id.value));
      if (!this.sharedVars.has(id.value)) {
        this.sharedVars.add(id.value);
        if (this.currentProcedure) (this.currentProcedure.shared ??= []).push(id.value);
      }
      if (this._matchKw('AS')) {
        // Skip the type name (it may be several words, e.g. _UNSIGNED LONG).
        while (
          !this._isStmtEnd() &&
          !(this._peek()?.type === TokenType.PUNCTUATION && this._peek().value === ',')
        ) {
          this._advance();
        }
      }
    } while (this._matchPunc(','));
  },

  /** SHARED counts only in the procedure that has it. */
  _forgetShared() {
    for (const name of this.currentProcedure?.shared || []) this.sharedVars.delete(name);
  },

  /** SHARED names a variable that the module itself has not used so far. */
  _declareForModule(name, typeSpec) {
    this._requireDeclared(name);
    this.scopes[0].add(name);
    const metadata = this._getTypeMetadata(typeSpec, false);
    if (metadata) this.scopeMetadata[0].set(name, metadata);
    this.declarations.push(`var ${this._resolveStorageName(name)} = ${this._getTypeInitializer(typeSpec, false)};`);
  },

  /**
   * An identifier that starts a statement is an assignment when `=` follows
   * it, its `.field`, or its `(index)`; otherwise it is a SUB call.
   */
  _isImplicitSubCall() {
    let index = this.pos + 1;
    let token = this.tokens[index];
    const isAssignOrField = (t) =>
      (t?.type === TokenType.OPERATOR && t.value === '=') ||
      (t?.type === TokenType.PUNCTUATION && t.value === '.');

    if (isAssignOrField(token)) return false;
    if (token?.type === TokenType.PUNCTUATION && token.value === '(') {
      let depth = 0;
      for (; index < this.tokens.length; index++) {
        token = this.tokens[index];
        if (!token || token.type === TokenType.NEWLINE || token.type === TokenType.EOF) {
          return true;
        }
        if (token.type === TokenType.PUNCTUATION && token.value === '(') depth++;
        if (token.type === TokenType.PUNCTUATION && token.value === ')') {
          depth--;
          if (depth === 0) break;
        }
      }
      return !isAssignOrField(this.tokens[index + 1]);
    }
    return true;
  },

_parseLabel() {
    if (this._insideRawCapture) {
      this._rawCaptureContainsJump = true;
    }
    const label = this._consume(TokenType.IDENTIFIER);
    this._matchPunc(':');
    if (label) {
      const labelName = this._resolveLabelName(label.value);
      // Generate an async function for this label that can be called by GOSUB
      // and set a state variable for GOTO state machine
      this._emit(`// Label: ${label.value}`);
      this._emit(`async function ${labelName}() {`);
      this.indent++;
      this._enterScope('label');

      // Collect statements until next label, SUB, FUNCTION, or RETURN
      while (!this._isEnd()) {
        this._skipNewlines();
        if (this._isEnd()) break;

        // Check for end conditions
        if (this._checkKw('RETURN')) {
          this._advance(); // consume RETURN
          break;
        }

        // Check for next label
        if (this._check(TokenType.IDENTIFIER)) {
          const next = this.tokens[this.pos + 1];
          if (next?.type === TokenType.PUNCTUATION && next?.value === ':') {
            break; // Next label found
          }
        }

        // Check for SUB/FUNCTION definitions
        if (this._checkKw('SUB') || this._checkKw('FUNCTION')) {
          break;
        }

        this._parseStatement();
      }

      this._exitScope();
      this.indent--;
      this._emit(`} // End Label: ${label.value}`);
    }
  },

_parseIf() {
    const cond = this._parseExpr();
    this._consumeKw('THEN');
    const conditionTest = this._buildConditionTest(cond);

    if (!this._isStmtEnd()) {
      this._emit(`if (${conditionTest}) {`);
      this.indent++;
      this._parseStatement();

      if (this._matchKw('ELSE')) {
        this._decIndent();
        this._emit('} else {');
        this.indent++;
        this._parseStatement();
      }

      this.indent--;
      this._emit('} // Single Line IF');
    } else {
      this._emit(`if (${conditionTest}) {`);
      this.indent++;
    }
  },

_parseElseIf() {
    this._decIndent();
    const cond = this._parseExpr();
    this._consumeKw('THEN');
    this._emit(`} else if (${this._buildConditionTest(cond)}) {`);
    this.indent++;
  },

_parseElse() {
    this._decIndent();
    this._emit('} else {');
    this.indent++;
  },

_parseEnd() {
    if (this._matchKw('IF') || this._matchKw('SELECT')) {
      this._decIndent();
      this._emit('} // END IF/SELECT');
    } else if (this._matchKw('SUB')) {
      this._forgetShared();
      this.currentProcedure = null;
      this._exitScope();
      this._decIndent();
      this._emit('} // END SUB');
    } else if (this._matchKw('FUNCTION')) {
      if (this.currentFunction) {
        this._emit(`return ${this.currentFunction.resultVar};`);
        this.currentFunction = null;
      }
      this._forgetShared();
      this.currentProcedure = null;
      this._exitScope();
      this._decIndent();
      this._emit('} // END FUNCTION');
    } else {
      this._emit('throw "__END__"; // END');
    }
  },

_parseFor() {
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) this._raiseSyntaxError('Expected variable after FOR');

    const name = id.value;
    this._addVar(name);
    const storageName = this._resolveStorageName(name);

    this._consumeOp('=');
    const start = this._parseExpr();
    this._consumeKw('TO');
    const end = this._parseExpr();

    let step = '1';

    if (this._matchKw('STEP')) {
      step = this._parseExpr();
    }

    // Robust loop condition for dynamic step sign
    this._emit(
      `for (var ${storageName} = ${start}; (${step} >= 0) ? ${storageName} <= ${end} : ${storageName} >= ${end}; ${storageName} += ${step}) {`,
    );
    this.indent++;
  },

_parseNext() {
    if (this._check(TokenType.IDENTIFIER)) this._advance();
    this._decIndent();
    this._emit('}');
  },

_parseDo() {
    if (this._matchKw('WHILE')) {
      const cond = this._parseExpr();
      this._emit(`while (${this._buildConditionTest(cond)}) {`);
    } else if (this._matchKw('UNTIL')) {
      const cond = this._parseExpr();
      this._emit(`while (!(${this._buildConditionTest(cond)})) {`);
    } else {
      this._emit('do {');
    }
    this.indent++;
  },

  _parseLoop() {
    this._decIndent();

    if (this._matchKw('WHILE')) {
      const cond = this._parseExpr();
      this._emit(`} while (${this._buildConditionTest(cond)});`);
    } else if (this._matchKw('UNTIL')) {
      const cond = this._parseExpr();
      this._emit(`} while (!(${this._buildConditionTest(cond)}));`);
    } else {
      this._emit('} while (true);');
    }
  },

_parseWhile() {
    const cond = this._parseExpr();
    this._emit(`while (${this._buildConditionTest(cond)}) {`);
    this.indent++;
  },

_parseWend() {
    this._decIndent();
    this._emit('}');
  },

_parseExit() {
    if (this._matchKw('FOR') || this._matchKw('DO') || this._matchKw('WHILE')) {
      this._emit('break;');
    } else if (this._matchKw('SUB') || this._matchKw('FUNCTION')) {
      this._emit('return;');
    }
  },

  _parseAssignment() {
    const target = this._parseAssignableTarget({
      contextLabel: 'assignment',
    });
    if (!target) return;

    this._consumeOp('=');
    const val = this._wrapAssignmentValue(
      target.name,
      this._parseExpr(),
      target.wrapOptions,
    );
    this._emit(`${target.targetExpr} = ${val};`);
  },

  _parseMidAssignment() {
    this._matchPunc('(');
    const target = this._parseAssignableTarget({
      contextLabel: 'MID$ assignment target',
    });
    this._matchPunc(',');
    const start = this._parseExpr();
    let length = 'undefined';
    if (this._matchPunc(',')) {
      length = this._parseExpr();
    }
    this._matchPunc(')');
    this._consumeOp('=');
    const right = this._parseExpr();

    this._emitFieldChange(
      `${target.targetExpr} = _midAssign(${target.targetExpr}, ${start}, ${length}, ${right});`
    );
  },

_parseSwap() {
    const left = this._parseAssignableTarget({
      contextLabel: 'SWAP',
    });
    this._matchPunc(',');
    const right = this._parseAssignableTarget({
      contextLabel: 'SWAP',
    });
    const tempVar = `_swap_${this.pos}`;
    const leftAssigned = this._wrapAssignmentValue(
      left.name,
      right.targetExpr,
      left.wrapOptions,
    );
    const rightAssigned = this._wrapAssignmentValue(
      right.name,
      tempVar,
      right.wrapOptions,
    );
    this._emit(`{ const ${tempVar} = ${left.targetExpr}; ${left.targetExpr} = ${leftAssigned}; ${right.targetExpr} = ${rightAssigned}; }`);
  },

_parseSelect() {
    this._consumeKw('CASE');
    const expr = this._parseExpr();

    // Use position for unique variable name
    const tempVar = `_select_${this.pos}`;
    this._emit(`{ const ${tempVar} = ${expr};`);
    this.indent++;

    let firstCase = true;

    // Parse until END SELECT
    while (!this._isEnd()) {
      this._skipNewlines();
      if (this._isEnd()) break;

      // Check for END SELECT
      if (this._checkKw('END')) {
        this._advance(); // consume END
        this._matchKw('SELECT'); // consume SELECT if present
        break;
      }

      if (this._matchKw('CASE')) {
        // End previous case block if this isn't the first
        if (!firstCase) {
          this.indent--;
          this._emit('}');
        }

        if (this._matchKw('ELSE')) {
          if (firstCase) {
            // CASE ELSE without any CASE - unusual but valid
            this._emit('if (true) {');
          } else {
            this._emit('else {');
          }
          firstCase = false;
        } else {
          const conditions = [];
          do {
            if (this._matchKw('IS')) {
              // CASE IS <op> expr
              const op = this._advance().value;
              const rhs = this._parseExpr();
              conditions.push(this._buildComparisonExpression(tempVar, op, rhs));
            } else {
              const lhs = this._parseExpr();
              if (this._matchKw('TO')) {
                // CASE lhs TO high
                const high = this._parseExpr();
                conditions.push(this._buildRangeCondition(tempVar, lhs, high));
              } else {
                conditions.push(this._buildComparisonExpression(tempVar, '=', lhs));
              }
            }
          } while (this._matchPunc(','));

          const branchCondition = this._buildConditionTest(conditions.join(' || '));
          if (firstCase) {
            this._emit(`if (${branchCondition}) {`);
            firstCase = false;
          } else {
            this._emit(`else if (${branchCondition}) {`);
          }
        }

        this.indent++;

        // Parse statements until next CASE or END
        while (
          !this._checkKw('CASE') &&
          !this._checkKw('END') &&
          !this._isEnd()
        ) {
          this._skipNewlines();
          if (this._checkKw('CASE') || this._checkKw('END') || this._isEnd())
            break;
          this._parseStatement();
        }
      } else {
        // Skip unexpected tokens to avoid infinite loop
        this._advance();
      }
    }

    // Close the last case block
    if (!firstCase) {
      this.indent--;
      this._emit('}');
    }

    this.indent--;
    this._emit('}');
  },

_parseSub() {
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) return;
    const name = id.value;
    const storageName = this._resolveStorageName(name);

    const params = this._parseProcedureParameterList();
    const args = params.map((param) => param.name);
    const declaredMetadata = new Map(params.map((param) => [param.name, param.metadata]));
    const argStorageNames = args.map((argName) => this._resolveStorageName(argName));

    const staticStore = this._encodeStorageName(`static_${name}`);
    this._emit(`const ${staticStore} = Object.create(null);`);
    this._emit(`async function ${storageName}(${argStorageNames.join(', ')}) {`);
    this.indent++;
    this._enterScope();
    this.currentProcedure = { name, storageName, staticStore, kind: 'SUB' };
    args.forEach((a, index) => {
      this._addVar(a);
      this._setStorageOverride(a, argStorageNames[index]);
      const metadata =
        declaredMetadata.get(a) ||
        (typeof this._defaultMetadataForName === 'function'
          ? this._defaultMetadataForName(a, false)
          : null);
      if (metadata) {
        this._setVarMetadata(a, metadata);
        if (metadata.kind === 'array' || metadata.kind === 'type') return;
        this._emit(
          `${argStorageNames[index]} = _coerceTypedValue(${this._metadataToRuntimeLiteral(metadata)}, ${argStorageNames[index]});`,
        );
      }
    });
  },

_parseFunction() {
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) return;
    const name = id.value;
    const storageName = this._resolveStorageName(name);

    const params = this._parseProcedureParameterList();
    const args = params.map((param) => param.name);
    const declaredMetadata = new Map(params.map((param) => [param.name, param.metadata]));
    const argStorageNames = args.map((argName) => this._resolveStorageName(argName));

    const staticStore = this._encodeStorageName(`static_${name}`);
    this._emit(`const ${staticStore} = Object.create(null);`);
    this._emit(`async function ${storageName}(${argStorageNames.join(', ')}) {`);
    this.indent++;
    this._enterScope();
    this.currentProcedure = { name, storageName, staticStore, kind: 'FUNCTION' };
    args.forEach((a, index) => {
      this._addVar(a);
      this._setStorageOverride(a, argStorageNames[index]);
      const metadata =
        declaredMetadata.get(a) ||
        (typeof this._defaultMetadataForName === 'function'
          ? this._defaultMetadataForName(a, false)
          : null);
      if (metadata) {
        this._setVarMetadata(a, metadata);
        if (metadata.kind === 'array' || metadata.kind === 'type') return;
        this._emit(
          `${argStorageNames[index]} = _coerceTypedValue(${this._metadataToRuntimeLiteral(metadata)}, ${argStorageNames[index]});`,
        );
      }
    });

    const resultVar = this._encodeStorageName(`result_${name}`);
    this._emit(
      `let ${resultVar} = ${typeof this._defaultInitializerForName === 'function'
        ? this._defaultInitializerForName(name)
        : (name.endsWith('$') ? '""' : '0')};`,
    );
    this.currentFunction = { name, resultVar };
  },

_parseGoto() {
    if (this._insideRawCapture) {
      this._rawCaptureContainsJump = true;
    }
    const label = this._consume(TokenType.IDENTIFIER);
    if (label) {
      const labelName = this._resolveLabelName(label.value);
      // Check if label exists in collected labels
      if (this.labels.has(label.value)) {
        // Use label as function call and throw to break execution flow
        this._emit(`await ${labelName}(); throw "GOTO_${label.value}";`);
      } else {
        // Label not found - emit warning comment
        this._emit(`// GOTO ${label.value} - label not found`);
        this._recordError(
          `GOTO ${label.value}: Label not defined. Make sure label exists as 'labelname:'.`,
        );
      }
    }
  },

_parseGosub() {
    if (this._insideRawCapture) {
      this._rawCaptureContainsJump = true;
    }
    const label = this._consume(TokenType.IDENTIFIER);
    if (label) {
      const labelName = this._resolveLabelName(label.value);
      // Check if label exists
      if (this.labels.has(label.value)) {
        this._emit(`await ${labelName}(); // GOSUB ${label.value}`);
      } else {
        this._emit(
          `await ${labelName}(); // GOSUB ${label.value} (label may be undefined)`,
        );
      }
    }
  },

_parseRandomize() {
    // RANDOMIZE [seed] or RANDOMIZE USING seed
    const isUsing = this._matchKw('USING');
    const seed = this._isStmtEnd() ? '' : this._parseExpr();
    if (!seed) this._emit("_randomize((await _inputItems('Random-number seed (-32768 to 32767)? ', ['i16']))[0]);");
    else this._emit(`_randomize(${seed}${isUsing ? ', true' : ''});`);
  },

_parseDelay() {
    // _DELAY seconds
    const seconds = this._parseExpr();
    this._emit(`await _xWait(${seconds} * 1000);`);
  },

_parseLimit() {
    // _LIMIT fps - Frame rate limiter
    const fps = this._parseExpr();
    this._emit(`await _limit(${fps});`);
  },

_parseFreeImage() {
    // _FREEIMAGE imageId
    const id = this._parseExpr();
    this._emit(`_runtime.freeimage?.(${id});`);
  },

_parseMouseShow() {
    // _MOUSESHOW [style]
    let style = '"default"';
    if (!this._isStmtEnd()) {
      style = this._parseExpr();
    }
    this._emit(`_runtime.mouseshow?.(${style});`);
  },

_parseSndPlay() {
    // _SNDPLAY sid
    const sid = this._parseExpr();
    this._emit(`_runtime.sndplay?.(${sid});`);
  },

_parseSndLoop() {
    // _SNDLOOP sid
    const sid = this._parseExpr();
    this._emit(`_runtime.sndloop?.(${sid});`);
  },

_parseSndClose() {
    // _SNDCLOSE sid
    const sid = this._parseExpr();
    this._emit(`_runtime.sndclose?.(${sid});`);
  },

_parseSndRaw() {
    const left = this._parseExpr();
    let right = left;
    if (this._matchPunc(',')) {
      right = this._parseExpr();
    }
    this._emit(`_sndraw(${left}, ${right});`);
  },

_parseDefFn() {
    const header = this._parseDefFnHeader();
    if (header) this._parseDefFnExpression(header);
  },

  /** `DEF FNname(params)`, up to the `=` or the end of the line. */
  _parseDefFnHeader() {
    // Skip FN keyword if present
    this._matchKw('FN');
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) return null;

    // `DEF FNA(x)` reaches us as one name, `DEF FN A(x)` as two.
    const name = /^FN/i.test(id.value) ? id.value : `FN${id.value}`;
    const storageName = this._resolveStorageName(name);
    const params = this._parseProcedureParameterList();
    const args = params.map((param) => param.name);
    const argStorageNames = args.map((argName) => this._plainStorageName(argName));
    return { name, storageName, params, args, argStorageNames };
  },

  /** `= expression` of a DEF FN on one line. */
  _parseDefFnExpression({ storageName, args, argStorageNames }) {
    this._consumeOp('=');
    // Like a label, the expression sees the variables around it.
    this._enterScope('label');
    args.forEach((argName, index) => {
      this._addVar(argName);
      this._setStorageOverride(argName, argStorageNames[index]);
    });
    const expr = this._parseExpr();
    this._exitScope();

    this._emitDeclaration(`var ${storageName} = async (${argStorageNames.join(', ')}) => ${expr};`);
  },

_parseDefSeg() {
    if (this._matchOp('=')) {
      const segment = this._parseExpr();
      this._emit(`_defSeg(${segment});`);
      return;
    }

    this._emit('_defSeg();');
  },

_parseCommon() {
    // COMMON shares variables with a CHAINed program, or SHARED with the SUBs.
    return this._parseDim({ forceShared: this._matchKw('SHARED'), isCommon: true });
  },

_parseStatic() {
    // In the module every variable is static.
    if (!this.currentProcedure) return this._parseDim();

    const commonType = this._matchKw('AS') ? this._parseTypeSpec('') : null;
    do {
      const id = this._consume(TokenType.IDENTIFIER);
      if (!id) break;

      const name = id.value;
      const dimensions = this._parseOptionalDimensions();
      const typeSpec = commonType || this._parseDeclaredTypeSpec(name);
      const metadata = this._getTypeMetadata(typeSpec, dimensions.length > 0);
      const storageName = `${this.currentProcedure.staticStore}[${JSON.stringify(name)}]`;

      this._addVar(name);
      this._setStorageOverride(name, storageName);
      if (metadata) this._setVarMetadata(name, metadata);

      const initializer =
        dimensions.length > 0
          ? this._markDynamic(this._makeArrayExpression(typeSpec, dimensions), !this.currentProcedure.isStatic)
          : this._getTypeInitializer(typeSpec, false);

      this._emit(
        `if (!Object.prototype.hasOwnProperty.call(${this.currentProcedure.staticStore}, "${name}")) ${storageName} = ${initializer};`,
      );
    } while (this._matchPunc(','));
  },

_writeItem(value) {
    return this._isNumberType(this.exprType)
      ? this._numberText(value, this.exprType, '_qbBare')
      : `_writeQuoted(${value})`;
  },

_parseWrite() {
    // WRITE [#filenum,] expr, expr, ...
    // QB64: strings are quoted, numbers are bare, comma-separated (CSV)
    if (this._matchPunc('#')) {
      const fileNum = this._parseExpr();
      this._matchPunc(',');
      const parts = [];
      while (!this._isStmtEnd()) {
        const expr = this._parseExpr();
        // Wrap strings in quotes, numbers bare — matches QB64 WRITE # format
        parts.push(this._writeItem(expr));
        this._matchPunc(',');
      }
      const joined = parts.length > 0 ? `[${parts.join(', ')}].join(',')` : '""';
      this._emit(`await _writeFileLine(${fileNum}, ${joined});`);
    } else {
      const parts = [];
      while (!this._isStmtEnd()) {
        const expr = this._parseExpr();
        parts.push(this._writeItem(expr));
        this._matchPunc(',');
      }
      const line = parts.length > 0 ? `[${parts.join(', ')}].join(',')` : '""';
      this._emit(`_print(${line}, true);`);
    }
  },

_parseLsetStatement() {
    return this._parseAlignedStringAssignment('_lset');
  },

_parseRsetStatement() {
    return this._parseAlignedStringAssignment('_rset');
  },

_parseAlignedStringAssignment(helperName) {
    const target = this._parseAssignableTarget({
      contextLabel: 'string alignment statement',
    });

    this._consumeOp('=');
    const value = this._parseExpr();
    const lengthExpr =
      target.metadata?.kind === 'fixedString'
        ? target.metadata.length
        : `String(${target.targetExpr} ?? "").length`;

    this._emitFieldChange(
      `${target.targetExpr} = ${this._wrapAssignmentValue(
        target.name,
        `${helperName}(${value}, ${lengthExpr})`,
        target.wrapOptions,
      )};`,
    );
  },

/** LSET, RSET and MID$ change a variable of FIELD inside the record. */
_emitFieldChange(code) {
    this._emit(this.usesFields ? `_fieldsChanged(false); ${code} _fieldsChanged(true);` : code);
  },

_parseOut() {
    const port = this._parseExpr();
    this._matchPunc(',');
    const value = this._parseExpr();
    this._emit(`_out(${port}, ${value});`);
  },

_parseWait() {
    const port = this._parseExpr();
    this._matchPunc(',');
    const andVal = this._parseExpr();
    let xorVal = '0';
    if (this._matchPunc(',')) {
      xorVal = this._parseExpr();
    }
    this._emit(`await _wait(${port}, ${andVal}, ${xorVal});`);
  },

_parsePoke() {
    // POKE address, value - memory write (stub)
    const addr = this._parseExpr();
    this._matchPunc(',');
    const value = this._parseExpr();
    this._emit(`_poke(${addr}, ${value});`);
  },

_parseRun() {
    // RUN [program] - restart or run another program
    const token = this._peek();
    const isLabel = token?.type === TokenType.NUMBER ||
      (token?.type === TokenType.IDENTIFIER && !token.value.endsWith('$') && !this._hasVar(token.value));
    if (isLabel) {
      this._advance();
      this._emit(`throw {type: "RUN", restart: true, label: ${JSON.stringify(String(token.value))}};`);
    } else if (!this._isStmtEnd()) {
      const prog = this._parseExpr();
      this._emit(`await _qbRunProgram("RUN", ${prog});`);
    } else {
      this._emit('throw {type: "RUN", restart: true};');
    }
  },

_parseChain() {
    // CHAIN program
    const prog = this._parseExpr();
    this._emit(`await _qbRunProgram("CHAIN", ${prog});`);
  },

/** CALL INTERRUPT(number, in, out): interrupt 33h is the mouse driver. */
_parseInterrupt() {
    this._advance();
    this._matchPunc('(');
    const number = this._parseExpr();
    this._matchPunc(',');
    const source = this._parseAssignableTarget({ contextLabel: 'CALL INTERRUPT' });
    this._matchPunc(',');
    const target = this._parseAssignableTarget({ contextLabel: 'CALL INTERRUPT' });
    this._matchPunc(')');
    this._emit(`_xInterrupt(${number}, ${source.targetExpr}, ${target.targetExpr});`);
  },

/** Machine code cannot run here: the call is error 73. */
_parseCallAbsolute() {
    this._advance();
    this._recordCompatibilityWarning('CALL ABSOLUTE', 'Machine code cannot run. The call gives error 73.');
    this._parseHostArguments();
    this._emit('throw _qbMakeRuntimeError(73, undefined, _currentSourceLine);');
  },

_parseShell() {
    // SHELL [_DONTWAIT] [_HIDE] [command]
    let isBackground = false;
    for (;;) {
      if (this._matchWord('_DONTWAIT') || this._matchWord('DONTWAIT')) isBackground = true;
      else if (!this._matchWord('_HIDE') && !this._matchWord('HIDE')) break;
    }
    if (!this._isStmtEnd()) {
      const cmd = this._parseExpr();
      this._emit(`await _shell(${cmd}${isBackground ? ', true' : ''});`);
    } else {
      this._emit('await _shell();');
    }
  },

_parseTitle() {
    const title = this._parseExpr();
    this._emit(`if (typeof document !== "undefined") document.title = ${title}; else _xTitleText = ${title};`);
  },

_parseIcon() {
    // _ICON [handle]
    if (!this._isStmtEnd()) {
      const handle = this._parseExpr();
      this._emit(`_runtime.icon?.(${handle});`);
    } else {
      this._emit('_runtime.icon?.();');
    }
  },

_parseScreenIcon() {
    // _SCREENICON [handle]
    this._recordCompatibilityWarning(
      '_SCREENICON',
      'It only runs when the host runtime exposes screenicon().',
    );
    if (!this._isStmtEnd()) {
      const handle = this._parseExpr();
      this._emit(`_runtime.screenicon?.(${handle});`);
    } else {
      this._emit('_runtime.screenicon?.();');
    }
  },

_parseDest() {
    // _DEST imageHandle
    const handle = this._parseExpr();
    this._emit(`_dest(${handle});`);
  },

_parseSource() {
    // _SOURCE imageHandle
    const handle = this._parseExpr();
    this._emit(`_source(${handle});`);
  },

  _parseFont() {
    // _FONT fontHandle [, imageHandle]
    const font = this._parseExpr();
    let img = 'undefined';
    if (this._matchPunc(',')) {
      img = this._parseExpr();
    }
    this._emit(`_font(${font}, ${img});`);
  },

_parseSndStop() {
    // _SNDSTOP handle
    const handle = this._parseExpr();
    this._emit(`_runtime.sndstop?.(${handle});`);
  },

_parseSndVol() {
    // _SNDVOL handle, volume
    const handle = this._parseExpr();
    this._matchPunc(',');
    const vol = this._parseExpr();
    this._emit(`_runtime.sndvol?.(${handle}, ${vol});`);
  },

_parseSndPause() {
    // _SNDPAUSE handle
    const handle = this._parseExpr();
    this._emit(`_runtime.sndpause?.(${handle});`);
  },

_parseSndSetPos() {
    // _SNDSETPOS handle, position
    const handle = this._parseExpr();
    this._matchPunc(',');
    const pos = this._parseExpr();
    this._emit(`_runtime.sndsetpos?.(${handle}, ${pos});`);
  },

_parseMemFree() {
    // _MEMFREE memblock
    const mem = this._parseExpr();
    this._emit(`_memfree(${mem});`);
  },

_parseMemGet() {
    // _MEMGET memblock, offset, target
    const mem = this._parseExpr();
    this._matchPunc(',');
    const off = this._parseExpr();
    this._matchPunc(',');
    const target = this._parseAssignableTarget({
      contextLabel: '_MEMGET target',
    });
    const spec =
      typeof this._metadataToRuntimeLiteral === 'function' && target?.metadata
        ? this._metadataToRuntimeLiteral(target.metadata)
        : 'undefined';
    const valueExpr = `_memget(${mem}, ${off}, ${spec}, ${target.targetExpr})`;
    this._emit(
      `${target.targetExpr} = ${this._wrapAssignmentValue(
        target.name,
        valueExpr,
        target.wrapOptions,
      )};`,
    );
  },

_parseMemPut() {
    // _MEMPUT memblock, offset, source
    const mem = this._parseExpr();
    this._matchPunc(',');
    const off = this._parseExpr();
    this._matchPunc(',');
    const start = this.pos;
    const source = this._check(TokenType.IDENTIFIER)
      ? this._parseValueReference({ contextLabel: '_MEMPUT source' })
      : null;
    if (!source || !this._isStmtEnd()) {
      this.pos = start;
      const value = this._parseExpr();
      this._emit(`_memput(${mem}, ${off}, ${value}, ${this._parseAsTypeLiteral()});`);
      return;
    }
    const spec =
      typeof this._metadataToRuntimeLiteral === 'function' && source?.metadata
        ? this._metadataToRuntimeLiteral(source.metadata)
        : 'undefined';
    this._emit(`_memput(${mem}, ${off}, ${source.expr}, ${spec});`);
  },

/** `AS LONG` after a value, or the type that the value has by itself. */
_parseAsTypeLiteral() {
    const type = this.exprType;
    if (this._matchKw('AS')) return this._typeSpecToRuntimeLiteral(this._parseTypeSpec(''));
    if (!type || type.name === 'str') return '{ kind: "string" }';
    const typeName = { i16: 'INTEGER', i32: 'LONG', i64: '_INTEGER64', f32: 'SINGLE' }[type.name] || 'DOUBLE';
    return `{ kind: "scalar", typeName: "${typeName}" }`;
  },

/** `_MEMGET(block, offset, type)` */
_parseMemGetValue() {
    const mem = this._parseExpr();
    this._matchPunc(',');
    const off = this._parseExpr();
    this._matchPunc(',');
    const spec = this._parseTypeSpec('');
    this._matchPunc(')');
    this.memGetType = this._typeOfMetadata(this._getTypeMetadata(spec));
    return `_memget(${mem}, ${off}, ${this._typeSpecToRuntimeLiteral(spec)})`;
  },

_parseMemCopy() {
    // _MEMCOPY src, srcOffset, bytes TO dst, dstOffset
    const src = this._parseExpr();
    this._matchPunc(',');
    const srcOff = this._parseExpr();
    this._matchPunc(',');
    const bytes = this._parseExpr();
    this._matchKw('TO');
    const dst = this._parseExpr();
    this._matchPunc(',');
    const dstOff = this._parseExpr();
    this._emit(`_memcopy(${src}, ${srcOff}, ${bytes}, ${dst}, ${dstOff});`);
  },

_parseMemFill() {
    // _MEMFILL mem, offset, bytes, value
    const mem = this._parseExpr();
    this._matchPunc(',');
    const off = this._parseExpr();
    this._matchPunc(',');
    const bytes = this._parseExpr();
    this._matchPunc(',');
    const val = this._parseExpr();
    const hasType = this._checkKw('AS') || !this.exprType?.isConst;
    this._emit(`_memfill(${mem}, ${off}, ${bytes}, ${val}${hasType ? `, ${this._parseAsTypeLiteral()}` : ''});`);
  },

_parseKeyClear() {
    this._emit(`_xKeyClear(${this._isStmtEnd() ? '' : this._parseExpr()});`);
  },

_parseClipboard() {
    // _CLIPBOARD = text$
    this._matchOp('=');
    const text = this._parseExpr();
    this._emit(
      this.target === 'web' ? `await _runtime.clipboard?.(${text});` : `_xClipboardText = String(${text});`,
    );
  },

_parseSetAlpha() {
    // _SETALPHA alpha [, [startColor TO] color] [, imageHandle]
    const alpha = this._parseExpr();
    const values = ['undefined', 'undefined', 'undefined', 'undefined'];
    if (this._matchPunc(',')) {
      const first = this._parseOptionalExpr();
      if (this._matchKw('TO')) {
        values[1] = first;
        values[2] = this._parseExpr();
      } else {
        values[0] = first;
      }
      if (this._matchPunc(',')) values[3] = this._parseExpr();
    }
    this._emit(`_setAlpha(${[alpha, ...values].join(', ')});`);
  },

_parseClearColor() {
    // _CLEARCOLOR {color|_NONE} [, imageHandle]
    const color = this._matchWord('_NONE') ? '"_NONE"' : this._parseExpr();
    let img = 'undefined';
    if (this._matchPunc(',')) {
      img = this._parseExpr();
    }
    this._emit(`_clearColor(${color}, ${img});`);
  },

_parseMouseMove() {
    // _MOUSEMOVE x, y
    const x = this._parseExpr();
    this._matchPunc(',');
    const y = this._parseExpr();
    this._recordCompatibilityWarning(
      '_MOUSEMOVE',
      'Browsers and VS Code webviews do not allow programmatic pointer movement.',
    );
    this._emit(
      `// _MOUSEMOVE ${x}, ${y} - cannot programmatically move mouse in browsers`,
    );
  },

_parseResume() {
    if (this._matchKw('NEXT')) {
      this._emit('// RESUME NEXT');
    } else if (
      this._check(TokenType.NUMBER) ||
      this._check(TokenType.IDENTIFIER)
    ) {
      const label = this._advance().value;
      this._emit(`// RESUME ${label}`);
    } else {
      this._emit('// RESUME');
    }
  },

_parseError() {
    const errNum = this._parseExpr();
    this._emit(`throw _qbMakeRuntimeError(${errNum}, undefined, _currentSourceLine);`);
  },

_parseClear() {
    while (!this._isStmtEnd()) this._advance(); // the sizes of old memory areas
    this._emit('await _clear();');
    this._emit(CLEAR_MARK);
  },

/** `ON`, `OFF`, `STOP` or `FREE` after TIMER(1), KEY(1) or STRIG(0). */
_parseEventControl(source) {
    let id = 'undefined';
    if (this._matchPunc('(')) {
      if (!this._checkPunc(')')) id = this._parseExpr();
      this._matchPunc(')');
    }
    const state = ['ON', 'OFF', 'STOP', 'FREE'].find((word) => this._matchKw(word) || this._matchWord(word));
    if (state) this._emit(`_xEventControl("${source}", ${id}, "${state}");`);
    return Boolean(state);
  },

_parseKey() {
    // KEY n, string$; KEY(n) ON; KEY ON, KEY OFF and KEY LIST show the keys
    if (this._checkPunc('(')) {
      this._parseEventControl('KEY');
    } else if (this._matchKw('ON') || this._matchKw('OFF')) {
      this._emit(`_xShowKeys(${this._prev().value === 'ON'});`);
    } else if (this._matchWord('LIST')) {
      this._emit('_xListKeys();');
    } else {
      const keyNum = this._parseExpr();
      this._matchPunc(',');
      this._emit(`_xSoftKey(${keyNum}, ${this._parseExpr()});`);
    }
  },

_parseStrig() {
    this._parseEventControl('STRIG');
  },

_parseTimer() {
    this._parseEventControl('TIMER');
  },

_parseEnviron() {
    // ENVIRON string$ or ENVIRON "name=value"
    if (!this._isStmtEnd()) {
      const envStr = this._parseExpr();
      this._emit(`_environ(${envStr});`);
    }
  },

_parseDate$() {
    // DATE$ = mm-dd-yyyy
    if (this._matchOp('=')) {
      const dateStr = this._parseExpr();
      this._emit(`_xSetClock(${dateStr});`);
    } else {
      this._emit('_date$');
    }
  },

_parseTime$() {
    // TIME$ = hh:mm:ss
    if (this._matchOp('=')) {
      const timeStr = this._parseExpr();
      this._emit(`_xSetClock(undefined, ${timeStr});`);
    } else {
      this._emit('_time$');
    }
  },

_parseConsole() {
    // _CONSOLE ON/OFF
    let mode = 'ON';
    if (this._check(TokenType.IDENTIFIER) || this._check(TokenType.KEYWORD)) {
      const value = String(this._peek()?.value || '').toUpperCase();
      if (value === 'OFF' || value === 'ON') {
        mode = value;
        this._advance();
      }
    }
    this._emit(`_console(${JSON.stringify(mode)});`);
  },

_parseConsoleTitle() {
    // _CONSOLETITLE title$
    const title = this._parseExpr();
    this._emit(`_consoletitle(${title});`);
  },

_parseScreenHide() {
    // _SCREENHIDE
    this._emit('_runtime.screenhide?.();');
  },

_parseScreenShow() {
    // _SCREENSHOW
    this._emit('_runtime.screenshow?.();');
  },

_parseShellHide() {
    return this._parseShell();
  },

_parseAcceptFileDrop() {
    // _ACCEPTFILEDROP ON/OFF
    let mode = 'ON';
    if (this._check(TokenType.IDENTIFIER) || this._check(TokenType.KEYWORD)) {
      const value = String(this._peek()?.value || '').toUpperCase();
      if (value === 'OFF' || value === 'ON') {
        mode = value;
        this._advance();
      }
    }
    this._emit(`_acceptfiledrop(${JSON.stringify(mode)});`);
  },

_parseNewImage() {
    // _NEWIMAGE(width, height, mode) or _NEWIMAGE(array, mode)
    const width = this._parseExpr();
    this._matchPunc(',');
    const height = this._parseExpr();
    this._matchPunc(',');
    const mode = this._parseExpr();
    this._emit(`_newimage(${width}, ${height}, ${mode});`);
  },

_parseLoadImage() {
    // _LOADIMAGE(filename$) or _LOADIMAGE(filename$, mode)
    const filename = this._parseExpr();
    let mode = '32';
    if (this._matchPunc(',')) {
      mode = this._parseExpr();
    }
    this._emit(`await _loadimage(${filename}, ${mode});`);
  },

_parseCopyImage() {
    // _COPYIMAGE(imageHandle)
    const handle = this._parseExpr();
    this._emit(`_copyimage(${handle});`);
  },

_parseSndOpen() {
    // _SNDOPEN(filename$) or _SNDOPEN(filename$, flags)
    const filename = this._parseExpr();
    let flags = '0';
    if (this._matchPunc(',')) {
      flags = this._parseExpr();
    }
    this._emit(`_sndopen(${filename}, ${flags});`);
  },

_parseSndPlayFile() {
    // _SNDPLAYFILE(filename$, volume)
    const filename = this._parseExpr();
    this._matchPunc(',');
    const volume = this._parseExpr();
    this._emit(`_sndplayfile(${filename}, ${volume});`);
  },

_parseSndGetPos() {
    // _SNDGETPOS(handle)
    const handle = this._parseExpr();
    this._emit(`_sndgetpos(${handle});`);
  },

_parseSndLen() {
    // _SNDLEN(handle)
    const handle = this._parseExpr();
    this._emit(`_sndlen(${handle});`);
  },

_parseSndPlaying() {
    // _SNDPLAYING(handle)
    const handle = this._parseExpr();
    this._emit(`_sndplaying(${handle});`);
  },

_parseMouseWheel() {
    // _MOUSEWHEEL
    this._emit('_mousewheel();');
  },

_parseMouseInput() {
    // _MOUSEINPUT
    this._emit('_mouseinput();');
  },

_parseOpenHost() {
    // _OPENHOST("TCP")
    const protocol = this._parseExpr();
    this._emit(`_openhost(${protocol});`);
  },

_parseOpenClient() {
    // _OPENCLIENT("TCP", address$)
    const protocol = this._parseExpr();
    this._matchPunc(',');
    const address = this._parseExpr();
    this._emit(`_openclient(${protocol}, ${address});`);
  },

_parseOpenConnection() {
    // _OPENCONNECTION(handle)
    const handle = this._parseExpr();
    this._emit(`_openconnection(${handle});`);
  },

_parseKeyDown() {
    // _KEYDOWN(code)
    const code = this._parseExpr();
    this._emit(`_keydown(${code});`);
  },

_parseKeyHit() {
    // _KEYHIT
    this._emit('_keyhit();');
  },

_parseResize() {
    // _RESIZE ON or OFF, then _STRETCH or _SMOOTH: what happens to the picture.
    let mode = 'ON';
    if (this._matchKw('OFF')) {
      mode = 'OFF';
    } else if (this._matchKw('ON')) {
      mode = 'ON';
    } else if (this._check(TokenType.IDENTIFIER)) {
      const value = String(this._peek()?.value || '').toUpperCase();
      if (value === 'STRETCH' || value === 'SMOOTH' || value === 'ON') {
        mode = value;
        this._advance();
      }
    }
    if (this._matchPunc(',')) this._advance();
    this._emit(`_resize(${JSON.stringify(mode)});`);
  },

_parseOnStatement() {
    if (this._insideRawCapture) {
      this._rawCaptureContainsJump = true;
    }
    // ON expr GOTO/GOSUB label1, label2, ...
    const expr = this._parseExpr();

    if (this._matchKw('GOTO')) {
      const labels = [];
      do {
        const label = this._consume(TokenType.IDENTIFIER);
        if (label) labels.push(label.value);
      } while (this._matchPunc(','));

      this._emit(`// ON ${expr} GOTO ${labels.join(', ')} (limited support)`);
      this._recordError(
        'ON...GOTO not fully supported in JS transpiler. Use QB64 mode.',
      );
    } else if (this._matchKw('GOSUB')) {
      const labels = [];
      do {
        const label = this._consume(TokenType.IDENTIFIER);
        if (label) labels.push(label.value);
      } while (this._matchPunc(','));

      this._emit(
        `{ const _on_idx = ${expr}; if (_on_idx >= 1 && _on_idx <= ${labels.length}) { await [${labels.join(', ')}][_on_idx - 1](); } }`,
      );
    } else if (this._matchKw('ERROR')) {
      // ON ERROR GOTO label
      if (this._matchKw('GOTO')) {
        const label = this._consume(TokenType.IDENTIFIER);
        if (label && label.value !== '0') {
          this._emit(
            `// ON ERROR GOTO ${label.value} (error handling limited in JS)`,
          );
        } else {
          this._emit('// ON ERROR GOTO 0 - disable error handling');
        }
      } else if (this._matchKw('RESUME')) {
        this._matchKw('NEXT');
        this._emit('// ON ERROR RESUME NEXT');
      }
    }
  },


};
