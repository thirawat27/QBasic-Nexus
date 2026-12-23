// Auto-extracted Mixin
'use strict';

const { TokenType } = require('../constants');

function appendNodes(target, nodes) {
  if (!nodes) return;
  if (Array.isArray(nodes)) {
    for (const node of nodes) {
      if (node) target.push(node);
    }
    return;
  }
  target.push(nodes);
}

function normalizeNodes(nodes) {
  if (!nodes) return [];
  return Array.isArray(nodes) ? nodes.filter(Boolean) : [nodes];
}

function stateLiteral(target) {
  return JSON.stringify(String(target));
}

function joinConditions(conditions) {
  if (!conditions || conditions.length === 0) {
    return 'false';
  }

  return conditions.length === 1
    ? conditions[0]
    : `(${conditions.join(' || ')})`;
}

function cloneLoopContext(context, extra) {
  return {
    ...context,
    loops: [...(context.loops || []), extra],
  };
}

function findLoopTarget(context, targetKind, field) {
  const loops = context?.loops || [];

  for (let index = loops.length - 1; index >= 0; index--) {
    const loop = loops[index];
    if (!targetKind || loop.kind === targetKind) {
      return loop[field];
    }
  }

  return null;
}

const AST_STATEMENT_DISPATCH = Object.freeze({
  IF: (parser, context) => parser._parseAstIf(context),
  FOR: (parser, context) => parser._parseAstFor(context),
  NEXT: (parser) =>
    parser._parseAstUnexpectedTerminator(
      'Unexpected NEXT without a matching FOR block.',
    ),
  DO: (parser, context) => parser._parseAstDo(context),
  LOOP: (parser) =>
    parser._parseAstUnexpectedTerminator(
      'Unexpected LOOP without a matching DO block.',
    ),
  WHILE: (parser, context) => parser._parseAstWhile(context),
  WEND: (parser) =>
    parser._parseAstUnexpectedTerminator(
      'Unexpected WEND without a matching WHILE block.',
    ),
  SELECT: (parser, context) => parser._parseAstSelect(context),
  CASE: (parser) =>
    parser._parseAstUnexpectedTerminator(
      'Unexpected CASE outside a SELECT CASE block.',
    ),
  ELSEIF: (parser) =>
    parser._parseAstUnexpectedTerminator(
      'Unexpected ELSEIF without a matching IF block.',
    ),
  ELSE: (parser) =>
    parser._parseAstUnexpectedTerminator(
      'Unexpected ELSE without a matching IF block.',
    ),
  EXIT: (parser, context) => parser._parseAstExit(context),
  CONTINUE: (parser) => ({ kind: 'Continue', ...parser._astLoc() }),
  _CONTINUE: (parser) => ({ kind: 'Continue', ...parser._astLoc() }),
  ON: (parser, context) => parser._parseAstOnStatement(context),
  GOTO: (parser) => parser._parseAstGoto(),
  GOSUB: (parser) => parser._parseAstGosub(),
  ERROR: (parser) => parser._parseAstError(),
  RESUME: (parser) => parser._parseAstResume(),
  RETURN: (parser) => ({ kind: 'Return', ...parser._astLoc() }),
  SUB: (parser) => parser._parseAstProcedure('SUB'),
  FUNCTION: (parser) => parser._parseAstProcedure('FUNCTION'),
  STOP: (parser) => ({ kind: 'Terminate', reason: 'STOP', ...parser._astLoc() }),
  SYSTEM: (parser) => ({ kind: 'Terminate', reason: 'SYSTEM', ...parser._astLoc() }),
  END: (parser, context) => parser._parseAstEnd(context),
  CLS: (parser) => parser._parseAstEmitLines(['_cls();']),
  LOCATE: (parser) => parser._parseAstEmitStatement('_parseLocate'),
  COLOR: (parser) => parser._parseAstEmitStatement('_parseColor'),
  SCREEN: (parser) => parser._parseAstEmitStatement('_parseScreen'),
  WIDTH: (parser) => parser._parseAstEmitStatement('_parseWidth'),
  CIRCLE: (parser) => parser._parseAstEmitStatement('_parseCircle'),
  PSET: (parser) => parser._parseAstEmitStatement('_parsePset'),
  PRESET: (parser) => parser._parseAstEmitStatement('_parsePreset'),
  PAINT: (parser) => parser._parseAstEmitStatement('_parsePaint'),
  DRAW: (parser) => parser._parseAstEmitStatement('_parseDraw'),
  VIEW: (parser) => parser._parseAstEmitStatement('_parseView'),
  WINDOW: (parser) => parser._parseAstEmitStatement('_parseWindow'),
  PALETTE: (parser) => parser._parseAstEmitStatement('_parsePalette'),
  PCOPY: (parser) => parser._parseAstEmitStatement('_parsePcopy'),
  BEEP: (parser) => parser._parseAstEmitLines(['await _beep();']),
  SOUND: (parser) => parser._parseAstEmitStatement('_parseSound'),
  PLAY: (parser) => parser._parseAstEmitStatement('_parsePlay'),
  SLEEP: (parser) => parser._parseAstEmitStatement('_parseSleep'),
  _DELAY: (parser) => parser._parseAstEmitStatement('_parseDelay'),
  _LIMIT: (parser) => parser._parseAstEmitStatement('_parseLimit'),
  _FULLSCREEN: (parser) => parser._parseAstEmitStatement('_parseFullscreen'),
  _TITLE: (parser) => parser._parseAstEmitStatement('_parseTitle'),
  _SCREENMOVE: (parser) => parser._parseAstEmitStatement('_parseScreenMove'),
  _SCREENICON: (parser) => parser._parseAstEmitStatement('_parseScreenIcon'),
  _SCREENHIDE: (parser) => parser._parseAstEmitStatement('_parseScreenHide'),
  _SCREENSHOW: (parser) => parser._parseAstEmitStatement('_parseScreenShow'),
  _ICON: (parser) => parser._parseAstEmitStatement('_parseIcon'),
  _DEST: (parser) => parser._parseAstEmitStatement('_parseDest'),
  _SOURCE: (parser) => parser._parseAstEmitStatement('_parseSource'),
  _FONT: (parser) => parser._parseAstEmitStatement('_parseFont'),
  _PUTIMAGE: (parser) => parser._parseAstEmitStatement('_parsePutImage'),
  _PRINTSTRING: (parser) => parser._parseAstEmitStatement('_parsePrintString'),
  _FREEIMAGE: (parser) => parser._parseAstEmitStatement('_parseFreeImage'),
  _MEMGET: (parser) => parser._parseAstEmitStatement('_parseMemGet'),
  _MEMPUT: (parser) => parser._parseAstEmitStatement('_parseMemPut'),
  _MEMFREE: (parser) => parser._parseAstEmitStatement('_parseMemFree'),
  _MEMCOPY: (parser) => parser._parseAstEmitStatement('_parseMemCopy'),
  _MEMFILL: (parser) => parser._parseAstEmitStatement('_parseMemFill'),
  _SETALPHA: (parser) => parser._parseAstEmitStatement('_parseSetAlpha'),
  _CLEARCOLOR: (parser) => parser._parseAstEmitStatement('_parseClearColor'),
  _AUTODISPLAY: (parser) =>
    parser._parseAstEmitLines(['// _AUTODISPLAY - default in web']),
  _MOUSEHIDE: (parser) => parser._parseAstEmitLines(['_runtime.mousehide?.();']),
  _MOUSESHOW: (parser) => parser._parseAstEmitStatement('_parseMouseShow'),
  _MOUSEMOVE: (parser) => parser._parseAstEmitStatement('_parseMouseMove'),
  _KEYCLEAR: (parser) => parser._parseAstEmitLines(['_runtime.keyclear?.();']),
  _DISPLAY: (parser) => parser._parseAstEmitLines(['_runtime.display?.();']),
  PRINT: (parser) => parser._parseAstEmitStatement('_parsePrint'),
  INPUT: (parser) => parser._parseAstEmitStatement('_parseInput'),
  OPTION: (parser) => parser._parseAstEmitStatement('_parseOption'),
  GET(parser) {
    return parser._peek()?.type === TokenType.PUNCTUATION && parser._peek()?.value === '#'
      ? parser._parseAstEmitStatement('_parseGetFile')
      : parser._parseAstEmitStatement('_parseGet');
  },
  PUT(parser) {
    return parser._peek()?.type === TokenType.PUNCTUATION && parser._peek()?.value === '#'
      ? parser._parseAstEmitStatement('_parsePutFile')
      : parser._parseAstEmitStatement('_parsePut');
  },
  LINE(parser) {
    if (parser._matchKw('INPUT')) {
      return parser._parseAstEmitStatement('_parseLineInput');
    }
    return parser._parseAstEmitStatement('_parseLine');
  },
  DATA: (parser) => parser._parseAstEmitStatement('_parseData'),
  READ: (parser) => parser._parseAstEmitStatement('_parseRead'),
  RESTORE: (parser) => parser._parseAstEmitStatement('_parseRestore'),
  OPEN: (parser) => parser._parseAstEmitStatement('_parseOpen'),
  CLOSE: (parser) => parser._parseAstEmitStatement('_parseClose'),
  FIELD: (parser) => parser._parseAstEmitStatement('_parseField'),
  FILES: (parser) => parser._parseAstEmitStatement('_parseFiles'),
  NAME: (parser) => parser._parseAstEmitStatement('_parseName'),
  KILL: (parser) => parser._parseAstEmitStatement('_parseKill'),
  MKDIR: (parser) => parser._parseAstEmitStatement('_parseMkdir'),
  RMDIR: (parser) => parser._parseAstEmitStatement('_parseRmdir'),
  CHDIR: (parser) => parser._parseAstEmitStatement('_parseChdir'),
  SEEK: (parser) => parser._parseAstEmitStatement('_parseSeek'),
  LOCK: (parser) => parser._parseAstEmitStatement('_parseLock'),
  UNLOCK: (parser) => parser._parseAstEmitStatement('_parseUnlock'),
  RESET: (parser) => parser._parseAstEmitLines(['await _resetFiles();']),
  WRITE: (parser) => parser._parseAstEmitStatement('_parseWrite'),
  RANDOMIZE: (parser) => parser._parseAstEmitStatement('_parseRandomize'),
  OUT: (parser) => parser._parseAstEmitStatement('_parseOut'),
  WAIT: (parser) => parser._parseAstEmitStatement('_parseWait'),
  POKE: (parser) => parser._parseAstEmitStatement('_parsePoke'),
  LSET: (parser) => parser._parseAstEmitStatement('_parseLsetStatement'),
  RSET: (parser) => parser._parseAstEmitStatement('_parseRsetStatement'),
  'MID$': (parser) => parser._parseAstEmitStatement('_parseMidAssignment'),
  RUN: (parser) => parser._parseAstEmitStatement('_parseRun', { unconditional: true }),
  CHAIN: (parser) => parser._parseAstEmitStatement('_parseChain', { unconditional: true }),
  SHELL: (parser) => parser._parseAstEmitStatement('_parseShell'),
  _SHELL: (parser) => parser._parseAstEmitStatement('_parseShell'),
  DEF(parser) {
    if (parser._matchKw('SEG')) {
      return parser._parseAstEmitStatement('_parseDefSeg');
    }
    return parser._parseAstDefFn();
  },
});

// First line of every loop: a program that waits for a key must let the key in.
const LOOP_YIELD = 'if (_qbShouldYield()) await _qbYield();';

class TrampolineBuilder {
  constructor(parser, body, context = {}) {
    this.parser = parser;
    this.body = body;
    this.context = context;
    this.states = [];
    this.labelTargets = new Map();
    this.nextStateId = 0;
  }

  build() {
    const endState = '__body_end__';
    const entryState = this._compileSequence(
      this.body.statements,
      endState,
      {
        bodyEndState: endState,
        loops: [],
      },
    );

    return {
      entryState,
      endState,
      states: this.states,
      labelTargets: this.labelTargets,
    };
  }

  _newStateId(prefix = 'state') {
    this.nextStateId++;
    return `__${prefix}_${this.nextStateId}__`;
  }

  _pushState(state) {
    this.states.push(state);
    return state.id;
  }

  _compileSequence(statements, nextState, context) {
    let currentNext = nextState;

    for (let index = statements.length - 1; index >= 0; index--) {
      const statement = statements[index];
      if (!statement) continue;

      if (statement.kind === 'Label') {
        this.labelTargets.set(statement.name, currentNext);
        continue;
      }

      currentNext = this._compileStatement(statement, currentNext, context);
    }

    return currentNext;
  }

  _compileStatement(statement, nextState, context) {
    switch (statement.kind) {
      case 'Raw':
      case 'Emit':
        return this._pushState({
          id: this._newStateId(statement.kind === 'Emit' ? 'emit' : 'raw'),
          kind: 'raw',
          code: statement.code,
          line: statement.line,
          nextState,
          errorResumeState: nextState,
        });

      case 'Goto':
        return this._pushState({
          id: this._newStateId('goto'),
          kind: 'goto',
          line: statement.line,
          targetLabel: statement.label,
        });

      case 'Gosub':
        return this._pushState({
          id: this._newStateId('gosub'),
          kind: 'gosub',
          line: statement.line,
          targetLabel: statement.label,
          returnState: nextState,
        });

      case 'Return':
        return this._pushState({
          id: this._newStateId('return'),
          kind: 'return',
          line: statement.line,
        });

      case 'RaiseError':
        return this._pushState({
          id: this._newStateId('raise_error'),
          kind: 'raiseError',
          line: statement.line,
          expression: statement.expression,
          errorResumeState: nextState,
        });

      case 'Terminate':
        return this._pushState({
          id: this._newStateId('term'),
          kind: 'term',
          line: statement.line,
        });

      case 'If': {
        const thenEntry = this._compileSequence(
          statement.thenBody,
          nextState,
          context,
        );
        const elseEntry = this._compileSequence(
          statement.elseBody,
          nextState,
          context,
        );

        return this._pushState({
          id: this._newStateId('if'),
          kind: 'branch',
          line: statement.line,
          condition: statement.condition,
          trueState: thenEntry,
          falseState: elseEntry || nextState,
          errorResumeState: nextState,
        });
      }

      case 'Select': {
        let currentState = this._compileSequence(
          statement.elseBody,
          nextState,
          context,
        );

        for (let index = statement.cases.length - 1; index >= 0; index--) {
          const caseClause = statement.cases[index];
          const trueState = this._compileSequence(
            caseClause.body,
            nextState,
            context,
          );

          currentState = this._pushState({
            id: this._newStateId('select'),
            kind: 'branch',
            line: typeof caseClause.line === 'number' ? caseClause.line : statement.line,
            condition: joinConditions(caseClause.conditions),
            trueState,
            falseState: currentState || nextState,
            errorResumeState: nextState,
          });
        }

        return currentState || nextState;
      }

      case 'For': {
        const conditionState = this._newStateId('for_cond');
        const incrementState = this._newStateId('for_inc');
        const bodyEntry = this._compileSequence(
          statement.body,
          incrementState,
          cloneLoopContext(context, {
            kind: 'FOR',
            breakState: nextState,
            continueState: incrementState,
          }),
        );

        this._pushState({
          id: incrementState,
          kind: 'raw',
          code: [`${statement.increment};`],
          line: statement.line,
          nextState: conditionState,
          errorResumeState: nextState,
        });

        this._pushState({
          id: conditionState,
          kind: 'branch',
          line: statement.line,
          condition: `(${statement.step} >= 0) ? ${statement.storageName || statement.variable} <= ${statement.end} : ${statement.storageName || statement.variable} >= ${statement.end}`,
          trueState: bodyEntry,
          falseState: nextState,
          errorResumeState: nextState,
        });

        return this._pushState({
          id: this._newStateId('for_init'),
          kind: 'raw',
          code: [
            `${statement.isDeclared ? '' : 'var '}${statement.storageName || statement.variable} = ${statement.start};`,
          ],
          line: statement.line,
          nextState: conditionState,
          errorResumeState: nextState,
        });
      }

      case 'While': {
        const conditionState = this._newStateId('while_cond');
        const bodyEntry = this._compileSequence(
          statement.body,
          conditionState,
          cloneLoopContext(context, {
            kind: 'WHILE',
            breakState: nextState,
            continueState: conditionState,
          }),
        );

        this._pushState({
          id: conditionState,
          kind: 'branch',
          line: statement.line,
          condition: statement.condition,
          trueState: bodyEntry,
          falseState: nextState,
          errorResumeState: nextState,
        });

        return conditionState;
      }

      case 'DoLoop': {
        if (statement.mode === 'PRETEST') {
          const conditionState = this._newStateId('do_cond');
          const bodyEntry = this._compileSequence(
            statement.body,
            conditionState,
            cloneLoopContext(context, {
              kind: 'DO',
              breakState: nextState,
              continueState: conditionState,
            }),
          );

          this._pushState({
            id: conditionState,
            kind: 'branch',
            line: statement.line,
            condition: statement.negateCondition
              ? `_qbEq(${statement.condition}, 0)`
              : statement.condition,
            trueState: bodyEntry,
            falseState: nextState,
            errorResumeState: nextState,
          });

          return conditionState;
        }

        const postConditionState = this._newStateId('loop_cond');
        const bodyEntry = this._compileSequence(
          statement.body,
          postConditionState,
          cloneLoopContext(context, {
            kind: 'DO',
            breakState: nextState,
            continueState: postConditionState,
          }),
        );

        this._pushState({
          id: postConditionState,
          kind: 'branch',
          line: statement.line,
          condition: statement.condition
            ? (statement.negateCondition
              ? `_qbEq(${statement.condition}, 0)`
              : statement.condition)
            : 'true',
          trueState: bodyEntry,
          falseState: nextState,
          errorResumeState: nextState,
        });

        return bodyEntry;
      }

      case 'Exit': {
        const targetState =
          statement.target === 'SUB' || statement.target === 'FUNCTION'
            ? context.bodyEndState
            : findLoopTarget(
            context,
            statement.target,
            'breakState',
          );

        return this._pushState({
          id: this._newStateId('exit'),
          kind: 'assign',
          line: statement.line,
          nextState: targetState || context.bodyEndState,
        });
      }

      case 'Continue': {
        const targetState = findLoopTarget(context, null, 'continueState');
        return this._pushState({
          id: this._newStateId('continue'),
          kind: 'assign',
          line: statement.line,
          nextState: targetState || nextState,
        });
      }

      case 'OnJump':
        return this._pushState({
          id: this._newStateId('on_jump'),
          kind: 'onJump',
          line: statement.line,
          expression: statement.expression,
          mode: statement.mode,
          labels: [...statement.labels],
          returnState: nextState,
          nextState,
          errorResumeState: nextState,
        });

      case 'OnError':
        return this._pushState({
          id: this._newStateId('on_error'),
          kind: 'onError',
          line: statement.line,
          mode: statement.mode,
          target: statement.target || null,
          targetType: statement.targetType || null,
          nextState,
          code: statement.code || [],
        });

      case 'Resume':
        return this._pushState({
          id: this._newStateId('resume'),
          kind: 'resume',
          line: statement.line,
          mode: statement.mode,
          target: statement.target || null,
          targetType: statement.targetType || null,
          nextState,
        });

      default:
        return this._pushState({
          id: this._newStateId('raw'),
          kind: 'raw',
          code: statement.code || [],
          line: statement.line,
          nextState,
          errorResumeState: nextState,
        });
    }
  }
}

module.exports = {
  _astLoc(token = this._prev()) {
    return {
      line: (token?.line || 1) - 1,
      column: token?.col || 0,
    };
  },

  _reportAstDiagnostic(severity, message, node, category = 'semantic') {
    this.errors.push({
      line: typeof node?.line === 'number' ? node.line : 0,
      column: typeof node?.column === 'number' ? node.column : 0,
      message,
      severity,
      category,
    });
  },

  _hasAstLoop(context, loopKind) {
    const loops = context?.loops || [];
    return loopKind
      ? loops.some((loop) => loop.kind === loopKind)
      : loops.length > 0;
  },

  _peekPendingLoopClosure(kind = null) {
    const pending = this._pendingLoopClosures || [];
    if (pending.length === 0) return null;

    const closure = pending[0];
    if (kind && closure.kind !== kind) {
      return null;
    }

    return closure;
  },

  _consumePendingLoopClosure(kind = null) {
    const closure = this._peekPendingLoopClosure(kind);
    if (!closure) return null;
    this._pendingLoopClosures.shift();
    return closure;
  },

  _queuePendingLoopClosures(kind, tokens) {
    for (const token of tokens || []) {
      if (!token) continue;
      this._pendingLoopClosures.push({
        kind,
        value: token.value,
        line: (token.line || 1) - 1,
        column: token.col || 0,
      });
    }
  },

  _consumeAstRequiredKeyword(keyword, message) {
    if (this._matchKw(keyword)) {
      return true;
    }

    this._reportAstDiagnostic(
      'error',
      message || `Expected ${keyword}.`,
      this._astLoc(this._peek() || this._prev()),
      'syntax',
    );
    return false;
  },

  _consumeAstRequiredKeywordPair(firstKeyword, secondKeyword, message) {
    const next = this.tokens[this.pos + 1];
    if (
      this._checkKw(firstKeyword) &&
      next?.type === TokenType.KEYWORD &&
      next?.value === secondKeyword
    ) {
      this._advance();
      this._advance();
      return true;
    }

    this._reportAstDiagnostic(
      'error',
      message || `Expected ${firstKeyword} ${secondKeyword}.`,
      this._astLoc(this._peek() || this._prev()),
      'syntax',
    );
    return false;
  },

  _isAstUnconditionalTransfer(statement) {
    return (
      statement?.kind === 'Goto' ||
      statement?.kind === 'Return' ||
      statement?.kind === 'Resume' ||
      statement?.kind === 'Terminate' ||
      statement?.kind === 'Exit' ||
      statement?.kind === 'Continue' ||
      statement?.unconditional === true
    );
  },

  _parseWithAst() {
    this._collectDataValues();
    const ast = this._parseProgramAst();
    this._analyzeAstProgram(ast);

    this.output.length = 0;
    this.indent = 0;
    this._emitHeader();
    this._generateAstProgram(ast);
    this._emitFooter();
    return this.output.join('\n');
  },

  _parseProgramAst() {
    return {
      kind: 'Program',
      body: this._parseAstBody({
        bodyType: 'PROGRAM',
        name: '__main__',
      }),
    };
  },

  _parseAstBody(options = {}) {
    const statements = [];

    while (!this._isEnd()) {
      this._skipNewlines();
      if (this._isEnd()) break;

      if (options.terminator?.()) {
        break;
      }

      try {
        appendNodes(statements, this._parseAstStatement(options));
      } catch (error) {
        this._recordError(error);
        this._sync();
      }
    }

    return {
      kind: 'Body',
      bodyType: options.bodyType || 'BLOCK',
      procedureType: options.procedureType || null,
      name: options.name || null,
      args: options.args || [],
      resultVar: options.resultVar || null,
      statements,
      needsTrampoline: false,
      labels: new Map(),
      rawJumpNodes: [],
      gosubCount: 0,
      returnCount: 0,
      firstReturnNode: null,
      onErrorCount: 0,
      resumeCount: 0,
      firstResumeNode: null,
    };
  },

  _parseAstStatement(context = {}) {
    const labelToken = this._peekAstLabel();
    if (labelToken) {
      this._advance();
      this._matchPunc(':');
      return {
        kind: 'Label',
        name: String(labelToken.value),
        line: labelToken.line,
        column: labelToken.col,
      };
    }

    const token = this._peek();
    if (token?.type === TokenType.KEYWORD) {
      const handler = AST_STATEMENT_DISPATCH[token.value];
      if (handler) {
        this._advance();
        return handler(this, context);
      }
    }

    return this._captureAstRawStatement();
  },

  /** After THEN / ELSE a bare line number means GOTO that line. */
  _parseAstImplicitGotoOrStatement(context) {
    if (this._isLineNumberToken(this._peek())) {
      const location = this._astLoc();
      const target = this._advance();
      return { kind: 'Goto', label: String(target.value), ...location };
    }
    return this._parseAstStatement(context);
  },

  /** The statements of a one-line IF: all up to ELSE or the end of the line. */
  _parseAstInlineStatements(context) {
    const statements = [];
    while (this._matchPunc(':')) { /* skip */ }
    if (!this._isLineEnd() && !this._checkKw('ELSE')) {
      appendNodes(statements, this._parseAstImplicitGotoOrStatement(context));
    }
    for (;;) {
      while (this._matchPunc(':')) { /* skip */ }
      if (this._isLineEnd() || this._checkKw('ELSE')) return statements;
      const before = this.pos;
      appendNodes(statements, this._parseAstStatement(context));
      if (this.pos === before) this._advance();
    }
  },

  _parseAstIf(context = {}) {
    const location = this._astLoc(this._prev());
    const prelude = [];
    const condStart = this.output.length;
    const condition = this._parseExpr();
    appendNodes(prelude, this._consumeCapturedRawNodes(condStart));
    this._consumeKw('THEN');

    if (!this._isLineEnd()) {
      const thenBody = this._parseAstInlineStatements(context);
      const elseBody = this._matchKw('ELSE') ? this._parseAstInlineStatements(context) : [];

      return [
        ...prelude,
        {
          kind: 'If',
          line: location.line,
          condition,
          thenBody,
          elseBody,
        },
      ];
    }

    this._skipNewlines();
    const thenBody = this._parseAstBody({
      ...context,
      bodyType: 'IF_THEN',
      terminator: () => this._checkKw('ELSE') || this._checkKw('ELSEIF') || this._isAstEndIf(),
    }).statements;

    let elseBody = [];

    if (this._matchKw('ELSEIF')) {
      elseBody = normalizeNodes(this._parseAstElseIf(context));
    } else if (this._matchKw('ELSE')) {
      this._skipNewlines();
      elseBody = this._parseAstBody({
        ...context,
        bodyType: 'IF_ELSE',
        terminator: () => this._isAstEndIf(),
      }).statements;
    }

    this._consumeAstRequiredKeywordPair(
      'END',
      'IF',
      'Expected END IF to close IF block.',
    );

    return [
      ...prelude,
      {
        kind: 'If',
        line: location.line,
        condition,
        thenBody,
        elseBody,
      },
    ];
  },

  _parseAstElseIf(context = {}) {
    const location = this._astLoc(this._prev());
    const prelude = [];
    const condStart = this.output.length;
    const condition = this._parseExpr();
    appendNodes(prelude, this._consumeCapturedRawNodes(condStart));
    this._consumeKw('THEN');
    this._skipNewlines();

    const thenBody = this._parseAstBody({
      ...context,
      bodyType: 'IF_THEN',
      terminator: () => this._checkKw('ELSE') || this._checkKw('ELSEIF') || this._isAstEndIf(),
    }).statements;

    let elseBody = [];

    if (this._matchKw('ELSEIF')) {
      elseBody = normalizeNodes(this._parseAstElseIf(context));
    } else if (this._matchKw('ELSE')) {
      this._skipNewlines();
      elseBody = this._parseAstBody({
        ...context,
        bodyType: 'IF_ELSE',
        terminator: () => this._isAstEndIf(),
      }).statements;
    }

    return [
      ...prelude,
      {
        kind: 'If',
        line: location.line,
        condition,
        thenBody,
        elseBody,
      },
    ];
  },

  _parseAstFor(context = {}) {
    const location = this._astLoc(this._prev());
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) {
      this._raiseSyntaxError('Expected variable after FOR');
    }

    const name = id.value;
    const isNewInDefFn = this.inDefFn && !this._hasVar(name);
    this._addVar(name);
    const storageName = this._resolveStorageName(name);
    this._setStorageOverride(name, storageName);
    if (isNewInDefFn) this._emitDeclaration(`var ${storageName} = 0;`);

    this._consumeOp('=');
    const prelude = [];
    const startCapture = this.output.length;
    if (!this._getVarMetadata(name)) this._setVarMetadata(name, this._defaultMetadataForName(name));
    const variableMetadata = this._getVarMetadata(name);
    const variableType = this._typeOfMetadata(variableMetadata)?.name;
    const isSingle = variableType === 'f32';
    // A SINGLE loop variable, its limit and its step are rounded to SINGLE.
    const round = (value) => {
      if (!isSingle || /^\(?-?\d{1,7}\)?$/.test(value)) return value;
      return `Math.fround(${value})`;
    };
    const start = round(this._parseExpr());
    appendNodes(prelude, this._consumeCapturedRawNodes(startCapture));

    this._consumeKw('TO');
    const endCapture = this.output.length;
    const end = round(this._parseExpr());
    appendNodes(prelude, this._consumeCapturedRawNodes(endCapture));

    let step = '1';
    if (this._matchKw('STEP')) {
      const stepCapture = this.output.length;
      step = round(this._parseExpr());
      appendNodes(prelude, this._consumeCapturedRawNodes(stepCapture));
    }

    // BASIC reads the limit and the step once, before the loop starts.
    const isNumber = (value) => /^\(?-?[\d.]+(?:e[+-]?\d+)?\)?$/i.test(value);
    const capture = (kind, value) => {
      if (isNumber(value)) return value;
      this._astTempId = (this._astTempId || 0) + 1;
      const temp = `_for_${kind}_${this._astTempId}`;
      prelude.push({
        kind: 'Raw',
        code: [`var ${temp} = ${value};`],
        containsJump: false,
        line: location.line,
      });
      return temp;
    };
    const startCode = isNumber(end) && isNumber(step) ? start : capture('start', start);
    const endCode = capture('end', end);
    const stepCode = capture('step', step);

    this._skipNewlines();
    const body = this._parseAstBody({
      ...context,
      bodyType: 'FOR',
      terminator: () =>
        this._checkKw('NEXT') || this._peekPendingLoopClosure('FOR'),
    }).statements;

    let nextVariable = null;
    let nextVariableToken = null;

    if (this._matchKw('NEXT')) {
      const nextTokens = this._parseAstNextVariables();
      nextVariableToken = nextTokens[0] || null;
      nextVariable = nextVariableToken?.value || null;
      this._queuePendingLoopClosures('FOR', nextTokens.slice(1));
    } else {
      const pendingClosure = this._consumePendingLoopClosure('FOR');
      if (pendingClosure) {
        nextVariable = pendingClosure.value;
        nextVariableToken = {
          line: pendingClosure.line + 1,
          col: pendingClosure.column,
          value: pendingClosure.value,
        };
      } else {
        this._reportAstDiagnostic(
          'error',
          `Expected NEXT to close FOR ${name}.`,
          this._astLoc(this._peek() || this._prev()),
          'syntax',
        );
      }
    }

    return [
      ...prelude,
      {
        kind: 'For',
        line: location.line,
        variable: name,
        storageName,
        increment:
          isSingle && !/^\(?-?\d{1,7}\)?$/.test(stepCode)
            ? `${storageName} = Math.fround(${storageName} + ${stepCode})`
            : /^[iu]64$/.test(variableType)
              ? `${storageName} = _qbInteger64(${storageName}, ${stepCode}, "+", ${variableType === 'u64'})`
              : `${storageName} += ${stepCode}`,
        isDeclared: this.inDefFn,
        start: startCode,
        end: endCode,
        step: stepCode,
        nextVariable,
        nextVariableLine: nextVariableToken
          ? (nextVariableToken.line || 1) - 1
          : null,
        nextVariableColumn: nextVariableToken?.col || 0,
        body,
      },
    ];
  },

  _parseAstNextVariables() {
    const variables = [];

    if (this._check(TokenType.IDENTIFIER)) {
      variables.push(this._advance());

      while (this._matchPunc(',')) {
        const nextToken = this._consume(TokenType.IDENTIFIER);
        if (!nextToken) {
          this._raiseSyntaxError('Expected variable name after comma in NEXT');
        }
        variables.push(nextToken);
      }
      return variables;
    }

    if (this._matchPunc(',')) {
      this._raiseSyntaxError('Expected variable name after comma in NEXT');
    }

    return variables;
  },

  _parseAstWhile(context = {}) {
    const location = this._astLoc(this._prev());
    const prelude = [];
    const condStart = this.output.length;
    const condition = this._parseExpr();
    appendNodes(prelude, this._consumeCapturedRawNodes(condStart));
    this._skipNewlines();

    const body = this._parseAstBody({
      ...context,
      bodyType: 'WHILE',
      terminator: () => this._checkKw('WEND'),
    }).statements;

    this._consumeAstRequiredKeyword(
      'WEND',
      'Expected WEND to close WHILE block.',
    );

    return [
      ...prelude,
      {
        kind: 'While',
        line: location.line,
        condition,
        body,
      },
    ];
  },

  _parseAstSelect(context = {}) {
    const location = this._astLoc(this._prev());
    if (!this._matchKw('CASE')) {
      this._raiseSyntaxError('Expected CASE after SELECT');
    }

    const prelude = [];
    const exprStart = this.output.length;
    const selectorExpression = this._parseExpr();
    const selectorType = this.exprType;
    appendNodes(prelude, this._consumeCapturedRawNodes(exprStart));

    const selectorVar = `_select_${((this._astTempId = (this._astTempId || 0) + 1))}`;
    prelude.push({
      kind: 'Raw',
      code: [`var ${selectorVar} = ${selectorExpression};`],
      containsJump: false,
    });

    this._skipNewlines();

    const cases = [];
    let elseBody = [];

    while (!this._isEnd()) {
      this._skipNewlines();

      if (this._isAstEndSelect()) {
        break;
      }

      if (!this._matchKw('CASE')) {
        this._recordError('Expected CASE or END SELECT within SELECT CASE block.');
        this._skipToEndOfLine();
        continue;
      }
      const caseLocation = this._astLoc(this._prev());

      if (this._matchKw('ELSE')) {
        this._skipNewlines();
        elseBody = this._parseAstBody({
          ...context,
          bodyType: 'SELECT_ELSE',
          terminator: () => this._checkKw('CASE') || this._isAstEndSelect(),
        }).statements;
        break;
      }

      const conditions = [];
      do {
        const clauseStart = this.output.length;
        conditions.push(this._parseAstSelectCaseCondition(selectorVar, selectorType));
        appendNodes(prelude, this._consumeCapturedRawNodes(clauseStart));
      } while (this._matchPunc(','));

      this._skipNewlines();
      const body = this._parseAstBody({
        ...context,
        bodyType: 'SELECT_CASE',
        terminator: () => this._checkKw('CASE') || this._isAstEndSelect(),
      }).statements;

      cases.push({
        line: caseLocation.line,
        conditions,
        body,
      });
    }

    this._consumeAstRequiredKeywordPair(
      'END',
      'SELECT',
      'Expected END SELECT to close SELECT CASE block.',
    );

    return [
      ...prelude,
      {
        kind: 'Select',
        line: location.line,
        selectorVar,
        cases,
        elseBody,
      },
    ];
  },

  _parseAstSelectCaseCondition(selectorVar, selectorType) {
    if (this._matchKw('IS')) {
      const operatorToken = this._peek();
      const operator = operatorToken?.value;

      if (
        operatorToken?.type !== TokenType.OPERATOR ||
        !['=', '<>', '<', '<=', '>', '>='].includes(operator)
      ) {
        this._raiseSyntaxError('Expected comparison operator after CASE IS', operatorToken);
      }

      this._advance();
      const right = this._parseExpr();
      return this._buildComparisonExpression(selectorVar, operator, right, selectorType, this.exprType);
    }

    const rangeStart = this._parseExpr();
    const startType = this.exprType;
    if (this._matchKw('TO')) {
      const rangeEnd = this._parseExpr();
      return this._buildRangeCondition(selectorVar, rangeStart, rangeEnd, selectorType, startType, this.exprType);
    }

    return this._buildComparisonExpression(selectorVar, '=', rangeStart, selectorType, startType);
  },

  _parseAstDo(context = {}) {
    const location = this._astLoc(this._prev());
    let condition = null;
    let negateCondition = false;
    let mode = 'POSTTEST';
    const prelude = [];

    if (this._matchKw('WHILE')) {
      const condStart = this.output.length;
      condition = this._parseExpr();
      appendNodes(prelude, this._consumeCapturedRawNodes(condStart));
      mode = 'PRETEST';
    } else if (this._matchKw('UNTIL')) {
      const condStart = this.output.length;
      condition = this._parseExpr();
      appendNodes(prelude, this._consumeCapturedRawNodes(condStart));
      negateCondition = true;
      mode = 'PRETEST';
    }

    this._skipNewlines();
    const body = this._parseAstBody({
      ...context,
      bodyType: 'DO',
      terminator: () => this._checkKw('LOOP'),
    }).statements;

    this._consumeAstRequiredKeyword(
      'LOOP',
      'Expected LOOP to close DO block.',
    );

    if (this._matchKw('WHILE')) {
      const condStart = this.output.length;
      condition = this._parseExpr();
      appendNodes(prelude, this._consumeCapturedRawNodes(condStart));
      mode = 'POSTTEST';
      negateCondition = false;
    } else if (this._matchKw('UNTIL')) {
      const condStart = this.output.length;
      condition = this._parseExpr();
      appendNodes(prelude, this._consumeCapturedRawNodes(condStart));
      mode = 'POSTTEST';
      negateCondition = true;
    } else if (!condition) {
      condition = 'true';
    }

    return [
      ...prelude,
      {
        kind: 'DoLoop',
        line: location.line,
        mode,
        condition,
        negateCondition,
        body,
      },
    ];
  },

  _parseAstProcedure(procedureType) {
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) return null;

    const name = id.value;
    const storageName = this._resolveStorageName(name);
    const args = [];
    const argStorageNames = [];
    const argMetadataLiterals = [];

    const params = this._parseProcedureParameterList();
    const declaredMetadata = new Map(params.map((param) => [param.name, param.metadata]));
    args.push(...params.map((param) => param.name));

    this._skipNewlines();
    this._enterScope();

    const savedProcedure = this.currentProcedure;
    const savedFunction = this.currentFunction;
    const staticStore = this._encodeStorageName(`static_${name}`);
    const resultVar = this._encodeStorageName(`result_${name}`);

    this.currentProcedure = { name, storageName, staticStore, kind: procedureType };
    if (procedureType === 'FUNCTION') {
      this.currentFunction = { name, resultVar };
    }

    args.forEach((arg) => {
      const argStorageName = this._resolveStorageName(arg);
      const argMetadata =
        declaredMetadata.get(arg) ||
        (typeof this._defaultMetadataForName === 'function'
          ? this._defaultMetadataForName(arg, false)
          : null);
      argStorageNames.push(argStorageName);
      // Arrays and TYPE variables are passed by reference without coercion.
      argMetadataLiterals.push(
        argMetadata && argMetadata.kind !== 'array' && argMetadata.kind !== 'type'
          ? this._metadataToRuntimeLiteral(argMetadata)
          : null,
      );
      this._addVar(arg);
      this._setStorageOverride(arg, argStorageName);
      if (argMetadata) {
        this._setVarMetadata(arg, argMetadata);
      }
    });

    const body = this._parseAstBody({
      bodyType: 'PROCEDURE',
      procedureType,
      name,
      storageName,
      args,
      argStorageNames,
      argMetadataLiterals,
      resultVar: procedureType === 'FUNCTION' ? resultVar : null,
      terminator: () => this._isAstEndProcedure(procedureType),
    });

    this._consumeAstRequiredKeywordPair(
      'END',
      procedureType,
      `Expected END ${procedureType} to close ${procedureType} ${name}.`,
    );

    const declarations = this.currentProcedure.declarations || [];
    this.currentProcedure = savedProcedure;
    this.currentFunction = savedFunction;
    this._exitScope();

    return {
      kind: 'Procedure',
      procedureType,
      name,
      storageName,
      args,
      argStorageNames,
      argMetadataLiterals,
      staticStore,
      declarations,
      resultVar: procedureType === 'FUNCTION' ? resultVar : null,
      body,
    };
  },

  /** `DEF FNname(params) = expression`, or a block that ends with END DEF. */
  _parseAstDefFn() {
    const location = this._astLoc();
    const start = this.output.length;
    const header = this._parseDefFnHeader();
    if (!header) return null;
    if (this._peek()?.type === TokenType.OPERATOR && this._peek().value === '=') {
      this._parseDefFnExpression(header);
      return { kind: 'Emit', code: this.output.splice(start), ...location };
    }

    const { name, storageName, params, args } = header;
    const staticStore = this._encodeStorageName(`static_${name}`);
    const resultVar = this._encodeStorageName(`result_${name}`);
    // The block uses the module's variables, so it gets no scope of its own.
    // Only the parameters are local: they hide variables until END DEF.
    const maps = [this.currentStorageOverrides, this.currentMetadata];
    const hidden = params.map((param) => ({
      name: param.name,
      wasDeclared: this.currentVars.has(param.name),
      values: maps.map((map) => map.get(param.name)),
    }));
    const argStorageNames = args.map((arg) => this._encodeStorageName(`param_${arg}`));
    const argMetadataLiterals = params.map((param, index) => {
      const metadata = param.metadata || this._defaultMetadataForName(param.name, false);
      this._addVar(param.name);
      this._setStorageOverride(param.name, argStorageNames[index]);
      this.currentMetadata.delete(param.name);
      this._setVarMetadata(param.name, metadata);
      return metadata && metadata.kind !== 'array' && metadata.kind !== 'type'
        ? this._metadataToRuntimeLiteral(metadata)
        : null;
    });
    const savedFunction = this.currentFunction;
    this.currentFunction = { name, resultVar };
    this.inDefFn = true;

    const body = this._parseAstBody({
      bodyType: 'PROCEDURE',
      procedureType: 'FUNCTION',
      name,
      args,
      resultVar,
      terminator: () => this._isAstEndProcedure('DEF'),
    });
    this._consumeAstRequiredKeywordPair('END', 'DEF', `Expected END DEF to close DEF ${name}.`);

    this.inDefFn = false;
    this.currentFunction = savedFunction;
    for (const { name: param, wasDeclared, values } of hidden) {
      if (!wasDeclared) this.currentVars.delete(param);
      maps.forEach((map, index) => {
        if (values[index] === undefined) map.delete(param);
        else map.set(param, values[index]);
      });
    }

    return {
      kind: 'Procedure',
      procedureType: 'FUNCTION',
      name,
      storageName,
      args,
      argStorageNames,
      argMetadataLiterals,
      staticStore,
      declarations: [],
      resultVar,
      body,
    };
  },

  _parseAstGoto() {
    const location = this._astLoc();
    const label = this._consumeAstLabelRef();
    if (!label) {
      this._raiseSyntaxError('Expected label after GOTO');
    }

    return {
      kind: 'Goto',
      label: label.value,
      ...location,
    };
  },

  _parseAstGosub() {
    const location = this._astLoc();
    const label = this._consumeAstLabelRef();
    if (!label) {
      this._raiseSyntaxError('Expected label after GOSUB');
    }

    return {
      kind: 'Gosub',
      label: label.value,
      ...location,
    };
  },

  _parseAstError() {
    const location = this._astLoc();
    const prelude = [];
    const exprStart = this.output.length;
    const expression = this._parseExpr();
    appendNodes(prelude, this._consumeCapturedRawNodes(exprStart));

    return [
      ...prelude,
      {
        kind: 'RaiseError',
        expression,
        ...location,
      },
    ];
  },

  _parseAstOnStatement() {
    const location = this._astLoc();
    if (this._matchKw('ERROR')) {
      return this._parseAstOnError();
    }

    const prelude = [];
    const exprStart = this.output.length;
    const expression = this._parseExpr();
    appendNodes(prelude, this._consumeCapturedRawNodes(exprStart));

    let mode = null;
    if (this._matchKw('GOTO')) {
      mode = 'GOTO';
    } else if (this._matchKw('GOSUB')) {
      mode = 'GOSUB';
    } else {
      this._raiseSyntaxError('Expected GOTO or GOSUB after ON expression');
    }

    const labels = [];
    do {
      const label = this._consumeAstLabelRef();
      if (!label) {
        this._raiseSyntaxError(`Expected label after ON ${mode}`);
      }
      labels.push(label.value);
    } while (this._matchPunc(','));

    return [
      ...prelude,
      {
        kind: 'OnJump',
        expression,
        mode,
        labels,
        ...location,
      },
    ];
  },

  _parseAstOnError() {
    const location = this._astLoc();
    if (this._matchKw('GOTO')) {
      const target = this._consumeToken();
      const targetValue = String(target?.value || '0');

      return {
        kind: 'OnError',
        mode: 'GOTO',
        target: targetValue,
        targetType: target?.type || null,
        code: [
          targetValue === '0'
            ? '// ON ERROR GOTO 0 - disable error handling'
            : `// ON ERROR GOTO ${targetValue} (error handling limited in JS)`,
        ],
        containsJump: false,
        ...location,
      };
    }

    if (this._matchKw('RESUME')) {
      this._matchKw('NEXT');
      return {
        kind: 'OnError',
        mode: 'RESUME_NEXT',
        code: ['// ON ERROR RESUME NEXT'],
        containsJump: false,
        ...location,
      };
    }

    this._recordError('Unsupported ON ERROR form.');
    return {
      kind: 'OnError',
      mode: 'UNSUPPORTED',
      code: ['// ON ERROR - unsupported'],
      containsJump: false,
      ...location,
    };
  },

  _parseAstResume() {
    const location = this._astLoc();

    if (this._matchKw('NEXT')) {
      return {
        kind: 'Resume',
        mode: 'NEXT',
        code: ['// RESUME NEXT'],
        containsJump: false,
        ...location,
      };
    }

    if (this._check(TokenType.NUMBER) || this._check(TokenType.IDENTIFIER)) {
      const targetToken = this._advance();
      const target = targetToken.value;
      return {
        kind: 'Resume',
        mode: 'TARGET',
        code: [`// RESUME ${target}`],
        containsJump: false,
        target,
        targetType: targetToken.type,
        ...location,
      };
    }

    return {
      kind: 'Resume',
      mode: 'PLAIN',
      code: ['// RESUME'],
      containsJump: false,
      ...location,
    };
  },

  _parseAstExit() {
    const location = this._astLoc();
    if (this._matchKw('FOR')) return { kind: 'Exit', target: 'FOR', ...location };
    if (this._matchKw('DO') || this._matchKw('WHILE')) {
      return {
        kind: 'Exit',
        target: this._prev()?.value === 'WHILE' ? 'WHILE' : 'DO',
        ...location,
      };
    }
    if (this._matchKw('SUB')) return { kind: 'Exit', target: 'SUB', ...location };
    if (this._matchKw('FUNCTION')) {
      return { kind: 'Exit', target: 'FUNCTION', ...location };
    }
    if (this._matchKw('DEF')) {
      return { kind: 'Exit', target: this.inDefFn ? 'FUNCTION' : 'DEF', ...location };
    }

    return { kind: 'Exit', target: 'DO', ...location };
  },

  _parseAstEnd() {
    const location = this._astLoc();
    if (this._checkKw('IF') || this._checkKw('SELECT')) {
      this._advance();
      this._reportAstDiagnostic(
        'error',
        'Unexpected END block terminator.',
        location,
        'syntax',
      );
      return null;
    }

    if (this._checkKw('SUB') || this._checkKw('FUNCTION') || this._checkKw('DEF')) {
      this._advance();
      this._reportAstDiagnostic(
        'error',
        'Unexpected END procedure terminator.',
        location,
        'syntax',
      );
      return null;
    }

    return {
      kind: 'Terminate',
      reason: 'END',
      ...location,
    };
  },

  _parseAstUnexpectedTerminator(message) {
    this._reportAstDiagnostic('error', message, this._astLoc(), 'syntax');
    this._skipToEndOfLine();
    return null;
  },

  _peekAstLabel() {
    // Classic line numbers: `10 PRINT "HI"` defines label 10.
    if (this._isLineNumberToken(this._peek())) {
      const prev = this.tokens[this.pos - 1];
      if (this.pos === 0 || prev?.type === TokenType.NEWLINE) return this._peek();
    }
    return this._isLabelAt(this.pos) ? this._peek() : null;
  },

  _isLineNumberToken(token) {
    return token?.type === TokenType.NUMBER && /^\d+$/.test(String(token.value));
  },

  /**
   * Consume a jump target: an alphanumeric label or a line number.
   * @returns {{value: string}|null}
   */
  _consumeAstLabelRef() {
    if (this._check(TokenType.IDENTIFIER)) return this._advance();
    if (this._isLineNumberToken(this._peek())) {
      const token = this._advance();
      return { ...token, value: String(token.value) };
    }
    return null;
  },

  _isAstEndIf() {
    return (
      this._checkKw('END') &&
      this.tokens[this.pos + 1]?.type === TokenType.KEYWORD &&
      this.tokens[this.pos + 1]?.value === 'IF'
    );
  },

  _isAstEndSelect() {
    return (
      this._checkKw('END') &&
      this.tokens[this.pos + 1]?.type === TokenType.KEYWORD &&
      this.tokens[this.pos + 1]?.value === 'SELECT'
    );
  },

  _isAstEndProcedure(procedureType) {
    return (
      this._checkKw('END') &&
      this.tokens[this.pos + 1]?.type === TokenType.KEYWORD &&
      this.tokens[this.pos + 1]?.value === procedureType
    );
  },

  _captureAstRawStatement() {
    const startToken = this._peek();
    const start = this.output.length;
    const savedFlag = this._insideRawCapture;
    const savedJumpFlag = this._rawCaptureContainsJump;
    let containsJump;
    this._insideRawCapture = true;
    this._rawCaptureContainsJump = false;

    try {
      this._parseStatement();
    } finally {
      containsJump = this._rawCaptureContainsJump;
      this._insideRawCapture = savedFlag;
      this._rawCaptureContainsJump = savedJumpFlag;
    }

    return {
      kind: 'Raw',
      code: this.output.splice(start),
      containsJump,
      ...this._astLoc(startToken),
    };
  },

  _parseAstEmitStatement(methodName, extra = {}) {
    const startToken = this._peek() || this._prev();
    const start = this.output.length;
    this[methodName]();
    return {
      kind: 'Emit',
      code: this.output.splice(start),
      ...extra,
      ...this._astLoc(startToken),
    };
  },

  _parseAstEmitLines(lines, extra = {}) {
    return {
      kind: 'Emit',
      code: Array.isArray(lines) ? lines : [lines],
      ...extra,
      ...this._astLoc(),
    };
  },

  _consumeCapturedRawNodes(startIndex) {
    const code = this.output.splice(startIndex);
    if (code.length === 0) return [];
    return [{ kind: 'Raw', code, containsJump: false }];
  },

  _analyzeAstProgram(program) {
    this._analyzeAstBody(program.body, {
      procedureType: null,
      loops: [],
    });
  },

  _analyzeAstBody(body, context = {}) {
    body.labels = new Map();
    body.rawJumpNodes = [];
    body.gosubCount = 0;
    body.returnCount = 0;
    body.firstReturnNode = null;
    body.onErrorCount = 0;
    body.resumeCount = 0;
    body.firstResumeNode = null;
    const bodyContext = {
      procedureType: body.procedureType || context.procedureType || null,
      loops: context.loops || [],
    };

    this._analyzeAstStatementList(body.statements, body, bodyContext);
    this._validateAstLabelReferences(body.statements, body);

    if (body.returnCount > 0 && body.gosubCount === 0) {
      this._reportAstDiagnostic(
        'error',
        'RETURN used without a corresponding GOSUB in the same body.',
        body.firstReturnNode,
      );
    }

    if (body.resumeCount > 0 && body.onErrorCount === 0) {
      this._reportAstDiagnostic(
        'error',
        'RESUME used without a corresponding ON ERROR in the same body.',
        body.firstResumeNode,
      );
    }

    if (body.needsTrampoline && body.rawJumpNodes.length > 0) {
      this._reportAstDiagnostic(
        'error',
        'Unsupported jump inside a raw legacy statement. Convert surrounding control flow to core IF/FOR/DO/WHILE forms.',
        body.rawJumpNodes[0],
      );
    }
  },

  _analyzeAstStatementList(statements, body, context = {}) {
    let reachable = true;

    for (const statement of statements || []) {
      if (!statement) continue;

      if (statement.kind === 'Label') {
        reachable = true;
      } else if (statement.kind !== 'Procedure' && !reachable) {
        this._reportAstDiagnostic(
          'warning',
          'Statement is unreachable because control flow transfers before this point.',
          statement,
        );
      }

      if (statement.kind === 'Procedure') {
        this._analyzeAstBody(statement.body, {
          procedureType: statement.procedureType,
          loops: [],
        });
        continue;
      }

      this._analyzeAstStatement(statement, body, context);

      if (this._isAstUnconditionalTransfer(statement)) {
        reachable = false;
      }
    }
  },

  _validateAstLabelReferences(statements, body) {
    for (const statement of statements || []) {
      if (!statement) continue;

      if (statement.kind === 'Goto' || statement.kind === 'Gosub') {
        if (!body.labels.has(statement.label)) {
          this._reportAstDiagnostic(
            'error',
            `${statement.kind.toUpperCase()} ${statement.label}: Label not defined.`,
            statement,
          );
        }
        continue;
      }

      if (statement.kind === 'OnJump') {
        for (const label of statement.labels) {
          if (!body.labels.has(label)) {
            this._reportAstDiagnostic(
              'error',
              `ON ${statement.mode} ${label}: Label not defined.`,
              statement,
            );
          }
        }
        continue;
      }

      if (
        statement.kind === 'OnError' &&
        statement.mode === 'GOTO' &&
        statement.target &&
        statement.target !== '0' &&
        (statement.targetType === TokenType.IDENTIFIER ||
          statement.targetType === TokenType.NUMBER)
      ) {
        if (!body.labels.has(statement.target)) {
          this._reportAstDiagnostic(
            'error',
            `ON ERROR GOTO ${statement.target}: Label not defined.`,
            statement,
          );
        }
        continue;
      }

      if (
        statement.kind === 'Resume' &&
        statement.mode === 'TARGET' &&
        statement.target &&
        (statement.targetType === TokenType.IDENTIFIER ||
          statement.targetType === TokenType.NUMBER) &&
        statement.target !== '0'
      ) {
        if (!body.labels.has(statement.target)) {
          this._reportAstDiagnostic(
            'error',
            `RESUME ${statement.target}: Label not defined.`,
            statement,
          );
        }
        continue;
      }

      if (statement.kind === 'If') {
        this._validateAstLabelReferences(statement.thenBody, body);
        this._validateAstLabelReferences(statement.elseBody, body);
        continue;
      }

      if (statement.kind === 'Select') {
        for (const caseClause of statement.cases || []) {
          this._validateAstLabelReferences(caseClause.body, body);
        }
        this._validateAstLabelReferences(statement.elseBody, body);
        continue;
      }

      if (
        statement.kind === 'For' ||
        statement.kind === 'While' ||
        statement.kind === 'DoLoop'
      ) {
        this._validateAstLabelReferences(statement.body, body);
      }
    }
  },

  _analyzeAstStatement(statement, body, context = {}) {
    if (!statement) return;

    if (statement.kind === 'Label') {
      if (body.labels.has(statement.name)) {
        this._reportAstDiagnostic(
          'error',
          `Duplicate label "${statement.name}"`,
          {
            line: (statement.line || 1) - 1,
            column: statement.column || 0,
          },
        );
      } else {
        body.labels.set(statement.name, statement);
      }
      body.needsTrampoline = true;
      return;
    }

    if (statement.kind === 'Goto' || statement.kind === 'Gosub') {
      if (statement.kind === 'Gosub') body.gosubCount++;
      body.needsTrampoline = true;
      return;
    }

    if (statement.kind === 'OnJump') {
      if (statement.mode === 'GOSUB') body.gosubCount++;
      body.needsTrampoline = true;
      return;
    }

    if (statement.kind === 'OnError') {
      body.onErrorCount++;
      body.needsTrampoline = true;
      return;
    }

    if (statement.kind === 'Resume') {
      body.resumeCount++;
      if (!body.firstResumeNode) body.firstResumeNode = statement;
      body.needsTrampoline = true;
      return;
    }

    if (statement.kind === 'Return') {
      body.returnCount++;
      if (!body.firstReturnNode) body.firstReturnNode = statement;
      body.needsTrampoline = true;
      return;
    }

    if (statement.kind === 'Raw' && statement.containsJump) {
      body.rawJumpNodes.push(statement);
      return;
    }

    if (statement.kind === 'Continue') {
      if (!this._hasAstLoop(context)) {
        this._reportAstDiagnostic(
          'error',
          'CONTINUE used outside any active loop.',
          statement,
        );
      }
      return;
    }

    if (statement.kind === 'Exit') {
      if (statement.target === 'FOR' && !this._hasAstLoop(context, 'FOR')) {
        this._reportAstDiagnostic(
          'error',
          'EXIT FOR used outside a FOR loop.',
          statement,
        );
      } else if (
        statement.target === 'DO' &&
        !this._hasAstLoop(context, 'DO')
      ) {
        this._reportAstDiagnostic(
          'error',
          'EXIT DO used outside a DO loop.',
          statement,
        );
      } else if (
        statement.target === 'WHILE' &&
        !this._hasAstLoop(context, 'WHILE')
      ) {
        this._reportAstDiagnostic(
          'error',
          'EXIT WHILE used outside a WHILE loop.',
          statement,
        );
      } else if (
        statement.target === 'SUB' &&
        context.procedureType !== 'SUB'
      ) {
        this._reportAstDiagnostic(
          'error',
          'EXIT SUB used outside a SUB procedure.',
          statement,
        );
      } else if (
        statement.target === 'FUNCTION' &&
        context.procedureType !== 'FUNCTION'
      ) {
        this._reportAstDiagnostic(
          'error',
          'EXIT FUNCTION used outside a FUNCTION procedure.',
          statement,
        );
      } else if (statement.target === 'DEF') {
        this._reportAstDiagnostic(
          'error',
          'EXIT DEF used outside a DEF FN block.',
          statement,
        );
      }
      return;
    }

    if (statement.kind === 'If') {
      this._analyzeAstStatementList(statement.thenBody, body, context);
      this._analyzeAstStatementList(statement.elseBody, body, context);
      return;
    }

    if (statement.kind === 'For') {
      if (
        statement.nextVariable &&
        statement.nextVariable.toUpperCase() !== statement.variable.toUpperCase()
      ) {
        this._reportAstDiagnostic(
          'error',
          `NEXT ${statement.nextVariable} does not match FOR ${statement.variable}.`,
          {
            line: statement.nextVariableLine,
            column: statement.nextVariableColumn,
          },
        );
      }

      this._analyzeAstStatementList(statement.body, body, {
        ...context,
        loops: [...(context.loops || []), { kind: 'FOR' }],
      });
      return;
    }

    if (statement.kind === 'Select') {
      for (const caseClause of statement.cases || []) {
        this._analyzeAstStatementList(caseClause.body, body, context);
      }
      this._analyzeAstStatementList(statement.elseBody, body, context);
      return;
    }

    if (statement.kind === 'While') {
      this._analyzeAstStatementList(statement.body, body, {
        ...context,
        loops: [...(context.loops || []), { kind: 'WHILE' }],
      });
      return;
    }

    if (statement.kind === 'DoLoop') {
      this._analyzeAstStatementList(statement.body, body, {
        ...context,
        loops: [...(context.loops || []), { kind: 'DO' }],
      });
    }
  },

  _generateAstProgram(program) {
    for (const line of this.declarations) this._emit(line);
    this._generateAstBody(program.body, {
      topLevel: true,
      procedureType: null,
      resultVar: null,
    });
  },

  _generateAstBody(body, context = {}) {
    for (const statement of body.statements) {
      if (statement?.kind === 'Procedure') {
        this._generateAstProcedure(statement);
      }
    }

    const executableStatements = body.statements.filter(
      (statement) => statement?.kind !== 'Procedure',
    );

    if (body.needsTrampoline) {
      this._generateTrampolineBody(
        { ...body, statements: executableStatements },
        context,
      );
      return;
    }

    this._generateStructuredStatements(executableStatements, context);
  },

  _generateAstProcedure(procedure) {
    this._emit(`const ${procedure.staticStore} = Object.create(null);`);
    this._emit(
      `async function ${procedure.storageName || procedure.name}(${(procedure.argStorageNames || procedure.args).join(', ')}) {`,
    );
    this.indent++;

    (procedure.argStorageNames || []).forEach((argStorageName, index) => {
      const metadataLiteral = procedure.argMetadataLiterals?.[index];
      if (metadataLiteral) {
        this._emit(
          `${argStorageName} = _coerceTypedValue(${metadataLiteral}, ${argStorageName});`,
        );
      }
    });

    if (procedure.procedureType === 'FUNCTION') {
      this._emit(
        `let ${procedure.resultVar} = ${typeof this._defaultInitializerForName === 'function'
          ? this._defaultInitializerForName(procedure.name)
          : (procedure.name.endsWith('$') ? '""' : '0')};`,
      );
    }

    for (const line of procedure.declarations) this._emit(line);

    // Tell the caller which parameters have a new value; see _qbCallByRef.
    const changedArgs = (this.changedParams.get(procedure.name) || [])
      .map((isChanged, index) => ({ isChanged, index, name: procedure.argStorageNames?.[index] }))
      .filter((arg) => arg.isChanged && arg.name);
    if (changedArgs.length > 0) {
      this._emit(`const _qbArgs = [${changedArgs.map((arg) => arg.name).join(', ')}];`);
      this._emit('try {');
      this.indent++;
    }

    this._generateAstBody(procedure.body, {
      topLevel: false,
      procedureType: procedure.procedureType,
      resultVar: procedure.resultVar,
    });

    if (procedure.procedureType === 'FUNCTION' && !procedure.body.needsTrampoline) {
      this._emit(`return ${procedure.resultVar};`);
    }

    if (changedArgs.length > 0) {
      this.indent--;
      this._emit('} finally {');
      this.indent++;
      this._emit('_qbChangedArgs = [];');
      changedArgs.forEach(({ index, name }, order) => {
        this._emit(`if (${name} !== _qbArgs[${order}]) _qbChangedArgs[${index}] = ${name};`);
      });
      this.indent--;
      this._emit('}');
    }

    this.indent--;
    this._emit(`} // END ${procedure.procedureType}`);
  },

  _generateStructuredStatements(statements, context = {}) {
    for (const statement of statements || []) {
      if (!statement) continue;

      switch (statement.kind) {
        case 'Raw':
        case 'Emit':
          if (statement.code.length > 0) {
            this._emitTracked(statement.code[0].trimStart(), statement.line);
            for (let index = 1; index < statement.code.length; index++) {
              this._emit(statement.code[index].trimStart());
            }
          }
          break;

        case 'Label':
          this._emit(`// Label ${statement.name}`);
          break;

        case 'If':
          this._emitTracked(`if (${this._buildConditionTest(statement.condition)}) {`, statement.line);
          this.indent++;
          this._generateStructuredStatements(statement.thenBody, context);
          this.indent--;
          if (statement.elseBody?.length > 0) {
            this._emit('} else {');
            this.indent++;
            this._generateStructuredStatements(statement.elseBody, context);
            this.indent--;
          }
          this._emit('}');
          break;

        case 'Select': {
          let hasBranches = false;

          for (const caseClause of statement.cases || []) {
            const condition = joinConditions(caseClause.conditions);
            const caseLine = typeof caseClause.line === 'number' ? caseClause.line : statement.line;
            if (hasBranches) {
              this._emitSourceTrace(caseLine);
              this._emit(`} else if (${this._buildConditionTest(condition)}) {`);
            } else {
              this._emitTracked(`if (${this._buildConditionTest(condition)}) {`, caseLine);
            }
            this.indent++;
            this._generateStructuredStatements(caseClause.body, context);
            this.indent--;
            hasBranches = true;
          }

          if (statement.elseBody?.length > 0) {
            if (hasBranches) {
              this._emit('} else {');
            } else {
              this._emitTracked('if (true) {', statement.line);
            }
            this.indent++;
            this._generateStructuredStatements(statement.elseBody, context);
            this.indent--;
            hasBranches = true;
          }

          if (hasBranches) {
            this._emit('}');
          }
          break;
        }

        case 'For':
          this._emitTracked(
            `for (${statement.isDeclared ? '' : 'var '}${statement.storageName || statement.variable} = ${statement.start}; (${statement.step} >= 0) ? ${statement.storageName || statement.variable} <= ${statement.end} : ${statement.storageName || statement.variable} >= ${statement.end}; ${statement.increment}) {`,
            statement.line,
          );
          this.indent++;
          this._emit(LOOP_YIELD);
          this._generateStructuredStatements(statement.body, context);
          this.indent--;
          this._emit('}');
          break;

        case 'While':
          this._emitTracked(`while (${this._buildConditionTest(statement.condition)}) {`, statement.line);
          this.indent++;
          this._emit(LOOP_YIELD);
          this._generateStructuredStatements(statement.body, context);
          this.indent--;
          this._emit('}');
          break;

        case 'DoLoop':
          if (statement.mode === 'PRETEST') {
            this._emitTracked(
              `while (${statement.negateCondition ? `!(${this._buildConditionTest(statement.condition)})` : this._buildConditionTest(statement.condition)}) {`,
              statement.line,
            );
            this.indent++;
            this._emit(LOOP_YIELD);
            this._generateStructuredStatements(statement.body, context);
            this.indent--;
            this._emit('}');
          } else {
            this._emitTracked('do {', statement.line);
            this.indent++;
            this._emit(LOOP_YIELD);
            this._generateStructuredStatements(statement.body, context);
            this.indent--;
            this._emit(
              `} while (${statement.negateCondition ? `!(${this._buildConditionTest(statement.condition)})` : this._buildConditionTest(statement.condition)});`,
            );
          }
          break;

        case 'Exit':
          if (statement.target === 'SUB') {
            this._emitTracked('return;', statement.line);
          } else if (statement.target === 'FUNCTION') {
            this._emitTracked(
              `return ${context.resultVar || 'undefined'};`,
              statement.line,
            );
          } else {
            this._emitTracked('break;', statement.line);
          }
          break;

        case 'Continue':
          this._emitTracked('continue;', statement.line);
          break;

        case 'Terminate':
          this._emitTracked('throw "__END__";', statement.line);
          break;

        case 'RaiseError':
          this._emitTracked(
            `throw _qbMakeRuntimeError(${statement.expression}, undefined, _currentSourceLine);`,
            statement.line,
          );
          break;

        default:
          if (statement.code?.length > 0) {
            this._emitTracked(statement.code[0].trimStart(), statement.line);
            for (let index = 1; index < statement.code.length; index++) {
              this._emit(statement.code[index].trimStart());
            }
          }
      }
    }
  },

  _generateTrampolineBody(body, context = {}) {
    const builder = new TrampolineBuilder(this, body, context);
    const machine = builder.build();
    const loopLabel = `_qbMainLoop_${body.name?.replace(/[^A-Za-z0-9_$]/g, '_') || 'main'}`;

    this._emit('{');
    this.indent++;
    this._emit(`let _pc = ${stateLiteral(machine.entryState)};`);
    this._emit('const _gosubStack = [];');
    this._emit('let _errorHandlerMode = "OFF";');
    this._emit('let _errorHandlerState = null;');
    this._emit(`let _errorResumeState = ${stateLiteral(machine.endState)};`);
    this._emit(`let _errorFaultState = ${stateLiteral(machine.endState)};`);
    this._emit('let _lastRuntimeError = null;');
    this._emit('let _handlingRuntimeError = false;');
    this._emit(`${loopLabel}: while (true) {`);
    this.indent++;
    this._emit(LOOP_YIELD);
    this._emit('switch (_pc) {');
    this.indent++;

    for (const state of machine.states) {
      this._emit(`case ${stateLiteral(state.id)}: {`);
      this.indent++;
      this._emit('try {');
      this.indent++;
      this._emitTrampolineState(state, machine, loopLabel);
      this.indent--;
      this._emit('} catch (_stateError) {');
      this.indent++;
      this._emitTrampolineErrorHandler(state, machine, loopLabel);
      this.indent--;
      this._emit('}');
      this.indent--;
      this._emit('}');
    }

    this._emit(`case ${stateLiteral(machine.endState)}: {`);
    this.indent++;
    if (context.procedureType === 'FUNCTION' && context.resultVar) {
      this._emit(`return ${context.resultVar};`);
    } else {
      this._emit(`break ${loopLabel};`);
    }
    this.indent--;
    this._emit('}');

    this._emit('default: {');
    this.indent++;
    this._emit(
      'throw _qbMakeRuntimeError(57, "Internal error: invalid program counter " + _pc, _currentSourceLine);',
    );
    this.indent--;
    this._emit('}');

    this.indent--;
    this._emit('}');
    this.indent--;
    this._emit('}');
    this.indent--;
    this._emit('}');
  },

  _emitTrampolineErrorHandler(state, machine, loopLabel) {
    const resumeState = stateLiteral(
      (() => {
        const target = state.errorResumeState ?? state.nextState ?? machine.endState;
        if (target === machine.endState) return machine.endState;
        if (machine.labelTargets.has(target)) return machine.labelTargets.get(target);
        return target;
      })(),
    );

    this._emit('if (_stateError === "__END__" || _stateError === "STOP") {');
    this.indent++;
    this._emit('throw _stateError;');
    this.indent--;
    this._emit('}');
    this._emit('const _normalizedStateError = _qbNormalizeRuntimeError(_stateError, _currentSourceLine);');
    this._emit('if (_handlingRuntimeError) {');
    this.indent++;
    this._emit('throw _normalizedStateError;');
    this.indent--;
    this._emit('}');
    this._emit(`_errorFaultState = ${stateLiteral(state.id)};`);
    this._emit(`_errorResumeState = ${resumeState};`);
    this._emit('_lastRuntimeError = _normalizedStateError;');
    this._emit('if (_errorHandlerMode === "RESUME_NEXT") {');
    this.indent++;
    this._emit(`_pc = ${resumeState};`);
    this._emit(`continue ${loopLabel};`);
    this.indent--;
    this._emit('}');
    this._emit('if (_errorHandlerMode === "GOTO" && _errorHandlerState) {');
    this.indent++;
    this._emit('_handlingRuntimeError = true;');
    this._emit('_pc = _errorHandlerState;');
    this._emit(`continue ${loopLabel};`);
    this.indent--;
    this._emit('}');
    this._emit('throw _normalizedStateError;');
  },

  _emitTrampolineState(state, machine, loopLabel) {
    const resolveState = (target) => {
      if (target === machine.endState) return machine.endState;
      if (machine.labelTargets.has(target)) return machine.labelTargets.get(target);
      return target;
    };

    this._emitSourceTrace(state.line);

    if (state.kind === 'raw') {
      for (const line of state.code) {
        this._emit(line.trimStart());
      }
      this._emit(`_pc = ${stateLiteral(resolveState(state.nextState))};`);
      this._emit(`continue ${loopLabel};`);
      return;
    }

    if (state.kind === 'assign') {
      this._emit(`_pc = ${stateLiteral(resolveState(state.nextState))};`);
      this._emit(`continue ${loopLabel};`);
      return;
    }

    if (state.kind === 'goto') {
      this._emit(`_pc = ${stateLiteral(resolveState(state.targetLabel))};`);
      this._emit(`continue ${loopLabel};`);
      return;
    }

    if (state.kind === 'gosub') {
      this._emit(
        `_gosubStack.push(${stateLiteral(resolveState(state.returnState))});`,
      );
      this._emit(`_pc = ${stateLiteral(resolveState(state.targetLabel))};`);
      this._emit(`continue ${loopLabel};`);
      return;
    }

    if (state.kind === 'onJump') {
      this._emit('{');
      this.indent++;
      this._emit(`const _on_idx = Math.floor(Number(${state.expression}) || 0);`);
      this._emit('let _target = null;');
      state.labels.forEach((label, i) => {
        this._emit(`if (_on_idx === ${i + 1}) _target = ${stateLiteral(resolveState(label))};`);
      });
      this._emit('if (_target) {');
      this.indent++;
      if (state.mode === 'GOSUB') {
        this._emit(`_gosubStack.push(${stateLiteral(resolveState(state.returnState))});`);
      }
      this._emit('_pc = _target;');
      this._emit(`continue ${loopLabel};`);
      this.indent--;
      this._emit('}');
      this._emit(`_pc = ${stateLiteral(resolveState(state.nextState))};`);
      this._emit(`continue ${loopLabel};`);
      this.indent--;
      this._emit('}');
      return;
    }

    if (state.kind === 'return') {
      this._emit(
        'if (_gosubStack.length === 0) throw _qbMakeRuntimeError(3, undefined, _currentSourceLine);',
      );
      this._emit('_pc = _gosubStack.pop();');
      this._emit(`continue ${loopLabel};`);
      return;
    }

    if (state.kind === 'term') {
      this._emit('throw "__END__";');
      return;
    }

    if (state.kind === 'raiseError') {
      this._emit(
        `throw _qbMakeRuntimeError(${state.expression}, undefined, _currentSourceLine);`,
      );
      return;
    }

    if (state.kind === 'onJump') {
      const nextState = stateLiteral(resolveState(state.nextState));
      const targets = `[${state.labels
        .map((label) => stateLiteral(resolveState(label)))
        .join(', ')}]`;

      this._emit(`const _onIndex = Math.trunc(Number(${state.expression}) || 0) - 1;`);
      this._emit(`const _onTargets = ${targets};`);
      this._emit('if (_onIndex >= 0 && _onIndex < _onTargets.length) {');
      this.indent++;
      if (state.mode === 'GOSUB') {
        this._emit(`_gosubStack.push(${nextState});`);
      }
      this._emit('_pc = _onTargets[_onIndex];');
      this.indent--;
      this._emit('} else {');
      this.indent++;
      this._emit(`_pc = ${nextState};`);
      this.indent--;
      this._emit('}');
      this._emit(`continue ${loopLabel};`);
      return;
    }

    if (state.kind === 'onError') {
      for (const line of state.code || []) {
        this._emit(line.trimStart());
      }

      if (state.mode === 'GOTO') {
        if (state.target === '0') {
          this._emit('_errorHandlerMode = "OFF";');
          this._emit('_errorHandlerState = null;');
        } else {
          this._emit('_errorHandlerMode = "GOTO";');
          this._emit(`_errorHandlerState = ${stateLiteral(resolveState(state.target))};`);
        }
      } else if (state.mode === 'RESUME_NEXT') {
        this._emit('_errorHandlerMode = "RESUME_NEXT";');
        this._emit('_errorHandlerState = null;');
      }

      this._emit(`_pc = ${stateLiteral(resolveState(state.nextState))};`);
      this._emit(`continue ${loopLabel};`);
      return;
    }

    if (state.kind === 'resume') {
      for (const line of state.code || []) {
        this._emit(line.trimStart());
      }

      this._emit('if (!_lastRuntimeError) {');
      this.indent++;
      this._emit('throw _qbMakeRuntimeError(20, undefined, _currentSourceLine);');
      this.indent--;
      this._emit('}');
      this._emit('_handlingRuntimeError = false;');
      this._emit('const _resumeTargetState = (() => {');
      this.indent++;
      if (state.mode === 'NEXT') {
        this._emit('return _errorResumeState;');
      } else if (state.mode === 'TARGET') {
        this._emit(`return ${stateLiteral(resolveState(state.target))};`);
      } else {
        this._emit('return _errorFaultState;');
      }
      this.indent--;
      this._emit('})();');
      this._emit('_lastRuntimeError = null;');
      this._emit('_pc = _resumeTargetState;');
      this._emit(`continue ${loopLabel};`);
      return;
    }

    if (state.kind === 'branch') {
      this._emit(
        `if (${this._buildConditionTest(state.condition)}) { _pc = ${stateLiteral(resolveState(state.trueState))}; } else { _pc = ${stateLiteral(resolveState(state.falseState))}; }`,
      );
      this._emit(`continue ${loopLabel};`);
    }
  },
};
