// @ts-nocheck -- tests mock vscode and poke at internals.
/**
 * QBasic Nexus - Regression Tests
 *
 * - Rename and Find References touch code only (not strings, comments or DATA)
 *   and only the program the file belongs to, not every file that happens to
 *   use the same name.
 * - The colour picker keeps the function the code calls and its 4th argument.
 * - Stopping a build stops the programs QB64 started, not just QB64.
 * - Compiler output split in the middle of a UTF-8 character stays readable.
 * - One save reads and parses the file once.
 * - F5, compiler presets, late checks and new files: see "Problems, builds and keys".
 */

'use strict';

const childProcess = require('child_process');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');

console.log('\n📦 Regression Tests\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(condition, what, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await delay(20);
  }
}

// ── vscode mock ──────────────────────────────────────────────────────────────

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'qbn-regressions-')));

function fileUri(fsPath) {
  return { fsPath, scheme: 'file', toString: () => `file://${fsPath}` };
}

const workspaceFolder = { name: 'ws', uri: fileUri(root) };

class Position {
  constructor(line, character) {
    this.line = line;
    this.character = character;
  }
}

class Range {
  constructor(a, b, c, d) {
    this.start = a instanceof Position ? a : new Position(a, b);
    this.end = a instanceof Position ? b : new Position(c, d);
  }
}

class WorkspaceEdit {
  constructor() {
    this.edits = [];
  }

  replace(uri, range, text) {
    this.edits.push({ uri, range, text });
  }
}

const vscodeMock = {
  Position,
  Range,
  WorkspaceEdit,
  Uri: { file: fileUri },
  Location: class {
    constructor(uri, range) {
      this.uri = uri;
      this.range = range;
    }
  },
  Color: class {
    constructor(red, green, blue, alpha) {
      Object.assign(this, { red, green, blue, alpha });
    }
  },
  ColorInformation: class {
    constructor(range, color) {
      Object.assign(this, { range, color });
    }
  },
  ColorPresentation: class {
    constructor(label) {
      this.label = label;
    }
  },
  DiagnosticSeverity: { Error: 0, Warning: 1 },
  Diagnostic: class {
    constructor(range, message, severity) {
      Object.assign(this, { range, message, severity });
    }
  },
  RelativePattern: class {},
  window: { createTextEditorDecorationType: () => ({}) },
  workspace: {
    textDocuments: [],
    workspaceFolders: [workspaceFolder],
    getWorkspaceFolder: () => workspaceFolder,
    getConfiguration: () => ({ get: () => undefined }),
    findFiles: async () =>
      fs
        .readdirSync(root)
        .filter((name) => /\.(?:bas|bi|bm)$/i.test(name))
        .map((name) => fileUri(path.join(root, name))),
  },
};

const originalLoad = Module._load;
Module._load = function loadWithVscodeMock(request, ...rest) {
  if (request === 'vscode') return vscodeMock;
  return originalLoad.call(this, request, ...rest);
};

const { QBasicRenameProvider } = require('../src/providers/renameProvider');
const { QBasicReferenceProvider } = require('../src/providers/referenceProvider');
const { QBasicColorProvider } = require('../src/providers/decorators');
const { workspaceAnalyzer } = require('../src/shared/workspaceAnalysis');
const { compileWithQB64 } = require('../src/extension/qb64Compiler');

// ── Workspace helpers ────────────────────────────────────────────────────────

let documentVersion = 0;

function makeDocument(fsPath, text, uri = fileUri(fsPath)) {
  const lines = text.split('\n');
  return {
    uri,
    version: ++documentVersion,
    isDirty: false,
    languageId: 'qbasic',
    getText(range) {
      return range ? lines[range.start.line].slice(range.start.character, range.end.character) : text;
    },
    getWordRangeAtPosition(position, pattern) {
      const scanner = new RegExp(pattern.source, 'g');
      let match;
      while ((match = scanner.exec(lines[position.line])) !== null) {
        const end = match.index + match[0].length;
        if (match.index <= position.character && position.character <= end) {
          return new Range(position.line, match.index, position.line, end);
        }
      }
      return undefined;
    },
  };
}

/** Replaces the workspace files and returns their paths by name. */
function setWorkspace(files) {
  for (const name of fs.readdirSync(root)) fs.rmSync(path.join(root, name), { recursive: true });
  const paths = {};
  for (const [name, text] of Object.entries(files)) {
    paths[name] = path.join(root, name);
    fs.writeFileSync(paths[name], text);
  }
  vscodeMock.workspace.textDocuments = [];
  workspaceAnalyzer.clear();
  return paths;
}

/** Applies a WorkspaceEdit to the given texts (name -> text). */
function applyEdits(files, workspaceEdit) {
  const result = { ...files };
  const ordered = [...workspaceEdit.edits].sort(
    (a, b) => b.range.start.line - a.range.start.line || b.range.start.character - a.range.start.character,
  );
  const seen = new Set();
  for (const { uri, range, text } of ordered) {
    const name = path.basename(uri.fsPath).toLowerCase();
    const key = `${name}:${range.start.line}:${range.start.character}`;
    assert(!seen.has(key), `The same place is edited twice: ${key}`);
    seen.add(key);
    const target = Object.keys(result).find((file) => file.toLowerCase() === name);
    const lines = result[target].split('\n');
    const line = lines[range.start.line];
    lines[range.start.line] = line.slice(0, range.start.character) + text + line.slice(range.end.character);
    result[target] = lines.join('\n');
  }
  return result;
}

async function rename(files, name, position, newName, options = {}) {
  const paths = setWorkspace(files);
  const document = makeDocument(paths[name], options.text ?? files[name], options.uri);
  options.beforeRename?.(paths);
  const edit = await new QBasicRenameProvider().provideRenameEdits(document, position, newName, options.token);
  return edit && applyEdits({ ...files, ...options.buffers }, edit);
}

function assertText(actual, expected) {
  assert(actual === expected, `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// ── Rename and references ────────────────────────────────────────────────────

test('Rename leaves strings, comments and DATA alone', async () => {
  const renamed = await rename(
    {
      'main.bas': [
        'total = 1',
        'PRINT "total is"; total \' total so far',
        'REM total',
        '10 REM total',
        'IF total THEN REM total',
        'READ total: DATA total, 5',
        'DATA 1: total = 2',
      ].join('\n'),
    },
    'main.bas',
    new Position(0, 1),
    'sum',
  );
  assertText(
    renamed['main.bas'],
    [
      'sum = 1',
      'PRINT "total is"; sum \' total so far',
      'REM total',
      '10 REM total',
      'IF sum THEN REM total',
      'READ sum: DATA total, 5',
      'DATA 1: sum = 2',
    ].join('\n'),
  );
});

test('Rename leaves unrelated programs alone', async () => {
  const files = { 'main.bas': 'total = 1\nPRINT total', 'other.bas': 'total = 99' };
  const renamed = await rename(files, 'main.bas', new Position(0, 1), 'sum');
  assertText(renamed['main.bas'], 'sum = 1\nPRINT sum');
  assertText(renamed['other.bas'], 'total = 99');
});

test('Rename follows $INCLUDE both ways, through every program sharing the file', async () => {
  const files = {
    'main.bas': "'$INCLUDE: 'mid.bi'\ntotal = 1",
    'mid.bi': "'$INCLUDE: 'util.bm'",
    'util.bm': 'SUB Add\ntotal = total + 1\nEND SUB',
    'second.bas': "total = 5\n'$INCLUDE: 'util.bm'",
    'other.bas': 'total = 99',
  };
  for (const [name, line] of [['main.bas', 1], ['util.bm', 1]]) {
    const renamed = await rename(files, name, new Position(line, 1), 'sum');
    assertText(renamed['main.bas'], "'$INCLUDE: 'mid.bi'\nsum = 1");
    assertText(renamed['util.bm'], 'SUB Add\nsum = sum + 1\nEND SUB');
    assertText(renamed['second.bas'], "sum = 5\n'$INCLUDE: 'util.bm'");
    assertText(renamed['other.bas'], 'total = 99');
  }
});

test('Programs that share a file not using the name stay independent', async () => {
  const files = {
    'main.bas': "'$INCLUDE: 'util.bm'\ntotal = 1",
    'util.bm': 'SUB Beep2\nBEEP\nEND SUB',
    'second.bas': "'$INCLUDE: 'util.bm'\ntotal = 5",
  };
  const renamed = await rename(files, 'main.bas', new Position(1, 1), 'sum');
  assertText(renamed['main.bas'], "'$INCLUDE: 'util.bm'\nsum = 1");
  assertText(renamed['second.bas'], files['second.bas']);
});

test('Files that include each other do not hang a rename', async () => {
  const files = {
    'a.bas': "'$INCLUDE: 'b.bi'\ntotal = 1",
    'b.bi': "'$INCLUDE: 'a.bas'\ntotal = 2",
  };
  const renamed = await rename(files, 'a.bas', new Position(1, 1), 'sum');
  assertText(renamed['b.bi'], "'$INCLUDE: 'a.bas'\nsum = 2");
});

if (process.platform === 'win32') {
  test('An include written in another case is edited once', async () => {
    const files = { 'main.bas': "'$INCLUDE: 'UTIL.BI'\ntotal = 1", 'util.bi': 'total = 2' };
    const renamed = await rename(files, 'main.bas', new Position(1, 1), 'sum');
    assertText(renamed['util.bi'], 'sum = 2');
  });
}

test('Rename uses the unsaved text of open files', async () => {
  const files = { 'main.bas': "'$INCLUDE: 'util.bi'\ntotal = 1", 'util.bi': 'total = 2' };
  const unsaved = '\n\n  total = 3';
  const renamed = await rename(files, 'main.bas', new Position(1, 1), 'sum', {
    buffers: { 'util.bi': unsaved },
    beforeRename: (paths) => {
      const open = makeDocument(paths['util.bi'], unsaved);
      open.isDirty = true;
      vscodeMock.workspace.textDocuments = [open];
    },
  });
  assertText(renamed['util.bi'], '\n\n  sum = 3');
});

test('Later edits in another open file are seen by the next search', async () => {
  const paths = setWorkspace({ 'main.bas': "'$INCLUDE: 'util.bi'\ntotal = 1", 'util.bi': 'total = 2' });
  const document = makeDocument(paths['main.bas'], fs.readFileSync(paths['main.bas'], 'utf8'));
  const count = async () => (await workspaceAnalyzer.findWorkspaceIdentifierMatches(document, 'total')).length;
  assert((await count()) === 2, 'Expected 2 matches at first');
  const open = makeDocument(paths['util.bi'], 'total = total + 2');
  open.isDirty = true;
  vscodeMock.workspace.textDocuments = [open];
  assert((await count()) === 3, 'The unsaved text must be searched');
  vscodeMock.workspace.textDocuments = [];
  assert((await count()) === 2, 'Reverting must be noticed too');
});

test('Rename in an untitled document edits that document', async () => {
  const uri = { fsPath: 'Untitled-1', scheme: 'untitled', toString: () => 'untitled:Untitled-1' };
  setWorkspace({ 'other.bas': 'total = 99' });
  const document = makeDocument('Untitled-1', 'total = 1', uri);
  const edit = await new QBasicRenameProvider().provideRenameEdits(document, new Position(0, 1), 'sum');
  assert(edit.edits.length === 1, `Expected 1 edit, got ${edit.edits.length}`);
  assert(edit.edits[0].uri === uri, `Edited ${edit.edits[0].uri} instead of the untitled document`);
});

test('A canceled rename returns no edit, never part of one', async () => {
  const token = { isCancellationRequested: true };
  const edit = await rename({ 'main.bas': 'total = 1' }, 'main.bas', new Position(0, 1), 'sum', { token });
  assert(edit === null, 'Expected null');
});

test('Find References searches the same places as rename', async () => {
  const files = {
    'main.bas': "'$INCLUDE: 'util.bi'\ntotal = 1 ' total\nPRINT \"total\"",
    'util.bi': 'total = 2',
    'other.bas': 'total = 99',
  };
  const paths = setWorkspace(files);
  const document = makeDocument(paths['main.bas'], files['main.bas']);
  const found = await new QBasicReferenceProvider().provideReferences(document, new Position(1, 1), {
    includeDeclaration: true,
  });
  const places = found.map(({ uri, range }) => `${path.basename(uri.fsPath)}:${range.start.line}`).sort();
  assertText(places.join(' '), 'main.bas:1 util.bi:0');
});

// ── Colour picker ────────────────────────────────────────────────────────────

function colorRoundTrip(text, change = {}) {
  const provider = new QBasicColorProvider();
  const document = { getText: () => text, positionAt: (offset) => new Position(0, offset) };
  const [info] = provider.provideDocumentColors(document, null);
  const [presentation] = provider.provideColorPresentations({ ...info.color, ...change }, { document, range: info.range }, null);
  return presentation.label;
}

test('Colour picker keeps the function the code calls', () => {
  assertText(colorRoundTrip('_RGB(32, 1, 2)'), '_RGB(32, 1, 2)');
  assertText(colorRoundTrip('_RGBA(1, 2, 3, 32)'), '_RGBA(1, 2, 3, 32)');
  assertText(colorRoundTrip('_rgb32(1, 2, 3)'), '_RGB32(1, 2, 3)');
  assertText(colorRoundTrip('_RGBA32(1, 2, 3, 4)'), '_RGBA32(1, 2, 3, 4)');
});

test('Colour picker keeps the 4th argument', () => {
  assertText(colorRoundTrip('_RGB32(1, 2, 3, 128)'), '_RGB32(1, 2, 3, 128)');
  assertText(colorRoundTrip('_RGB32(1, 2, 3, 255)', { red: 1 }), '_RGB32(255, 2, 3, 255)');
  assertText(colorRoundTrip('_RGB32(1, 2, 3)', { alpha: 0 }), '_RGB32(1, 2, 3, 0)');
  // The 4th argument of _RGB is an image handle, not an alpha value.
  assertText(colorRoundTrip('_RGB(1, 2, 3, 0)', { red: 1 }), '_RGB(255, 2, 3, 0)');
});

// ── Building with an external compiler ───────────────────────────────────────

/**
 * Runs compileWithQB64 with a Node script standing in for the C++ compiler
 * that QB64 starts through a shell: shell -> script.
 */
function buildWith(script, token) {
  const scriptPath = path.join(root, 'child.js');
  fs.writeFileSync(scriptPath, script);
  const spawn = childProcess.spawn;
  childProcess.spawn = (_command, _args, options) =>
    process.platform === 'win32'
      ? spawn('cmd.exe', ['/d', '/c', process.execPath, scriptPath], options)
      : spawn('sh', ['-c', '"$0" "$1"; exit $?', process.execPath, scriptPath], options);
  const shown = [];
  const channel = { append: (text) => shown.push(text), appendLine: (text) => shown.push(`${text}\n`) };
  try {
    const build = compileWithQB64({ uri: fileUri(path.join(root, 'prog.bas')) }, 'qb64', channel, token);
    return { build: build.then(() => null, (error) => error), text: () => shown.join('') };
  } finally {
    childProcess.spawn = spawn;
  }
}

function makeToken() {
  const listeners = [];
  return {
    cancel: () => listeners.forEach((listener) => listener()),
    token: {
      onCancellationRequested: (listener) => {
        listeners.push(listener);
        return { dispose() {} };
      },
    },
  };
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function assertBuildStops(prefix = '') {
  setWorkspace({ 'prog.bas': 'PRINT 1' });
  const started = path.join(root, 'started');
  const finished = path.join(root, 'finished');
  for (const file of [started, finished]) fs.rmSync(file, { force: true });
  const { token, cancel } = makeToken();
  const { build } = buildWith(
    `${prefix}
     const fs = require('fs');
     fs.writeFileSync(${JSON.stringify(started)}, String(process.pid));
     setTimeout(() => fs.writeFileSync(${JSON.stringify(finished)}, ''), 30000);`,
    token,
  );
  await waitFor(() => fs.existsSync(started) && fs.readFileSync(started, 'utf8'), 'the compiler to start');
  const pid = Number(fs.readFileSync(started, 'utf8'));
  const startedAt = Date.now();
  cancel();
  const error = await build;
  assert(error?.canceled, `Expected a canceled build, got ${error}`);
  // How fast that is depends on the computer: PowerShell can take seconds to start.
  await waitFor(() => !isRunning(pid), 'the program the compiler started to stop');
  assert(!fs.existsSync(finished), 'The program the compiler started ran to its end');
  console.log(`     Stopped after ${Date.now() - startedAt} ms`);
}

test('Stopping a build stops the programs the compiler started', () => assertBuildStops());

if (process.platform !== 'win32') {
  test('Stopping a build also ends a child that ignores SIGTERM', () =>
    assertBuildStops("process.on('SIGTERM', () => {});"));
}

test('Compiler output split inside a UTF-8 character stays readable', async () => {
  setWorkspace({ 'prog.bas': 'PRINT 1' });
  const { build, text } = buildWith(
    `const bytes = Buffer.from('โปรแกรม.bas');
     process.stdout.write(bytes.subarray(0, 4));
     setTimeout(() => process.stderr.write(bytes.subarray(0, 7)), 150);
     setTimeout(() => process.stdout.write(bytes.subarray(4)), 300);
     setTimeout(() => process.stderr.write(bytes.subarray(7)), 450);
     setTimeout(() => process.exit(1), 600);`,
  );
  await build;
  assert(!text().includes('\ufffd'), `Broken characters in: ${JSON.stringify(text())}`);
});

// ── Saving ───────────────────────────────────────────────────────────────────

/** Loads extension.js on a mock that accepts any call and keeps the listeners. */
function activateExtension() {
  const listeners = {};
  const stub = () => {
    const target = function () {};
    return new Proxy(target, {
      get: (_target, key) => {
        if (key === 'then' || key === Symbol.iterator) return undefined;
        if (key === Symbol.toPrimitive) return () => '';
        return stub();
      },
      apply: () => stub(),
      construct: () => stub(),
    });
  };
  const listen = (name) => (listener) => {
    listeners[name] = listener;
    return { dispose() {} };
  };
  const withStubs = (known) =>
    new Proxy(known, { get: (target, key) => (key in target ? target[key] : stub()) });
  const mock = withStubs({
    ...vscodeMock,
    workspace: withStubs({
      ...vscodeMock.workspace,
      getConfiguration: () => ({ get: (_key, fallback) => fallback, inspect: () => undefined }),
      onDidSaveTextDocument: listen('save'),
      createFileSystemWatcher: () => ({
        onDidChange: listen('change'),
        onDidCreate: listen('create'),
        onDidDelete: listen('delete'),
        dispose() {},
      }),
    }),
    window: withStubs({ activeTextEditor: undefined, visibleTextEditors: [] }),
  });
  const cached = { ...require.cache };
  for (const key of Object.keys(require.cache)) delete require.cache[key];
  const previousLoad = Module._load;
  Module._load = function loadWithStubs(request, ...rest) {
    return request === 'vscode' ? mock : previousLoad.call(this, request, ...rest);
  };
  try {
    require('../extension').activate({ subscriptions: [], extensionUri: fileUri(root), globalState: stub(), workspaceState: stub() });
    return { listeners, analyzer: require('../src/shared/workspaceAnalysis').workspaceAnalyzer };
  } finally {
    Module._load = previousLoad;
    for (const key of Object.keys(require.cache)) delete require.cache[key];
    Object.assign(require.cache, cached);
  }
}

test('One save reads and parses the file once', async () => {
  const paths = setWorkspace({ 'main.bas': 'total = 1' });
  const file = paths['main.bas'];
  const { listeners, analyzer } = activateExtension();
  await analyzer.warmFile(fileUri(file));

  const readFile = fs.promises.readFile;
  let reads = 0;
  fs.promises.readFile = function countReads(target, ...rest) {
    if (String(target) === file) reads++;
    return readFile.call(this, target, ...rest);
  };
  try {
    // The watcher can report the save while the first parse runs, or later.
    for (const gapMs of [0, 100]) {
      reads = 0;
      const text = `total = 1\nother${gapMs} = 2`;
      fs.writeFileSync(file, text);
      listeners.save(makeDocument(file, text));
      await delay(gapMs);
      listeners.change(fileUri(file));
      const analysis = await analyzer.warmFile(fileUri(file));
      assert(analysis.variables.includes(`other${gapMs}`), 'The saved text must be analysed');
      assert(reads === 1, `Read the file ${reads} times (watcher ${gapMs} ms after the save)`);
    }

    // A change made outside VS Code only reaches the watcher.
    fs.writeFileSync(file, 'outside = 1');
    listeners.change(fileUri(file));
    const analysis = await analyzer.warmFile(fileUri(file));
    assert(analysis.variables.includes('outside'), 'A change from outside must be analysed');
  } finally {
    fs.promises.readFile = readFile;
  }
});

// Linux cut off the end of the output: a full pipe still held it when the program exited.
test('A program ends only after all its output has gone out', async () => {
  const Transpiler = require('../src/compiler/transpiler');
  const script = path.join(root, 'output.js');
  const source = 'FOR i = 1 TO 1500: PRINT "abcdef";: NEXT: PRINT "last"';
  fs.writeFileSync(script, new Transpiler().transpile(source, 'node'));

  const child = childProcess.spawn(process.execPath, [script]);
  let output = '';
  child.stdout.on('data', (text) => (output += text));
  const closed = new Promise((resolve) => child.on('close', resolve));
  child.stdin.end();
  // The reader is busy while the program runs.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
  await closed;
  assert(output.trim() === `${'abcdef'.repeat(1500)}last`, `Only ${output.length} characters arrived`);
});

// ── Problems, builds and keys ────────────────────────────────────────────────

test('F5 is left to the debugger while a program is debugged', async () => {
  const { keybindings } = require(path.resolve('package.json')).contributes;
  const { when } = keybindings.find(({ command }) => command === 'qbasic-nexus.compileAndRun');
  assert(/!inDebugMode/.test(when), 'F5 would compile again instead of continuing');
});

test('The $qb64 problem matcher reads the compiler output', async () => {
  const { pattern } = require(path.resolve('package.json')).contributes.problemMatchers[0];
  const read = (line) => new RegExp(pattern.regexp).exec(line)?.slice(1);
  assertText(JSON.stringify(read('src/game.bas:12: warning: unused variable')), JSON.stringify(['src/game.bas', '12', 'warning', 'unused variable']));
  assertText(JSON.stringify(read('C:\\qb\\lib.bi:3: Syntax error')), JSON.stringify(['C:\\qb\\lib.bi', '3', undefined, 'Syntax error']));
  assert(!read('game.bas compiled'), 'Matched a line without a position');
});

test('Every preset of compiler arguments is one that QB64 knows', async () => {
  const { COMPILER_ARGS_PRESETS } = require('../src/extension/systemSettings');
  for (const { label, detail, value } of COMPILER_ARGS_PRESETS) {
    for (const arg of value.split(' ').filter(Boolean)) {
      assert(['-w', '-e'].includes(arg), label + ' passes ' + arg);
    }
    // -e makes declarations mandatory; it does not turn warnings into errors.
    if (/-e/.test(value)) assert(/declar/i.test(detail), 'Wrong description of -e: ' + detail);
  }
});

test('A check that ends after its file was closed shows no problems', async () => {
  const { IncrementalLinter } = require('../src/managers/IncrementalLinter');
  const client = require('../src/managers/LintWorkerClient').getLintWorkerClient();
  const { lint } = client;
  let finish;
  client.lint = () => new Promise((resolve) => (finish = resolve));
  try {
    const linter = new IncrementalLinter();
    const document = {
      uri: fileUri(path.join(root, 'closed.bas')),
      languageId: 'qbasic',
      version: 1,
      lineCount: 1,
      getText: () => 'GOTO x',
      lineAt: () => ({ text: 'GOTO x' }),
    };
    const shown = [];
    linter.schedule(document, { set: (uri) => shown.push(uri) }, 1);
    await waitFor(() => finish, 'the check');
    linter.removeDocument(document.uri.toString());
    finish([{ line: 0, column: 0, message: 'Label not found' }]);
    await delay(20);
    assert(shown.length === 0, 'The problems of a closed file came back');
  } finally {
    client.lint = lint;
  }
});

test('Compiling a new file builds the file it was saved to', async () => {
  const compilerModule = require('../src/extension/qb64Compiler');
  const { executeCompile } = require('../src/extension/compileCommand');
  const saved = makeDocument(path.join(root, 'saved.bas'), 'PRINT 1');
  const untitled = makeDocument('Untitled-1', 'PRINT 1', {
    fsPath: 'Untitled-1',
    scheme: 'untitled',
    toString: () => 'untitled:Untitled-1',
  });
  Object.assign(untitled, { isDirty: true, isUntitled: true, save: async () => true });

  const built = [];
  const descriptor = Object.getOwnPropertyDescriptor(compilerModule, 'runQB64Compiler');
  const { workspace, window } = vscodeMock;
  Object.defineProperty(compilerModule, 'runQB64Compiler', {
    configurable: true,
    value: async (document) => built.push(document),
  });
  window.activeTextEditor = { document: untitled };
  window.showWarningMessage = async () => undefined;
  workspace.openTextDocument = async (uri) => (uri === saved.uri ? saved : undefined);
  try {
    workspace.save = async () => saved.uri;
    await executeCompile(false);
    assert(built.length === 1 && built[0] === saved, 'Built ' + built[0]?.uri.fsPath);
    // Canceling the Save dialog builds nothing.
    workspace.save = async () => undefined;
    await executeCompile(false);
    assert(built.length === 1, 'Built a file that was not saved');
  } finally {
    Object.defineProperty(compilerModule, 'runQB64Compiler', descriptor);
    delete window.activeTextEditor;
  }
});

(async () => {
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`  ✅ ${name}`);
      passed++;
    } catch (err) {
      console.log(`  ❌ ${name}`);
      console.log(`     ${err.message}`);
      failed++;
    }
  }
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

  console.log('\n════════════════════════════════════════');
  console.log(`Results: ${passed} PASSED, ${failed} FAILED`);
  process.exit(failed > 0 ? 1 : 0);
})();
