'use strict';

/**
 * Files of a program, as libqb handles them: file numbers with their position,
 * record length, FIELD buffer, sharing rules and locks. The bytes are in a
 * store: the disk for Node, and the files of the CRT (or memory) for the web.
 */

// The disk. Paths are complete.
const NODE_STORE = String.raw`
const _fileStore = {
  root: process.cwd(),
  // As in QB64, a backslash stands between folders on every system.
  resolve: (folder, name) => _nodePath.resolve(folder, _nodePath.sep === '/' ? name.replace(/\\/g, '/') : name),
  parent: (path) => _nodePath.dirname(path),
  isFile: (path) => _nodeFs.existsSync(path) && !_nodeFs.statSync(path).isDirectory(),
  isFolder: (path) => _nodeFs.existsSync(path) && _nodeFs.statSync(path).isDirectory(),
  isReadOnly: (path) => _nodeFs.existsSync(path) && !(_nodeFs.statSync(path).mode & 128),
  read(path, isBinary) {
    const bytes = _nodeFs.readFileSync(path);
    // Bytes as they are; only text in another script than Latin is decoded.
    const text = isBinary ? '' : bytes.toString('utf8');
    return /[^\x00-\xFF]/.test(text) && !text.includes('\uFFFD') ? text : bytes.toString('latin1');
  },
  write: (path, text) => _nodeFs.writeFileSync(path, text, /[^\x00-\xFF]/.test(text) ? 'utf8' : 'latin1'),
  remove: (path) => _nodeFs.unlinkSync(path),
  rename: (from, to) => _nodeFs.renameSync(from, to),
  makeFolder: (path) => _nodeFs.mkdirSync(path),
  removeFolder: (path) => _nodeFs.rmdirSync(path),
  list: (folder) => _nodeFs.readdirSync(folder, { withFileTypes: true })
    .map((entry) => ({ name: entry.name, isFolder: entry.isDirectory() })),
};
process.on('exit', () => _flushFiles());
`;

const MEMORY_STORE = String.raw`
const _fileStore = _runtime.fileStore || (() => {
  const files = new Map();
  const folders = new Set(['/']);
  const parent = (path) => path.replace(/\/[^/]*$/, '') || '/';
  return {
    root: '/',
    resolve(folder, name) {
      const path = String(name).replace(/\\/g, '/');
      const parts = [];
      for (const part of (path.startsWith('/') ? path : folder + '/' + path).split('/')) {
        if (part === '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
      }
      return '/' + parts.join('/');
    },
    parent,
    isFile: (path) => files.has(path),
    isFolder: (path) => folders.has(path),
    read: (path) => files.get(path) ?? '',
    write: (path, text) => { files.set(path, text); },
    remove: (path) => { files.delete(path); },
    rename(from, to) {
      files.set(to, files.get(from));
      files.delete(from);
    },
    makeFolder: (path) => { folders.add(path); },
    removeFolder: (path) => { folders.delete(path); },
    list: (folder) => [...folders, ...files.keys()]
      .filter((path) => path !== '/' && parent(path) === folder)
      .map((path) => ({ name: path.slice(path.lastIndexOf('/') + 1), isFolder: folders.has(path) })),
  };
})();
`;

const FILES = String.raw`
const _fileHandles = Object.create(null);
// The contents of the files that are open: every file number of one file shares them.
const _openFiles = new Map();
let _currentDir = _fileStore.root;
const _startDir = _currentDir;
let _dirSearch = null;
let _filesLeft = null;
// QB64 ends a line in a file with CR LF, on every system.
const _FILE_NEWLINE = '\r\n';

function _fileFail(code) {
  throw _qbMakeRuntimeError(code, undefined, _currentSourceLine);
}

function _lset(value, length) {
  const width = Math.max(0, Math.floor(Number(length) || 0));
  return String(value ?? '').padEnd(width).slice(0, width);
}

function _rset(value, length) {
  const width = Math.max(0, Math.floor(Number(length) || 0));
  return String(value ?? '').slice(0, width).padStart(width);
}

function _normalizeBasicPath(filename) {
  const name = String(filename ?? '').trim();
  return name ? _fileStore.resolve(_currentDir, name) : '';
}

function _coerceFileNumber(filenum) {
  const number = _qbBankersRound(filenum);
  if (!(number >= 1)) _fileFail(52);
  return number;
}

function _getFileHandle(filenum) {
  return _fileHandles[_coerceFileNumber(filenum)] || null;
}

/** The handle of a file that must be open. */
function _openFileHandle(filenum) {
  return _getFileHandle(filenum) || _fileFail(52);
}

function _handleFor(filenum, types, access) {
  const handle = _openFileHandle(filenum);
  if (!types.includes(handle.mode)) _fileFail(54);
  if (!handle[access]) _fileFail(75);
  return handle;
}

/** Two file numbers of one file, one of which does not let the other in. */
function _sharingConflict(left, right) {
  return (left.keepsReaders && right.read) || (left.keepsWriters && right.write) ||
    (right.keepsReaders && left.read) || (right.keepsWriters && left.write);
}

const _OPEN_ACCESS = { INPUT: 'READ', OUTPUT: 'WRITE', APPEND: 'WRITE' };

async function _open(filename, mode, filenum, recordLength, options) {
  const fileMode = String(mode || 'RANDOM').toUpperCase();
  if (recordLength !== undefined) {
    const length = _qbBankersRound(recordLength);
    if (length === 0 || length < -1) _fileFail(5);
  }
  const fileNum = _coerceFileNumber(filenum === undefined ? _freefile() : filenum);
  if (_fileHandles[fileNum]) _fileFail(55);
  if (!['INPUT', 'OUTPUT', 'APPEND', 'RANDOM', 'BINARY'].includes(fileMode)) _fileFail(54);
  const path = _normalizeBasicPath(filename);
  if (!path) _fileFail(fileMode === 'INPUT' ? 53 : 75);

  const access = options?.access || _OPEN_ACCESS[fileMode] || 'READ WRITE';
  const lockMode = options?.lockMode || '';
  const length = _qbBankersRound(recordLength ?? 128);
  const handle = {
    fileNum,
    path,
    mode: fileMode,
    pos: 0,
    column: 1,
    isPastEnd: false,
    recordLength: fileMode === 'RANDOM' ? (length === -1 ? 128 : length) : 0,
    record: '',
    fields: [],
    read: access.includes('READ'),
    write: access.includes('WRITE'),
    keepsReaders: lockMode.includes('READ'),
    keepsWriters: lockMode.includes('WRITE'),
  };
  handle.record = '\0'.repeat(handle.recordLength);

  if (!_openFiles.has(path) && fileMode !== 'OUTPUT') await _fileStore.prepare?.(path);
  const exists = _openFiles.has(path) || _fileStore.isFile(path);
  if (!exists) {
    if (!(_fileStore.takesFiles ?? _fileStore.isFolder)(_fileStore.parent(path))) _fileFail(76);
    if (fileMode === 'INPUT') _fileFail(53);
  }
  if (_fileStore.isFolder(path)) _fileFail(70);
  if (handle.write && _fileStore.isReadOnly?.(path)) {
    if (options?.access || _OPEN_ACCESS[fileMode]) _fileFail(70);
    handle.write = false;
  }
  for (const other of Object.values(_fileHandles)) {
    if (other.path === path && _sharingConflict(other, handle)) _fileFail(70);
  }

  let file = _openFiles.get(path);
  if (!file) {
    file = { path, data: '', isChanged: false, isBinary: fileMode === 'BINARY' || fileMode === 'RANDOM', locks: [], users: 0 };
    if (exists && fileMode !== 'OUTPUT') file.data = _fileStore.read(path, file.isBinary);
    if (!exists || fileMode === 'OUTPUT') _fileStore.write(path, '');
    _openFiles.set(path, file);
  } else if (fileMode === 'OUTPUT') {
    file.data = '';
    file.isChanged = true;
  }
  file.users++;
  handle.file = file;
  if (fileMode === 'APPEND') handle.pos = file.data.length;
  if (fileMode === 'INPUT' && file.data[0] === '\x1a') handle.isPastEnd = true;
  _fileHandles[fileNum] = handle;
}

function _flushFile(file) {
  if (!file.isChanged) return;
  _fileStore.write(file.path, file.data);
  file.isChanged = false;
}

function _flushFiles() {
  for (const file of _openFiles.values()) _flushFile(file);
}

function _close(filenum) {
  const fileNum = _coerceFileNumber(filenum);
  const handle = _fileHandles[fileNum];
  if (!handle) return;
  delete _fileHandles[fileNum];
  const { file } = handle;
  file.locks = file.locks.filter((lock) => lock.owner !== handle);
  _flushFile(file);
  if (--file.users === 0) _openFiles.delete(file.path);
}

function _closeAll() {
  for (const fileNum of Object.keys(_fileHandles)) _close(Number(fileNum));
}

function _freefile() {
  let candidate = 1;
  while (_fileHandles[candidate]) candidate++;
  return candidate;
}

function _setFilePosition(handle, position) {
  handle.pos = position;
  if (position <= handle.file.data.length) handle.isPastEnd = false;
}

/** The byte that a record or byte number of GET, PUT and SEEK means. */
function _resolveFileOffset(handle, position) {
  if (position === undefined || position === null) return handle.pos;
  const index = Number(_qbBankersRound(position)) - 1;
  if (index < 0) _fileFail(63);
  return handle.mode === 'RANDOM' ? index * handle.recordLength : index;
}

function _checkFileLocks(handle, start, end) {
  for (const lock of handle.file.locks) {
    if (lock.owner !== handle && start <= lock.end && lock.start < end) _fileFail(70);
  }
}

/** Reads bytes; those past the end of the file are missing from the result. */
function _readBytes(handle, offset, count) {
  const { data } = handle.file;
  _checkFileLocks(handle, offset, offset + count);
  const bytes = data.slice(offset, offset + count);
  handle.pos = offset + bytes.length;
  handle.isPastEnd = bytes.length < count;
  return bytes;
}

function _writeBytes(handle, offset, bytes) {
  const { file } = handle;
  handle.pos = offset;
  _checkFileLocks(handle, offset, offset + bytes.length);
  if (bytes.length > 0) {
    const gap = offset - file.data.length;
    if (gap === 0) file.data += bytes;
    else if (gap > 0) file.data += '\0'.repeat(gap) + bytes;
    else file.data = file.data.slice(0, offset) + bytes + file.data.slice(offset + bytes.length);
    file.isChanged = true;
  }
  _setFilePosition(handle, offset + bytes.length);
}

async function _printFile(filenum, text) {
  const handle = _handleFor(filenum, ['OUTPUT', 'APPEND'], 'write');
  const content = _expandPrintCodes(text ?? '', handle.column, _FILE_NEWLINE);
  _writeBytes(handle, handle.pos, content);
  handle.column = _printColumn(content, handle.column);
}

const _isVariableText = (metadata, value) =>
  metadata ? metadata.kind === 'string' : typeof value === 'string';

async function _putFileValue(filenum, position, value, metadata) {
  const handle = _handleFor(filenum, value === undefined ? ['RANDOM'] : ['RANDOM', 'BINARY'], 'write');
  const offset = _resolveFileOffset(handle, position);
  if (value === undefined) {
    _keepFieldChanges(handle, false);
    return _writeBytes(handle, offset, handle.record);
  }
  const spec = metadata || (typeof value === 'string' ? undefined : { kind: 'scalar', typeName: 'SINGLE' });
  let bytes = _serializeTypedValue(value, spec);
  if (handle.mode === 'RANDOM') {
    if (_isVariableText(metadata, value)) {
      const size = bytes.length;
      const head = size > 32767 ? [(size & 32767) | 32768, (size >> 15) & 65535, Math.floor(size / 2147483648), 0] : [size];
      bytes = head.map((word) => String.fromCharCode(word & 255, word >> 8)).join('') + bytes;
    }
    if (bytes.length > handle.recordLength) _fileFail(59);
  }
  _writeBytes(handle, offset, bytes);
  if (handle.mode === 'RANDOM') _setFilePosition(handle, offset + handle.recordLength);
}

async function _getFileValue(filenum, position, length, metadata) {
  const handle = _handleFor(filenum, ['RANDOM', 'BINARY'], 'read');
  const offset = _resolveFileOffset(handle, position);
  if (handle.mode === 'RANDOM' && _isVariableText(metadata, '')) {
    if (handle.recordLength < 2) _fileFail(59);
    const record = _readBytes(handle, offset, handle.recordLength);
    if (record.length === 0) return '';
    const wordAt = (index) => (record.charCodeAt(index) || 0) + (record.charCodeAt(index + 1) || 0) * 256;
    let start = 2;
    let size = wordAt(0);
    if (size & 32768) {
      start = 8;
      size = (size & 32767) + wordAt(2) * 32768 + wordAt(4) * 2147483648;
    }
    if (size > handle.recordLength - start) {
      handle.pos = offset;
      _fileFail(59);
    }
    handle.pos = offset + handle.recordLength;
    return record.slice(start, start + size).padEnd(size, '\0');
  }
  const count = Math.max(0, Math.floor(Number(length ?? _typedValueByteLength(metadata)) || 0));
  if (handle.mode === 'RANDOM' && count > handle.recordLength) _fileFail(59);
  const bytes = _readBytes(handle, offset, count);
  if (handle.mode === 'RANDOM' && bytes.length === count) handle.pos = offset + handle.recordLength;
  const value = bytes.padEnd(count, '\0');
  return metadata ? _deserializeTypedValue(value, metadata) : value;
}

async function _getFileFields(filenum, position) {
  const handle = _handleFor(filenum, ['RANDOM'], 'read');
  const bytes = _readBytes(handle, _resolveFileOffset(handle, position), handle.recordLength);
  handle.record = bytes.padEnd(handle.recordLength, '\0');
  _showFields(handle);
}

/** Every variable of FIELD shows its part of the record. */
function _showFields(handle) {
  for (const field of handle.fields) {
    field.set(handle.record.slice(field.offset, field.offset + field.length));
    field.last = field.get();
  }
}

/**
 * Takes the variables that LSET, RSET or MID$ changed into the record. A
 * variable with a new value from an assignment is no longer part of it.
 */
function _keepFieldChanges(handle, isInPlace) {
  const changed = handle.fields.filter((field) => field.get() !== field.last);
  if (changed.length === 0) return;
  if (!isInPlace) {
    handle.fields = handle.fields.filter((field) => !changed.includes(field));
    return;
  }
  for (const field of changed) {
    const text = _lset(field.get(), field.length);
    handle.record = handle.record.slice(0, field.offset) + text + handle.record.slice(field.offset + field.length);
  }
  _showFields(handle);
}

function _fieldsChanged(isInPlace) {
  for (const handle of Object.values(_fileHandles)) {
    if (handle.fields.length > 0) _keepFieldChanges(handle, isInPlace);
  }
}

function _field(filenum, definitions) {
  const handle = _openFileHandle(filenum);
  if (handle.mode !== 'RANDOM') _fileFail(54);
  let offset = 0;
  for (const definition of definitions) {
    const length = Number(_qbBankersRound(definition.length));
    if (length < 0) _fileFail(5);
    if (offset + length > handle.recordLength) _fileFail(50);
    for (const other of Object.values(_fileHandles)) {
      other.fields = other.fields.filter((field) => field.name !== definition.name);
    }
    handle.fields.push({ ...definition, length, offset });
    offset += length;
  }
  _showFields(handle);
}

/** The next byte of a file for INPUT: -1 at the end, or at CHR$(26). */
function _inputByte(handle) {
  const { data } = handle.file;
  _checkFileLocks(handle, handle.pos, handle.pos + 1);
  const code = handle.pos < data.length ? data.charCodeAt(handle.pos) : 26;
  if (code === 26) {
    handle.isPastEnd = true;
    return -1;
  }
  handle.pos++;
  handle.isPastEnd = false;
  return code;
}

/** After CR or LF: the other one of the pair belongs to the line as well. */
function _skipLineEnd(handle, code) {
  const next = _inputByte(handle);
  if (next === -1) return;
  if (next !== (code === 13 ? 10 : 13)) handle.pos--;
  else if (_inputByte(handle) !== -1) handle.pos--;
}

async function _inputFileLine(filenum) {
  const handle = _handleFor(filenum, ['INPUT', 'BINARY'], 'read');
  const { data } = handle.file;
  if (handle.mode === 'BINARY') {
    if (handle.pos >= data.length) _fileFail(62);
    const found = data.indexOf('\n', handle.pos);
    const end = found < 0 ? data.length : found;
    const line = data.slice(handle.pos, end);
    _checkFileLocks(handle, handle.pos, end);
    handle.pos = Math.min(end + 1, data.length);
    handle.isPastEnd = handle.pos >= data.length;
    return line.replace(/\r$/, '');
  }
  if (_inputByte(handle) === -1) _fileFail(62);
  const start = --handle.pos;
  const pattern = /[\r\n\x1a]/g;
  pattern.lastIndex = start;
  const end = pattern.exec(data)?.index ?? data.length;
  _checkFileLocks(handle, start, end);
  handle.pos = end;
  const code = _inputByte(handle);
  if (code !== -1) _skipLineEnd(handle, code);
  return data.slice(start, end);
}

/** A number of INPUT #: ends at the first character that cannot belong to it. */
function _inputFileNumber(handle, type) {
  let code;
  do code = _inputByte(handle);
  while (code === 32);
  if (code === -1) _fileFail(62);
  handle.pos--;
  const pattern = /&(?:H[0-9A-F]*|O[0-7]*|B[01]*)?|[+-]?\d*\.?\d*(?:[DE][+-]?\d*)?/iy;
  pattern.lastIndex = handle.pos;
  const text = pattern.exec(handle.file.data)[0];
  handle.pos += text.length;
  code = _inputByte(handle);
  // What is left of the item, up to a comma or the end of the line.
  while (code !== -1 && code !== 44) {
    if (code === 10 || code === 13) {
      _skipLineEnd(handle, code);
      break;
    }
    const isSpace = code === 32;
    code = _inputByte(handle);
    if (isSpace && ![-1, 32, 44, 10, 13].includes(code)) {
      handle.pos--;
      break;
    }
  }
  return _exactNumber(text, type);
}

async function _inputFileToken(filenum, numberType) {
  const handle = _handleFor(filenum, ['INPUT'], 'read');
  if (numberType) return _inputFileNumber(handle, numberType);
  let code;
  do code = _inputByte(handle);
  while (code === 32 || code === 9);
  if (code === -1) _fileFail(62);
  const isQuoted = code === 34;
  if (isQuoted) code = _inputByte(handle);
  const start = handle.pos - (code === -1 ? 0 : 1);
  const isEnd = isQuoted
    ? () => code === 34
    : () => code === 44 || code === 10 || code === 13;
  while (code !== -1 && !isEnd()) code = _inputByte(handle);
  const text = handle.file.data.slice(start, handle.pos - (code === -1 ? 0 : 1));
  while (code !== -1 && code !== 44) {
    if (code === 10 || code === 13) {
      _skipLineEnd(handle, code);
      break;
    }
    code = _inputByte(handle);
  }
  return isQuoted ? text : text.replace(/[ \t]+$/, '');
}

function _input$(count, filenum) {
  const handle = _openFileHandle(filenum);
  if (handle.mode !== 'BINARY' && handle.mode !== 'INPUT') _fileFail(62);
  if (!handle.read) _fileFail(75);
  const length = Number(_qbBankersRound(count));
  if (length < 0) _fileFail(52);
  if (length === 0) return '';
  if (handle.mode === 'BINARY') return _readBytes(handle, handle.pos, length);
  const text = handle.file.data.slice(handle.pos, handle.pos + length);
  if (text.length < length || text.includes('\x1a')) _fileFail(62);
  _readBytes(handle, handle.pos, length);
  if (_inputByte(handle) !== -1) handle.pos--;
  return text;
}

function _eof(filenum) {
  const handle = _openFileHandle(filenum);
  const isAtEnd = handle.mode === 'INPUT' && handle.pos >= handle.file.data.length;
  return handle.isPastEnd || isAtEnd ? -1 : 0;
}

function _lof(filenum) {
  return _openFileHandle(filenum).file.data.length;
}

function _loc(filenum) {
  const handle = _openFileHandle(filenum);
  if (handle.mode === 'BINARY') return handle.pos;
  return Math.floor(handle.pos / (handle.recordLength || 128));
}

// SEEK(n): the next record of a RANDOM file, else the next byte.
function _seekPosition(filenum) {
  const handle = _openFileHandle(filenum);
  return Math.floor(handle.pos / (handle.recordLength || 1)) + 1;
}

function _seek(filenum, position) {
  const handle = _openFileHandle(filenum);
  _setFilePosition(handle, _resolveFileOffset(handle, position));
}

/** LOCK and UNLOCK: a range of records or bytes, or all of a text file. */
function _lockRange(handle, start, end) {
  const isWhole = start === undefined && end === undefined;
  if (isWhole || !['RANDOM', 'BINARY'].includes(handle.mode)) return { start: 0, end: Infinity };
  const first = start === undefined ? 0 : Number(_qbBankersRound(start)) - 1;
  const last = end === undefined ? first : Number(_qbBankersRound(end)) - 1;
  if (first < 0 || last < 0) _fileFail(5);
  const size = handle.recordLength || 1;
  return { start: first * size, end: last * size + size - 1 };
}

function _lock(filenum, start, end) {
  const handle = _openFileHandle(filenum);
  const range = _lockRange(handle, start, end);
  const { locks } = handle.file;
  if (locks.some((lock) => range.start <= lock.end && lock.start <= range.end)) _fileFail(70);
  locks.push({ owner: handle, ...range });
}

function _unlock(filenum, start, end) {
  const handle = _openFileHandle(filenum);
  const range = _lockRange(handle, start, end);
  const { locks } = handle.file;
  const index = locks.findIndex((lock) => lock.owner === handle && lock.start === range.start && lock.end === range.end);
  if (index < 0) _fileFail(70);
  locks.splice(index, 1);
}

async function _fileexists(filename) {
  const path = _normalizeBasicPath(filename);
  if (path) await _fileStore.prepare?.(path);
  return path && _fileStore.isFile(path) ? -1 : 0;
}

function _direxists(dirname) {
  const path = _normalizeBasicPath(dirname);
  return path && _fileStore.isFolder(path) ? -1 : 0;
}

/** The path of a folder ends with a separator, as in QB64-PE. */
function _folderPath(path) {
  const separator = path.includes('\\') ? '\\' : '/';
  return path.endsWith(separator) ? path : path + separator;
}

function _cwd$() {
  return _folderPath(_currentDir);
}

function _startdir$() {
  return _folderPath(_startDir);
}

function _wildcardToRegex(spec) {
  const pattern = spec.replace(/[.+^$()|[\]{}\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp('^' + pattern + '$', 'i');
}

function _compareFileNames(left, right) {
  const [a, b] = [left.toUpperCase(), right.toUpperCase()];
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The files that a name with * and ? stands for, with their folder. */
function _matchFiles(spec) {
  const text = String(spec ?? '').trim() || '*';
  const [, folderName, name] = /^(.*[\\/:])?(.*)$/.exec(text);
  const folder = _normalizeBasicPath(folderName || '.');
  const pattern = _wildcardToRegex(name === '' || name === '*.*' ? '*' : name);
  const entries = _fileStore.isFolder(folder) ? _fileStore.list(folder) : [];
  return { folder, entries: entries.filter((entry) => pattern.test(entry.name)) };
}

function _listFallbackFiles(spec) {
  return _matchFiles(spec).entries
    .filter((entry) => !entry.isFolder)
    .map((entry) => entry.name)
    .sort(_compareFileNames);
}

/** _FILES$: the folders too, with a separator at the end of their names. */
function _listEntries(spec) {
  const isWhole = _fileStore.isFolder(_normalizeBasicPath(spec || '.'));
  const [, folderName, name] = isWhole ? [spec, spec, ''] : /^(.*[\\/:])?(.*)$/.exec(spec);
  const folder = _normalizeBasicPath(folderName || '.');
  if (!_fileStore.isFolder(folder)) return [];
  const pattern = _wildcardToRegex(name || '*');
  const separator = _folderPath(folder).slice(-1);
  const entries = _fileStore.list(folder).sort((left, right) => _compareFileNames(left.name, right.name));
  return [{ name: '.', isFolder: true }, { name: '..', isFolder: true }, ...entries]
    .filter((entry) => pattern.test(entry.name))
    .map((entry) => (entry.isFolder ? entry.name + separator : entry.name));
}

function _dir$(spec) {
  if (spec !== undefined && String(spec) !== '') _dirSearch = _listFallbackFiles(spec);
  return _dirSearch?.shift() ?? '';
}

async function _files(spec) {
  const names = _listFallbackFiles(spec);
  if (names.length === 0 && String(spec ?? '').trim()) _fileFail(53);
  for (const name of names) _print(name, true);
}

async function _kill(filename) {
  const { folder, entries } = _matchFiles(filename || '?');
  const names = entries.filter((entry) => !entry.isFolder).map((entry) => entry.name);
  if (!String(filename ?? '').trim() || names.length === 0) _fileFail(53);
  for (const name of names) {
    const path = _fileStore.resolve(folder, name);
    if (_openFiles.has(path) || _fileStore.isReadOnly?.(path)) _fileFail(55);
    _fileStore.remove(path);
  }
}

async function _rename(oldName, newName) {
  const from = _normalizeBasicPath(oldName);
  const to = _normalizeBasicPath(newName);
  const exists = (path) => _fileStore.isFile(path) || _fileStore.isFolder(path);
  if (!from || !to || !exists(from) || !_fileStore.isFolder(_fileStore.parent(to))) _fileFail(53);
  if (_openFiles.has(from)) _fileFail(75);
  if (from !== to && exists(to) && from.toLowerCase() !== to.toLowerCase()) _fileFail(5);
  _fileStore.rename(from, to);
}

async function _mkdir(dirname) {
  const path = _normalizeBasicPath(dirname);
  if (!path || !_fileStore.isFolder(_fileStore.parent(path))) _fileFail(76);
  if (_fileStore.isFolder(path) || _fileStore.isFile(path)) _fileFail(75);
  _fileStore.makeFolder(path);
}

async function _rmdir(dirname) {
  const path = _normalizeBasicPath(dirname);
  if (!path || !_fileStore.isFolder(path)) _fileFail(76);
  if (_fileStore.list(path).length > 0) _fileFail(75);
  _fileStore.removeFolder(path);
}

async function _chdir(dirname) {
  const path = _normalizeBasicPath(dirname);
  if (!path || !_fileStore.isFolder(path)) _fileFail(76);
  _currentDir = path;
  _fileStore.enter?.(path);
}
`;

/** @param {'node'|'web'} target */
function fileRuntime(target) {
  return (target === 'node' ? NODE_STORE : MEMORY_STORE) + FILES;
}

module.exports = { fileRuntime };
