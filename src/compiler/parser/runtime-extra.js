'use strict';

const { createQbScreen } = require('../../webview/qbScreen');

/**
 * Runtime helpers that a program gets only when it uses them. A line that
 * starts with `//#` begins a section; a section is added when the program, or
 * another section that is added, mentions a name declared at its start column.
 */

// `String.raw` keeps the code as it is written here.
const TEXT_HELPERS = String.raw`
//# errors
function _xFail(code) {
  throw _qbMakeRuntimeError(code, undefined, _currentSourceLine);
}

//# text
function _xCount(value) {
  return Math.max(0, _qbBankersRound(value));
}
function _xAsc(text, position = 1) {
  const index = _qbBankersRound(position);
  if (index < 1 || index > text.length) _xFail(5);
  return text.charCodeAt(index - 1) & 255;
}
function _xAscAssign(text, position, code) {
  const index = _qbBankersRound(position ?? 1);
  if (index < 1 || index > text.length) _xFail(5);
  return text.slice(0, index - 1) + String.fromCharCode(_qbBankersRound(code) & 255) + text.slice(index);
}
function _xChr(value) {
  const code = _qbBankersRound(value);
  if (code < 0 || code > 255) _xFail(5);
  return String.fromCharCode(code);
}
function _xLeft(text, count) {
  return String(text).slice(0, _xCount(count));
}
function _xRight(text, count) {
  const size = _xCount(count);
  return size === 0 ? '' : String(text).slice(-size);
}
function _xMid(text, start, count) {
  const from = _qbBankersRound(start);
  if (count === undefined) return String(text).slice(Math.max(0, from - 1));
  return String(text).slice(Math.max(0, from - 1), Math.max(0, from - 1 + _qbBankersRound(count)));
}
function _xLtrim(text) {
  return String(text).replace(/^ +/, '');
}
function _xRtrim(text) {
  return String(text).replace(/ +$/, '');
}
function _xTrim(text) {
  return _xRtrim(_xLtrim(text));
}
function _xUcase(text) {
  return String(text).replace(/[a-z]+/g, (letters) => letters.toUpperCase());
}
function _xLcase(text) {
  return String(text).replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}
function _xSpace(count) {
  return ' '.repeat(_xCount(count));
}
function _xString(count, value) {
  const char = typeof value === 'string' ? value.charAt(0) || '\0' : String.fromCharCode(_qbBankersRound(value) & 255);
  return char.repeat(_xCount(count));
}
function _xInstr(start, text, find) {
  if (find === undefined) return _xInstr(1, start, text);
  if (typeof text !== 'string' || typeof find !== 'string') _xFail(13);
  const from = Math.max(1, _qbBankersRound(start));
  if (from > text.length) return 0;
  return text.indexOf(find, from - 1) + 1;
}
function _xInstrRev(start, text, find) {
  if (find === undefined) {
    find = text;
    text = start;
    start = 0;
  }
  if (typeof text !== 'string' || typeof find !== 'string') _xFail(13);
  const from = _qbBankersRound(start);
  if (!text) return 0;
  if (!find) return from > 0 ? Math.min(from - 1, text.length) : text.length;
  return text.lastIndexOf(find, from > 0 ? from - 1 : Infinity) + 1;
}
function _xStrCmp(left, right) {
  return left === right ? 0 : _qbStringLt(left, right) ? -1 : 1;
}
function _xStrICmp(left, right) {
  return _xStrCmp(_xLcase(left), _xLcase(right));
}
function _xToStr(value, type, digits) {
  if (typeof value === 'bigint' || type[0] !== 'f') return String(value);
  const most = type === 'f32' ? 7 : 16;
  const size = digits === undefined ? most : Math.max(1, Math.min(most, _qbBankersRound(digits)));
  const number = _qbNumber(value);
  if (!number || !Number.isFinite(number)) return _qbNumberText(number, type);
  // As printf does it: half a digit goes to the even one, and 1E-05 is the first exponent.
  let [text, power] = Math.abs(number).toExponential(size - 1).split('e');
  const exact = Math.abs(number).toExponential(60).replace(/[.]|e.*/g, '');
  if (/^50*$/.test(exact.slice(size)) && Number(exact[size - 1]) % 2 === 0) {
    text = exact[0] + '.' + exact.slice(1, size);
    power = Math.abs(number).toExponential(60).split('e')[1];
  }
  const exponent = Number(power);
  const all = text.replace('.', '').replace(/0+$/, '');
  const sign = number < 0 ? '-' : '';
  if (exponent < -4 || exponent >= size) {
    const letter = type === 'f32' ? 'E' : type === 'fx' ? 'F' : 'D';
    return sign + all[0] + (all.length > 1 ? '.' + all.slice(1) : '') +
      letter + (exponent < 0 ? '-' : '+') + String(Math.abs(exponent)).padStart(2, '0');
  }
  if (exponent < 0) return sign + '0.' + '0'.repeat(-exponent - 1) + all;
  const rest = all.slice(exponent + 1);
  return sign + all.slice(0, exponent + 1).padEnd(exponent + 1, '0') + (rest ? '.' + rest : '');
}

//# midAssign
function _midAssign(target, start, length, replacement) {
  const text = String(target);
  let from = _qbBankersRound(start) - 1;
  let size = Math.min(length === undefined ? Infinity : _qbBankersRound(length), replacement.length);
  if (from < 0) { // the part before the text is left out
    size += from;
    replacement = replacement.slice(-from);
    from = 0;
  }
  size = Math.min(size, text.length - from);
  if (from >= text.length || size <= 0) return text;
  return text.slice(0, from) + replacement.slice(0, size) + text.slice(from + size);
}

//# truth
/** A condition of _ANDALSO, _ORELSE, _NEGATE and _IIF is a whole number: .4 is false. */
function _xIsTrue(value) {
  return Number(_qbBankersRound(value)) !== 0;
}

//# truncate
function _xTruncate(value) {
  return typeof value === 'bigint' ? value : Math.trunc(_qbNumber(value));
}

//# arrayCopy
/** _ARRAYCOPY: nothing is copied when an element is missing on either side. */
function _xArrayCopy(source, ranges, target, starts) {
  const from = _arrayBounds(source);
  const to = _arrayBounds(target);
  if (!from || !to || from.length !== to.length) _xFail(9);
  const low = from.map((bound, i) => (ranges ? _qbBankersRound(ranges[i][0]) : bound.lower));
  const high = from.map((bound, i) => (ranges ? _qbBankersRound(ranges[i][1]) : bound.upper));
  const start = low.map((index, i) => (starts ? _qbBankersRound(starts[i]) : index));
  low.forEach((first, i) => {
    const last = high[i];
    if (last < first || first < from[i].lower || last > from[i].upper) _xFail(9);
    if (start[i] < to[i].lower || start[i] + last - first > to[i].upper) _xFail(9);
  });
  const read = (items, depth) => {
    const part = [];
    for (let i = low[depth]; i <= high[depth]; i++) part.push(depth + 1 < low.length ? read(items[i], depth + 1) : items[i]);
    return part;
  };
  const write = (items, part, depth) => part.forEach((value, i) => {
    if (depth + 1 < low.length) write(items[start[depth] + i], value, depth + 1);
    else items[start[depth] + i] = value;
  });
  write(target, read(source, 0), 0);
}

//# math
function _xSqr(value) {
  const number = _qbNumber(value);
  if (number < 0) _xFail(5);
  return Math.sqrt(number);
}
function _xLog(value) {
  const number = _qbNumber(value);
  if (number <= 0) _xFail(5);
  return Math.log(number);
}
function _xExp(value, type) {
  const result = Math.exp(_qbNumber(value));
  if (!Number.isFinite(type === 'f32' ? Math.fround(result) : result)) _xFail(6);
  return result;
}
function _xSgn(value) {
  return Math.sign(_qbNumber(value));
}
/** Functions of numbers that they do not all accept, such as _ACOS(2). */
function _xReal(result) {
  if (Number.isNaN(result)) _xFail(5);
  return result;
}
function _xNotZero(value) {
  if (Number(value) === 0) _xFail(5);
  return value;
}
function _xRound(value, places) {
  if (places === undefined) return _qbBankersRound(value);
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}
function _xBit(value, bit) {
  return [BigInt(_qbBankersRound(value)), 1n << BigInt(_qbBankersRound(bit) & 63)];
}
function _xReadBit(value, bit) {
  const [bits, mask] = _xBit(value, bit);
  return bits & mask ? -1 : 0;
}
function _xSetBit(value, bit) {
  const [bits, mask] = _xBit(value, bit);
  return _qbWrap(bits | mask, 64, true);
}
function _xResetBit(value, bit) {
  const [bits, mask] = _xBit(value, bit);
  return _qbWrap(bits & ~mask, 64, true);
}
function _xToggleBit(value, bit) {
  const [bits, mask] = _xBit(value, bit);
  return _qbWrap(bits ^ mask, 64, true);
}
function _xRotate(value, count, size, isLeft) {
  const width = BigInt(size);
  const bits = BigInt.asUintN(size, BigInt(_qbBankersRound(value)));
  let shift = BigInt.asUintN(6, BigInt(_qbBankersRound(count))) % width;
  if (!isLeft) shift = (width - shift) % width;
  return _qbPlainInteger(BigInt.asUintN(size, (bits << shift) | (bits >> (width - shift))));
}
function _xMin(left, right) {
  return left < right ? left : right;
}
function _xMax(left, right) {
  return left > right ? left : right;
}
function _xClamp(value, low, high) {
  return _xMin(_xMax(value, _xMin(low, high)), _xMax(low, high));
}

//# now
let _xClockShift = 0;
/** DATE$ = and TIME$ = change the clock of the program, not of the computer. */
function _xNow() {
  return new Date(Date.now() + _xClockShift);
}
function _xSetClock(date, time) {
  const now = _xNow();
  const parts = String(date ?? time).split(/[-:\/]/).map(Number);
  if (parts.length < 2 || parts.some(Number.isNaN)) _xFail(5);
  if (date === undefined) now.setHours(parts[0], parts[1], parts[2] || 0);
  else now.setFullYear(parts[2] < 80 ? parts[2] + 2000 : parts[2] < 100 ? parts[2] + 1900 : parts[2], parts[0] - 1, parts[1]);
  _xClockShift = now.getTime() - Date.now();
}
function _xDate() {
  const now = _xNow();
  const two = (value) => String(value).padStart(2, '0');
  return two(now.getMonth() + 1) + '-' + two(now.getDate()) + '-' + String(now.getFullYear()).padStart(4, '0');
}
function _xTime() {
  const now = _xNow();
  return [now.getHours(), now.getMinutes(), now.getSeconds()].map((value) => String(value).padStart(2, '0')).join(':');
}

//# interrupt
function _xInterrupt(number, source, target) {
  const names = ['ax', 'bx', 'cx', 'dx', 'bp', 'si', 'di', 'flags', 'ds', 'es'];
  const keyOf = (record, name) => Object.keys(record).find((key) => key.toLowerCase() === name);
  const values = {};
  for (const name of names) values[name] = Number(source[keyOf(source, name)] ?? 0);
  if (_qbBankersRound(number) === 0x33) {
    if (values.ax === 0) Object.assign(values, { ax: -1, bx: 2 });
    else if (values.ax === 1) _runtime.mouseshow?.();
    else if (values.ax === 2) _runtime.mousehide?.();
    else if (values.ax === 3) {
      const isDown = (button) => (_runtime.mousebutton?.(button) ? 1 : 0);
      const [scale, offset] = _runtime.mousescale?.() ?? [[8, 8], 0.5];
      values.bx = isDown(1) + 2 * isDown(2);
      values.cx = Math.max(0, Math.trunc(((_runtime.mousex?.() ?? 0) - offset) * scale[0]));
      values.dx = Math.max(0, Math.trunc(((_runtime.mousey?.() ?? 0) - offset) * scale[1]));
    }
  }
  for (const name of names) {
    const key = keyOf(target, name);
    if (key) target[key] = values[name];
  }
}

//# clock
function _xDayMs() {
  const now = new Date();
  return now.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}
/** TIMER counts in steps of the old PC clock; TIMER(.001) is finer. */
function _xTimer(accuracy) {
  const seconds = _xDayMs() / 1000;
  if (accuracy === undefined) return Math.fround(Math.floor(seconds * 18.2) / 18.2);
  const step = _qbNumber(accuracy);
  if (step <= 0) _xFail(5);
  return Math.round(seconds / step) * step;
}
const _xStartTime = performance.now();
function _xUptime() {
  return (performance.now() - _xStartTime) / 1000;
}

//# types
function _xCv(spec, data) {
  if (typeof data !== 'string') _xFail(13);
  if (data.length < (_typedValueByteLength(spec) ?? 0)) _xFail(5);
  return _deserializeTypedValue(data, spec);
}
function _xArrayBytes(array, spec) {
  const size = _typedValueByteLength(spec) ?? 0;
  return (_arrayBounds(array) || []).reduce((total, bound) => total * (bound.upper - bound.lower + 1), size);
}

//# oldFloat
/** The number format of old BASIC files (MKSMBF$ and its family). */
function _xToOldFloat(value, size) {
  const number = _qbNumber(value);
  const bytes = new Uint8Array(size);
  if (number !== 0) {
    let exponent = Math.floor(Math.log2(Math.abs(number)));
    if (2 ** exponent > Math.abs(number)) exponent--;
    const bits = BigInt(size * 8 - 9);
    let mantissa = BigInt(Math.round((Math.abs(number) / 2 ** exponent - 1) * 2 ** Math.min(52, Number(bits))));
    if (bits > 52n) mantissa <<= bits - 52n;
    if (exponent + 129 > 255) _xFail(6);
    if (exponent + 129 > 0) {
      bytes[size - 1] = exponent + 129;
      for (let index = 0; index < size - 1; index++) bytes[index] = Number((mantissa >> BigInt(index * 8)) & 255n);
      bytes[size - 2] = (bytes[size - 2] & 127) | (number < 0 ? 128 : 0);
    }
  }
  return _bytesToBinaryString(bytes);
}
function _xFromOldFloat(data, size) {
  if (data.length < size) _xFail(5);
  const bytes = _binaryStringToBytes(data);
  const exponent = bytes[size - 1];
  if (exponent === 0) return 0;
  let mantissa = 0;
  for (let index = 0; index < size - 1; index++) {
    mantissa = (mantissa + (index === size - 2 ? bytes[index] & 127 : bytes[index])) / (index === size - 2 ? 128 : 256);
  }
  return (bytes[size - 2] & 128 ? -1 : 1) * (1 + mantissa) * 2 ** (exponent - 129);
}
const _xMksMbf = (value) => _xToOldFloat(value, 4);
const _xMkdMbf = (value) => _xToOldFloat(value, 8);
const _xCvsMbf = (data) => _xFromOldFloat(data, 4);
const _xCvdMbf = (data) => _xFromOldFloat(data, 8);

//# hashes
function _xAdler32(data) {
  let a = 1;
  let b = 0;
  for (let index = 0; index < data.length; index++) {
    a = (a + (data.charCodeAt(index) & 255)) % 65521;
    b = (b + a) % 65521;
  }
  return b * 65536 + a;
}
function _xCrc32(data) {
  let crc = -1;
  for (let index = 0; index < data.length; index++) {
    crc ^= data.charCodeAt(index) & 255;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
  }
  return ~crc >>> 0;
}
function _xMd5(data) {
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const size = data.length;
  const blocks = ((size + 8) >> 6) + 1;
  const bytes = new Uint8Array(blocks * 64);
  bytes.set(_binaryStringToBytes(data));
  bytes[size] = 128;
  const view = new DataView(bytes.buffer);
  view.setUint32(bytes.length - 8, size * 8, true);
  view.setUint32(bytes.length - 4, Math.floor(size / 0x20000000), true);
  const state = [0x67452301, 0xEFCDAB89 | 0, 0x98BADCFE | 0, 0x10325476];
  for (let start = 0; start < bytes.length; start += 64) {
    let [a, b, c, d] = state;
    for (let step = 0; step < 64; step++) {
      const round = step >> 4;
      const mix = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round];
      const word = [step, 5 * step + 1, 3 * step + 5, 7 * step][round] % 16;
      const constant = Math.floor(Math.abs(Math.sin(step + 1)) * 4294967296);
      const sum = (a + mix + constant + view.getUint32(start + word * 4, true)) | 0;
      const shift = shifts[round * 4 + (step % 4)];
      [a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0];
    }
    [a, b, c, d].forEach((value, index) => { state[index] = (state[index] + value) | 0; });
  }
  state.forEach((value, index) => view.setInt32(index * 4, value, true));
  return Array.from(bytes.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

//# encodings
function _xToBase64(data) {
  return btoa(data);
}
function _xFromBase64(text) {
  // Text that is not complete gives nothing.
  return /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text) ? atob(text) : '';
}
function _xToUrl(text) {
  return text.replace(/[^A-Za-z0-9\-_.~#/:?]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
}
function _xFromUrl(text) {
  return text.replace(/%([^]{0,2})/g, (_match, hex) => String.fromCharCode(parseInt(hex, 16) || 0));
}
async function _xPipe(data, stream) {
  const piped = new Blob([_binaryStringToBytes(data)]).stream().pipeThrough(stream);
  return _bytesToBinaryString(new Uint8Array(await new Response(piped).arrayBuffer()));
}
function _xDeflate(data) {
  return _xPipe(data, new CompressionStream('deflate'));
}
async function _xInflate(data, size) {
  try {
    const text = await _xPipe(data, new DecompressionStream('deflate'));
    return size === undefined ? text : text.slice(0, Math.max(0, _qbBankersRound(size)));
  } catch {
    return '';
  }
}
const _xEmbeddedFiles = new Map();
function _xEmbed(handle, base64) {
  _xEmbeddedFiles.set(handle, base64);
}
function _xEmbedded(handle) {
  if (!_xEmbeddedFiles.has(handle)) _xFail(5);
  return atob(_xEmbeddedFiles.get(handle));
}

//# hsb
function _xHsb(hue, saturation, brightness, alpha = 100) {
  const part = (value, high) => Math.min(high, Math.max(0, _qbNumber(value)));
  const h = (part(hue, 360) % 360) / 60;
  const s = part(saturation, 100) / 100;
  const b = part(brightness, 100) / 100;
  const channel = (n) => {
    const k = (n + h) % 6;
    return Math.round((b - b * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return ((Math.round((part(alpha, 100) / 100) * 255) << 24) | (channel(5) << 16) | (channel(3) << 8) | channel(1)) >>> 0;
}
function _xToHsb(color) {
  const value = Number(_qbBankersRound(color)) >>> 0;
  const [r, g, b] = [(value >>> 16) & 255, (value >>> 8) & 255, value & 255];
  const high = Math.max(r, g, b);
  const range = high - Math.min(r, g, b);
  let hue = 0;
  if (range > 0) {
    if (high === r) hue = ((g - b) / range + 6) % 6;
    else hue = high === g ? (b - r) / range + 2 : (r - g) / range + 4;
  }
  return [hue * 60, high === 0 ? 0 : (range / high) * 100, (high / 255) * 100];
}
const _xHue = (color) => _xToHsb(color)[0];
const _xSaturation = (color) => _xToHsb(color)[1];
const _xBrightness = (color) => _xToHsb(color)[2];
`;

const SYSTEM_HELPERS = String.raw`
//# events
// ON TIMER, ON KEY and the other events. A handler runs between statements.
const _xEvents = new Map();
let _xIsInEvent = false;
let _xNextPoll = 0;
const _X_KEYS = { 11: 72, 12: 75, 13: 77, 14: 80, 30: 133, 31: 134 };
function _xEventKey(source, id) {
  return source + ':' + (id === undefined ? 0 : _qbBankersRound(id));
}
function _xOnEvent(source, args, action) {
  const id = source === 'TIMER' && args.length < 2 ? 0 : args[0];
  const key = _xEventKey(source, id);
  const event = _xEvents.get(key) || { state: source === 'UEVENT' ? 'ON' : 'OFF', source, id: _qbBankersRound(id ?? 0) };
  event.action = action;
  if (source === 'TIMER') {
    if (!(_qbNumber(args[args.length - 1]) > 0)) _xFail(5);
    event.interval = Math.max(1, _qbNumber(args[args.length - 1]) * 1000);
    event.due = Date.now() + event.interval;
  }
  _xEvents.set(key, event);
  _qbOnYield = _xRunEvents;
}
function _xEventControl(source, id, state) {
  const key = _xEventKey(source, id);
  const number = _qbBankersRound(id ?? 0);
  if (source === 'TIMER' && ((state === 'FREE' && number === 0) || (number !== 0 && !_xEvents.has(key)))) _xFail(5);
  if (source === 'KEY' && (number < 0 || number > 31)) _xFail(5);
  if (state === 'FREE') {
    _xEvents.delete(key);
    return;
  }
  const event = _xEvents.get(key) || { source, id: _qbBankersRound(id ?? 0) };
  if (state === 'ON' && event.state !== 'ON' && event.interval && !event.isPending) event.due = Date.now() + event.interval;
  if (state === 'OFF') event.isPending = false;
  event.state = state;
  _xEvents.set(key, event);
}
function _xFreeTimer() {
  let id = 1;
  while (_xEvents.has(_xEventKey('TIMER', id))) id++;
  _xEvents.set(_xEventKey('TIMER', id), { source: 'TIMER', id, state: 'OFF' });
  return id;
}
function _xTakeEventKey(id) {
  if (typeof _runtime.takeKey !== 'function') return false;
  if (id >= 1 && id <= 10) return _runtime.takeKey('\0' + String.fromCharCode(58 + id));
  if (_X_KEYS[id]) return _runtime.takeKey('\0' + String.fromCharCode(_X_KEYS[id]));
  const custom = _xSoftKeys.get(id);
  // KEY 15, CHR$(flags) + CHR$(scan code)
  return custom ? _runtime.takeKey(custom.slice(1), custom.charCodeAt(0)) : false;
}
function _xDue() {
  return _xEvents.size > 0 && !_xIsInEvent && Date.now() >= _xNextPoll;
}
async function _xRunEvents() {
  if (!_xDue()) return;
  const now = Date.now();
  _xNextPoll = now + 1;
  for (const event of [..._xEvents.values()]) {
    if (!event.action || event.state === 'OFF' || event.state === undefined) continue;
    if (event.source === 'TIMER' && now >= event.due) {
      event.isPending = true;
      event.due += event.interval * Math.ceil((now - event.due + 1) / event.interval);
    } else if (event.source === 'KEY' && _xTakeEventKey(event.id)) event.isPending = true;
    else if (event.source === 'STRIG' && typeof _runtime.takeStrig === 'function' && _runtime.takeStrig(event.id)) event.isPending = true;
    if (!event.isPending || event.state !== 'ON') continue;
    event.isPending = false;
    const line = _currentSourceLine;
    _xIsInEvent = true;
    try {
      await event.action();
    } finally {
      _xIsInEvent = false;
      _currentSourceLine = line;
    }
  }
}
const _xSoftKeys = new Map();
function _xListKeys() {
  for (const [id, text] of _xSoftKeys) if (id <= 31) _print('F' + (id > 12 ? id - 19 : id) + ' ' + text, true);
}
/** KEY ON shows the texts of the function keys in the last row. */
function _xShowKeys(isOn) {
  _runtime.showkeys?.(isOn ? [..._xSoftKeys] : null);
}
function _xSoftKey(id, text) {
  _xSoftKeys.set(_qbBankersRound(id), String(text));
}

//# keyClear
function _xKeyClear(buffer) {
  if (buffer !== undefined && !(buffer >= 1 && buffer <= 3)) _xFail(5);
  _runtime.keyclear?.(buffer);
}

//# wait
/** SLEEP and _DELAY. Events run meanwhile, and a key ends SLEEP; INKEY$ can still read it. */
async function _xWait(ms, isSleep) {
  if (!isSleep && !(ms >= 0 && ms <= 2147483647)) _xFail(5);
  // A console program cannot see single keys: SLEEP without a time goes on.
  if (ms === Infinity && typeof _runtime.keyPresses !== 'function') ms = 1000;
  const end = Date.now() + ms;
  const keyPresses = _runtime.keyPresses?.();
  do {
    const rest = end - Date.now();
    await _sleep(Math.max(0, Math.min(rest, 10)));
    if (_qbOnYield) await _qbOnYield();
    if (_qbRunId !== undefined && _runtime.runId() !== _qbRunId) throw "__END__";
    if (isSleep && _runtime.keyPresses?.() !== keyPresses) break;
  } while (Date.now() < end);
  _qbLastYield = Date.now();
}

//# limit
let _lastLimitTime = 0;
async function _limit(fps) {
  const frameTime = 1000 / _qbNumber(fps);
  if (!(frameTime > 0) || frameTime > 60000) throw _qbMakeRuntimeError(5, undefined, _currentSourceLine);
  const rest = _lastLimitTime + frameTime - Date.now();
  if (rest > 0) await _sleep(rest);
  if (_qbOnYield) await _qbOnYield();
  _lastLimitTime = Date.now();
}

//# read
/** READ into a number: text in the DATA line is a syntax error. */
const _X_READ_RANGES = { i8: 7, u8: 8, i16: 15, u16: 16, i32: 31, u32: 32 };
function _xReadNumber(type) {
  const item = _read();
  if (_QUOTED_DATA.has(_DATA_PTR - 1)) {
    _DATA_PTR--;
    _xFail(2);
  }
  if (typeof item === 'number') return _xReadInRange(item, type);
  const text = String(item).trim();
  if (text === '') return 0;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([ED][+-]?\d+)?[%&!#]*$|^&[HOB]?[0-9A-F]+[~%&]*$/i.test(text)) {
    _DATA_PTR--;
    _xFail(2);
  }
  return _xReadInRange(_exactNumber(text, type), type, text.startsWith('&'));
}
/** A number that its variable cannot hold stays unread. */
function _xReadInRange(value, type, isBits) {
  const bits = _X_READ_RANGES[type];
  if (!bits) return value;
  const rounded = _qbBankersRound(value);
  const lowest = type[0] === 'i' && !isBits ? -(2 ** bits) : 0;
  const highest = isBits && type[0] === 'i' ? 2 ** (bits + 1) : 2 ** bits;
  if (rounded >= lowest && rounded < highest) return value;
  _DATA_PTR--;
  return _xFail(6);
}
function _xReadText() {
  return String(_read());
}

//# printer
let _xPrinterLine = '';
function _xLprint(text, hasNewline) {
  _xPrinterLine += _expandPrintCodes(text, _xPrinterLine.length + 1);
  if (!hasNewline) return;
  const line = _xPrinterLine;
  _xPrinterLine = '';
  if (typeof _runtime.lprint === 'function') _runtime.lprint(line);
  else console.log(line);
}
function _xLpos() {
  return _xPrinterLine.length + 1;
}

//# files
function _xCheckFile(filenum) {
  const handle = _getFileHandle(filenum);
  if (!handle) _xFail(52);
  return handle;
}
async function _xReadWholeFile(name) {
  if (!(await _fileexists(name))) _xFail(53);
  const path = _normalizeBasicPath(name);
  return _openFiles.get(path)?.data ?? _fileStore.read(path, true);
}
async function _xWriteWholeFile(name, text) {
  if (!String(name).trim()) _xFail(64);
  const path = _normalizeBasicPath(name);
  if (!(_fileStore.takesFiles ?? _fileStore.isFolder)(_fileStore.parent(path))) _xFail(76);
  _fileStore.write(path, String(text));
}
async function _xFileLength(name) {
  return (await _xReadWholeFile(name)).length;
}
function _xFileStat(name) {
  return typeof _nodeFs === 'undefined' ? null : _nodeFs.statSync(_normalizeBasicPath(name));
}
/** _GETATTR: 1 read only, 2 hidden, 16 folder, 32 changed since the backup. */
async function _xFileAttributes(name) {
  if (_direxists(name)) return 16;
  if (!(await _fileexists(name))) _xFail(53);
  const stat = _xFileStat(name);
  return 32 + (stat && !(stat.mode & 128) ? 1 : 0);
}
async function _xFileTime(name) {
  if (!(await _fileexists(name)) && !_direxists(name)) _xFail(53);
  const time = _xFileStat(name)?.mtime || new Date();
  const two = (value) => String(value).padStart(2, '0');
  return two(time.getMonth() + 1) + '-' + two(time.getDate()) + '-' + time.getFullYear() + ' ' +
    two(time.getHours()) + ':' + two(time.getMinutes()) + ':' + two(time.getSeconds());
}
/** BSAVE and BLOAD: a header of 7 bytes, then the bytes of the memory. */
async function _xBsave(name, offset, length) {
  const size = _qbBankersRound(length);
  const start = _qbBankersRound(offset);
  let data = _bytesToBinaryString([253, (_defSegBase >> 4) & 255, _defSegBase >> 12, start & 255, start >> 8, size & 255, size >> 8]);
  for (let index = 0; index < size; index++) data += String.fromCharCode(_peek(start + index));
  await _xWriteWholeFile(name, data);
}
async function _xBload(name, offset) {
  const data = await _xReadWholeFile(name);
  if (data.charCodeAt(0) !== 253 || data.length < 7) _xFail(54);
  const start = offset === undefined ? data.charCodeAt(3) + data.charCodeAt(4) * 256 : _qbBankersRound(offset);
  const size = Math.min(data.length - 7, data.charCodeAt(5) + data.charCodeAt(6) * 256);
  for (let index = 0; index < size; index++) _poke(start + index, data.charCodeAt(7 + index));
}

//# diagnostics
function _xAssert(condition, message) {
  if (_qbCond(condition)) return;
  if (message === undefined) _xFail(314);
  console.log('_ASSERT failed on line ' + _currentSourceLine + ': ' + message);
  _xFail(315);
}
function _xWriteLog(level, message) {
  const text = '[' + level + '] ' + message;
  if (level === 'ERROR') console.error(text);
  else if (level === 'WARN') console.warn(text);
  else console.log(text);
}

//# notify
async function _xNotify(title, message) {
  if (typeof _runtime.notify === 'function') await _runtime.notify(title, message);
  else console.log([title, message].filter(Boolean).join(': '));
}

//# title
let _xTitleText = 'Untitled';
function _xTitle() {
  return typeof document === 'undefined' ? String(_xTitleText) : document.title;
}

//# charPositions
/** _UCHARPOS where every character is 8 pixels wide. */
function _xCharPositions(text, positions) {
  const first = Array.isArray(positions) ? _arrayBounds(positions)?.[0] : null;
  for (let i = 0; first && i <= text.length && first.lower + i <= first.upper; i++) positions[first.lower + i] = i * 8;
  return text.length;
}

//# statusCode
/** _STATUSCODE is for a connection of _OPENCLIENT("HTTP:..."), and there is none here. */
function _xStatusCode() {
  return _xFail(52);
}

//# knownFolder
/** _DIR$: a folder of the user; the desktop for a name that is not known. */
function _xKnownFolder(name) {
  if (typeof process === 'undefined' || !process.env) return _startdir$();
  const { env } = process;
  const home = env.USERPROFILE || env.HOME || _startdir$();
  const inHome = (folder) => [env.OneDrive || home, home].map((base) => _nodePath.join(base, folder)).find((path) => _fileStore.isFolder(path));
  const found = [
    [/^(TEXT|(MY )?DOCUMENTS?)$/, () => inHome('Documents')],
    [/^(SOUNDS?|AUDIO|(MY )?MUSIC)$/, () => inHome('Music')],
    [/^((MY )?PICTURES?|IMAGES?|PHOTOS?|DCIM|CAMERA( ROLL)?)$/, () => inHome('Pictures')],
    [/^(MOVIES?|(MY )?VIDEOS?)$/, () => inHome('Videos')],
    [/^DOWNLOADS?$/, () => inHome('Downloads')],
    [/^(APPDATA|APPLICATION DATA|PROGRAM DATA|DATA)$/, () => env.APPDATA],
    [/^(LOCALAPPDATA|LOCAL (APPLICATION |PROGRAM )?DATA)$/, () => env.LOCALAPPDATA],
    [/^PROGRAM ?FILES$/, () => env.ProgramFiles],
    [/^PROGRAM ?FILES ?(\(X86\)|X86|86)$/, () => env['ProgramFiles(x86)']],
    [/^(TE?MP|TEMP FILES)$/, () => env.TEMP || env.TMPDIR || '/tmp'],
    [/^(HOME|USER|PROFILE|USER ?PROFILE)$/, () => home],
    [/^(PROGRAMDATA|COMMON PROGRAM DATA)$/, () => env.ProgramData],
    [/^FONTS?$/, () => env.SystemRoot && _nodePath.join(env.SystemRoot, 'Fonts')],
  ].find(([names]) => names.test(String(name).toUpperCase()))?.[1]();
  return _folderPath(found || inHome('Desktop') || home);
}

//# compileTime
function _xCompileTime() {
  const now = _xNow();
  const month = 'JanFebMarAprMayJunJulAugSepOctNovDec'.substr(now.getMonth() * 3, 3);
  return [month + ' ' + String(now.getDate()).padStart(2) + ' ' + now.getFullYear(), _xTime()];
}

//# command
function _xCommandCount() {
  return (_command$().match(/"[^"]*"|\S+/g) || []).length;
}
function _xCommand(index) {
  const items = _command$().match(/"[^"]*"|\S+/g) || [];
  return (items[_qbBankersRound(index) - 1] || '').replace(/^"|"$/g, '');
}

//# unicode
const _xUnicode = new Map();
const _X_CP437 = '\0☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼' +
  Array.from({ length: 95 }, (_item, index) => String.fromCharCode(32 + index)).join('') +
  '⌂ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0';
function _xMapUnicode(code) {
  const index = _qbBankersRound(code);
  if (index < 0 || index > 255) _xFail(5);
  return _xUnicode.get(index) ?? _X_CP437.charCodeAt(index);
}
function _xSetUnicode(unicode, code) {
  const index = _qbBankersRound(code);
  if (index < 0 || index > 255) _xFail(5);
  _xUnicode.set(index, _qbBankersRound(unicode));
  _runtime.mapunicode?.(index, _qbBankersRound(unicode));
}

//# openMode
/** OPEN "O", #1, "name": the mode is the first letter. */
function _xOpenMode(mode) {
  const name = { O: 'OUTPUT', I: 'INPUT', A: 'APPEND', B: 'BINARY', R: 'RANDOM' }[String(mode).charAt(0).toUpperCase()];
  return name || _xFail(54);
}

//# addresses
// VARSEG and VARPTR: each variable gets a place of its own in the memory.
const _xAddresses = new Map();
let _xNextAddress = 0x20010;
_defSegDefault = _defSegBase = 0x20000;
function _xAddress(key, createBlock) {
  let entry = _xAddresses.get(key);
  if (!entry) {
    const block = createBlock();
    entry = { base: _xNextAddress, block };
    _xNextAddress += (block.SIZE + 31) & ~15;
    _xAddresses.set(key, entry);
    _qbMemoryRegions.push(entry);
  }
  return entry;
}
/** The bytes from the start of the variable to the element that is meant. */
function _xAddressOffset(key, createBlock, elementBlock) {
  const { block } = _xAddress(key, createBlock);
  return elementBlock ? block.SIZE - elementBlock.SIZE : 0;
}
/** The first variables share a segment, as in QBasic; one that comes later has its own. */
function _xVarseg(key, createBlock) {
  const { base, block } = _xAddress(key, createBlock);
  return base + block.SIZE <= 0x30000 ? 0x2000 : base >> 4;
}
function _xVarptr(key, createBlock, elementBlock) {
  const { base } = _xAddress(key, createBlock);
  return base - _xVarseg(key, createBlock) * 16 + _xAddressOffset(key, createBlock, elementBlock);
}
/** VARPTR$ for DRAW and PLAY, which read the variable from the text. */
const _xPointers = [];
/** _OFFSET(variable) */
function _xOffset(key, createBlock, elementBlock) {
  return _QB_ADDRESSES + _xAddress(key, createBlock).base + _xAddressOffset(key, createBlock, elementBlock);
}
/** The place of the characters of text$; one that grows gets room to spare. */
function _xTextAddress(key, read, write) {
  const { length } = read();
  const known = _xAddresses.get(key);
  if (known && known.block.SIZE < length) {
    _xAddresses.delete(key);
    _qbMemoryRegions.splice(_qbMemoryRegions.indexOf(known), 1);
  }
  const cells = () => _memCells(1, known ? length * 2 : length, (cell) => read()[cell] ?? '\0',
    (cell, data) => cell < read().length && write(read().slice(0, cell) + data + read().slice(cell + 1)));
  return _xAddress(key, cells).base;
}
/** _OFFSET(text$) */
function _xTextOffset(key, read, write) {
  return _QB_ADDRESSES + _xTextAddress(key, read, write);
}
/** SADD(text$): counted from the segment that VARSEG(text$) gives. */
function _xSadd(key, read, write) {
  return _xTextAddress(key, read, write) - 0x20000;
}
function _xTextSegment() {
  return 0x2000;
}
/** _MEM(offset, size): a part of the memory behind an _OFFSET. */
function _xMemAt(offset, size) {
  const start = Number(offset) - _QB_ADDRESSES;
  const region = _qbMemoryRegions.find(({ base, block }) => start >= base && start < base + block.SIZE);
  if (!region) return _memnew(size);
  const view = new Uint8Array(Math.max(0, _qbBankersRound(size)));
  const block = _createMemBlock(view);
  const from = start - region.base;
  const part = (at, count) => Math.max(0, Math.min(count, region.block.SIZE - from - at));
  block.load = (at, count) => view.set(_binaryStringToBytes(_memread(region.block, from + at, part(at, count))), at);
  block.store = (at, count) => _memwrite(region.block, from + at, view.slice(at, at + part(at, count)));
  return block;
}
function _xPointer(read) {
  _xPointers.push(read);
  return '\x01' + String.fromCharCode(_xPointers.length & 255, _xPointers.length >> 8);
}
function _xReadPointers(text) {
  return String(text).replace(/(X|=)\x01([^])([^])/gi, (_match, sign, low, high) => {
    const value = _xPointers[low.charCodeAt(0) + high.charCodeAt(0) * 256 - 1]?.();
    return sign === '=' ? _qbNumberText(value) : _xReadPointers(value);
  });
}

//# clipboard
let _xClipboardText = '';
async function _xClipboard() {
  const read = _runtime['clipboard$'];
  if (typeof read === 'function') return String((await read()) ?? '');
  return _xClipboardText;
}

//# dialogs
const _X_DIALOG_BUTTONS = {
  ok: ['OK'], okcancel: ['OK', 'Cancel'], yesno: ['Yes', 'No'], yesnocancel: ['Yes', 'No', 'Cancel'],
};
/** Message boxes and prompts: in the CRT a window, in a console a question. */
async function _xDialog(options) {
  if (typeof _runtime.dialog === 'function') return _runtime.dialog(options);
  if (options.title) _print(options.title, true);
  if (options.message) _print(options.message, true);
  if (options.kind !== 'input') {
    if (options.buttons.length < 2) return options.buttons[0];
    const answer = String(await _input(options.buttons.join('/') + '? ')).trim().toLowerCase();
    return options.buttons.find((button) => answer && button.toLowerCase().startsWith(answer)) || options.value;
  }
  return String(await _input('? ')) || options.value;
}
async function _xMessageBox(title, message, dialogType, _icon, defaultButton) {
  const buttons = _X_DIALOG_BUTTONS[String(dialogType ?? 'ok').toLowerCase()] || _X_DIALOG_BUTTONS.ok;
  const index = Math.max(1, Math.min(buttons.length, _qbBankersRound(defaultButton ?? 1)));
  const answer = await _xDialog({ kind: 'message', title, message, buttons, value: buttons[index - 1] });
  return { OK: 1, Yes: 1, No: buttons.length === 3 ? 2 : 0, Cancel: 0 }[answer] ?? 0;
}
async function _xInputBox(title, message, value) {
  return (await _xDialog({ kind: 'input', title, message, value: String(value ?? '') })) ?? '';
}
async function _xOpenFileDialog(title, path) {
  const name = await _xInputBox(title || 'Open file', 'File name', path);
  return (await _fileexists(name)) ? _normalizeBasicPath(name) : '';
}
async function _xSaveFileDialog(title, path) {
  const name = await _xInputBox(title || 'Save file', 'File name', path);
  return _normalizeBasicPath(name);
}
async function _xSelectFolderDialog(title, path) {
  const name = await _xInputBox(title || 'Select folder', 'Folder name', path ?? _cwd$());
  return _direxists(name) ? _normalizeBasicPath(name) : '';
}
async function _xColorDialog(title, color) {
  const start = (Number(color ?? 0) & 0xFFFFFF).toString(16).toUpperCase().padStart(6, '0');
  const text = await _xInputBox(title || 'Choose a color', 'Color as RRGGBB', start);
  return /^[0-9A-F]{6}$/i.test(text) ? (0xFF000000 | parseInt(text, 16)) >>> 0 : 0;
}
`;

const NODE_HELPERS = String.raw`
//# shell
function _xShell(command) {
  return new Promise((resolve) => {
    if (typeof rl !== 'undefined' && !_isInputClosed) rl.pause();
    const shell = spawn(String(command ?? ''), { cwd: _currentDir, stdio: 'inherit', shell: true });
    shell.on('error', () => resolve(1));
    shell.on('exit', (code) => resolve(code ?? 0));
  });
}

//# writeLine
async function _writeFileLine(filenum, line) {
  await _printFile(filenum, String(line ?? '') + _FILE_NEWLINE);
}
function _writeQuoted(value) {
  return typeof value === 'string' ? '"' + value + '"' : _qbBare(value);
}

//# using
// One number field: sign, stars or dollar signs in front, digits, exponent, sign behind.
const _X_USING_RE =
  /^(\+?)(\*\*\$|\*\*|\$\$)?([#,]*)(?:(\.)(#*))?(\^{4,5})?([+-]?)/;

function _xUsingField(format, index) {
  const text = format.slice(index);
  if (text[0] === '_') return { kind: 'literal', length: Math.min(2, text.length), text: text[1] ?? '_' };
  if (text[0] === '&') return { kind: 'string', length: 1 };
  if (text[0] === '!') return { kind: 'string', length: 1, width: 1 };
  const fixed = /^\\ *\\/.exec(text);
  if (fixed) return { kind: 'string', length: fixed[0].length, width: fixed[0].length };

  const match = _X_USING_RE.exec(text);
  const [whole, plus, prefix = '', digits, point, decimals = '', exponent, trailing] = match;
  if (!prefix && !digits.includes('#') && !decimals) return null;
  if (digits.startsWith(',')) return null;
  return {
    kind: 'number',
    length: whole.length,
    plus: Boolean(plus),
    prefix,
    hasComma: digits.includes(','),
    // The stars and dollar signs stand for digits too.
    integerWidth: prefix.length + digits.length,
    decimals: point ? decimals.length : -1,
    exponent: exponent ? exponent.length - 2 : 0,
    trailing: plus ? '' : trailing,
  };
}

/** Rounds like QB64: halves of the decimal number go away from zero. */
function _xUsingDigits(value, decimals) {
  if (typeof value === 'bigint') return String(value) + (decimals ? '.' + '0'.repeat(decimals) : '');
  if (value >= 1e21) return BigInt(value).toString() + (decimals ? '.' + '0'.repeat(decimals) : '');
  const shifted = Number(Number(value.toPrecision(15)) + 'e' + decimals);
  if (!Number.isFinite(shifted) || shifted > 1e15) return value.toFixed(decimals);
  return Number(Math.round(shifted) + 'e-' + decimals).toFixed(decimals);
}

function _xUsingNumber(field, value) {
  const number = Number(value) || 0;
  const size64 = typeof value === 'bigint' ? (value < 0n ? -value : value) : Math.abs(number);
  const isNegative = number < 0;
  const decimals = Math.max(0, field.decimals);
  let sign = '';
  if (field.plus) sign = isNegative ? '-' : '+';
  else if (!field.trailing && isNegative) sign = '-';

  let digits;
  let exponent = '';
  if (field.exponent) {
    // One place is kept for the sign; the other digits are all used.
    const places = Math.max(0, field.integerWidth - (field.plus || field.trailing ? 0 : 1));
    // A _FLOAT below 1 keeps its zero in front: 0.33F+00.
    let size = number === 0 ? 0 : Math.floor(Math.log10(Math.abs(number)));
    if (value?.exponentLetter === 'F') size = Math.max(0, size);
    let power = number === 0 ? 0 : size - places + 1;
    digits = _xUsingDigits(Math.abs(number) / 10 ** power, decimals);
    if (digits.split('.')[0].replace(/^0$/, '').length > places) {
      power++;
      digits = _xUsingDigits(Math.abs(number) / 10 ** power, decimals);
    }
    exponent =
      (value?.exponentLetter || 'E') + (power < 0 ? '-' : '+') + String(Math.abs(power)).padStart(field.exponent, '0');
  } else {
    digits = _xUsingDigits(size64, decimals);
  }

  let [integer, fraction] = digits.split('.');
  if (field.hasComma) integer = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const width = field.integerWidth;
  const dollar = field.prefix.includes('$') ? '$' : '';
  // .50 rather than 0.50 when there is no room for the zero.
  if (integer === '0' && decimals > 0 && (sign + dollar + integer).length > width) integer = '';

  // A sign asked for with a plus stays at the left edge of the field.
  const lead = field.plus ? sign : '';
  let text = (field.plus ? '' : sign) + dollar + integer;
  if (text.length > width) text = '%' + lead + text;
  else text = lead + text.padStart(width, field.prefix.startsWith('**') ? '*' : ' ');
  if (field.decimals >= 0) text += '.' + (fraction || '');
  text += exponent;
  if (field.trailing === '-') text += isNegative ? '-' : ' ';
  else if (field.trailing === '+') text += isNegative ? '-' : '+';
  return text;
}

function _PRINTUSING(format, ...values) {
  const fmt = String(format);
  let result = '';
  let next = 0;

  // The format starts over while there are values left.
  do {
    const before = next;
    for (let i = 0; i < fmt.length; ) {
      const field = _xUsingField(fmt, i);
      if (!field) {
        result += fmt[i++];
        continue;
      }
      i += field.length;
      if (field.kind === 'literal') {
        result += field.text;
        continue;
      }
      if (next >= values.length && values.length > 0) return result;
      const value = values[next++];
      if (field.kind === 'number') result += _xUsingNumber(field, value);
      else {
        const text = String(value ?? '');
        result += field.width ? text.slice(0, field.width).padEnd(field.width) : text;
      }
    }
    if (next === before) break;
  } while (next < values.length);
  return result;
}
`;

const WEB_HELPERS = String.raw`
//# shell
async function _xShell(command) {
  await _shell(command);
  return 0;
}
`;

/** The screen of a program in the terminal: nobody sees it, but it can be read. */
const TERMINAL_SCREEN = String.raw`
function _xTerminalScreen() {
  const screen = createQbScreen({
    fail: (code) => _qbMakeRuntimeError(code, undefined, _currentSourceLine),
    hasConsole: true,
  });
  const { statements } = screen;
  const CONSOLE = -10;
  let canBlink = true;
  let hasWindow = true;
  // True when an image, and not the terminal, took the output.
  const isImage = () => {
    const handle = statements.getDest();
    return handle !== CONSOLE && !(handle === 0 && hasWindow && screen.target.isText);
  };
  const route = (statement) => (...args) => {
    statement(...args);
    return isImage();
  };
  return {
    ...statements,
    print(text, newline) {
      statements.print(text, newline);
      const handle = statements.getDest();
      return handle !== CONSOLE && (handle < 0 || !hasWindow);
    },
    cls: route(statements.cls),
    locate: route(statements.locate),
    color: route(statements.color),
    getConsole: () => CONSOLE,
    blink: (mode) => void (canBlink = mode !== 'OFF'),
    getBlink: () => (canBlink ? -1 : 0),
    consoleOnly() {
      hasWindow = false;
      statements.dest(CONSOLE);
      statements.source(CONSOLE);
    },
    loadimage: (name, mode) => _xLoadPicture(screen, name, mode),
    saveimage: (name, handle) => _xSavePicture(screen, name, handle),
    get CSRLIN() {
      return screen.cursor().row;
    },
    get POS() {
      return screen.cursor().column;
    },
  };
}

function _xCrc(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** PNG, or BMP when the name says so. */
function _xSavePicture(screen, name, handle) {
  const file = _normalizeBasicPath(name);
  if (/\.bmp$/i.test(file)) {
    _nodeFs.writeFileSync(file, screen.toBmp(handle));
    return;
  }
  const { width, height, bytes } = screen.toBytes(handle);
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    rows.set(bytes.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(_xCrc(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([8, 6], 8);
  const packed = require('zlib').deflateSync(rows);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [signature, chunk('IHDR', head), chunk('IDAT', packed), chunk('IEND', Buffer.alloc(0))];
  _nodeFs.writeFileSync(/\.\w+$/.test(file) ? file : file + '.png', Buffer.concat(parts));
}

/** Reads a PNG or a BMP file; -1 for anything else. */
function _xLoadPicture(screen, name, mode) {
  let data;
  try {
    data = _nodeFs.readFileSync(_normalizeBasicPath(name));
  } catch {
    return -1;
  }
  const picture = data[0] === 137 ? _xReadPng(data) : data.toString('latin1', 0, 2) === 'BM' ? _xReadBmp(data) : null;
  return picture ? screen.addImage(picture.width, picture.height, picture.bytes, mode) : -1;
}

function _xReadBmp(data) {
  const start = data.readUInt32LE(10);
  const width = data.readInt32LE(18);
  const high = data.readInt32LE(22);
  const height = Math.abs(high);
  const depth = data.readUInt16LE(28);
  if (![1, 4, 8, 24, 32].includes(depth) || ![0, 3].includes(data.readUInt32LE(30))) return null;
  const palette = 14 + data.readUInt32LE(14);
  const hasAlpha = depth === 32 && palette >= 70 && data.readUInt32LE(66) !== 0;
  const stride = ((width * depth + 31) >> 5) * 4;
  const bytes = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = start + (high > 0 ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      const index = depth > 8 ? 0 : (data[row + ((x * depth) >> 3)] >> (8 - depth - ((x * depth) & 7))) & (2 ** depth - 1);
      const from = depth > 8 ? row + (x * depth) / 8 : palette + index * 4;
      bytes.set([data[from + 2], data[from + 1], data[from], hasAlpha ? data[from + 3] : 255], (y * width + x) * 4);
    }
  }
  return { width, height, bytes };
}

function _xReadPng(data) {
  const packed = [];
  let palette;
  let clear;
  for (let at = 8; at < data.length; ) {
    const length = data.readUInt32BE(at);
    const type = data.toString('latin1', at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + length);
    if (type === 'PLTE') palette = body;
    if (type === 'tRNS') clear = body;
    if (type === 'IDAT') packed.push(body);
    at += length + 12;
  }
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  const depth = data[24];
  const kind = data[25];
  if (data[28] !== 0) return null; // interlaced
  const parts = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind];
  const raw = require('zlib').inflateSync(Buffer.concat(packed));
  const step = Math.max(1, (parts * depth) >> 3);
  const stride = (width * parts * depth + 7) >> 3;
  const bytes = new Uint8Array(width * height * 4);
  let above = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const row = raw.subarray(start + 1, start + 1 + stride);
    for (let i = 0; i < stride; i++) {
      const left = i >= step ? row[i - step] : 0;
      const up = above[i];
      const corner = i >= step ? above[i - step] : 0;
      let guess = 0;
      if (raw[start] === 1) guess = left;
      else if (raw[start] === 2) guess = up;
      else if (raw[start] === 3) guess = (left + up) >> 1;
      else if (raw[start] === 4) {
        const sum = left + up - corner;
        const [a, b, c] = [Math.abs(sum - left), Math.abs(sum - up), Math.abs(sum - corner)];
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      row[i] += guess;
    }
    above = row;
    for (let x = 0; x < width; x++) {
      const read = (part) => {
        if (depth === 8) return row[x * parts + part];
        if (depth === 16) return row[(x * parts + part) * 2];
        return (row[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & (2 ** depth - 1);
      };
      const first = read(0);
      let color;
      if (kind === 3) color = [...palette.subarray(first * 3, first * 3 + 3), clear?.[first] ?? 255];
      else if (kind < 2 || kind === 4) {
        const grey = depth < 8 ? (first * 255) / (2 ** depth - 1) : first;
        color = [grey, grey, grey, kind === 4 ? read(1) : 255];
      } else color = [first, read(1), read(2), kind === 6 ? read(3) : 255];
      bytes.set(color, (y * width + x) * 4);
    }
  }
  return { width, height, bytes };
}
`;

/** Statements and functions that need the pixels of a screen. */
const DRAWS_RE = new RegExp(
  '\\b_(?:out|defSeg|pset|preset|point|line|circle|get|put|paint|draw|view|viewPrint|window|palette|paletteUsing|pcopy|dest|source|font|setAlpha|clearColor|screen|newimage|loadimage|copyimage|memimage)\\(' +
    `|_runtime\\.(?:${[
      'putimage', 'maptriangle', 'printstring', 'screenChar', 'pmap', 'freeimage', 'saveimage', 'printmode',
      'setPaletteColor', 'getPaletteColor', 'copypalette', 'rgb', 'rgba', 'red', 'green', 'blue', 'alpha', 'blend',
      'dontblend', 'getBlend', 'getClearColor', 'getFont', 'getDest', 'getSource', 'pixelsize', 'defaultcolor',
      'backgroundcolor', 'depthbuffer', 'readPort',
    ].join('|')})\\b`,
);

const SECTION_RE = /^\/\/# .*$/m;
const DECLARED_RE = /^(?:async )?(?:function|const|let) ([\w$]+)/gm;
const NAME_RE = /[A-Za-z_][\w$]*/g;

function readSections(...sources) {
  return sources
    .join('\n')
    .split(SECTION_RE)
    .map((code) => code.trim())
    .filter(Boolean)
    .map((code) => ({
      code,
      names: Array.from(code.matchAll(DECLARED_RE), (match) => match[1]),
      uses: new Set(code.match(NAME_RE)),
    }));
}

const sectionsByTarget = new Map();

/**
 * The helpers that `code` needs, in the order in which they are written here.
 * @param {string[]} code
 * @param {'node'|'web'} target
 */
function selectRuntimeHelpers(code, target) {
  if (!sectionsByTarget.has(target)) {
    const own = target === 'node' ? NODE_HELPERS : WEB_HELPERS;
    sectionsByTarget.set(target, readSections(TEXT_HELPERS, SYSTEM_HELPERS, own));
  }
  const sections = sectionsByTarget.get(target);
  const sectionByName = new Map(sections.flatMap((section) => section.names.map((name) => [name, section])));
  const selected = new Set();
  const visit = (names) => {
    for (const name of names) {
      const section = sectionByName.get(name);
      if (!section || selected.has(section)) continue;
      selected.add(section);
      visit(section.uses);
    }
  };
  for (const line of code) visit(line.match(NAME_RE) || []);
  const parts = sections.filter((section) => selected.has(section)).map((section) => section.code);
  if (target === 'node' && code.some((line) => DRAWS_RE.test(line))) {
    parts.push(createQbScreen.toString(), TERMINAL_SCREEN);
  }
  return parts.join('\n\n');
}

/** Stands for the code that CLEAR runs, until all variables are known. */
const CLEAR_MARK = '// CLEAR variables';

module.exports = { CLEAR_MARK, selectRuntimeHelpers };
