// Auto-extracted Mixin
'use strict';
const { TokenType } = require('../constants');

const NUMERIC_TYPES = new Set([
  'INTEGER',
  'LONG',
  'SINGLE',
  'DOUBLE',
  'ANY',
  '_BIT',
  '_BYTE',
  '_INTEGER64',
  '_FLOAT',
  '_UNSIGNED',
  '_OFFSET',
  '_MEM',
]);

// Type suffixes of two or three characters.
const LONG_SUFFIX_TYPES = {
  '~%': 'UNSIGNED INTEGER',
  '~&': 'UNSIGNED LONG',
  '%%': '_BYTE',
  '~%%': 'UNSIGNED BYTE',
  '&&': '_INTEGER64',
  '~&&': 'UNSIGNED INTEGER64',
  '##': '_FLOAT',
  '%&': '_OFFSET',
  '~%&': '_OFFSET',
};
const LONG_SUFFIX_RE = /(?:~?(?:&&|%%|%&)|~[%&]|##)$/;
const UNSIGNED_TYPES = ['INTEGER', 'LONG', '_BYTE', '_INTEGER64', '_OFFSET', '_BIT'];

module.exports = {
_parseDim(options = {}) {
    let isShared = Boolean(options.forceShared);
    if (!options.forceShared && this._matchKw('SHARED')) {
      isShared = true;
    }
    // `DIM AS INTEGER a, b`
    const commonType = this._matchKw('AS') ? this._parseTypeSpec('') : null;
    do {

      const id = this._consume(TokenType.IDENTIFIER);
      if (!id) break;

      const name = id.value;
      this._checkNewName(name, 'variable name');
      const isKnownArray = this._hasVar(name) && this._getVarMetadata(name)?.kind === 'array';
      this._addVar(name);
      const storageName = this._resolveStorageName(name);
      if (isShared) this.sharedVars.add(name);

      const dimensions = this._parseOptionalDimensions();
      const typeSpec = commonType || this._parseDeclaredTypeSpec(name);
      const metadata = this._getTypeMetadata(typeSpec, dimensions.length > 0);
      if (options.isCommon && dimensions.length > 0) (this.commonArrays ??= new Set()).add(name);

      if (metadata) {
        if (isShared && this.scopeMetadata[0]) {
          this.scopeMetadata[0].set(name, metadata);
        }
        this._setVarMetadata(name, metadata);
      }

      const initializer = this._getTypeInitializer(
        typeSpec,
        dimensions.length > 0,
      );

      this._noteModuleVariable(storageName, dimensions.length > 0 ? null : initializer);
      const isDynamic =
        this.commonArrays?.has(name) || this.hasDynamicArrays || dimensions.some(({ isConst }) => !isConst) ||
        Boolean(this.currentProcedure && !this.currentProcedure.isStatic);
      const value = dimensions.length > 0 ? this._markDynamic(this._makeArrayExpression(typeSpec, dimensions), isDynamic) : initializer;
      // `DIM list(5)` before `COMMON list()` made the array already.
      if (options.isCommon && isKnownArray && dimensions.length > 0) this._emitCommon(name, storageName);
      else {
        if (this._isStaticStorage(storageName)) this._emit(`if (${storageName} === undefined) ${storageName} = ${value};`);
        else this._emit(`var ${storageName} = ${value};`);
        if (options.isCommon) this._emitCommon(name, storageName);
      }
    } while (this._matchPunc(','));
  },

/** Takes the value that the program before gave with CHAIN, if there is one. */
_emitCommon(name, storageName) {
    const metadata = this._getVarMetadata(name);
    const given = `_qbCommon(${storageName}, () => ${storageName})`;
    const spec = metadata?.kind === 'scalar' ? this._metadataToRuntimeLiteral(metadata) : null;
    this._emit(`${storageName} = ${spec ? `_coerceTypedValue(${spec}, ${given})` : given};`);
  },

_parseConst() {
    do {
      const id = this._consume(TokenType.IDENTIFIER);
      if (!id) return;
      this._checkNewName(id.value);

      this._consumeOp('=');
      const val = this._parseExpr();
      this._addConst(id.value);
      const type = /[^A-Za-z0-9_]$/.test(id.value)
        ? this._typeOfMetadata(this._defaultMetadataForName(id.value))
        : this.exprType;
      this.constTypes.set(this._resolveStorageName(id.value), type && { ...type, isConst: true });
      this._emitDeclaration(`var ${this._resolveStorageName(id.value)} = ${val};`);
    } while (this._matchPunc(','));
  },

_parseRedim() {
    const preserve = this._matchWord('PRESERVE') || this._matchWord('_PRESERVE');
    let isShared = false;
    if (this._matchKw('SHARED')) {
      isShared = true;
    }

    const commonType = this._matchKw('AS') ? this._parseTypeSpec('') : null;
    do {

      const id = this._consume(TokenType.IDENTIFIER);
      if (!id) break;

      const name = id.value;
      const storageName = this._resolveStorageName(name);
      const isRedeclaring = this.currentVars.has(name) || (this.scopes.length > 1 && this.sharedVars.has(name));
      const dimensions = this._parseOptionalDimensions();
      const typeSpec = commonType || this._parseDeclaredTypeSpec(name);
      const metadata = this._getTypeMetadata(typeSpec, dimensions.length > 0);

      if (isShared) this.sharedVars.add(name);

      if (metadata) {
        if (isShared && this.scopeMetadata[0]) {
          this.scopeMetadata[0].set(name, metadata);
        }
        this._setVarMetadata(name, metadata);
      }

      if (dimensions.length > 0) {
        const isPreserved = preserve && this._hasVar(name);
        if (isPreserved || isRedeclaring) {
          const next = isPreserved
            ? this._markDynamic(this._makePreservedArrayExpression(storageName, typeSpec, dimensions))
            : this._markDynamic(this._makeArrayExpression(typeSpec, dimensions));
          this._emit(`${storageName} = ${this.hasArrayParams ? `_redimInPlace(${storageName}, ${next})` : next};`);
        } else {
          this._addVar(name);
          this._emit(`var ${storageName} = ${this._markDynamic(this._makeArrayExpression(typeSpec, dimensions))};`);
        }
      } else {
        const initializer = this._getTypeInitializer(typeSpec, false);

        if (isRedeclaring) {
          this._emit(`${storageName} = ${initializer};`);
        } else {
          this._addVar(name);
          this._emit(`var ${storageName} = ${initializer};`);
        }
      }
    } while (this._matchPunc(','));
  },

_parseType() {
    // `TYPE Point`: the name may also be the name of a function.
    const id = this._consumeNameToken();
    if (!id) return;

    const typeName = id.value;
    const fields = [];

    this._matchPunc(':');
    this._skipNewlines();

    while (!this._checkKw('END') && !this._isEnd()) {
      this._skipNewlines();

      if (!(this._check(TokenType.IDENTIFIER) || this._check(TokenType.KEYWORD))) {
        if (!this._checkKw('END')) this._advance();
        continue;
      }

      // `AS INTEGER x, y` or `x AS INTEGER`; a field may be an array.
      const commonType = this._matchKw('AS') ? this._parseTypeSpec('') : null;
      do {
        const fieldName = this._consumeNameToken()?.value;
        if (!fieldName) break;
        const dimensions = this._parseOptionalDimensions();
        const spec = commonType || this._parseDeclaredTypeSpec(fieldName);
        fields.push({ name: fieldName, spec: dimensions.length > 0 ? { kind: 'array', element: spec, dimensions } : spec });
      } while (commonType && this._matchPunc(','));

      while (!this._isLineEnd() && !this._checkPunc(':')) this._advance();
      this._matchPunc(':');
      this._skipNewlines();
    }

    this._matchKw('END');
    this._matchKw('TYPE');

    const fieldSpec = fields
      .map((field) => `${JSON.stringify(field.name)}: ${this._typeSpecToRuntimeLiteral(field.spec)}`)
      .join(', ');
    const typeDefinition = Object.create(null);

    for (const field of fields) {
      typeDefinition[String(field.name).toUpperCase()] = field.spec;
    }

    this.typeDefinitions.set(String(typeName).toUpperCase(), typeDefinition);

    this._emitDeclaration(
      `var ${this._typeStorageName(typeName)} = _defineType("${typeName}", { ${fieldSpec} });`,
    );
  },

_parseErase() {
    do {
      const id = this._consume(TokenType.IDENTIFIER);
      if (!id) break;
      const storageName = this._resolveStorageName(id.value);
      const element = this._getVarMetadata(id.value)?.element;
      const initial =
        element && element.kind !== 'scalar'
          ? `, () => ${this._initializerForMetadata(element, '""')}`
          : '';
      this._emit(`${storageName} = _eraseArray(${storageName}${initial});`);
    } while (this._matchPunc(','));
  },

  /** `_ARRAYCOPY a(1 TO 3) TO b(5)`; empty parentheses stand for the whole array. */
  _parseArrayCopy() {
    const parseArray = (isSource) => {
      const id = this._consume(TokenType.IDENTIFIER);
      let code = id ? this._resolveStorageName(id.value) : '[]';
      let type = this._getVarMetadata(id?.value)?.element;
      while (this._matchPunc('.')) {
        const field = String(this._consumeNameToken()?.value || '');
        code += `.${field}`;
        type = this.typeDefinitions.get(String(type?.typeName || '').toUpperCase())?.[field.toUpperCase()]?.element;
      }
      if (!this._matchPunc('(')) {
        this._recordError(`_ARRAYCOPY ${isSource ? 'source' : 'destination'} must be an array.`);
        this._skipToEndOfLine();
        return null;
      }
      const places = [];
      while (!this._matchPunc(')') && !this._isStmtEnd()) {
        const first = this._parseExpr();
        if (isSource && !this._matchKw('TO')) this._recordError('_ARRAYCOPY source dimension requires lower TO upper.');
        places.push(isSource ? `[${first}, ${this._parseExpr()}]` : first);
        if (!this._matchPunc(',')) {
          this._matchPunc(')');
          break;
        }
      }
      return { code, type, places: places.length > 0 ? `[${places.join(', ')}]` : 'null' };
    };
    const source = parseArray(true);
    if (!source) return;
    if (!this._matchKw('TO')) this._recordError('Expected TO between _ARRAYCOPY source and destination.');
    const target = parseArray(false);
    if (!target) return;
    if (source.type && target.type) {
      if (source.type.kind === 'type') {
        this._recordError('_ARRAYCOPY supports only arrays of numbers or STRING.');
      } else if (['kind', 'typeName', 'length'].some((key) => source.type[key] !== target.type[key])) {
        this._recordError('_ARRAYCOPY requires arrays with the same element type.');
      }
    }
    this._emit(`_xArrayCopy(${source.code}, ${source.places}, ${target.code}, ${target.places});`);
  },

  _parseOption() {
    const word = String(this._peek()?.value || '').toUpperCase();
    if (word === '_EXPLICIT' || word === '_EXPLICITARRAY' || word === 'EXPLICIT' || word === 'EXPLICITARRAY') {
      this._advance();
      this.isExplicitArray = true;
      if (!word.endsWith('ARRAY')) this.isExplicit = true;
      return;
    }
    if (!this._matchKw('BASE')) {
      this._recordError('Expected BASE, _EXPLICIT or _EXPLICITARRAY after OPTION.');
      return this._skipToEndOfLine();
    }

    const baseExpr = this._parseExpr();
    if (baseExpr !== '0' && baseExpr !== '1') {
      this._recordError('OPTION BASE only supports literal values 0 or 1.');
    }

    this.optionBase = baseExpr === '1' ? 1 : 0;
    this._emit(`// OPTION BASE ${this.optionBase}`);
  },

_parseDefType(_type) {
    const appliedRanges = [];

    while (!this._isStmtEnd() && !this._isEnd()) {
      const startLetter = this._consumeDefTypeLetter();
      if (!startLetter) {
        this._advance();
        continue;
      }

      let endLetter = startLetter;
      if (this._matchOp('-') || this._matchPunc('-')) {
        const explicitEnd = this._consumeDefTypeLetter();
        if (explicitEnd) {
          endLetter = explicitEnd;
        }
      }

      this._setDefaultTypeLetterRange(_type, startLetter, endLetter);
      appliedRanges.push(
        startLetter === endLetter ? startLetter : `${startLetter}-${endLetter}`,
      );
      this._matchPunc(',');
    }

    this._emit(
      `// DEF${_type} applied to ${appliedRanges.join(', ') || 'no ranges'}`,
    );
  },

  _consumeDefTypeLetter() {
    if (!(this._check(TokenType.IDENTIFIER) || this._check(TokenType.KEYWORD))) {
      return '';
    }

    const letter = String(this._peek()?.value || '')
      .trim()
      .charAt(0)
      .toUpperCase();
    if (!/^[A-Z]$/.test(letter)) {
      return '';
    }

    this._advance();
    return letter;
  },

  _setDefaultTypeLetterRange(typeName, startLetter, endLetter) {
    const normalizedType = String(typeName || 'SINGLE').toUpperCase();
    const start = startLetter.charCodeAt(0);
    const end = endLetter.charCodeAt(0);
    const lower = Math.min(start, end);
    const upper = Math.max(start, end);

    if (!this.defaultTypeMap) {
      this.defaultTypeMap = Object.create(null);
    }

    for (let code = lower; code <= upper; code++) {
      this.defaultTypeMap[String.fromCharCode(code)] = normalizedType;
    }
  },

  _arrayDescriptorArgs(dimensions) {
    return dimensions.map(
      (dimension) => `{ lower: ${dimension.lower}, upper: ${dimension.upper} }`,
    );
  },

  _makeArrayExpression(typeSpec, dimensions) {
    return `_makeArray(${[
      this._getTypeInitializer(typeSpec, true),
      ...this._arrayDescriptorArgs(dimensions),
    ].join(', ')})`;
  },

  /** Only ERASE treats dynamic arrays in another way. */
  _markDynamic(code, isDynamic = true) {
    this.hasErase ??= this.tokens.some(({ value }) => value === 'ERASE');
    return isDynamic && this.hasErase ? `_dynamicArray(${code})` : code;
  },

  _makePreservedArrayExpression(storageName, typeSpec, dimensions) {
    return `_redimArrayPreserve(${[
      storageName,
      this._getTypeInitializer(typeSpec, true),
      ...this._arrayDescriptorArgs(dimensions),
    ].join(', ')})`;
  },

  _parseLiteralDimensionValue(expression) {
    const text = String(expression || '').trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
      return null;
    }

    const numeric = Number(text);
    return Number.isFinite(numeric) ? Math.trunc(numeric) : null;
  },

  _validateDimensionDescriptor(lowerExpr, upperExpr) {
    const lower = this._parseLiteralDimensionValue(lowerExpr);
    const upper = this._parseLiteralDimensionValue(upperExpr);
    if (lower === null || upper === null) {
      return;
    }

    if (upper < lower) {
      this._recordError('Array lower bound cannot exceed upper bound.');
    }
  },

/** One number or CONST from `start` on: the size of an array that is not dynamic. */
_isPlainBound(start) {
    const words = this.tokens.slice(start, this.pos).filter(({ value }) => !['(', ')', '-'].includes(value));
    return words.length === 1 && Boolean(this.exprType?.isConst);
  },

_parseOptionalDimensions() {
    const dimensions = [];

    if (!this._matchPunc('(')) {
      return dimensions;
    }

    do {
      const start = this.pos;
      const firstBound = this._parseExpr();
      let isConst = this._isPlainBound(start);
      if (this._matchKw('TO')) {
        const upperStart = this.pos;
        const upperBound = this._parseExpr();
        isConst &&= this._isPlainBound(upperStart);
        this._validateDimensionDescriptor(firstBound, upperBound);
        dimensions.push({
          lower: firstBound,
          upper: upperBound,
        });
      } else {
        dimensions.push({
          lower: String(this.optionBase || 0),
          upper: firstBound,
        });
      }
      dimensions.at(-1).isConst = isConst;
    } while (this._matchPunc(','));
    this._matchPunc(')');

    return dimensions;
  },

_parseDeclaredTypeSpec(name) {
    if (!this._matchKw('AS')) {
      return this._defaultTypeSpec(name);
    }
    return this._parseTypeSpec(name);
  },

_parseTypeSpec(name) {
    if (!(this._check(TokenType.KEYWORD) || this._check(TokenType.IDENTIFIER))) {
      return this._defaultTypeSpec(name);
    }

    const typeToken = this._advance();
    const typeName = typeToken.value;
    const upperType = typeName.toUpperCase();

    // `_UNSIGNED LONG`
    if (upperType === '_UNSIGNED' && this._check(TokenType.KEYWORD)) {
      const unsignedType = this._peek().value;
      if (UNSIGNED_TYPES.includes(unsignedType)) {
        this._advance();
        if (unsignedType === '_BIT') return this._bitTypeSpec(this._parseBitCount(), true);
        if (unsignedType === '_OFFSET') return { kind: 'scalar', typeName: '_OFFSET' };
        return { kind: 'scalar', typeName: `UNSIGNED ${unsignedType.replace(/^_/, '')}` };
      }
    }

    if (upperType === 'STRING' && this._matchOp('*')) {
      return {
        kind: 'fixedString',
        typeName: upperType,
        length: this._parseExpr(),
      };
    }

    if (upperType === 'STRING') {
      return {
        kind: 'string',
        typeName: upperType,
      };
    }

    if (upperType === '_BIT') return this._bitTypeSpec(this._parseBitCount(), false);

    if (NUMERIC_TYPES.has(upperType)) {
      return {
        kind: 'scalar',
        typeName: upperType,
      };
    }

    return {
      kind: 'type',
      typeName,
    };
  },

  /** `* 4` of `_BIT * 4`, which is 1 when it is left out. */
  _parseBitCount() {
    return this._matchOp('*') ? Number(this._parseExpr()) || 1 : 1;
  },

  _bitTypeSpec(bits, isUnsigned) {
    return { kind: 'scalar', typeName: `${isUnsigned ? 'UNSIGNED ' : ''}BIT ${Math.min(64, bits)}` };
  },

_defaultTypeSpec(name) {
    const variableName = String(name || '').trim();
    if (variableName.endsWith('$')) {
      return {
        kind: 'string',
        typeName: 'STRING',
      };
    }
    const bits = /(~?)`(\d*)$/.exec(variableName);
    if (bits) return this._bitTypeSpec(Number(bits[2]) || 1, Boolean(bits[1]));
    const longSuffix = LONG_SUFFIX_RE.exec(variableName);
    if (longSuffix) {
      return { kind: 'scalar', typeName: LONG_SUFFIX_TYPES[longSuffix[0]] };
    }
    if (variableName.endsWith('%')) {
      return {
        kind: 'scalar',
        typeName: 'INTEGER',
      };
    }
    if (variableName.endsWith('&')) {
      return {
        kind: 'scalar',
        typeName: 'LONG',
      };
    }
    if (variableName.endsWith('!')) {
      return {
        kind: 'scalar',
        typeName: 'SINGLE',
      };
    }
    if (variableName.endsWith('#')) {
      return {
        kind: 'scalar',
        typeName: 'DOUBLE',
      };
    }

    const firstLetter = variableName.charAt(0).toUpperCase();
    const mappedType =
      /^[A-Z]$/.test(firstLetter) && this.defaultTypeMap
        ? this.defaultTypeMap[firstLetter]
        : null;
    if (mappedType === 'STRING') {
      return {
        kind: 'string',
        typeName: 'STRING',
      };
    }

    return {
      kind: 'scalar',
      typeName: mappedType || 'SINGLE',
    };
  },

  _defaultInitializerForName(name) {
    return this._getTypeInitializer(this._defaultTypeSpec(name), false);
  },

  _defaultMetadataForName(name, isArray = false) {
    return this._getTypeMetadata(this._defaultTypeSpec(name), isArray);
  },

_getTypeInitializer(typeSpec, forArray = false) {
    switch (typeSpec.kind) {
      case 'fixedString':
        return forArray
          ? `() => "\\0".repeat(${typeSpec.length})`
          : `"\\0".repeat(${typeSpec.length})`;
      case 'string':
        return '""';
      case 'type':
        return forArray
          ? `() => ${this._typeStorageName(typeSpec.typeName)}()`
          : `${this._typeStorageName(typeSpec.typeName)}()`;
      default:
        return '0';
    }
  },

  _getTypeMetadata(typeSpec, isArray = false) {
    if (typeSpec.kind === 'array') {
      return { kind: 'array', element: this._getTypeMetadata(typeSpec.element), dimensions: typeSpec.dimensions };
    }
    let metadata = null;

    if (typeSpec.kind === 'fixedString') {
      metadata = {
        kind: 'fixedString',
        length: typeSpec.length,
      };
    } else if (typeSpec.kind === 'string') {
      metadata = {
        kind: 'string',
      };
    } else if (typeSpec.kind === 'scalar') {
      metadata = {
        kind: 'scalar',
        typeName: typeSpec.typeName,
      };
    } else if (typeSpec.kind === 'type') {
      metadata = {
        kind: 'type',
        typeName: typeSpec.typeName,
      };
    }

    if (!metadata) {
      return null;
    }

    return isArray
      ? {
        kind: 'array',
        element: metadata,
      }
      : metadata;
  },

_typeSpecToRuntimeLiteral(typeSpec) {
    if (typeSpec.kind === 'array') {
      const bounds = this._arrayDescriptorArgs(typeSpec.dimensions).join(', ');
      return `{ kind: "array", element: ${this._typeSpecToRuntimeLiteral(typeSpec.element)}, bounds: [${bounds}] }`;
    }
    if (typeSpec.kind === 'fixedString') {
      return `{ kind: "fixedString", length: ${typeSpec.length} }`;
    }

    if (typeSpec.kind === 'string') {
      return '{ kind: "string" }';
    }

    if (typeSpec.kind === 'type') {
      return `{ kind: "type", typeName: "${typeSpec.typeName.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" }`;
    }

    return `{ kind: "scalar", typeName: "${typeSpec.typeName}" }`;
  },
};
