'use strict';
const { TokenType } = require('../constants');

/**
 * Number types of BASIC expressions. JavaScript has one number type, but QB64
 * prints, rounds and wraps by the type, so the parser follows it. After an
 * expression is parsed, `exprType` holds `{ name, isConst }`:
 *   i8 u8 i16 u16 i32 u32 i64 u64   whole numbers
 *   f32 f64 fx                      SINGLE, DOUBLE, _FLOAT
 *   str                             text
 * or null when the type is not known.
 */

const TYPE_NAMES = {
  INTEGER: 'i16',
  LONG: 'i32',
  SINGLE: 'f32',
  DOUBLE: 'f64',
  _FLOAT: 'fx',
  _BYTE: 'i8',
  _INTEGER64: 'i64',
  _OFFSET: 'i64',
  'UNSIGNED BYTE': 'u8',
  'UNSIGNED INTEGER': 'u16',
  'UNSIGNED LONG': 'u32',
  'UNSIGNED INTEGER64': 'u64',
};

const INTEGER_BITS = { i8: 8, u8: 8, i16: 16, u16: 16, i32: 32, u32: 32, i64: 64, u64: 64 };

const DOUBLE_MATH = [
  '_ACOS', '_ASIN', '_ACOSH', '_ASINH', '_ATANH', '_ATAN2', '_HYPOT', '_COSH', '_SINH', '_TANH', '_SEC', '_CSC',
  '_COT', '_SECH', '_CSCH', '_COTH', '_ARCSEC', '_ARCCSC', '_ARCCOT', '_D2R', '_R2D', '_D2G', '_G2D', '_R2G', '_G2R',
];

/** Functions with a result of one type, whatever their argument is. */
const RESULT_TYPES = {
  i16: ['CINT', 'CVI', '_CVI', 'STRIG', 'STICK'],
  i32: [
    'LEN', 'ASC', 'INSTR', '_INSTRREV', 'LBOUND', 'UBOUND', 'CLNG', 'CSRLIN', 'POS', 'EOF', 'LOF',
    'LOC', 'SEEK', 'FREEFILE', 'ERR', 'ERL', 'SGN', 'CVL', '_CVL', '_WIDTH', '_HEIGHT', '_RED',
    '_GREEN', '_BLUE', '_ALPHA', '_RED32', '_GREEN32', '_BLUE32', '_ALPHA32', '_KEYHIT', '_KEYDOWN',
    '_MOUSEX', '_MOUSEY', '_MOUSEBUTTON', '_MOUSEINPUT', '_MOUSEWHEEL', 'TRUE', 'FALSE',
    '_FILEEXISTS', '_DIREXISTS', '_MEMEXISTS', '_YEAR', '_MONTH', '_DAY', '_HOUR', '_MINUTE',
    '_SECOND', '_WEEKDAY', 'LPOS', 'POINT', 'SCREEN', 'PEEK', 'VARPTR', 'VARSEG', 'SADD', 'SHELL',
    '_SHELLHIDE', '_COMMANDCOUNT', '_ERRORLINE', '_INCLERRORLINE', '_FREETIMER', '_STRCMP', '_STRICMP',
    '_READBIT', '_MESSAGEBOX', '_GETATTR', '_PIXELSIZE', '_DEST', '_SOURCE', '_DISPLAY', '_FONT', '_FONTWIDTH',
    '_FONTHEIGHT', '_PRINTWIDTH', '_NEWIMAGE', '_LOADIMAGE', '_COPYIMAGE', '_SNDOPEN', '_CLEARCOLOR', '_BLEND',
    '_PRINTMODE', '_MAPUNICODE', '_UPRINTWIDTH', '_UFONTHEIGHT', '_ULINESPACING', '_UCHARPOS', '_STATUSCODE',
    '_LOGMINLEVEL', '_DESKTOPWIDTH', '_DESKTOPHEIGHT', '_SCREENEXISTS', '_LOADFONT', '_SNDCOPY', '_SNDNEW',
  ],
  u32: [
    '_RGB', '_RGBA', '_RGB32', '_RGBA32', '_HSB32', '_HSBA32', '_ADLER32', '_CRC32', '_DEFAULTCOLOR',
    '_BACKGROUNDCOLOR', '_PALETTECOLOR', '_COLORCHOOSERDIALOG',
  ],
  i64: ['_ROUND', '_FILELEN', '_OFFSET'],
  u64: ['_SHL', '_SHR', '_SETBIT', '_RESETBIT', '_TOGGLEBIT'],
  f32: ['RND', 'CSNG', 'CVS', '_CVS', 'CVSMBF'],
  f64: [
    'CDBL', '_PI', 'CVD', '_CVD', 'CVDMBF', '_UPTIME', '_HUE32', '_SATURATION32', '_BRIGHTNESS32',
    ...DOUBLE_MATH,
  ],
  fx: ['VAL'],
};
const RESULT_TYPE_BY_NAME = new Map(
  Object.entries(RESULT_TYPES).flatMap(([type, names]) =>
    names.map((name) => /** @type {[string, string]} */ ([name, type])),
  ),
);

/** These take the result of an operation as a signed number, also when it has 64 bits without a sign. */
const TAKES_SIGNED = new Set([
  'STR$', 'HEX$', 'OCT$', '_BIN$', 'ABS', 'SGN', 'INT', 'FIX', '_CEIL', '_TOSTR$', '_MIN', '_MAX', '_CLAMP',
]);
/** The result has the type of the argument. */
const SAME_TYPE = new Set(['ABS', 'INT', 'FIX', '_CEIL']);
/** The result is SINGLE for small arguments and DOUBLE for the others. */
const FLOAT_RESULT = new Set(['SQR', 'SIN', 'COS', 'TAN', 'ATN', 'EXP', 'LOG']);
/** The arguments of these say the type, see _parseTypedConversion. */
const TYPED_FUNCS = new Set(['_MEMGET', '_CV', '_CAST', '_IIF']);
/** These take a 64-bit integer as it is. */
const TAKES_INTEGER64 = new Set([
  'STR$', 'HEX$', 'OCT$', 'ABS', 'INT', 'FIX', 'SGN', 'CLNG', 'CINT', 'CSNG', 'CDBL', '_SHL', '_SHR',
  '_SETBIT', '_RESETBIT', '_TOGGLEBIT', '_READBIT', '_ROL', '_ROR', '_TOSTR$',
]);

const isInteger = (type) => type in INTEGER_BITS;
const isFloat = (type) => type === 'f32' || type === 'f64' || type === 'fx';
const NUMBER_CODE = /^\(?-?\d+(?:\.\d+)?(?:e[+-]?\d+)?\)?$/i;

module.exports = {
  _numberType(name, isConst = false) {
    return name ? { name, isConst } : null;
  },

  _isNumberType(type) {
    return Boolean(type) && type.name !== 'str';
  },

  _typeOfMetadata(metadata) {
    if (metadata?.kind === 'string' || metadata?.kind === 'fixedString') return this._numberType('str');
    if (metadata?.kind !== 'scalar') return null;
    const bits = /^(UNSIGNED )?BIT (\d+)$/.exec(metadata.typeName);
    if (!bits) return this._numberType(TYPE_NAMES[metadata.typeName]);
    const size = [8, 16, 32, 64].find((width) => width >= Number(bits[2]));
    return this._numberType(`${bits[1] ? 'u' : 'i'}${size}`);
  },

  /** `5`, `5&`, `.5`, `1E3`, `1D3`: how QB64 types a number in the source. */
  _parseNumberLiteral(text) {
    const [, digits, suffix] = /^(.*?)((?:[~%&!#]|`\d*)*)$/.exec(text);
    const number = Number(digits.replace(/[df]/i, 'e'));
    const sized = { '%': 16, '%%': 8, '&': 32, '&&': 64 }[suffix.replace('~', '')];
    if (sized && /^\d+$/.test(digits)) {
      // `40000%` is -25536: the symbol says how many bits there are.
      const isUnsigned = suffix.startsWith('~');
      const value = BigInt[isUnsigned ? 'asUintN' : 'asIntN'](sized, BigInt(digits));
      this.exprType = this._numberType(`${isUnsigned ? 'u' : 'i'}${sized}`, true);
      const isSafe = Number.isSafeInteger(Number(value));
      return isSafe ? (value < 0n ? `(${value})` : String(value)) : value < 0n ? `(${value}n)` : `${value}n`;
    }
    if (suffix === '!') this.exprType = this._numberType('f32', true);
    else if (suffix.startsWith('#') || /[df]/i.test(digits)) this.exprType = this._numberType('f64', true);
    else if (/e/i.test(digits)) this.exprType = this._numberType('f32', true);
    else if (digits.includes('.')) {
      const significant = digits.replace('.', '').replace(/^0+/, '');
      this.exprType = this._numberType(significant.length > 7 ? 'f64' : 'f32', true);
    } else {
      const isLong = suffix.includes('&') || Math.abs(number) > 32767;
      const isLong64 = suffix.includes('&&') || number > 2147483647 || number < -2147483648;
      this.exprType = this._numberType(isLong64 ? 'i64' : isLong ? 'i32' : 'i16', true);
      if (!Number.isSafeInteger(number)) {
        if (BigInt(digits) > 0x7FFFFFFFFFFFFFFFn) this.exprType = this._numberType('u64', true);
        return number < 0 ? `(${digits}n)` : `${digits}n`;
      }
    }
    return number < 0 ? `(${number})` : String(number);
  },

  /** The type of the primary expression in tokens `start` up to `this.pos`. */
  _typeOfPrimary(start, argumentTypes) {
    const token = this.tokens[start];
    const name = token.value;
    const isCall = this.tokens[start + 1]?.value === '(';
    if (this._hasVar(name) && !(isCall && this._isCurrentFunctionName(name))) {
      if (this._isConst(name)) return this.constTypes.get(this._resolveStorageName(name)) || null;
      const members = this._membersBetween(start + 1, this.pos);
      const metadata = this._getVarMetadata(name);
      if (!metadata) {
        const type = members.length ? null : this._typeOfMetadata(this._defaultMetadataForName(name));
        return type && { ...type, isVariable: true };
      }
      if (metadata.typeName === '_MEM' && members.length === 1) return this._numberType('i64');
      const type = this._typeOfMetadata(this._getTargetMetadata(name, { arrayElement: isCall, members }));
      return type && { ...type, isVariable: true };
    }
    if (this.functionNames.has(name)) return this._typeOfMetadata(this._defaultMetadataForName(name));

    const upper = String(name).toUpperCase();
    if (upper.endsWith('$') || upper === 'SPC' || upper === 'TAB') return this._numberType('str');
    if (RESULT_TYPE_BY_NAME.has(upper)) return this._numberType(RESULT_TYPE_BY_NAME.get(upper));
    if (TYPED_FUNCS.has(upper)) return this.typedResult;
    if (upper === 'TIMER') return this._numberType(isCall ? 'f64' : 'f32');
    const argument = argumentTypes?.[0];
    if (!this._isNumberType(argument)) return null;
    if (upper === '_MIN' || upper === '_MAX' || upper === '_CLAMP') {
      const type = argumentTypes.map((item) => this._signedType(item)).reduce((left, right) => this._binaryType(left, right, '+'));
      return type?.name === 'u64' ? this._numberType('u64') : type;
    }
    if (upper === '_ROL' || upper === '_ROR') return this._numberType(argument.name.replace(/^[if]/, 'u'));
    if (SAME_TYPE.has(upper)) return this._numberType(this._signedType(argument).name);
    // Rounded where it is printed or stored, not inside a longer expression.
    if (FLOAT_RESULT.has(upper)) return { ...this._numberType(this._floatTypeOf(argument.name)), isWide: true };
    return null;
  },

  /** SINGLE holds whole numbers up to 16 bits, the longer ones need DOUBLE. */
  _floatTypeOf(type) {
    if (isFloat(type)) return type;
    return INTEGER_BITS[type] <= 16 ? 'f32' : 'f64';
  },

  /** A call of a built-in function, with what its number types ask for. */
  _wrapBuiltinCall(upper, fnName, args, types) {
    // Next to a fraction the number keeps the value that it has without a sign.
    if (TAKES_SIGNED.has(upper) && (!/^_(?:MIN|MAX|CLAMP)$/.test(upper) || types.every((item) => isInteger(item?.name)))) {
      args = args.map((arg, index) => this._signedCode(arg, types[index]));
      types = types.map((item) => this._signedType(item));
    }
    const type = types[0];
    if (type?.name === 'i64' || type?.name === 'u64') {
      if (upper === 'INT' || upper === 'FIX' || upper === '_CEIL') return `(${args[0]})`;
      if (upper === 'ABS' || upper === 'SGN') return `_qb${upper}64(${args[0]})`;
    }
    // Whole numbers stay whole; next to a fraction they are fractions too.
    const isWhole = /^_(?:MIN|MAX|CLAMP)$/.test(upper) && types.every((item) => isInteger(item?.name));
    const values = args.map((arg, index) =>
      !isWhole && /64$/.test(types[index]?.name || '') && !types[index].isConst && !TAKES_INTEGER64.has(upper)
        ? `_qbNumber(${arg})`
        : arg,
    );
    if (upper === 'STR$') return this._numberText(values[0], type, '_qbStr');
    if (/^(HEX|OCT|_?BIN)\$$/.test(upper)) {
      // A negative number fills its type; what an operator made has no size of its own.
      const bits = type?.isResult || (/64$/.test(type?.name || '') && !type.isVariable) ? 0 : INTEGER_BITS[type?.name] || 32;
      const value = type?.name === 'u64' && bits === 0 ? `_qbWrap(${values[0]}, 64, false)` : values[0];
      return `${fnName}(${value}, ${bits})`;
    }
    if (upper === '_TOSTR$') return `_xToStr(${[values[0], `"${type?.name || 'f64'}"`, ...values.slice(1)].join(', ')})`;
    if (upper === '_ROL' || upper === '_ROR') {
      return `_xRotate(${values.join(', ')}, ${INTEGER_BITS[type?.name] || 32}, ${upper === '_ROL'})`;
    }
    if (upper === 'EXP') return `${fnName}(${values[0]}, "${this._floatTypeOf(type?.name || 'f64')}")`;
    return `${fnName}(${values.join(', ')})`;
  },

  /** Code for a number as text: `helper` is _qbStr, _qbItem or _qbBare. */
  _numberText(value, type, helper) {
    if (type?.name === 'str') return value;
    return type ? `${helper}(${this._signedCode(value, type)}, "${this._signedType(type).name}")` : `${helper}(${value})`;
  },

  /** An operand of PRINT USING: `^^^^` shows a DOUBLE with a D. */
  _usingValue(value, type) {
    if (this._signedType(type) !== type) return this._signedCode(value, type);
    if (type?.name === 'f32' && (type.isConst || type.isWide)) return `Math.fround(${value})`;
    if (type?.name === 'f64') return `_qbUsing(${value}, "D")`;
    return type?.name === 'fx' ? `_qbUsing(${value}, "F")` : value;
  },

  /** `_CV(LONG, a$)`, `_MK$(LONG, n)` and `_CAST(LONG, n)`. */
  _parseTypedConversion(upper) {
    // The older form gives the name of the type as text: _CV("LONG", a$).
    const isText = this._check(TokenType.STRING);
    const spec = isText ? null : this._parseTypeSpec('');
    if (isText) {
      const args = [this._parseExpr()];
      while (this._matchPunc(',')) args.push(this._parseExpr());
      this._matchPunc(')');
      this.typedResult = upper === '_CV' ? this._numberType('f64') : null;
      return `${upper === '_CV' ? '_cv' : '_mk$'}(${args.join(', ')})`;
    }
    this._matchPunc(',');
    const value = this._parseExpr();
    const isNumber = this._isNumberType(this.exprType);
    this._matchPunc(')');
    const literal = this._typeSpecToRuntimeLiteral(spec);
    this.typedResult = this._typeOfMetadata(this._getTypeMetadata(spec));
    // As in C, _CAST to a whole number drops the fraction instead of rounding it.
    if (upper === '_CAST' && isInteger(this.typedResult?.name)) return `_coerceTypedValue(${literal}, _xTruncate(${value}))`;
    if (upper === '_CV') return `_xCv(${literal}, ${value})`;
    if (upper === '_CAST') return `_coerceTypedValue(${literal}, ${value})`;
    return `_serializeTypedValue(${isNumber ? `_coerceTypedValue(${literal}, ${value})` : value}, ${literal})`;
  },

  /** `_IIF(test, a, b)`: only the value that is asked for is worked out. */
  _parseIif() {
    const test = this._parseExpr();
    this._matchPunc(',');
    const left = this._parseExpr();
    const leftType = this.exprType;
    this._matchPunc(',');
    const right = this._parseExpr();
    this.typedResult = this._binaryType(leftType, this.exprType, '+');
    if (this.typedResult?.name === 'u64') this.typedResult = this._numberType('u64');
    this._matchPunc(')');
    return `(_xIsTrue(${test}) ? ${left} : ${right})`;
  },

  /** VARSEG, VARPTR, SADD, VARPTR$ and _OFFSET of a variable. */
  _parseVariableAddress(upper) {
    const start = this.pos;
    const name = this._peek()?.value;
    if (upper === 'VARPTR$') {
      const value = this._parseExpr();
      this._matchPunc(')');
      return `_xPointer(() => ${value})`;
    }
    if (['_OFFSET', 'SADD', 'VARSEG'].includes(upper) && this._typeOfVariableAt(start) === 'string') {
      const target = this._parseAssignableTarget({ contextLabel: upper });
      this._matchPunc(')');
      if (upper === 'VARSEG') return '_xTextSegment()';
      return `${upper === 'SADD' ? '_xSadd' : '_xTextOffset'}(${JSON.stringify(target.targetExpr)}, () => ${target.targetExpr}, (_v) => { ${target.targetExpr} = _v; })`;
    }
    const element = this._parseMemArgument('_MEM');
    if (!element) return null;
    const storageName = this._resolveStorageName(name);
    const metadata = this._getVarMetadata(name);
    const isElement = metadata?.kind === 'array' && this.tokens[start + 2]?.value !== ')';
    const whole =
      metadata?.kind === 'array'
        ? `_memArray(() => ${storageName}, ${this._metadataToRuntimeLiteral(metadata.element)})`
        : element;
    const key = JSON.stringify(storageName);
    if (upper === 'VARSEG') return `_xVarseg(${key}, () => ${whole})`;
    return `${upper === '_OFFSET' ? '_xOffset' : '_xVarptr'}(${key}, () => ${whole}${isElement ? `, ${element}` : ''})`;
  },

  _binaryType(left, right, op) {
    if (!left || !right) return null;
    const a = left.name;
    const b = right.name;
    if (a === 'str' || b === 'str') return op === '+' ? this._numberType('str') : null;
    const isConst = left.isConst && right.isConst;
    const areIntegers = isInteger(a) && isInteger(b);

    if (op === '\\' || op === 'MOD' || op === 'bits') {
      if (!areIntegers) return this._numberType('i64', isConst);
    } else if (op === '/' && areIntegers) return this._numberType('fx', isConst);
    else if (op === '^' || !areIntegers) {
      const types = op === '^' ? [this._floatTypeOf(a), this._floatTypeOf(b)] : [a, b];
      const name = ['fx', 'f64', 'f32'].find((type) => types.includes(type));
      const isWide = [left, right].some((type) => type.isWide || (type.isConst && isFloat(type.name)));
      const type = this._numberType(name, isConst);
      if (isWide) type.isWide = true;
      return type;
    }

    // As in C: at least 32 bits, and unsigned wins at the same size.
    const bits = Math.max(32, INTEGER_BITS[a], INTEGER_BITS[b]);
    const isUnsigned = [a, b].some((type) => type === `u${bits}`);
    return { ...this._numberType(`${isUnsigned ? 'u' : 'i'}${bits}`, isConst), isResult: true };
  },

  /** What `+`, `\\` or AND makes of _UNSIGNED _INTEGER64 is shown as _INTEGER64. */
  _signedType(type) {
    return type?.name === 'u64' && type.isResult ? { ...type, name: 'i64' } : type;
  },

  _signedCode(code, type) {
    return this._signedType(type) === type ? code : `_qbWrap(${code}, 64, false)`;
  },

  /** An operand that meets an _UNSIGNED _INTEGER64 has no sign either: -1 is the largest number. */
  _unsignedCode(code, type) {
    const isPositive = !isInteger(type?.name) || type.name.startsWith('u') || (NUMBER_CODE.test(code) && !code.includes('-'));
    return isPositive ? code : `_qbWrap(${code}, 64, true)`;
  },

  /** Rounds or wraps the result of an operation to its type. */
  _wrapResult(code, type, op, left, right) {
    if (!type) return code;
    const { name, isConst } = type;
    // QB64 keeps the full value of an expression of constants.
    // So does a literal with a fraction, which is a double in its C++ code.
    if (name === 'f32') return isConst || type.isWide ? code : `Math.fround(${code})`;
    if (name === 'u64' && op === 'bits') return `_qbWrap(${code}, 64, true)`;
    if (name === 'i64' || name === 'u64') {
      return '+-*'.includes(op) ? `_qbInteger64(${left}, ${right}, "${op}", ${name === 'u64'})` : code;
    }
    if (name === 'u32') return op === '*' ? `(_qbMul32(${left}, ${right}) >>> 0)` : `(${code} >>> 0)`;
    if (name !== 'i32') return code;
    if (op === '*') return `_qbMul32(${left}, ${right})`;
    return op === '+' || op === '-' ? `(${code} | 0)` : code;
  },

  _negate(code, type) {
    if (type?.name === 'u32') return `(-${code} >>> 0)`;
    if (type?.name === 'u64') return `_qbInteger64(0, ${code}, "-", true)`;
    return `(-${code})`;
  },

  /** `-1~&` and `-32768%`: the sign belongs to the number, which then wraps. */
  _negateLiteral(code, type) {
    const bits = INTEGER_BITS[type.name];
    if (!bits) return `(-${code})`;
    const value = -BigInt(code.replace(/[()n]/g, ''));
    const wrapped = type.name.startsWith('u') ? BigInt.asUintN(bits, value) : BigInt.asIntN(bits, value);
    return Number.isSafeInteger(Number(wrapped)) ? `(${wrapped})` : `(${wrapped}n)`;
  },

  /** Both sides of a comparison in the type that QB64 compares them in. */
  _comparisonOperands(left, right, leftType, rightType) {
    if (!this._isNumberType(leftType) || !this._isNumberType(rightType)) return [left, right];
    const sides = [[left, leftType], [right, rightType]];
    const names = [leftType.name, rightType.name];
    if (names.includes('u64') && names.every(isInteger)) return sides.map(([code, type]) => this._unsignedCode(code, type));

    if (names.includes('f32')) {
      return sides.map(([code, type]) => {
        const isRounded = type.name === 'f32' && !type.isConst && !type.isWide;
        const isExact =
          INTEGER_BITS[type.name] <= 16 ||
          (NUMBER_CODE.test(code) && Math.fround(Number(code.replace(/[()]/g, ''))) === Number(code.replace(/[()]/g, '')));
        if (isRounded || isExact) return code;
        return /64$/.test(type.name) ? `Math.fround(_qbNumber(${code}))` : `Math.fround(${code})`;
      });
    }
    // `c& = _RGB32(...)`: the same 32 bits are the same colour.
    if (names.includes('u32') && names.every((name) => INTEGER_BITS[name] <= 32)) {
      return sides.map(([code, type]) => (type.name.startsWith('u') ? code : `(${code} >>> 0)`));
    }
    return [left, right];
  },

  /** The kind of a plain variable that stands alone before the closing bracket. */
  _typeOfVariableAt(index) {
    const name = this.tokens[index]?.value;
    if (this.tokens[index + 1]?.value !== ')' || !this._hasVar(name) || this._isConst(name)) return null;
    return (this._getVarMetadata(name) || this._defaultMetadataForName(name))?.kind;
  },

  /** `_MEM(name)`, `_MEM(list())` or `_MEM(list(2))`: the variable itself. */
  _parseMemArgument(upper) {
    const start = this.pos;
    if (upper === '_MEM' && this._isOffsetAndSize()) {
      const offset = this._parseExpr();
      this._matchPunc(',');
      const size = this._parseExpr();
      this._matchPunc(')');
      return `_xMemAt(${offset}, ${size})`;
    }
    const token = this._peek();
    if (token?.type !== TokenType.IDENTIFIER || !this._hasVar(token.value) || this._isConst(token.value)) return null;
    const metadata = this._getVarMetadata(token.value) || this._defaultMetadataForName(token.value);
    if (metadata?.typeName === '_MEM') return null;

    if (metadata?.kind === 'array') {
      const memory = this._parseArrayMemory(metadata);
      if (this._matchPunc(')')) return upper === '_MEMELEMENT' ? `_memElement(${memory})` : memory;
      this.pos = start;
    }

    const emitted = this.output.length;
    const target = this._parseAssignableTarget({ contextLabel: '_MEM' });
    this.output.length = emitted;
    if (this._peek()?.value !== ')' || !target.metadata || target.metadata.kind === 'string') {
      this.pos = start;
      return null;
    }
    this._matchPunc(')');
    const spec = this._metadataToRuntimeLiteral(target.metadata);
    return `_memVariable(() => ${target.targetExpr}, (_v) => { ${target.targetExpr} = _v; }, ${spec})`;
  },

  /** `_MEM(offset, size)`: a comma outside of the inner brackets. */
  _isOffsetAndSize() {
    let depth = 0;
    for (let index = this.pos; index < this.tokens.length; index++) {
      const { value, type } = this.tokens[index];
      if (type === TokenType.NEWLINE || type === TokenType.EOF) return false;
      if (type !== TokenType.PUNCTUATION) continue;
      if (value === '(') depth++;
      else if (value === ')' && depth-- === 0) return false;
      else if (value === ',' && depth === 0) return true;
    }
    return false;
  },

  /** `list`, `list()` or `list(2)`: the memory from that element to the end. */
  _parseArrayMemory(metadata) {
    const storageName = this._resolveStorageName(this._advance().value);
    const indices = [];
    if (this._matchPunc('(') && !this._matchPunc(')')) {
      do {
        indices.push(this._parseExpr());
      } while (this._matchPunc(','));
      this._matchPunc(')');
    }
    const spec = this._metadataToRuntimeLiteral(metadata.element);
    return `_memArray(${[`() => ${storageName}`, spec, ...indices].join(', ')})`;
  },
};
