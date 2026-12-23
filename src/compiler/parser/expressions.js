// Auto-extracted Mixin
'use strict';
const { TokenType, BUILTIN_FUNCS } = require('../constants');
module.exports = {
_parseCall({ implicit = false } = {}) {
    const id = this._consume(TokenType.IDENTIFIER);
    if (!id) return;
    const storageName = this._isCurrentFunctionName(id.value)
      ? (this.currentProcedure?.storageName || this._resolveStorageName(id.value))
      : this._resolveStorageName(id.value);

    let args = [];
    // Without CALL, `Foo (a)` and `Foo (a), b` pass the value of `(a)`.
    if (this._isCallArgumentList(implicit)) {
      this._matchPunc('(');
      args = this._parseCallArguments(id.value);
      this._matchPunc(')');
    } else if (!this._isStmtEnd()) {
      args = this._parseCallArguments(id.value);
    }

    this._emit(`await ${this._buildCall(storageName, args)};`);
  },

  /** True when the parentheses after a SUB name hold its arguments. */
  _isCallArgumentList(implicit) {
    const isPunc = (token, value) =>
      token?.type === TokenType.PUNCTUATION && token.value === value;
    if (!isPunc(this._peek(), '(')) return false;
    if (!implicit) return true;
    let depth = 0;
    let hasComma = false;
    for (let index = this.pos; index < this.tokens.length; index++) {
      const token = this.tokens[index];
      if (token.type === TokenType.NEWLINE || token.type === TokenType.EOF) return false;
      if (isPunc(token, '(')) depth++;
      else if (isPunc(token, ',') && depth === 1) hasComma = true;
      else if (isPunc(token, ')') && --depth === 0) {
        const next = this.tokens[index + 1];
        const isEnd =
          !next || next.type === TokenType.NEWLINE || next.type === TokenType.EOF ||
          isPunc(next, ':') || next.value === 'ELSE';
        return isEnd && (hasComma || index === this.pos + 1);
      }
    }
    return false;
  },

  /**
   * The arguments of a call. An argument that is a variable, array element or
   * field also gets a `setter` when the procedure may change that parameter.
   * @returns {Array<{value: string, setter: string|null}>}
   */
  _parseCallArguments(procedureName) {
    const args = [];
    const changed = this.changedParams.get(procedureName);
    if (this._check(TokenType.PUNCTUATION) && this._peek().value === ')') return args;
    do {
      const start = this.pos;
      const value = this._parseExpr();
      const setter = changed?.[args.length] ? this._buildArgumentSetter(start) : null;
      args.push({ value, setter });
    } while (this._matchPunc(','));
    return args;
  },

  /** Reads the tokens from `start` again, as the target of an assignment. */
  _buildArgumentSetter(start) {
    const end = this.pos;
    const first = this.tokens[start];
    if (first.type !== TokenType.IDENTIFIER || this._isConst(first.value)) return null;
    if (this.functionNames.has(first.value) || !this._hasVar(first.value)) return null;
    // Only `name`, `name(...)` and `name.field`, not a longer expression.
    let depth = 0;
    for (let index = start + 1; index < end; index++) {
      const token = this.tokens[index];
      const isPunc = token.type === TokenType.PUNCTUATION;
      if (isPunc && token.value === '(') depth++;
      else if (isPunc && token.value === ')') depth--;
      else if (depth === 0 && token.type === TokenType.OPERATOR) return null;
      else if (depth === 0 && token.type === TokenType.KEYWORD && !(this.tokens[index - 1].value === '.')) {
        return null;
      }
    }
    if (this.tokens[start + 1]?.value === '(' && this.tokens[start + 2]?.value === ')') return null;

    // The checks of the target were made when its value was read.
    const emitted = this.output.length;
    this.pos = start;
    const target = this._parseAssignableTarget({ contextLabel: 'argument' });
    this.output.length = emitted;
    const isWhole = this.pos === end;
    this.pos = end;
    if (!isWhole || target.targetExpr.includes('await ')) return null;
    return `(_v) => { ${target.targetExpr} = ${this._wrapAssignmentValue(target.name, '_v', target.wrapOptions)}; }`;
  },

  _buildCall(callee, args) {
    const values = args.map((arg) => arg.value).join(', ');
    if (!args.some((arg) => arg.setter)) return `${callee}(${values})`;
    const setters = args.map((arg) => arg.setter || 'null').join(', ');
    return `_qbCallByRef(${callee}, [${values}], [${setters}])`;
  },

_parseExpr() {
    return this._parseImp();
  },

  _parseImp() {
    let left = this._parseEqv();
    while (this._matchKw('IMP')) {
      left = `_qbImp(${left}, ${this._parseEqv()})`;
    }
    return left;
  },

  _parseEqv() {
    let left = this._parseXor();
    while (this._matchKw('EQV')) {
      left = `_qbEqv(${left}, ${this._parseXor()})`;
    }
    return left;
  },

  _parseXor() {
    let left = this._parseOr();
    while (this._matchKw('XOR')) {
      left = `_qbXor(${left}, ${this._parseOr()})`;
    }
    return left;
  },

_parseOr() {
    let left = this._parseAnd();
    while (this._matchKw('OR')) {
      left = `_qbOr(${left}, ${this._parseAnd()})`;
    }
    return left;
  },

_parseAnd() {
    let left = this._parseNot();
    while (this._matchKw('AND')) {
      left = `_qbAnd(${left}, ${this._parseNot()})`;
    }
    return left;
  },

  /** NOT covers a whole comparison: `NOT a = b` is `NOT (a = b)`. */
  _parseNot() {
    return this._matchKw('NOT') ? `_qbNot(${this._parseNot()})` : this._parseCompare();
  },

_parseCompare() {
    let left = this._parseAdd();
    while (true) {
      if (this._matchOp('=')) left = this._buildComparisonExpression(left, '=', this._parseAdd());
      else if (this._matchOp('<>')) left = this._buildComparisonExpression(left, '<>', this._parseAdd());
      else if (this._matchOp('<=')) left = this._buildComparisonExpression(left, '<=', this._parseAdd());
      else if (this._matchOp('>=')) left = this._buildComparisonExpression(left, '>=', this._parseAdd());
      else if (this._matchOp('<')) left = this._buildComparisonExpression(left, '<', this._parseAdd());
      else if (this._matchOp('>')) left = this._buildComparisonExpression(left, '>', this._parseAdd());
      else break;
    }
    return left;
  },

  _buildComparisonExpression(left, operator, right) {
    const helperByOperator = {
      '=': '_qbEq',
      '<>': '_qbNe',
      '<': '_qbLt',
      '<=': '_qbLe',
      '>': '_qbGt',
      '>=': '_qbGe',
    };

    const helper = helperByOperator[operator] || '_qbEq';
    return `${helper}(${left}, ${right})`;
  },

  _buildRangeCondition(target, lower, upper) {
    return `_qbAnd(${this._buildComparisonExpression(target, '>=', lower)}, ${this._buildComparisonExpression(target, '<=', upper)})`;
  },

  _buildConditionTest(expression) {
    return `_qbCond(${expression})`;
  },


  _optimizeBinOp(left, right, op) {
    if (typeof left === 'string' && left.startsWith('"') && op === '+') {
      if (typeof right === 'string' && right.startsWith('"')) {
        return '"' + left.slice(1, -1) + right.slice(1, -1) + '"';
      }
    }
    const l = Number(left);
    const r = Number(right);
    // `\` and MOD round their operands first; leave that to the runtime.
    const isFoldable =
      (op !== '\\' && op !== 'MOD') || (Number.isInteger(l) && Number.isInteger(r));
    if (!isNaN(l) && !isNaN(r) && isFoldable) {
      if (op === '+') {
        const total = l + r;
        return Number.isFinite(total) ? String(total) : `_qbAdd(${left}, ${right})`;
      }
      if (op === '-') {
        const total = l - r;
        return Number.isFinite(total) ? String(total) : `_qbSub(${left}, ${right})`;
      }
      if (op === '*') {
        const total = l * r;
        return Number.isFinite(total) ? String(total) : `_qbMul(${left}, ${right})`;
      }
      if (op === '/') return r === 0 ? `_qbDiv(${left}, ${right})` : String(l / r);
      if (op === '\\') {
        return r === 0 ? `_qbIntDiv(${left}, ${right})` : String(Math.trunc(l / r));
      }
      if (op === '^') {
        const total = Math.pow(l, r);
        return Number.isFinite(total) ? String(total) : `_qbPow(${left}, ${right})`;
      }
      if (op === 'MOD') {
        return r === 0
          ? `_qbMod(${left}, ${right})`
          : String(Math.trunc(l) % Math.trunc(r));
      }
    }
    if (op === '+') return `_qbAdd(${left}, ${right})`;
    if (op === '-') return `_qbSub(${left}, ${right})`;
    if (op === '*') return `_qbMul(${left}, ${right})`;
    if (op === '/') return `_qbDiv(${left}, ${right})`;
    if (op === '\\') return `_qbIntDiv(${left}, ${right})`;
    if (op === '^') return `_qbPow(${left}, ${right})`;
    if (op === 'MOD') return `_qbMod(${left}, ${right})`;
    return `(${left} ${op} ${right})`;
  },

_parseAdd() {
    let left = this._parseMod();
    while (true) {
      if (this._matchOp('+')) left = this._optimizeBinOp(left, this._parseMod(), '+');
      else if (this._matchOp('-')) left = this._optimizeBinOp(left, this._parseMod(), '-');
      else break;
    }
    return left;
  },

  // From weak to strong: MOD, \, then * and /, the sign, and ^.
  _parseMod() {
    let left = this._parseIntDiv();
    while (this._matchKw('MOD')) left = this._optimizeBinOp(left, this._parseIntDiv(), 'MOD');
    return left;
  },

  _parseIntDiv() {
    let left = this._parseMul();
    while (this._matchOp('\\')) left = this._optimizeBinOp(left, this._parseMul(), '\\');
    return left;
  },

_parseMul() {
    let left = this._parseUnary();
    while (true) {
      if (this._matchOp('*')) left = this._optimizeBinOp(left, this._parseUnary(), '*');
      else if (this._matchOp('/')) left = this._optimizeBinOp(left, this._parseUnary(), '/');
      else break;
    }
    return left;
  },

_parseUnary() {
    if (this._matchOp('-')) return `(-${this._parseUnary()})`;
    if (this._matchOp('+')) return this._parseUnary();
    if (this._matchKw('NOT')) return `_qbNot(${this._parseCompare()})`;
    return this._parsePower();
  },

  _parsePower() {
    let left = this._parsePrimary();
    while (this._matchOp('^')) left = this._optimizeBinOp(left, this._parseExponent(), '^');
    return left;
  },

  /** `2 ^ -1`: a sign may follow the operator. */
  _parseExponent() {
    if (this._matchOp('-')) return `(-${this._parseExponent()})`;
    if (this._matchOp('+')) return this._parseExponent();
    return this._parsePrimary();
  },

_parsePrimary() {
  const tok = this._peek();
  if (!tok) return '0';
  
  // Handle unexpected EOF gracefully
  if (tok.type === TokenType.EOF) {
    return '0';
  }
  
  if (this._check(TokenType.NUMBER)) {
    // `1#`, `5&` and `1.5D+3` as JavaScript writes them.
    const number = this._advance().value.replace(/[~%&!#]+$/, '').replace(/d/i, 'e');
    return String(Number(number));
  }
  if (this._check(TokenType.STRING)) {
    const s = this._advance()
      .value.replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');
    return `"${s}"`;
  }
  if (this._matchPunc('(')) {
    const expr = this._parseExpr();
    this._matchPunc(')');
    return `(${expr})`;
  }
  if (this._check(TokenType.IDENTIFIER) || this._check(TokenType.KEYWORD)) {
    const name = this._advance().value;
    const upper = name.toUpperCase();
    const builtin = BUILTIN_FUNCS[upper];
    const storageName = this._resolveStorageName(name);
    const isCurrentFunctionName = this._isCurrentFunctionName(name);
    const callableName = isCurrentFunctionName
      ? (this.currentProcedure?.storageName || storageName)
      : storageName;
    const fnName = builtin ? `(${builtin})` : callableName;

    if (
      this._hasVar(name) &&
      this._peek()?.value === '(' &&
      !isCurrentFunctionName
    ) {
      this._matchPunc('(');
      // `arr()` passes the whole array, e.g. `CALL Sort(scores())`.
      if (this._matchPunc(')')) {
        return storageName;
      }
      const indices = [];
      do {
        indices.push(this._parseExpr());
      } while (this._matchPunc(','));
      this._matchPunc(')');

      // Check for member access after array index: arr(1).x
      let suffix = '';
      while (this._matchPunc('.')) {
        if (
          this._check(TokenType.IDENTIFIER) ||
          this._check(TokenType.KEYWORD)
        ) {
          suffix += this._memberAccessFragment(this._advance().value);
        }
      }
      return `(_qbArrayGet(${storageName}, ${indices.join(', ')}))${suffix}`;
    }

    if (this._matchPunc('(')) {
      if (upper === 'LEN') {
        const start = this.pos;
        const value = this._parseExpr();
        const spec = this._lengthSpecAt(start);
        this._matchPunc(')');
        return spec ? `_qbLen(${value}, ${spec})` : `${fnName}(${value})`;
      }
      if (!builtin) {
        const args = this._parseCallArguments(name);
        this._matchPunc(')');
        return `(await ${this._buildCall(callableName, args)})`;
      }
      const args = this._parseArgs();
      this._matchPunc(')');
      if (upper === 'INPUT$' && this.target === 'web' && !args.includes(',')) {
        return `(await _inputKeys(${args}))`;
      }
      return `${fnName}(${args})`;
    }

    // Check for member access: p1.Name
    if (this._matchPunc('.')) {
      let suffix = '';
      // First dot consumed
      if (
        this._check(TokenType.IDENTIFIER) ||
        this._check(TokenType.KEYWORD)
      ) {
        suffix += this._memberAccessFragment(this._advance().value);
      }
      // Chained access?
      while (this._matchPunc('.')) {
        if (
          this._check(TokenType.IDENTIFIER) ||
          this._check(TokenType.KEYWORD)
        ) {
          suffix += this._memberAccessFragment(this._advance().value);
        }
      }
      return `${storageName}${suffix}`;
    }

    // FUNCTION and DEF FN without parameters: `x = Total`.
    if (
      this.functionNames.has(name) &&
      !this.currentVars.has(name) &&
      !isCurrentFunctionName
    ) {
      return `(await ${callableName}())`;
    }

    // If it's a built-in function (like RND) and no args, call it
    if (builtin && !this._hasVar(name)) {
      return `${fnName}()`; // e.g. Math.random()
    }

    // Auto-declare undefined variables with default values
    // This handles cases where variables are used before explicit declaration
    if (!builtin && !this._hasVar(name) && !isCurrentFunctionName) {
      this._addVar(name);
      if (typeof this._defaultMetadataForName === 'function') {
        this._setVarMetadata(name, this._defaultMetadataForName(name, false));
      }
      const defaultValue =
        typeof this._defaultInitializerForName === 'function'
          ? this._defaultInitializerForName(name)
          : (name.endsWith('$') ? '""' : '0');
      this._emitImplicitVariable(storageName, defaultValue);
    }

    // A name the program declared itself wins over a built-in, e.g. CONST TRUE.
    return storageName;
  }
  this._advance();
  return '0';
},

  /** For LEN(name): the type of a TYPE or number variable, else null. */
  _lengthSpecAt(start) {
    const token = this.tokens[start];
    if (token?.type !== TokenType.IDENTIFIER || token.value.endsWith('$')) return null;
    let metadata = this._getVarMetadata(token.value);
    if (metadata?.kind === 'array' && this.tokens[start + 1]?.value === '(') metadata = metadata.element;
    else if (this.pos !== start + 1) return null;
    return metadata?.kind === 'type' || metadata?.kind === 'scalar'
      ? this._metadataToRuntimeLiteral(metadata)
      : null;
  },

_parseArgs() {
  const args = [];
  if (!this._check(TokenType.PUNCTUATION) || this._peek()?.value !== ')') {
    do {
      this._matchPunc('#'); // INPUT$(1, #1)
      args.push(this._parseExpr());
    } while (this._matchPunc(','));
  }
  return args.join(', ');
}
};
