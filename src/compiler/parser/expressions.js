// Auto-extracted Mixin
'use strict';
const { TokenType, BUILTIN_FUNCS, ASYNC_FUNCS } = require('../constants');
// Functions whose arguments are not plain values.
const SPECIAL_FUNCS = {
  _MEMGET: '_parseMemGetValue',
  _MEM: '_parseMemArgument',
  _MEMELEMENT: '_parseMemArgument',
  _CV: '_parseTypedConversion',
  '_MK$': '_parseTypedConversion',
  _CAST: '_parseTypedConversion',
  _IIF: '_parseIif',
  VARPTR: '_parseVariableAddress',
  VARSEG: '_parseVariableAddress',
  SADD: '_parseVariableAddress',
  'VARPTR$': '_parseVariableAddress',
  _OFFSET: '_parseVariableAddress',
  UBOUND: '_parseArrayBound',
  LBOUND: '_parseArrayBound',
};
const NUMBER_CODE = /^-?[\d.]+(?:e[+-]?\d+)?$/i;

module.exports = {
_parseCall({ implicit = false, isDeferred = false } = {}) {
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

    if (isDeferred) {
      // ON TIMER(1) mySub x: the SUB gets the value that x has now.
      this._emit(`await ${storageName}(..._args);`);
      return args.map(({ value }) => value);
    }
    this._emit(`await ${this._buildCall(storageName, args)};`);
    return [];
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
    const live = this.liveParams.get(procedureName);
    if (this._check(TokenType.PUNCTUATION) && this._peek().value === ')') return args;
    do {
      const start = this.pos;
      const isLive = Boolean(live?.[args.length]);
      const isByRef = isLive || Boolean(changed?.[args.length]);
      const indices = isByRef ? this._takeArgumentIndices() : [];
      const value = this._parseExpr();
      const target = isByRef ? this._buildArgumentSetter(start) : null;
      args.push({ value, setter: target?.setter ?? null, type: target?.type ?? null, isLive, indices });
    } while (this._matchPunc(','));
    return args;
  },

  /**
   * `Foo a(i)`: works out the index once, before the call, as the procedure
   * may change `i`. The tokens of the index become the name of its value.
   */
  _takeArgumentIndices() {
    const taken = [];
    const name = this._peek();
    if (name?.type !== TokenType.IDENTIFIER || this.tokens[this.pos + 1]?.value !== '(') return taken;
    if (this.functionNames.has(name.value) || !this._hasVar(name.value)) return taken;
    const start = this.pos;
    this.pos += 2;
    while (!this._isLineEnd() && this._peek().value !== ')') {
      const first = this.pos;
      const code = this._parseExpr();
      const token = this.tokens[first];
      const isPlain = this.pos === first + 1 && token.type === TokenType.NUMBER;
      if (this.pos > first && !isPlain) {
        this._astTempId = (this._astTempId || 0) + 1;
        const index = `_index_${this._astTempId}`;
        this._addVar(index);
        this._setVarMetadata(index, { kind: 'scalar', typeName: 'DOUBLE' });
        taken.push({ name: index, code });
        this.tokens.splice(first, this.pos - first, { ...token, type: TokenType.IDENTIFIER, value: index });
        this.pos = first + 1;
      }
      if (!this._matchPunc(',')) break;
    }
    this.pos = start;
    return taken;
  },

  /** The name of a type, to compare a variable with a parameter. */
  _argumentType(metadata) {
    if (metadata?.kind === 'string' || metadata?.kind === 'fixedString') return 'STRING';
    return metadata?.kind === 'scalar' ? metadata.typeName : null;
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
    return {
      setter: `(_v) => { ${target.targetExpr} = ${this._wrapAssignmentValue(target.name, '_v', target.wrapOptions)}; }`,
      type: this._argumentType(target.metadata),
    };
  },

  _buildCall(callee, args) {
    const values = args.map((arg) => {
      if (!arg.isLive || !arg.setter) return arg.value;
      if (/^\(*_ref_\w+\.v\)*$/.test(arg.value)) return arg.value.replace(/[()]|\.v/g, '');
      return `new _QbRef(() => ${arg.value}, ${arg.setter}, ${JSON.stringify(arg.type)})`;
    }).join(', ');
    const copied = args.map((arg) => (arg.isLive ? null : arg.setter));
    const call = copied.some(Boolean)
      ? `_qbCallByRef(${callee}, [${values}], [${copied.map((setter) => setter || 'null').join(', ')}], ${JSON.stringify(args.map((arg) => arg.type))})`
      : `${callee}(${values})`;
    const indices = args.flatMap((arg) => arg.indices);
    if (indices.length === 0) return call;
    return `(async (${indices.map(({ name }) => name).join(', ')}) => ${call})(${indices.map(({ code }) => code).join(', ')})`;
  },

_parseExpr() {
    let left = this._parseImp();
    // The right side of these runs only when the left side does not decide.
    for (;;) {
      const isAnd = this._matchKw('_ANDALSO');
      if (!isAnd && !this._matchKw('_ORELSE')) return left;
      const right = this._parseImp();
      left = `((_xIsTrue(${left}) ${isAnd ? '&&' : '||'} _xIsTrue(${right})) ? -1 : 0)`;
      this.exprType = this._numberType('i32');
    }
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
    if (this._matchKw('_NEGATE')) {
      const operand = this._parseNot();
      this.exprType = this._numberType('i32');
      return `(_xIsTrue(${operand}) ? 0 : -1)`;
    }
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
    // NOT keeps the type of what it turns round.
    if (type?.name === 'u64') this.exprType = this._numberType('u64');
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
    let right = this[parseRight]();
    const type = this._binaryType(leftType, this.exprType, op);
    if (type?.name === 'u64' && (op === '\\' || op === 'MOD')) {
      left = this._unsignedCode(left, leftType);
      right = this._unsignedCode(right, this.exprType);
    }
    // As in C, a whole number becomes a SINGLE before it meets one.
    if (type?.name === 'f32' && !type.isConst && !type.isWide && '+-*/'.includes(op)) {
      [left, right] = this._comparisonOperands(left, right, leftType, this.exprType);
    }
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
    const isLiteral = this._check(TokenType.NUMBER);
    const start = this.pos;
    const operand = this[parseOperand]();
    const type = this.exprType;
    if (isLiteral && this.pos === start + 1 && /[%&]$/.test(this.tokens[start].value)) return this._negateLiteral(operand, type);
    if (!type?.isConst && (type?.name === 'i16' || type?.name === 'i8')) this.exprType = this._numberType('i32');
    if (/^i/.test(type?.name || '') && !type.isConst) this.exprType = { ...this.exprType, isResult: true };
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

/** `x = list(3)` without DIM: an array with the elements up to 10. */
_parseImplicitArrayElement(name) {
    const { values } = this._parseArgs();
    this._matchPunc(')');
    return `(_qbArrayGet(${[this._declareImplicitArray(name, values), ...values].join(', ')}))`;
  },

/** Emits the array that `name` stands for, and returns its name in the output. */
_declareImplicitArray(name, values) {
    const metadata = { ...this._defaultMetadataForName(name, true), autoArray: true };
    this._requireDeclared(name, true);
    this._addVar(name);
    this._setVarMetadata(name, metadata);
    const storageName = this._resolveStorageName(name);
    const initial = this._initializerForMetadata(metadata.element, this._defaultInitializerForName(name));
    this._emitImplicitVariable(
      storageName,
      `_autodimArray(${[initial, this.optionBase, ...values].join(', ')})`,
      true,
    );
    return storageName;
  },

/** `UBOUND(list)` before anything else used list: the array starts here. */
_parseArrayBound() {
    const name = this._peek()?.value;
    const next = this.tokens[this.pos + 1]?.value;
    const isUnknown = this._check(TokenType.IDENTIFIER) && [')', ',', '('].includes(next) && !this._hasVar(name);
    if (isUnknown) this._declareImplicitArray(name, ['0']);
    return null;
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
      .replace(/"/g, '\\"')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n');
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

      return this._parseMemberPath(`(_qbArrayGet(${storageName}, ${indices.join(', ')}))`);
    }

    if (this._matchPunc('(')) {
      if (upper === 'LEN') {
        const start = this.pos;
        const value = this._parseExpr();
        const spec = this._lengthSpecAt(start);
        this._matchPunc(')');
        const element = this._wholeArrayAt(start)?.element;
        if (element) return `_xArrayBytes(${value}, ${this._metadataToRuntimeLiteral(element)})`;
        return spec ? `_qbLen(${value}, ${spec})` : `${fnName}(${value})`;
      }
      if (!this.functionNames.has(name) && SPECIAL_FUNCS[upper]) {
        const start = this.pos;
        const code = this[SPECIAL_FUNCS[upper]](upper);
        if (code) return code;
        this.pos = start;
      }
      if (!builtin && !isCurrentFunctionName && !this.functionNames.has(name)) {
        return this._parseImplicitArrayElement(name);
      }
      if (!builtin) {
        const args = this._parseCallArguments(name);
        this._matchPunc(')');
        return `(await ${this._buildCall(callableName, args)})`;
      }
      const { values, types } = this._parseArgs();
      const args = values.join(', ');
      if (upper === 'COMMAND$' && values.length > 0) {
        this._matchPunc(')');
        return `_xCommand(${args})`;
      }
      this._matchPunc(')');
      this.argumentTypes = types;
      if (upper === 'INPUT$' && this.target === 'web' && !args.includes(',')) {
        return `(await _inputKeys(${args}))`;
      }
      const call = this._wrapBuiltinCall(upper, fnName, values, types);
      return ASYNC_FUNCS.has(upper) ? `(await ${call})` : call;
    }

    // Check for member access: p1.Name
    if (this._checkPunc('.')) {
      return this._parseMemberPath(storageName, this._getVarMetadata(name)?.typeName === '_MEM');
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
      return ASYNC_FUNCS.has(upper) ? `(await ${fnName}())` : `${fnName}()`; // e.g. Math.random()
    }

    // Auto-declare undefined variables with default values
    // This handles cases where variables are used before explicit declaration
    if (!builtin && !this._hasVar(name) && !isCurrentFunctionName) {
      this._requireDeclared(name);
      this._addVar(name);
      if (typeof this._defaultMetadataForName === 'function') {
        this._setVarMetadata(name, this._defaultMetadataForName(name, false));
      }
      const defaultValue =
        typeof this._defaultInitializerForName === 'function'
          ? this._defaultInitializerForName(name)
          : (name.endsWith('$') ? '""' : '0');
      this._emitImplicitVariable(this._resolveStorageName(name), defaultValue);
      return this._resolveStorageName(name);
    }

    // A name the program declared itself wins over a built-in, e.g. CONST TRUE.
    return storageName;
  }
  this._advance();
  return '0';
},

  /** The metadata of `list()` at the token `start`, when that is all there is. */
  _wholeArrayAt(start) {
    const metadata = this._getVarMetadata(this.tokens[start]?.value);
    const isWhole =
      metadata?.kind === 'array' && this.tokens[start + 1]?.value === '(' && this.tokens[start + 2]?.value === ')';
    return isWhole ? metadata : null;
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
      if (this._checkPunc(',')) {
        // _INPUTBOX$(, "text"): an argument that is left out.
        values.push('undefined');
        types.push(null);
        continue;
      }
      if (this._checkPunc(')')) break;
      values.push(this._parseExpr());
      types.push(this.exprType);
    } while (this._matchPunc(','));
  }
  return { values, types };
}
};
