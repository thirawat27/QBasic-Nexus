// Auto-extracted Mixin
'use strict';
const { TokenType } = require('../constants');
module.exports = {
/** One value of PRINT: a number becomes text here, with its spaces. */
_parsePrintItem() {
    const value = this._parseExpr();
    return this._numberText(value, this.exprType, '_qbItem');
  },

/**
 * The values of PRINT up to the end of the statement, as one text, and whether
 * a new line follows. `PRINT "a"; USING "##"; 5` may change to USING midway.
 */
_parsePrintList() {
    const parts = [];
    let hasNewline = true;

    while (!this._isStmtEnd()) {
      if (this._matchPunc(';')) {
        hasNewline = false;
      } else if (this._matchPunc(',')) {
        parts.push('"\\x01Z\\x01"');
        hasNewline = false;
      } else if (this._matchKw('USING')) {
        const values = [this._parseExpr()];
        this._matchPunc(';');
        hasNewline = true;
        while (!this._isStmtEnd()) {
          if (this._matchPunc(';') || this._matchPunc(',')) hasNewline = false;
          else {
            values.push(this._parseUsingItem());
            hasNewline = true;
          }
        }
        parts.push(`_PRINTUSING(${values.join(', ')})`);
      } else {
        parts.push(this._parsePrintItem());
        hasNewline = true;
      }
    }

    const text = parts.length > 1 ? `_printItems(${parts.join(', ')})` : parts[0] || '""';
    return { parts, text, hasNewline };
  },

_parsePrint() {
    if (this._matchPunc('#')) {
      const filenum = this._parseExpr();
      this._matchPunc(',');
      const { text, hasNewline } = this._parsePrintList();
      this._emit(`await _printFile(${filenum}, ${text}${hasNewline ? ' + _FILE_NEWLINE' : ''});`);
      return;
    }

    // Use abstract _print function for runtime abstraction
    const { parts, text, hasNewline } = this._parsePrintList();
    // What an item prints, or asks about the cursor, comes after the items before it.
    // An error that the program handles leaves them on the screen as well.
    const isSeparate = this.hasErrorTrap
      ? /(?<![\w$])(?!_qb(?:Item|Str|Bare)\b)[\w$]+\)*\(/
      : /\bawait (?!_)|_runtime\.(?:POS|CSRLIN)\b/;
    if (parts.length > 1 && parts.some((part) => isSeparate.test(part))) {
      parts.forEach((part) => this._emit(`_print(String(${part}), false);`));
      if (hasNewline) this._emit('_print("", true);');
      return;
    }
    this._emit(`_print(${hasNewline ? text : 'String(' + text + ')'}, ${hasNewline});`);
  },

_parseLprint() {
    const { text, hasNewline } = this._parsePrintList();
    this._emit(`_xLprint(${text}, ${hasNewline});`);
  },

_parseInput() {
    // INPUT #1, var
  if (this._matchPunc('#')) {
      const filenum = this._parseExpr();
      this._matchPunc(',');

      do {
        const target = this._parseAssignableTarget({
          contextLabel: 'INPUT #',
        });

        this._emit(
          `${target.targetExpr} = ${this._wrapAssignmentValue(
            target.name,
            `await _inputFileToken(${filenum}${target.isStringLike ? '' : `, ${this._inputType(target)}`})`,
            target.wrapOptions,
          )};`,
        );

      } while (this._matchPunc(','));
      return;
    }

    // `INPUT "Name"; n$` adds a question mark, `INPUT "Name", n$` does not.
    // `INPUT ;` leaves the cursor behind the answer.
    const staysOnLine = this._matchPunc(';') ? ', true' : '';
    let prompt = '? ';
    if (this._check(TokenType.STRING)) {
      prompt = this._consume(TokenType.STRING).value;
      if (!this._matchPunc(',') && this._matchPunc(';')) prompt += '? ';
    }

    const targets = [];
    do {
      targets.push(this._parseAssignableTarget({ contextLabel: 'INPUT' }));
    } while (this._matchPunc(','));

    const text = JSON.stringify(prompt);
    let items = null;
    const isNumber = targets.map((target) => (target.isStringLike ? 'false' : this._inputType(target)));
    if (targets.length > 1 || isNumber[0] !== 'false') {
      // `INPUT a, b` reads `1, 2` from one line; a wrong answer is asked again.
      this._astTempId = (this._astTempId || 0) + 1;
      items = `_items_${this._astTempId}`;
      this._emit(`var ${items} = await _inputItems(${text}, [${isNumber.join(', ')}]${staysOnLine});`);
    }

    targets.forEach((target, index) => {
      const value = items ? `${items}[${index}]` : `(await _input(${text}${staysOnLine}) ?? '')`;
      this._emit(
        `${target.targetExpr} = ${this._wrapAssignmentValue(target.name, value, target.wrapOptions)};`,
      );
    });
  },

_parseData() {
    // DATA values are collected in _collectDataValues pre-pass
    // Here we just skip the tokens to avoid duplicates
    do {
      if (this._check(TokenType.STRING)) this._advance();
      else if (this._check(TokenType.NUMBER)) this._advance();
      else if (this._check(TokenType.IDENTIFIER)) this._advance();
      else if (!this._isStmtEnd()) this._advance();
      else break;
    } while (this._matchPunc(','));
  },

/** The short name of a number's type, for the helpers that read it as text. */
_inputType(target) {
    const metadata = this._getTargetMetadata(target.name, target.wrapOptions) || this._defaultMetadataForName(target.name);
    return JSON.stringify(this._typeOfMetadata(metadata)?.name || 'f32');
  },

_parseRead() {
    do {
      const target = this._parseAssignableTarget({
        contextLabel: 'READ',
      });
      const value = target.isStringLike ? '_xReadText()' : `_xReadNumber(${this._inputType(target)})`;
      this._emit(
        `${target.targetExpr} = ${this._wrapAssignmentValue(target.name, value, target.wrapOptions)};`,
      );
    } while (this._matchPunc(','));
  },

_parseRestore() {
    // RESTORE label / RESTORE 100: continue READ from the first DATA item
    // after that label or line number.
    const target = this._check(TokenType.IDENTIFIER) ||
      (this._check(TokenType.NUMBER) && /^\d+$/.test(String(this._peek().value)))
      ? this._advance()
      : null;
    if (target) {
      const index = this.dataLabelIndex?.get(String(target.value));
      if (index === undefined) {
        this._recordError(`RESTORE ${target.value}: Label not defined.`);
      } else {
        this._emit(`_restore(${index});`);
        return;
      }
    }
    this._emit('_restore();');
  },

_parseLineInput() {
    if (this._matchPunc('#')) {
      const filenum = this._parseExpr();
      this._matchPunc(',');

      const target = this._parseAssignableTarget({
        contextLabel: 'LINE INPUT #',
      });

      this._emit(
        `${target.targetExpr} = ${this._wrapAssignmentValue(
          target.name,
          `await _inputFileLine(${filenum})`,
          target.wrapOptions,
        )};`,
      );
      return;
    }

    let prompt = '';
    const staysOnLine = this._matchPunc(';') ? ', true' : '';

    if (this._check(TokenType.STRING)) {
      prompt = this._consume(TokenType.STRING).value;
      this._matchPunc(',');
      this._matchPunc(';');
    }

    const target = this._parseAssignableTarget({
      contextLabel: 'LINE INPUT',
    });
    const escaped = prompt.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

    this._emit(
      `${target.targetExpr} = ${this._wrapAssignmentValue(
        target.name,
        `await _input("${escaped}"${staysOnLine})`,
        target.wrapOptions,
      )};`,
    );
  },

_parseLine() {
    // LINE (x1, y1)-(x2, y2), color, B|BF
    // LINE STEP(x1, y1)-STEP(x2, y2), color
    let x1 = 'null',
      y1 = 'null';
    let step1 = 'false',
      step2 = 'false';

    // Check if starting point exists
    if (this._matchKw('STEP')) {
      step1 = 'true';
    }

    if (this._peek()?.value === '(') {
      this._matchPunc('(');
      x1 = this._parseExpr();
      this._matchPunc(',');
      y1 = this._parseExpr();
      this._matchPunc(')');
    }

    this._matchOp('-');

    // Check for STEP on second point
    if (this._matchKw('STEP')) {
      step2 = 'true';
    }

    this._matchPunc('(');
    const x2 = this._parseExpr();
    this._matchPunc(',');
    const y2 = this._parseExpr();
    this._matchPunc(')');

    let color = 'undefined';
    let box = 'false';
    let fill = 'false';
    let style = '';

    if (this._matchPunc(',')) {
      color = this._parseOptionalExpr();

      if (this._matchPunc(',')) {
        // Box param
        if (this._matchWord('B')) {
          box = 'true';
        } else if (this._matchWord('BF')) {
          box = 'true';
          fill = 'true';
        }
        if (this._matchPunc(',')) style = this._parseExpr();
      }
    }

    this._emit(
      `await _line(${x1}, ${y1}, ${x2}, ${y2}, ${color}, ${box}, ${fill}, ${step1}, ${step2}${style && `, ${style}`});`,
    );
  },

_parsePrintString() {
    // _PRINTSTRING [STEP] (x, y), text [, image]
    const isStep = this._matchKw('STEP');
    this._matchPunc('(');
    const x = this._parseExpr();
    this._matchPunc(',');
    const y = this._parseExpr();
    this._matchPunc(')');

    this._matchPunc(',');
    const text = this._parseExpr();
    const image = this._matchPunc(',') ? this._parseExpr() : 'undefined';
    const more = isStep || image !== 'undefined' ? `, ${image}, ${isStep}` : '';

    this._emit(`_runtime.printstring?.(${x}, ${y}, ${text}${more});`);
  },

_parseOpen() {
    // OPEN filename FOR mode AS #filenum
    const filename = this._parseExpr();
    if (this._matchPunc(',')) return this._parseOldOpen(filename);

    let mode = 'RANDOM';
    if (this._matchKw('FOR')) {
      if (this._matchKw('INPUT')) mode = 'INPUT';
      else if (this._matchKw('OUTPUT')) mode = 'OUTPUT';
      else if (this._matchKw('APPEND')) mode = 'APPEND';
      else if (this._matchKw('BINARY')) mode = 'BINARY';
      else if (this._matchKw('RANDOM')) mode = 'RANDOM';
    }

    let access = 'undefined';
    let shared = 'false';
    let lockMode = 'undefined';

    while (!this._isStmtEnd() && !this._checkKw('AS')) {
      if (this._matchKw('ACCESS')) {
        if (this._matchKw('READ')) {
          access = this._matchKw('WRITE') ? '"READ WRITE"' : '"READ"';
        } else if (this._matchKw('WRITE')) {
          access = '"WRITE"';
        }
        continue;
      }

      if (this._matchKw('LOCK')) {
        if (this._matchKw('READ')) {
          lockMode = this._matchKw('WRITE') ? '"READ WRITE"' : '"READ"';
        } else if (this._matchKw('WRITE')) {
          lockMode = '"WRITE"';
        }
        continue;
      }

      if (this._matchKw('SHARED')) {
        shared = 'true';
        continue;
      }

      break;
    }

    this._matchKw('AS');
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    let recordLength = 'undefined';

    if (this._matchPunc(',')) {
      if (this._matchKw('LEN')) {
        this._matchOp('=');
        recordLength = this._parseExpr();
      }
    } else if (this._matchKw('LEN')) {
      this._matchOp('=');
      recordLength = this._parseExpr();
    }

    this._emit(
      `await _open(${filename}, "${mode}", ${fileNum}, ${recordLength}, { access: ${access}, shared: ${shared}, lockMode: ${lockMode} });`,
    );
  },

/** `OPEN "O", #1, "name", length` */
_parseOldOpen(mode) {
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    this._matchPunc(',');
    const filename = this._parseExpr();
    const recordLength = this._matchPunc(',') ? this._parseExpr() : 'undefined';
    this._emit(`await _open(${filename}, _xOpenMode(${mode}), ${fileNum}, ${recordLength}, {});`);
  },

_parseClose() {
    if (this._isStmtEnd()) {
      this._emit('await _closeAll();');
      return;
    }

    do {
      this._matchPunc('#');
      const fileNum = this._parseExpr();
      this._emit(`await _close(${fileNum});`);
    } while (this._matchPunc(','));
  },

_parseFiles() {
    // FILES [filespec]
    let spec = '""';
    if (!this._isStmtEnd()) {
      spec = this._parseExpr();
    }
    this._emit(`await _files(${spec});`);
  },

_parseField() {
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    const fields = [];

    if (this._matchPunc(',')) {
      do {
        const length = this._parseExpr();
        this._matchKw('AS');
        const id = this._peek();
        if (id?.type !== TokenType.IDENTIFIER) {
          this._raiseSyntaxError('Expected string variable after FIELD length');
        }
        const next = this.tokens[this.pos + 1]?.value;
        if (next === '(' || next === '.') {
          fields.push(this._parseFieldElement(length));
          continue;
        }

        this._advance();
        const name = id.value;
        const storageName = this._resolveStorageName(name);
        this._requireDeclared(name);
        this._addVar(name);
        if (!this._isCurrentFunctionName(name)) {
          this._emit(`if (typeof ${storageName} === "undefined") var ${storageName} = "";`);
        }
        fields.push(
          `{ name: ${JSON.stringify(name)}, length: ${length}, get: () => ${storageName}, set: (value) => { ${storageName} = value; } }`,
        );
      } while (this._matchPunc(','));
    }

    this._emit(`_field(${fileNum}, [${fields.join(', ')}]);`);
  },

/** `FIELD #1, 8 AS a$(i)`: the element that the index names now. */
_parseFieldElement(length) {
    const { name, indices } = this._parseAssignableTarget({ contextLabel: 'FIELD' });
    this._astTempId = (this._astTempId || 0) + 1;
    const id = `_field_${this._astTempId}`;
    const names = indices.map((_index, place) => `${id}_${place}`);
    const storageName = this._resolveStorageName(name);
    const element = `${id}[${names.join('][')}]`;
    // REDIM makes other elements: the link to the old ones is gone.
    return `((${[id, ...names].join(', ')}) => ({ name: ${JSON.stringify(name)}, length: ${length}, get: () => ${element}, set: (value) => { if (${storageName} === ${id} && ${element} !== undefined) ${element} = value; } }))(${[storageName, ...indices].join(', ')})`;
  },

_parseGetFile() {
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    let position = 'undefined';
    let target = null;

    if (this._matchPunc(',')) {
      if (!this._isStmtEnd() && !(this._peek()?.type === TokenType.PUNCTUATION && this._peek()?.value === ',')) {
        position = this._parseExpr();
      }

      if (this._matchPunc(',')) {
        if (this._isWholeArray()) {
          const block = this._parseWholeArray();
          this._emit(
            `await (async (block) => _memwrite(block, 0, await _getFileValue(${fileNum}, ${position}, block.SIZE)))(${block});`,
          );
          return;
        }
        target = this._parseFileVariableTarget();
      }
    }

    if (!target) {
      this._emit(`await _getFileFields(${fileNum}, ${position});`);
      return;
    }

    const metadataLiteral = this._metadataToRuntimeLiteral(target.metadata);
    const readLength =
      target.metadata?.kind === 'fixedString'
        ? target.metadata.length
        : (target.metadata?.kind === 'scalar' || target.metadata?.kind === 'type')
          ? `_typedValueByteLength(${metadataLiteral})`
          : target.isStringLike
            ? `String(${target.targetExpr} ?? "").length`
            : 'undefined';
    const rawValue = `await _getFileValue(${fileNum}, ${position}, ${readLength}, ${metadataLiteral})`;
    const assignmentValue = this._wrapAssignmentValue(
      target.name,
      rawValue,
      target.wrapOptions,
    );

    this._emit(
      `${target.targetExpr} = ${assignmentValue};`,
    );

    if (
      !target.isStringLike &&
      target.metadata?.kind !== 'type' &&
      !/INTEGER64$/.test(target.metadata?.typeName || '')
    ) {
      this._emit(
        `if (isNaN(Number(${target.targetExpr}))) ${target.targetExpr} = 0; else ${target.targetExpr} = Number(${target.targetExpr});`,
      );
    }
  },

_parsePutFile() {
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    let position = 'undefined';
    let value = 'undefined';
    let metadataLiteral = 'undefined';

    if (this._matchPunc(',')) {
      if (!this._isStmtEnd() && !(this._peek()?.type === TokenType.PUNCTUATION && this._peek()?.value === ',')) {
        position = this._parseExpr();
      }

      if (this._matchPunc(',')) {
        const savedPos = this.pos;
        if (this._isWholeArray()) {
          value = `((block) => _memread(block, 0, block.SIZE))(${this._parseWholeArray()})`;
          metadataLiteral = '{ kind: "bytes" }';
        } else if (this._check(TokenType.IDENTIFIER)) {
          try {
            const reference = this._parseValueReference({
              contextLabel: 'PUT #',
            });
            if (this._isStmtEnd()) {
              value = reference.expr;
              metadataLiteral = this._metadataToRuntimeLiteral(reference.metadata);
            } else {
              this.pos = savedPos;
              value = this._parseExpr();
            }
          } catch (_error) {
            this.pos = savedPos;
            value = this._parseExpr();
          }
        } else {
          value = this._parseExpr();
        }
      }
    }

    this._emit(`await _putFileValue(${fileNum}, ${position}, ${value}, ${metadataLiteral});`);
  },

  /** `list()`, with every element of the array. */
  _isWholeArray() {
    const [name, open, close] = this.tokens.slice(this.pos, this.pos + 3);
    return name?.type === TokenType.IDENTIFIER && open?.value === '(' && close?.value === ')' &&
      this._getVarMetadata(name.value)?.kind === 'array';
  },

  _parseWholeArray() {
    return this._parseArrayMemory(this._getVarMetadata(this._peek().value));
  },

_parseFileVariableTarget() {
    return this._parseAssignableTarget({
      contextLabel: 'GET #',
    });
  },

_parseUsingItem() {
    const value = this._parseExpr();
    return this._usingValue(value, this.exprType);
  },

_parseInputDollar() {
    // INPUT$(n, [#]filenum)
    const n = this._parseExpr();
    this._matchPunc(',');
    
    if (this._matchPunc('#')) {
      const filenum = this._parseExpr();
      this._emit(`_inputdollar(${n}, ${filenum});`);
    } else {
      const filenum = this._parseExpr();
      this._emit(`_inputdollar(${n}, ${filenum});`);
    }
  },

_parseSeek() {
    // SEEK #filenum, position
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    this._matchPunc(',');
    const position = this._parseExpr();
    this._emit(`_seek(${fileNum}, ${position});`);
  }
};
