// Auto-extracted Mixin
'use strict';
const { TokenType } = require('../constants');
module.exports = {
/** Values between commas, each of which may be left out. */
_parseOptionalList(limit) {
    const values = [this._parseOptionalExpr()];
    while (values.length < limit && this._matchPunc(',')) values.push(this._parseOptionalExpr());
    return values;
  },

/** `[STEP] (x, y)` as [x, y, isStep]. */
_parsePoint() {
    const isStep = this._matchKw('STEP');
    this._matchPunc('(');
    const x = this._parseExpr();
    this._matchPunc(',');
    const y = this._parseExpr();
    this._matchPunc(')');
    return [x, y, isStep];
  },

_parseLocate() {
    // LOCATE [row][, [column][, [cursor][, [start][, stop]]]]
    const args = this._parseOptionalList(5);
    this._emit(`_locate(${args.join(', ')});`);
  },

_parseColor() {
    // A colour that is left out does not change.
    const fg = this._parseOptionalExpr();
    let bg = 'undefined';
    if (this._matchPunc(',')) {
      bg = this._parseOptionalExpr();
    }
    this._emit(`_color(${fg}, ${bg});`);
  },

_parseScreen() {
    // SCREEN [mode][, [colorswitch][, [activepage][, visiblepage]]]
    this._emit(`_screen(${this._parseOptionalList(4).join(', ')});`);
  },

_parseWidth() {
    // WIDTH [columns][, rows]; the size of a file or the printer has no use here.
    if (this._matchWord('LPRINT') || this._matchPunc('#')) {
      this._parseOptionalList(2);
      return;
    }
    this._emit(`_width(${this._parseOptionalList(4).slice(0, 2).join(', ')});`);
  },

_parsePset() {
    // PSET [STEP] (x, y)[, color]
    const [x, y, isStep] = this._parsePoint();
    const color = this._matchPunc(',') ? this._parseOptionalExpr() : 'undefined';
    this._emit(`await _pset(${x}, ${y}, ${color}, ${isStep});`);
  },

_parsePreset() {
    // PRESET [STEP] (x, y)[, color]
    const [x, y, isStep] = this._parsePoint();
    const color = this._matchPunc(',') ? this._parseOptionalExpr() : 'undefined';
    this._emit(`await _preset(${x}, ${y}, ${color}, ${isStep});`);
  },

_parseCircle() {
    // CIRCLE (x,y), radius, color or CIRCLE STEP (x,y), radius, color
    const isStep = this._matchKw('STEP');

    this._matchPunc('(');
    const x = this._parseExpr();
    this._matchPunc(',');
    const y = this._parseExpr();
    this._matchPunc(')');

    this._matchPunc(',');
    const r = this._parseExpr();

    let color = 'undefined';
    if (this._matchPunc(',')) {
      color = this._parseOptionalExpr();
    }

    // Handle arc angles if present (start, end, aspect)
    // Note: These are parsed for syntax compatibility but not yet implemented in runtime
    let _startAngle = 'undefined';
    let _endAngle = 'undefined';
    let _aspect = 'undefined';

    if (this._matchPunc(',')) {
      _startAngle = this._parseOptionalExpr();
      if (this._matchPunc(',')) {
        _endAngle = this._parseOptionalExpr();
        if (this._matchPunc(',')) {
          _aspect = this._parseExpr();
        }
      }
    }

    // Pass all parameters including arc angles for full CIRCLE support
    this._emit(
      `await _circle(${x}, ${y}, ${r}, ${color}, ${isStep}, ${_startAngle}, ${_endAngle}, ${_aspect});`,
    );
  },

/** `GET #1, , x` and `GET f, , x` read a file; `GET (x, y)-(x, y), a` an image. */
_isFileTransfer() {
    const { value } = this._peek() ?? {};
    return value === '#' || !(value === '(' || value === '-' || value === 'STEP');
  },

_parseGet() {
    // GET [STEP] (x1, y1)-[STEP] (x2, y2), array[(index)][, outside]
    const [x1, y1, isStep1] = this._parsePoint();
    this._matchOp('-');
    const [x2, y2, isStep2] = this._parsePoint();
    this._matchPunc(',');
    const block = this._parseImageArray();
    const outside = this._matchPunc(',') ? `, ${this._parseExpr()}` : '';
    this._emit(
      `await _get(${x1}, ${y1}, ${x2}, ${y2}, ${block}, ${isStep1}, ${isStep2}${outside});`,
    );
  },

_parsePut() {
    // PUT [STEP] (x, y), array[(index)][, [_CLIP] [action][, hidden]]
    const [x, y, isStep] = this._parsePoint();
    this._matchPunc(',');
    const block = this._parseImageArray();
    let isClipped = false;
    let action = 'XOR';
    let hidden = '';
    if (this._matchPunc(',')) {
      isClipped = this._matchWord('_CLIP');
      action = ['PSET', 'PRESET', 'AND', 'OR', 'XOR'].find((word) => this._matchActionWord(word)) || 'XOR';
      if (this._matchPunc(',')) hidden = `, ${this._parseExpr()}`;
    }
    this._emit(`await _put(${x}, ${y}, ${block}, "${action}", ${isStep}, ${isClipped}${hidden});`);
  },

/** AND, OR and XOR are operators for the lexer. */
_matchActionWord(word) {
    if (String(this._peek()?.value).toUpperCase() !== word) return false;
    this._advance();
    return true;
  },

/** The array of GET and PUT as a block of memory, from the given element on. */
_parseImageArray() {
    const token = this._peek();
    const metadata = this._getVarMetadata(token?.value);
    if (metadata?.kind === 'array') return this._parseArrayMemory(metadata);
    this._raiseSyntaxError(`Expected the name of an array, found ${token?.value ?? 'nothing'}.`, token);
  },

_parsePutImage() {
    // _PUTIMAGE [point[-point]][, [source][, [destination][, [point[-point]][, _SMOOTH]]]]
    const parseCorners = () => {
      const corners = [];
      if (this._checkPunc('(') || this._checkWord('STEP')) {
        corners.push(this._parsePoint());
        if (this._matchOp('-')) corners.push(this._parsePoint());
      }
      return [0, 1].map((i) => (corners[i] ? `[${corners[i].join(', ')}]` : 'undefined'));
    };
    const [d1, d2] = parseCorners();
    let from = 'undefined';
    let to = 'undefined';
    let [s1, s2] = ['undefined', 'undefined'];
    if (this._matchPunc(',')) {
      from = this._parseOptionalExpr();
      if (this._matchPunc(',')) {
        to = this._parseOptionalExpr();
        if (this._matchPunc(',')) {
          this._matchWord('_SMOOTH');
          [s1, s2] = parseCorners();
          if (this._matchPunc(',')) this._matchWord('_SMOOTH');
        }
      }
    }
    this._matchWord('_SMOOTH');
    this._emit(`_runtime.putimage?.(${[d1, d2, from, to, s1, s2].join(', ')});`);
  },

_parseMapTriangle() {
    // _MAPTRIANGLE [_CLOCKWISE|_ANTICLOCKWISE] [_SEAMLESS] (u1, v1)-(u2, v2)-(u3, v3)[, source]
    //   TO (x1, y1[, z1])-(x2, y2[, z2])-(x3, y3[, z3])[, [destination][, _SMOOTH]]
    const winding = ['_CLOCKWISE', '_ANTICLOCKWISE'].find((word) => this._matchWord(word));
    const isSeamless = this._matchWord('_SEAMLESS');
    const parseTriangle = () => {
      const corners = [];
      do {
        this._matchPunc('(');
        const values = this._parseOptionalList(3);
        this._matchPunc(')');
        corners.push(`[${values.join(', ')}]`);
      } while (this._matchOp('-'));
      return `[${corners.join(', ')}]`;
    };
    const source = parseTriangle();
    const from = this._matchPunc(',') ? this._parseOptionalExpr() : 'undefined';
    this._matchKw('TO');
    const destination = parseTriangle();
    let to = 'undefined';
    if (this._matchPunc(',')) {
      const isSmooth = () => ['_SMOOTH', '_SMOOTHSHRUNK', '_SMOOTHSTRETCHED'].some((word) => this._matchWord(word));
      if (!isSmooth()) {
        to = this._parseOptionalExpr();
        if (this._matchPunc(',')) isSmooth();
      }
    }
    this._emit(
      `_runtime.maptriangle?.(${source}, ${destination}, ${from}, ${to}, ${isSeamless}, ${JSON.stringify(winding || '')});`,
    );
  },

_parsePaint() {
    // PAINT [STEP] (x, y)[, [fill or tile$][, [border][, background$]]]
    const [x, y, isStep] = this._parsePoint();
    const [fill, border] = this._matchPunc(',')
      ? [...this._parseOptionalList(3), 'undefined'].slice(0, 2)
      : ['undefined', 'undefined'];
    this._emit(`_paint(${x}, ${y}, ${fill}, ${border}${isStep ? ', true' : ''});`);
  },

_parseDraw() {
    // DRAW "command string"
    const commands = this._parseExpr();
    // VARPTR$ in the text stands for a variable.
    const usesPointers = this.tokens.some((token) => String(token.value).toUpperCase() === 'VARPTR$');
    this._emit(`await _draw(${usesPointers ? `_xReadPointers(${commands})` : commands});`);
  },

_parseView() {
    // VIEW [SCREEN] (x1,y1)-(x2,y2), [color], [border]
    // VIEW PRINT [toprow TO bottomrow]
    if (this._matchKw('PRINT')) {
      if (!this._isStmtEnd()) {
        const top = this._parseExpr();
        this._matchKw('TO');
        const bottom = this._parseExpr();
        this._emit(`_viewPrint(${top}, ${bottom});`);
      } else {
        this._emit('_viewPrint();');
      }
      return;
    }

    const isScreen = this._matchKw('SCREEN');
    if (this._checkPunc('(')) {
      const [x1, y1] = this._parsePoint();
      this._matchOp('-');
      const [x2, y2] = this._parsePoint();

      let fill = 'undefined',
        border = 'undefined';
      if (this._matchPunc(',')) {
        fill = this._parseOptionalExpr();
        if (this._matchPunc(',')) border = this._parseOptionalExpr();
      }
      this._emit(`_view(${x1}, ${y1}, ${x2}, ${y2}, ${fill}, ${border}${isScreen ? ', true' : ''});`);
    } else {
      this._emit('_view();');
    }
  },

_parseWindow() {
    // WINDOW (x1,y1)-(x2,y2) or WINDOW SCREEN (x1,y1)-(x2,y2)
    const screen = this._matchKw('SCREEN');
    if (this._matchPunc('(')) {
      const x1 = this._parseExpr();
      this._matchPunc(',');
      const y1 = this._parseExpr();
      this._matchPunc(')');
      this._matchOp('-');
      this._matchPunc('(');
      const x2 = this._parseExpr();
      this._matchPunc(',');
      const y2 = this._parseExpr();
      this._matchPunc(')');
      this._emit(`_window(${x1}, ${y1}, ${x2}, ${y2}, ${screen});`);
    } else {
      this._emit('_window();');
    }
  },

_parsePalette() {
    // PALETTE [attribute, color] or PALETTE USING array[(index)]
    if (this._matchWord('USING')) {
      const array = this._resolveStorageName(this._advance().value);
      let first = `_lbound(${array})`;
      if (this._matchPunc('(') && !this._matchPunc(')')) {
        first = this._parseExpr();
        this._matchPunc(')');
      }
      this._emit(`_paletteUsing(${array}, ${first});`);
    } else if (!this._isStmtEnd()) {
      const attr = this._parseExpr();
      this._matchPunc(',');
      const color = this._parseExpr();
      this._emit(`_palette(${attr}, ${color});`);
    } else {
      this._emit('_palette();');
    }
  },

_parsePcopy() {
    // PCOPY src, dst
    const src = this._parseExpr();
    this._matchPunc(',');
    const dst = this._parseExpr();
    this._emit(`_pcopy(${src}, ${dst});`);
  },

_parseScreenMove() {
    // _SCREENMOVE x, y or _SCREENMOVE _MIDDLE
    if (
      (this._check(TokenType.IDENTIFIER) || this._check(TokenType.KEYWORD)) &&
      String(this._peek()?.value || '').toUpperCase() === '_MIDDLE'
    ) {
      this._advance();
      this._emit('_runtime.screenmove?.(\'_MIDDLE\');');
    } else {
      const x = this._parseExpr();
      this._matchPunc(',');
      const y = this._parseExpr();
      this._emit(`_runtime.screenmove?.(${x}, ${y});`);
    }
  }
};
