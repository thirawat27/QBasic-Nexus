// Auto-extracted Mixin
'use strict';
const { TokenType, BUILTIN_FUNCS } = require('../constants');
const NUMBER_CODE = /^-?[\d.]+(?:e[+-]?\d+)?$/i;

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
      left = this._parseBitwise(left, '_qbImp', '_parseEqv');
    }
    return left;
  },

  _parseEqv() {
    let left = this._parseXor();
    while (this._matchKw('EQV')) {
      left = this._parseBitwise(left, '_qbEqv', '_parseXor');
    }
    return left;
  },

  _parseXor() {
    let left = this._parseOr();
    while (this._matchKw('XOR')) {
      left = this._parseBitwise(left, '_qbXor', '_parseOr');
    }
    return left;
  },

_parseOr() {
    let left = this._parseAnd();
    while (this._matchKw('OR')) {
      left = this._parseBitwise(left, '_qbOr', '_parseAnd');
    }
    return left;
  },

_parseAnd() {
    let left = this._parseNot();
    while (this._matchKw('AND')) {
      left = this._parseBitwise(left, '_qbAnd', '_parseNot');
    }
    return left;
  },

  /** NOT covers a whole comparison: `NOT a = b` is `NOT (a = b)`. */
  _parseNot() {
    return this._matchKw('NOT') ? this._buildNot(this._parseNot()) : this._parseCompare();
  },

  _parseBitwise(left, helper, parseRight) {
    const leftType = this.exprType;
    const right = this[parseRight]();
    const type = this._binaryType(leftType, this.exprType, 'bits');
    this.exprType = type;
    return this._wrapResult(`${helper}(${left}, ${right})`, type, 'bits', left, right);
  },

  _buildNot(operand) {
    const type = this._binaryType(this.exprType, this.exprType, 'bits');
    this.exprType = type;
    return this._wrapResult(`_qbNot(${operand})`, type, 'bits', operand, operand);
  },

_parseCompare() {
    let left = this._parseAdd();
    let operator;
    while ((operator = ['=', '<>', '<=', '>=', '<', '>'].find((op) => this._matchOp(op)))) {
      const leftType = this.exprType;
      const right = this._parseAdd();
      left = this._buildComparisonExpression(left, operator, right, leftType, this.exprType);
      this.exprType = this._numberType('i32');
    }
    return left;
  },

  _buildComparisonExpression(left, operator, right, leftType = null, rightType = null) {
    const helperByOperator = {
      '=': '_qbEq',
      '<>': '_qbNe',
      '<': '_qbLt',
      '<=': '_qbLe',
      '>': '_qbGt',
      '>=': '_qbGe',
    };

    const helper = helperByOperator[operator] || '_qbEq';
    return `${helper}(${this._comparisonOperands(left, right, leftType, rightType).join(', ')})`;
  },

  _buildRangeCondition(target, lower, upper, targetType, lowerType, upperType) {
    return `_qbAnd(${this._buildComparisonExpression(target, '>=', lower, targetType, lowerType)}, ${this._buildComparisonExpression(target, '<=', upper, targetType, upperType)})`;
  },

  _buildConditionTest(expression) {
    return `_qbCond(${expression})`;
  },


  /** Parses the right side of `op` and joins it to `left`. */
  _parseBinary(left, op, parseRight) {
    const leftType = this.exprType;
    const right = this[parseRight]();
    const type = this._binaryType(leftType, this.exprType, op);
    this.exprType = type;
    const code = this._optimizeBinOp(left, right, op);
    if (!NUMBER_CODE.test(code)) return this._wrapResult(code, type, op, left, right);

    // A number worked out here still wraps, as `2147483647 + 1` does.
    const isLong = type?.name === 'i32' || type?.name === 'u32';
    if (isLong && !(Math.abs(Number(code)) <= 2147483647)) {
      const wrapped = Number(BigInt.asIntN(32, BigInt(left) * (op === '*' ? BigInt(right) : 1n) +
        (op === '+' ? BigInt(right) : op === '-' ? -BigInt(right) : 0n)));
      return String(type.name === 'u32' ? wrapped >>> 0 : wrapped);
    }
    return type?.name.endsWith('64') && type.name !== 'f64' && !Number.isSafeInteger(Number(code))
      ? this._wrapResult(code, type, op, left, right)
      : code;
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
      if (this._matchOp('+')) left = this._parseBinary(left, '+', '_parseMod');
      else if (this._matchOp('-')) left = this._parseBinary(left, '-', '_parseMod');
      else break;
    }
    return left;
  },

  // From weak to strong: MOD, \, then * and /, the sign, and ^.
  _parseMod() {
    let left = this._parseIntDiv();
    while (this._matchKw('MOD')) left = this._parseBinary(left, 'MOD', '_parseIntDiv');
    return left;
  },

  _parseIntDiv() {
    let left = this._parseMul();
    while (this._matchOp('\\')) left = this._parseBinary(left, '\\', '_parseMul');
    return left;
  },

_parseMul() {
    let left = this._parseUnary();
    while (true) {
      if (this._matchOp('*')) left = this._parseBinary(left, '*', '_parseUnary');
      else if (this._matchOp('/')) left = this._parseBinary(left, '/', '_parseUnary');
      else break;
    }
    return left;
  },

_parseNegative(parseOperand) {
    const operand = this[parseOperand]();
    const type = this.exprType;
    if (!type?.isConst && (type?.name === 'i16' || type?.name === 'i8')) this.exprType = this._numberType('i32');
    return this._negate(operand, type);
  },

_parseUnary() {
    if (this._matchOp('-')) return this._parseNegative('_parseUnary');
    if (this._matchOp('+')) return this._parseUnary();
    if (this._matchKw('NOT')) return this._buildNot(this._parseCompare());
    return this._parsePower();
  },

  _parsePower() {
    let left = this._parsePrimary();
    while (this._matchOp('^')) left = this._parseBinary(left, '^', '_parseExponent');
    return left;
  },

  /** `2 ^ -1`: a sign may follow the operator. */
  _parseExponent() {
    if (this._matchOp('-')) return this._parseNegative('_parseExponent');
    if (this._matchOp('+')) return this._parseExponent();
    return this._parsePrimary();
  },

_parsePrimary() {
    const start = this.pos;
    this.argumentTypes = null;
    this.exprType = null;
    const code = this._parsePrimaryCode();
    const type = this.tokens[start]?.type;
    if (type === TokenType.STRING) this.exprType = this._numberType('str');
    else if (type === TokenType.IDENTIFIER || type === TokenType.KEYWORD) {
      this.exprType = this._typeOfPrimary(start, this.argumentTypes);
    }
    return code;
  },

_parsePrimaryCode() {
  const tok = this._peek();
  if (!tok) return '0';
  
  // Handle unexpected EOF gracefully
  if (tok.type === TokenType.EOF) {
    return '0';
  }
  
  if (this._check(TokenType.NUMBER)) {
    // `1#`, `5&` and `1.5D+3` as JavaScript writes them.
    return this._parseNumberLiteral(this._advance().value);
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
      if (upper === '_MEMGET' && !this.functionNames.has(name)) return this._parseMemGetValue();
      if (!builtin) {
        const args = this._parseCallArguments(name);
        this._matchPunc(')');
        return `(await ${this._buildCall(callableName, args)})`;
      }
      if (upper === '_MEM') {
        const memory = this._parseMemArgument();
        if (memory) return memory;
      }
      const { values, types } = this._parseArgs();
      const args = values.join(', ');
      this._matchPunc(')');
      this.argumentTypes = types;
      if (upper === 'INPUT$' && this.target === 'web' && !args.includes(',')) {
        return `(await _inputKeys(${args}))`;
      }
      return this._wrapBuiltinCall(upper, fnName, values, types);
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
      return this._getVarMetadata(name)?.typeName === '_MEM'
        ? `${storageName}${suffix.toUpperCase()}`
        : `${storageName}${suffix}`;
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
  const values = [];
  const types = [];
  if (!this._check(TokenType.PUNCTUATION) || this._peek()?.value !== ')') {
    do {
      this._matchPunc('#'); // INPUT$(1, #1)
      values.push(this._parseExpr());
      types.push(this.exprType);
    } while (this._matchPunc(','));
  }
  return { values, types };
}
};
