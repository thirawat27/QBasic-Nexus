// Auto-extracted Mixin
'use strict';
module.exports = {
_parseSleep() {
    // Without a time, or with 0, SLEEP waits for a key.
    const ms = this._isStmtEnd() ? 'Infinity' : `(_qbNumber(${this._parseExpr()}) * 1000 || Infinity)`;
    this._emit(`await _xWait(${ms}, true);`);
  },

_parseSound() {
    const freq = this._parseExpr();
    this._matchPunc(',');
    const duration = this._parseExpr();
    this._emit(`await _sound(${freq}, ${duration});`);
  },

_parsePlay() {
    // PLAY ON, OFF or STOP belongs to ON PLAY; the rest is PLAY "MML string".
    if (this._matchKw('ON') || this._matchKw('OFF') || this._matchKw('STOP')) return;
    const commands = this._parseExpr();
    this._emit(`await _play(${commands});`);
  },

_parseName() {
    // NAME oldname AS newname
    const oldName = this._parseExpr();
    this._matchKw('AS');
    const newName = this._parseExpr();
    this._emit(`await _rename(${oldName}, ${newName});`);
  },

_parseKill() {
    // KILL filename
    const filename = this._parseExpr();
    this._emit(`await _kill(${filename});`);
  },

_parseMkdir() {
    // MKDIR dirname
    const dir = this._parseExpr();
    this._emit(`await _mkdir(${dir});`);
  },

_parseRmdir() {
    // RMDIR dirname
    const dir = this._parseExpr();
    this._emit(`await _rmdir(${dir});`);
  },

_parseChdir() {
    // CHDIR dirname
    const dir = this._parseExpr();
    this._emit(`await _chdir(${dir});`);
  },

_parseSeek() {
    // SEEK #filenum, position
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    this._matchPunc(',');
    const pos = this._parseExpr();
    this._emit(`_seek(${fileNum}, ${pos});`);
  },

_parseLock() {
    // LOCK #filenum, [record] or [start] TO [end]
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    if (!this._isStmtEnd()) {
      this._matchPunc(',');
      const start = this._parseExpr();
      if (this._matchKw('TO')) {
        const end = this._parseExpr();
        this._emit(`_lock(${fileNum}, ${start}, ${end});`);
      } else {
        this._emit(`_lock(${fileNum}, ${start});`);
      }
    } else {
      this._emit(`_lock(${fileNum});`);
    }
  },

_parseUnlock() {
    // UNLOCK #filenum, [record] or [start] TO [end]
    this._matchPunc('#');
    const fileNum = this._parseExpr();
    if (!this._isStmtEnd()) {
      this._matchPunc(',');
      const start = this._parseExpr();
      if (this._matchKw('TO')) {
        const end = this._parseExpr();
        this._emit(`_unlock(${fileNum}, ${start}, ${end});`);
      } else {
        this._emit(`_unlock(${fileNum}, ${start});`);
      }
    } else {
      this._emit(`_unlock(${fileNum});`);
    }
  }
};
