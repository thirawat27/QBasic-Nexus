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

/** Functions with a result of one type, whatever their argument is. */
const RESULT_TYPES = {
  i16: ['CINT', 'CVI', '_CVI'],
  i32: [
    'LEN', 'ASC', 'INSTR', '_INSTRREV', 'LBOUND', 'UBOUND', 'CLNG', 'CSRLIN', 'POS', 'EOF', 'LOF',
    'LOC', 'SEEK', 'FREEFILE', 'ERR', 'ERL', 'SGN', 'CVL', '_CVL', '_WIDTH', '_HEIGHT', '_RED',
    '_GREEN', '_BLUE', '_ALPHA', '_RED32', '_GREEN32', '_BLUE32', '_ALPHA32', '_KEYHIT', '_KEYDOWN',
    '_MOUSEX', '_MOUSEY', '_MOUSEBUTTON', '_MOUSEINPUT', '_MOUSEWHEEL', 'TRUE', 'FALSE',
    '_FILEEXISTS', '_DIREXISTS', '_MEMEXISTS', '_YEAR', '_MONTH', '_DAY', '_HOUR', '_MINUTE',
    '_SECOND', '_WEEKDAY',
  ],
  u32: ['_RGB', '_RGBA', '_RGB32', '_RGBA32'],
  i64: ['_SHL', '_SHR', '_ROUND'],
  f32: ['RND', 'CSNG', 'TIMER', 'CVS', '_CVS'],
  f64: ['CDBL', '_PI', 'CVD', '_CVD'],
  fx: ['VAL'],
};
const RESULT_TYPE_BY_NAME = new Map(
  Object.entries(RESULT_TYPES).flatMap(([type, names]) =>
    names.map((name) => /** @type {[string, string]} */ ([name, type])),
  ),
);

/** The result has the type of the argument. */
const SAME_TYPE = new Set(['ABS', 'INT', 'FIX', '_CEIL']);
/** The result is SINGLE for small arguments and DOUBLE for the others. */
const FLOAT_RESULT = new Set(['SQR', 'SIN', 'COS', 'TAN', 'ATN', 'EXP', 'LOG']);
/** These take a 64-bit integer as it is. */
const TAKES_INTEGER64 = new Set([
  'STR$', 'HEX$', 'OCT$', 'ABS', 'INT', 'FIX', 'SGN', 'CLNG', 'CINT', 'CSNG', 'CDBL', '_SHL', '_SHR',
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
    return metadata?.kind === 'scalar' ? this._numberType(TYPE_NAMES[metadata.typeName]) : null;
  },

  /** `5`, `5&`, `.5`, `1E3`, `1D3`: how QB64 types a number in the source. */
  _parseNumberLiteral(text) {
    const [, digits, suffix] = /^(.*?)([~%&!#]*)$/.exec(text);
    const number = Number(digits.replace(/d/i, 'e'));
    if (suffix === '!') this.exprType = this._numberType('f32', true);
    else if (suffix.startsWith('#') || /d/i.test(digits)) this.exprType = this._numberType('f64', true);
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
        return `${digits}n`;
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
      const members = [];
      for (let index = this.pos - 1; index > start && this.tokens[index - 1].value === '.'; index -= 2) {
        members.unshift(this.tokens[index].value);
      }
      const metadata = this._getVarMetadata(name);
      if (!metadata) return members.length ? null : this._typeOfMetadata(this._defaultMetadataForName(name));
      if (metadata.typeName === '_MEM' && members.length === 1) return this._numberType('i64');
      return this._typeOfMetadata(this._getTargetMetadata(name, { arrayElement: isCall, members }));
    }
    if (this.functionNames.has(name)) return this._typeOfMetadata(this._defaultMetadataForName(name));

    const upper = String(name).toUpperCase();
    if (upper.endsWith('$') || upper === 'SPC' || upper === 'TAB') return this._numberType('str');
    if (RESULT_TYPE_BY_NAME.has(upper)) return this._numberType(RESULT_TYPE_BY_NAME.get(upper));
    if (upper === '_MEMGET') return this.memGetType;
    const argument = argumentTypes?.[0];
    if (!this._isNumberType(argument)) return null;
    if (SAME_TYPE.has(upper)) return this._numberType(argument.name);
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
    const type = types[0];
    if (type?.name === 'i64' || type?.name === 'u64') {
      if (upper === 'INT' || upper === 'FIX' || upper === '_CEIL') return `(${args[0]})`;
      if (upper === 'ABS' || upper === 'SGN') return `_qb${upper}64(${args[0]})`;
    }
    const values = args.map((arg, index) =>
      /64$/.test(types[index]?.name || '') && !types[index].isConst && !TAKES_INTEGER64.has(upper)
        ? `_qbNumber(${arg})`
        : arg,
    );
    if (upper === 'STR$') return this._numberText(values[0], type, '_qbStr');
    if (upper === 'HEX$' && type && INTEGER_BITS[type.name] === 32) {
      return `${fnName}(${values[0]}, 32)`;
    }
    return `${fnName}(${values.join(', ')})`;
  },

  /** Code for a number as text: `helper` is _qbStr, _qbItem or _qbBare. */
  _numberText(value, type, helper) {
    if (type?.name === 'str') return value;
    return type ? `${helper}(${value}, "${type.name}")` : `${helper}(${value})`;
  },

  /** An operand of PRINT USING: `^^^^` shows a DOUBLE with a D. */
  _usingValue(value, type) {
    if (type?.name === 'f32' && (type.isConst || type.isWide)) return `Math.fround(${value})`;
    if (type?.name === 'f64') return `_qbUsing(${value}, "D")`;
    return type?.name === 'fx' ? `_qbUsing(${value}, "F")` : value;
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
    return this._numberType(`${isUnsigned ? 'u' : 'i'}${bits}`, isConst);
  },

  /** Rounds or wraps the result of an operation to its type. */
  _wrapResult(code, type, op, left, right) {
    if (!type) return code;
    const { name, isConst } = type;
    // QB64 keeps the full value of an expression of constants.
    // So does a literal with a fraction, which is a double in its C++ code.
    if (name === 'f32') return isConst || type.isWide ? code : `Math.fround(${code})`;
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
    return `(-${code})`;
  },

  /** Both sides of a comparison in the type that QB64 compares them in. */
  _comparisonOperands(left, right, leftType, rightType) {
    if (!this._isNumberType(leftType) || !this._isNumberType(rightType)) return [left, right];
    const sides = [[left, leftType], [right, rightType]];
    const names = [leftType.name, rightType.name];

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

  /** `_MEM(name)`, `_MEM(list())` or `_MEM(list(2))`: the variable itself. */
  _parseMemArgument() {
    const start = this.pos;
    const token = this._peek();
    if (token?.type !== TokenType.IDENTIFIER || !this._hasVar(token.value) || this._isConst(token.value)) return null;
    const storageName = this._resolveStorageName(token.value);
    const metadata = this._getVarMetadata(token.value) || this._defaultMetadataForName(token.value);
    if (metadata?.typeName === '_MEM') return null;

    if (metadata?.kind === 'array') {
      this._advance();
      const indices = [];
      if (this._matchPunc('(') && !this._matchPunc(')')) {
        do {
          indices.push(this._parseExpr());
        } while (this._matchPunc(','));
        this._matchPunc(')');
      }
      if (this._peek()?.value === ')') {
        this._matchPunc(')');
        const spec = this._metadataToRuntimeLiteral(metadata.element);
        return `_memArray(${[`() => ${storageName}`, spec, ...indices].join(', ')})`;
      }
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
};
