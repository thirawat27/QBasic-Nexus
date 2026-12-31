// @ts-nocheck -- tests mock vscode and poke at internals.
/**
 * QBasic Nexus - WebviewManager Tests
 */

'use strict';

const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const vm = require('vm');
const {
  CRT_NEWLINE,
  appendCrtNewline,
  normalizeCrtText,
  splitRenderedLines,
  splitPromptText,
} = require('../src/webview/crtText');
const {
  appendTranscriptState,
  createTranscriptEvent,
  eventHasRenderableText,
  eventToText,
} = require('../src/webview/crtTranscript');
const {
  createTextRunBuffer,
  normalizeColorIndex,
} = require('../src/webview/crtOutputBuffer');
const Transpiler = require('../src/compiler/transpiler');
const TUTORIALS = require('../src/tutorials/data');

console.log('\n📦 WebviewManager Tests\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function createMittMock() {
  return function mitt() {
    const handlers = new Map();
    return {
      on(event, handler) {
        if (!handlers.has(event)) handlers.set(event, new Set());
        handlers.get(event).add(handler);
      },
      off(event, handler) {
        handlers.get(event)?.delete(handler);
      },
      emit(event, payload) {
        for (const handler of handlers.get(event) || []) {
          handler(payload);
        }
      },
    };
  };
}

function createMockPanel() {
  const disposeHandlers = [];
  const postedMessages = [];
  const panel = {
    disposed: false,
    revealed: false,
    messageHandler: null,
    postedMessages,
    reveal() {
      this.revealed = true;
    },
    onDidDispose(handler) {
      disposeHandlers.push(handler);
      return {
        dispose() {},
      };
    },
    dispose() {
      this.disposed = true;
      for (const handler of disposeHandlers) {
        handler();
      }
    },
    webview: {
      async postMessage(message) {
        postedMessages.push(message);
        return true;
      },
      onDidReceiveMessage(handler) {
        panel.messageHandler = handler;
        return {
          dispose() {},
        };
      },
    },
  };

  return panel;
}

function createVscodeMock(templateHtml, options = {}) {
  const errorMessages = [];

  return {
    errorMessages,
    mock: {
      window: {
        activeTextEditor: null,
        createWebviewPanel:
          options.createWebviewPanel ||
          (() => createMockPanel()),
        showErrorMessage(message) {
          errorMessages.push(message);
        },
      },
      workspace: {
        fs: {
          async readFile() {
            if (options.readFileError) {
              throw options.readFileError;
            }
            return Buffer.from(templateHtml, 'utf8');
          },
        },
      },
      Uri: {
        joinPath(base, ...segments) {
          const basePath = base?.path || String(base || '');
          return {
            path: [basePath, ...segments].join('/'),
            toString() {
              return this.path;
            },
          };
        },
      },
      ViewColumn: {
        Two: 2,
      },
    },
  };
}

function loadWebviewManager(options = {}) {
  const templateHtml = [
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';">',
    '<link rel="stylesheet" href="{{cssUri}}">',
    '<script src="{{crtTextUri}}"></script>',
    '<script src="{{crtTranscriptUri}}"></script>',
    '<script src="{{crtOutputBufferUri}}"></script>',
    '<script src="{{qbScreenUri}}"></script>',
    '<script src="{{jsUri}}"></script>',
  ].join('\n');

  const vscodeMock = createVscodeMock(templateHtml, options);
  const originalLoad = Module._load;
  const tutorialPath = require.resolve('../src/managers/TutorialManager');
  const tutorialStub =
    options.tutorialManagerMock ||
    {
      clearHistory() {},
      checkRuntimeEvent() {
        return false;
      },
      checkResult() {
        return false;
      },
    };

  require.cache[tutorialPath] = {
    id: tutorialPath,
    filename: tutorialPath,
    loaded: true,
    exports: tutorialStub,
  };

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') return vscodeMock.mock;
    if (request === 'mitt') return createMittMock();
    return originalLoad.call(this, request, parent, isMain);
  };

  const modulePath = require.resolve('../src/managers/WebviewManager');
  delete require.cache[modulePath];

  try {
    return {
      WebviewManager: require(modulePath),
      errorMessages: vscodeMock.errorMessages,
    };
  } finally {
    Module._load = originalLoad;
  }
}

/** Runs the real CRT runtime with a minimal DOM and records what it draws. */
function loadCrtRuntime(extension = null) {
  const drawn = [];
  const WIDTH = 320;
  const HEIGHT = 200;
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  // Stores solid colours and mixes see-through ones with what is there.
  const fill = (left, top, width, height) => {
    const solid = /^#(..)(..)(..)$/.exec(ctx.fillStyle);
    const mixed = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(ctx.fillStyle);
    if (!solid && !mixed) return;
    const rgb = solid
      ? solid.slice(1).map((part) => parseInt(part, 16))
      : mixed.slice(1, 4).map(Number);
    const alpha = mixed ? Number(mixed[4]) : 1;
    for (let y = Math.max(0, top); y < Math.min(HEIGHT, top + height); y++) {
      for (let x = Math.max(0, left); x < Math.min(WIDTH, left + width); x++) {
        const index = (y * WIDTH + x) * 4;
        const result = rgb.map((part, i) => part * alpha + pixels[index + i] * (1 - alpha));
        pixels.set([...result, 255], index);
      }
    }
  };
  const record = (entry) => {
    if (drawn[drawn.length - 1] !== entry) drawn.push(entry);
  };
  const ctx = {
    getImageData: () => ({ data: pixels.slice() }),
    putImageData: (image) => pixels.set(image.data),
    stroke: () => record(`stroke ${ctx.strokeStyle}`),
    strokeRect: () => record(`strokeRect ${ctx.strokeStyle}`),
    fillRect: (...area) => {
      record(`fillRect ${ctx.fillStyle}`);
      fill(...area);
    },
    fillText: () => record(`fillText ${ctx.fillStyle}`),
  };
  for (const name of ['save', 'restore', 'beginPath', 'arc', 'translate', 'scale', 'moveTo', 'lineTo', 'rect', 'clip', 'drawImage']) {
    ctx[name] = () => {};
  }
  const createElement = () => ({
    style: {},
    dataset: {},
    children: [],
    addEventListener() {},
    setAttribute() {},
    appendChild(child) {
      this.children.push(...(child.isFragment ? child.children : [child]));
    },
    getContext: () => ctx,
  });
  const elements = { screen: createElement(), monitor: createElement(), 'gfx-layer': createElement() };
  const frames = [];
  const listeners = [];
  const receive = (data) => listeners.forEach((listener) => listener({ data }));
  // The extension answers a request for a file; here the folder of the program is empty.
  const postMessage = (message) => {
    if (extension) extension(message, receive);
    else if (message.type === 'read_file') {
      queueMicrotask(() => receive({ type: 'file_data', id: message.id, data: null }));
    }
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    setTimeout() {},
    clearTimeout() {},
    setInterval() {},
    clearInterval() {},
    requestAnimationFrame: (callback) => frames.push(callback),
    cancelAnimationFrame() {},
    acquireVsCodeApi: () => ({ postMessage, getState() {}, setState() {} }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {},
    atob,
    addEventListener: (type, listener) => type === 'message' && listeners.push(listener),
    document: {
      body: createElement(),
      getElementById: (id) => elements[id] || null,
      createElement,
      createDocumentFragment: () => ({ ...createElement(), isFragment: true }),
      addEventListener() {},
      removeEventListener() {},
    },
  };
  sandbox.window = sandbox;
  sandbox.QBasicCrtOutputBuffer = { createTextRunBuffer, normalizeColorIndex };
  vm.createContext(sandbox);
  for (const name of ['qbScreen.js', 'runtime.js']) {
    // Compiled tests run from out/test; the webview loads the source file.
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'webview', name), 'utf8'), sandbox);
  }
  sandbox.runtime.screen(13);
  drawn.length = 0;
  return {
    runtime: sandbox.runtime,
    sandbox,
    drawn,
    pixel: (x, y) =>
      '#' +
      [...pixels.slice((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3)]
        .map((part) => part.toString(16).padStart(2, '0'))
        .join(''),
    printed() {
      for (const frame of frames.splice(0)) frame();
      return elements.screen.children.map(
        (span) => `${span.textContent.trim()} ${span.style.color} ${span.style.backgroundColor}`.trim(),
      );
    },
  };
}

function assertEqualLists(actual, expected) {
  assert(
    JSON.stringify(actual) === JSON.stringify(expected),
    `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
  );
}

/** Transpiles a program and runs it in the CRT runtime; returns what it printed. */
async function runInCrt(source, setup = () => {}, browser = {}) {
  const { runtime, sandbox } = loadCrtRuntime();
  Object.assign(sandbox.window, browser);
  let printed = '';
  Object.assign(sandbox, { setTimeout, clearTimeout, performance, TextDecoder, Audio: class {} });
  runtime.print = (text, newline) => {
    printed += text + (newline ? '\n' : '');
  };
  runtime.error = (message) => {
    printed += `ERROR ${message}`;
  };
  setup(runtime);
  await vm.runInContext(new Transpiler().transpile(source, 'web'), sandbox);
  return printed;
}

test('output arrives while the window is hidden, also of a program that ends in CHAIN', async () => {
  const code = (source) => new Transpiler().transpile(source, 'web');
  let output = '';
  let send;
  const { sandbox } = loadCrtRuntime((message, receive) => {
    send = receive;
    if (message.type === 'crt_event' && message.event.kind === 'output') output += message.event.text;
    if (message.type === 'load_program') {
      queueMicrotask(() => receive({
        type: 'file_data', id: message.id, data: { name: 'second.bas', code: code('PRINT "second"'), error: '' },
      }));
    }
  });
  // A browser draws no frames for a window that is minimized or covered.
  Object.assign(sandbox, { setTimeout, clearTimeout, performance, requestAnimationFrame: () => 1 });
  send({ type: 'execute', code: code('PRINT "first"\nCHAIN "second"'), filename: 'first.bas' });
  const deadline = Date.now() + 3000;
  while (!output.includes('second\n') && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  assert(/first\n[^]*second\n/.test(output), `The output was ${JSON.stringify(output)}`);
});

test('RUN and CHAIN start another program of the folder', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'qbasic-nexus-chain-'));
  const { WebviewManager } = loadWebviewManager();
  WebviewManager._programFolder = folder;
  const programs = {
    'first.bas': `COMMON a, b$, c() AS INTEGER, z AS LONG
a = 1.5: b$ = "hey": REDIM c(3) AS INTEGER: c(2) = 7: z = 99
OPEN "log.txt" FOR OUTPUT AS #1: PRINT #1, "one": CLOSE
LOCATE 5, 5: PRINT "kept";
CHAIN "SECOND.EXE"`,
    'second.bas': `COMMON p, q$, r() AS INTEGER, s AS LONG
OPEN "log.txt" FOR INPUT AS #1: LINE INPUT #1, l$: CLOSE
OPEN "result.txt" FOR OUTPUT AS #1
PRINT #1, l$; p; q$; r(2); UBOUND(r); s; CSRLIN; POS(0); CHR$(SCREEN(5, 5))
CLOSE
RUN "third"`,
    'third.bas': `COMMON p
ON ERROR GOTO missing
RUN "nothing.bas"
RUN "../outside.bas"
ON ERROR GOTO 0
OPEN "result.txt" FOR APPEND AS #1: PRINT #1, p; CSRLIN; e$: CLOSE
RUN "broken"
missing: e$ = e$ + STR$(ERR): RESUME NEXT`,
    'broken.bas': 'IF THEN',
  };
  try {
    for (const [name, code] of Object.entries(programs)) fs.writeFileSync(path.join(folder, name.toLowerCase()), code);
    let message = '';
    const { runtime, sandbox } = loadCrtRuntime(({ type, id, name }, receive) => {
      const panel = { webview: { postMessage: async (data) => receive(data) } };
      if (type === 'load_program') WebviewManager._sendProgram({ id, name: name.toLowerCase() }, panel);
      if (type === 'read_file') WebviewManager._sendProgramFile({ id, name }, panel);
    });
    Object.assign(sandbox, { setTimeout, clearTimeout, performance });
    const failed = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The programs did not end')), 10000);
      runtime.error = (text) => {
        message = text;
        clearTimeout(timer);
        resolve();
      };
    });
    await vm.runInContext(new Transpiler().transpile(programs['first.bas'], 'web'), sandbox);
    await failed;
    assert(message.startsWith('broken.bas: '), `Unexpected error: ${message}`);
    const result = runtime.readWholeFile('result.txt').split('\r\n');
    assertEqualLists(result, ['one 1.5 hey 7  3  99  5  9 k', ' 0  1  53 53', '']);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('Loops that wait for a key let the key in', async () => {
  const waiting = [
    'DO: k$ = INKEY$: LOOP UNTIL k$ <> ""',
    'DO UNTIL k$ <> "": k$ = INKEY$: LOOP',
    'WHILE k$ = "": k$ = INKEY$: WEND',
    '10 k$ = INKEY$\nIF k$ = "" THEN GOTO 10',
    'k$ = INPUT$(1)',
  ];
  for (const loop of waiting) {
    let key = '';
    const printed = await runInCrt(`${loop}\nPRINT k$`, (runtime) => {
      runtime.inkey$ = () => key;
      setTimeout(() => (key = 'x'), 60);
    });
    assertEqualLists([loop, printed], [loop, 'x\n']);
  }
});

test('Starting a program ends the endless loop of the one before', async () => {
  let run = 1;
  const printed = await runInCrt('DO: LOOP\nPRINT "never"', (runtime) => {
    runtime.runId = () => run;
    setTimeout(() => run++, 60);
  });
  assertEqualLists([printed], ['']);
});

test('INPUT shows a question mark and reads several values from one line', async () => {
  const answers = ['Ann', 'Bob', 'Cid', '1', 'abc, z', '5, "x, y"', 'Dan', 'abc', '', '1.5E1'];
  const prompts = [];
  const printed = await runInCrt(
    'INPUT "Name"; a$\nINPUT "Name: ", b$\nINPUT c$\nINPUT "Two"; n, d$\nLINE INPUT "L"; e$\nINPUT f\nINPUT g%\n' +
      'PRINT a$; b$; c$; n; d$; e$; f; g%',
    (runtime) => {
      runtime.input = async (prompt) => {
        prompts.push(prompt);
        return answers.shift();
      };
    },
  );
  assertEqualLists(prompts, ['Name? ', 'Name: ', '? ', 'Two? ', 'Two? ', 'Two? ', 'L', '? ', '? ', '? ']);
  assertEqualLists([printed], ['Redo from start\n'.repeat(3) + 'AnnBobCid 5 x, yDan 0  15 \n']);
});

test('WHILE _MOUSEINPUT: WEND ends', async () => {
  assertEqualLists([await runInCrt('WHILE _MOUSEINPUT: WEND\nPRINT "ok"')], ['ok\n']);
});

test('Every tutorial lesson runs without an error', async () => {
  // These wait for the player or need the sound of a real browser.
  const skipped = /\bINPUT "|\b(?:SOUND|PLAY|BEEP)\b/;
  const failed = [];
  for (const lesson of TUTORIALS.filter(({ template }) => !skipped.test(template))) {
    const printed = await runInCrt(lesson.template, (runtime) => {
      runtime.sleep = async () => {};
    });
    if (printed.includes('ERROR ')) failed.push(`${lesson.id}: ${printed}`);
  }
  assertEqualLists(failed, []);
});

test('The answer of every tutorial lesson passes its own check', async () => {
  // The stand-in screen of these tests has no columns for TAB and no pixels for POINT.
  const skipped = /\bINPUT "|\b(?:SOUND|PLAY|BEEP|TAB|POINT)\b/;
  const failed = [];
  for (const { id, template, matchRegex } of TUTORIALS.filter((lesson) => !skipped.test(lesson.template))) {
    const printed = await runInCrt(template, (runtime) => {
      runtime.sleep = async () => {};
    });
    if (!new RegExp(matchRegex.source, matchRegex.flags).test(printed)) failed.push(`${id}: ${printed}`);
  }
  assertEqualLists(failed, []);
});

// The CRT has its own WRITE # and PRINT USING; test-qb64-results.js runs those of the terminal.
test('WRITE # and 64-bit PRINT USING print the same in the CRT as in QB64', async () => {
  const quoted = await runInCrt(
    'OPEN "q.tmp" FOR OUTPUT AS #1: WRITE #1, "Q" + CHR$(34) + "R", 5: CLOSE\n' +
      'OPEN "q.tmp" FOR INPUT AS #1: LINE INPUT #1, l$: PRINT l$: CLOSE',
  );
  assertEqualLists([quoted], ['"Q"R",5\n']);
  const large = await runInCrt('PRINT USING "###,###,###,###,###,###,###"; 9007199254740993');
  assertEqualLists([large], ['      9,007,199,254,740,993\n']);
});

test('PRINT USING formats numbers and text like QB64', () => {
  const { runtime } = loadCrtRuntime();
  // [format, values, output of QB64 2.1]
  const cases = [
    ['###.##|', [-3.14159, 100, 1234.5, 0.5, -0.5], ' -3.14|100.00|%1234.50|  0.50| -0.50|'],
    ['$$###.##|', [12.5, -12.5, 12345.6], '  $12.50| -$12.50|%$12345.60|'],
    ['**###.##|', [12.5, -12.5], '***12.50|**-12.50|'],
    ['**$##.##|', [12.5, -2.5], '**$12.50|**-$2.50|'],
    ['+###|', [5, -5, 1234], '+  5|-  5|%+1234|'],
    ['###-|', [5, -5], '  5 |  5-|'],
    ['###+|', [5, -5], '  5+|  5-|'],
    ['.##|', [0.256, 1.5, -0.5], '.26|%1.50|%-.50|'],
    ['#,###,###.##|', [1234567.891, -1234.5, 12], '1,234,567.89|   -1,234.50|       12.00|'],
    ['\\ \\|&|!|', ['hello', 'world', 'xyz'], 'hel|world|x|'],
    ['Total: ### items _# _& |', [42], 'Total:  42 items # & |'],
    ['a## b## |', [1, 2, 3], 'a 1 b 2 |a 3 b'],
  ];
  for (const [format, values, expected] of cases) {
    assertEqualLists([format, runtime.printusing(format, ...values)], [format, expected]);
  }
});

test('Sounds of _SNDNEW have the memory that QB64-PE gives them', async () => {
  // Output of QB64-PE 4.8.1.
  const cases = { '100, 2, 16': ' 400  4  130 -1 \n', '100, 1, 8': ' 100  1  1153 -1 \n', '100, 1, 32': ' 400  4  260 -1 \n' };
  const part = () => ({ connect() {}, gain: { value: 1, setValueAtTime() {} } });
  class SoundCard {
    sampleRate = 48000;
    state = 'running';
    createGain = part;
    createDynamicsCompressor = part;
    createStereoPanner = part;
  }
  for (const [sound, expected] of Object.entries(cases)) {
    const code = `s& = _SNDNEW(${sound}): DIM m AS _MEM: m = _MEMSOUND(s&, 0)
PRINT m.SIZE; m.ELEMENTSIZE; m.TYPE; _SNDLEN(s&) > 0`;
    assertEqualLists([sound, await runInCrt(code, () => {}, { AudioContext: SoundCard })], [sound, expected]);
  }
});

test('Folders, fonts and _FILES$ in the CRT work as in QB64-PE', async () => {
  const code = `MKDIR "z": MKDIR "z/y": _WRITEFILE "z/b.dat", "1": _WRITEFILE "z/B2.txt", "22": _WRITEFILE "z/.hid", ""
f$ = _FILES$("z/*"): GOSUB p
f$ = _FILES$("z/*.*"): GOSUB p
f$ = _FILES$("z/b*"): GOSUB p
f$ = _FILES$("z"): GOSUB p
f$ = _FILES$("nodir/"): GOSUB p
PRINT RIGHT$(_CWD$, 1); " "; _FULLPATH$("z") = _CWD$ + "z/"; _FULLPATH$("z/b.dat") = _CWD$ + "z/b.dat"
PRINT _UPRINTWIDTH("hello", 0, 16); _UPRINTWIDTH("hello", 8, 8); _UFONTHEIGHT(16); _UFONTHEIGHT(14); _ULINESPACING(16)
PRINT "a"; _STR_CRLF; "b"; _CHR_QUOTE; "c"
ON ERROR GOTO h
PRINT _FULLPATH$("missing.txt")
PRINT _FILEDATETIME$("missing.txt")
PRINT _FILES$
PRINT _STATUSCODE(0)
PRINT _UFONTHEIGHT(0)
END
p: DO WHILE LEN(f$): PRINT f$; " ";: f$ = _FILES$: LOOP: PRINT "|": RETURN
h: PRINT "error"; ERR: RESUME NEXT`;
  assertEqualLists((await runInCrt(code)).replace(/\r/g, '').split('\n').slice(0, -1), [
    './ ../ .hid b.dat B2.txt y/ |',
    './ ../ .hid b.dat B2.txt |',
    'b.dat B2.txt |',
    './ ../ .hid b.dat B2.txt y/ |',
    '|',
    '/ -1 -1 ',
    ' 40  40  16  14  16 ',
    'a',
    'b"c',
    'error 76 ',
    'error 53 ',
    'error 5 ',
    'error 52 ',
    'error 258 ',
  ]);
});

test('Measuring and drawing in another font keeps the cursor and the font', async () => {
  const code = `SCREEN _NEWIMAGE(640, 400, 32): DIM p(5) AS LONG
LOCATE 5, 7: w = _UPRINTWIDTH("hello", 0, 8): PRINT CSRLIN; POS(0); _FONT
LOCATE 6, 7: n = _UCHARPOS("hello", p(), 0, 8): PRINT CSRLIN; POS(0); _FONT
LOCATE 7, 7: _UPRINTSTRING (0, 300), "hello", , 0, 8: PRINT CSRLIN; POS(0); _FONT`;
  assertEqualLists((await runInCrt(code)).split('\n').slice(0, -1), [' 5  7  16 ', ' 6  7  16 ', ' 7  7  16 ']);
});

test('_SAVEIMAGE writes a BMP with the alpha values', async () => {
  const { runtime, sandbox } = loadCrtRuntime();
  Object.assign(sandbox, { setTimeout, clearTimeout, performance });
  let printed = '';
  runtime.print = (text) => (printed += text);
  // Size, start of the pixels, bits, and the last row, which comes first: BGRA.
  const code = `i& = _NEWIMAGE(2, 2, 32): _DEST i&: PSET (1, 1), _RGB32(255, 0, 0): PSET (0, 1), _RGBA32(1, 2, 3, 4): _DEST 0
_SAVEIMAGE "a.bmp", i&: a$ = _READFILE$("a.bmp")
PRINT LEFT$(a$, 2); LEN(a$); ASC(a$, 11); ASC(a$, 29);
FOR i = 123 TO 130: PRINT ASC(a$, i);: NEXT`;
  await vm.runInContext(new Transpiler().transpile(code, 'web'), sandbox);
  assertEqualLists([printed.trim()], ['BM 138  122  32  0  0  0  4  0  0  255  255']);
});

test('PRINT USING shows the exponent of a DOUBLE with a D', async () => {
  // Output of QB64 2.1.
  const code = 'q = 12345.678: q# = q\nPRINT USING "##.##^^^^"; q; q#; 5\nPRINT USING "####.##"; -1.005';
  assertEqualLists([await runInCrt(code)], [' 1.23E+04 1.23D+04 5.00E+00\n  -1.00\n']);
});

test('INPUT # reads numbers up to a space and text up to a comma', async () => {
  const code = `OPEN "numbers.txt" FOR OUTPUT AS #1
PRINT #1, 1; 2; 3
PRINT #1, "hello world, x"
CLOSE
OPEN "numbers.txt" FOR INPUT AS #1
INPUT #1, a, b, c, d$, e$
PRINT a; b; c; d$; "|"; e$`;
  assertEqualLists([await runInCrt(code)], [' 1  2  3 hello world|x\n']);
});

const ORANGE = (0xff << 24) | (0xff << 16) | (0xc8 << 8);
const HALF_RED = 0x80ff0000;

test('CRT drawing uses the real 32-bit colour, not its last four bits', () => {
  const commands = {
    circle: (crt) => crt.circle(10, 10, 5, ORANGE),
    line: (crt) => crt.line(0, 0, 5, 5, ORANGE),
    box: (crt) => crt.line(0, 0, 5, 5, ORANGE, true, false),
    filledBox: (crt) => crt.line(0, 0, 5, 5, ORANGE, true, true),
    pset: (crt) => crt.pset(1, 1, ORANGE >>> 0),
    preset: (crt) => crt.preset(1, 1, ORANGE),
    view: (crt) => crt.view(0, 0, 5, 5, ORANGE),
    colorAndCircle(crt) {
      crt.color(ORANGE);
      crt.circle(10, 10, 5);
    },
    draw: (crt) => crt.draw(`C${ORANGE >>> 0}R5`),
  };
  for (const [name, command] of Object.entries(commands)) {
    const { runtime, drawn } = loadCrtRuntime();
    command(runtime);
    assert(
      JSON.stringify(drawn) === '["fillRect #ffc800"]',
      `${name}: got ${JSON.stringify(drawn)}`,
    );
  }

  const { runtime, drawn, pixel } = loadCrtRuntime();
  runtime.line(0, 0, 5, 5, HALF_RED, true, true);
  assertEqualLists(drawn, ['fillRect rgba(255, 0, 0, 0.502)']);
  runtime.paint(1, 1, ORANGE);
  assert(pixel(1, 1) === '#ffc800', `PAINT drew ${pixel(1, 1)}`);
});

test('CRT drawing keeps the 16-colour palette for small numbers', () => {
  const { runtime, drawn } = loadCrtRuntime();
  runtime.circle(10, 10, 5, 14);
  runtime.pset(1, 1, 20);
  runtime.color(4);
  runtime.circle(10, 10, 5);
  // Colour 20 of SCREEN 13 is a grey.
  assertEqualLists(drawn, ['fillRect #FFFF66', 'fillRect #393939', 'fillRect #DD3333']);
});

test('PAINT stays inside circles, ellipses, boxes and DRAW shapes', () => {
  const FILL = (0xff << 24) | 0x0000ff;
  const shapes = {
    circle: (crt) => crt.circle(100, 100, 40, ORANGE),
    'circle between pixels': (crt) => crt.circle(100.4, 100.7, 33.3, ORANGE),
    'flat ellipse': (crt) => crt.circle(100, 100, 60, ORANGE, false, undefined, undefined, 0.3),
    'tall ellipse': (crt) => crt.circle(100, 100, 20, ORANGE, false, undefined, undefined, 3),
    box: (crt) => crt.line(60, 60, 140, 140, ORANGE, true, false),
    triangle(crt) {
      crt.line(100, 40, 150, 131, ORANGE);
      crt.line(150, 131, 47, 120, ORANGE);
      crt.line(47, 120, 100, 40, ORANGE);
    },
    draw(crt) {
      crt.pset(80, 80, ORANGE);
      crt.color(ORANGE);
      crt.draw('F30 G30 H30 E30');
    },
  };
  for (const [name, shape] of Object.entries(shapes)) {
    const { runtime, pixel } = loadCrtRuntime();
    shape(runtime);
    const [x, y] = name === 'draw' ? [80, 100] : name === 'pie slice' ? [100, 90] : [100, 100];
    runtime.paint(x, y, FILL, ORANGE);
    assert(pixel(x, y) === '#0000ff', `${name}: the inside was not filled`);
    assert(pixel(0, 0) === '#000000', `${name}: the colour leaked out`);
    assert(pixel(319, 199) === '#000000', `${name}: the colour leaked out`);
  }
});

test('PAINT stops at see-through borders', () => {
  const FILL = (0xff << 24) | 0x0000ff;
  for (const alpha of [0x20, 0x80, 0xf0]) {
    const border = ((alpha << 24) | 0xffc800) >>> 0;
    const shapes = {
      circle: (crt) => crt.circle(100, 100, 40, border),
      box: (crt) => crt.line(60, 60, 140, 140, border, true, false),
      // The corners are drawn twice, so their colour is stronger.
      triangle(crt) {
        crt.line(100, 40, 150, 131, border);
        crt.line(150, 131, 47, 120, border);
        crt.line(47, 120, 100, 40, border);
      },
    };
    for (const [name, shape] of Object.entries(shapes)) {
      for (const background of [0, 7]) {
        const { runtime, pixel } = loadCrtRuntime();
        runtime.line(0, 0, 319, 199, background, true, true);
        const outside = pixel(0, 0);
        shape(runtime);
        runtime.paint(100, 100, FILL, border);
        const label = `${name}, alpha ${alpha}, background ${background}`;
        assert(pixel(100, 100) === '#0000ff', `${label}: the inside was not filled`);
        assert(pixel(0, 0) === outside, `${label}: the colour leaked out`);
      }
    }
  }

  // Nearly invisible: the background itself must not count as the border.
  const { runtime, pixel } = loadCrtRuntime();
  runtime.paint(100, 100, FILL, 0x01ffc800);
  assert(pixel(100, 100) === '#0000ff', 'an almost invisible border blocked the fill');
});

test('PAINT fills the whole screen', () => {
  const { runtime, pixel } = loadCrtRuntime();
  runtime.paint(160, 100, ORANGE);
  for (const [x, y] of [[0, 0], [319, 0], [0, 199], [319, 199], [160, 100]]) {
    assert(pixel(x, y) === '#ffc800', `(${x}, ${y}) is ${pixel(x, y)}`);
  }
});

test('CIRCLE arcs run counter-clockwise, and LINE covers both corners', () => {
  const { runtime, pixel } = loadCrtRuntime();
  runtime.circle(100, 100, 40, ORANGE, false, 0, Math.PI / 2);
  // The pixels of SCREEN 13 are higher than wide. POINT of QB64 2.1 says the same.
  assert(pixel(120, 71) === '#ffc800', 'the arc from 0 to 90 degrees is at the top right');
  assert(pixel(80, 135) === '#000000', 'nothing is drawn at the bottom left');
  assert(pixel(100, 100) === '#000000', 'positive angles draw no lines to the centre');
  runtime.circle(100, 100, 20, ORANGE, false, (3 * Math.PI) / 2, Math.PI / 2);
  assert(pixel(120, 100) === '#ffc800', 'the arc from 270 to 90 degrees passes angle 0');
  assert(pixel(80, 100) === '#000000', 'the arc from 270 to 90 degrees leaves out the left');

  runtime.line(200, 10, 210, 20, ORANGE, true, true);
  assert(pixel(210, 20) === '#ffc800' && pixel(211, 20) === '#000000', 'BF covers its corners');
  runtime.line(230, 20, 220, 10, ORANGE, true, false);
  assert(pixel(230, 20) === '#ffc800' && pixel(225, 15) === '#000000', 'B draws an outline');
  runtime.line(-1e9, 50, 1e9, 50, ORANGE);
  assert(pixel(0, 50) === '#ffc800' && pixel(319, 50) === '#ffc800', 'long lines are cut');
});

test('CRT text uses 32-bit colours, and COLOR keeps what it leaves out', () => {
  const { runtime, printed } = loadCrtRuntime();
  runtime.screen(0);
  runtime.color(ORANGE, -1);
  runtime.print('a', true);
  runtime.color(undefined, 1);
  runtime.print('b', true);
  runtime.color(4, undefined);
  runtime.print('c', true);
  assertEqualLists(printed(), ['a #ffc800 #ffffff', 'b #ffc800 #3388FF', 'c #DD3333 #3388FF']);
});

test('WebviewManager module exports event helpers', () => {
  const { WebviewManager } = loadWebviewManager();
  assert(typeof WebviewManager.onWebviewEvent === 'function', 'Missing onWebviewEvent export');
  assert(typeof WebviewManager.offWebviewEvent === 'function', 'Missing offWebviewEvent export');
});

test('Chunked transfer sends ordered messages', async () => {
  const { WebviewManager } = loadWebviewManager();
  const messages = [];

  WebviewManager.currentPanel = {
    webview: {
      async postMessage(message) {
        messages.push(message);
        return true;
      },
    },
  };

  await WebviewManager._sendChunked('x'.repeat((64 * 1024 * 2) + 10), 'demo.bas');

  assert(messages.length === 3, 'Expected start, middle, and end messages');
  assert(messages[0].type === 'execute_start', 'First message should start execution');
  assert(messages[1].type === 'execute_chunk', 'Second message should be a middle chunk');
  assert(messages[2].type === 'execute_end', 'Last message should end execution');
  assert(messages[0].filename === 'demo.bas', 'Filename should only be sent in the first chunk');
});

test('runCode fails when the panel rejects a message', async () => {
  const { WebviewManager } = loadWebviewManager();

  WebviewManager.currentPanel = {
    reveal() {},
    webview: {
      async postMessage() {
        return false;
      },
    },
  };
  WebviewManager._isReady = true;

  let error = null;
  try {
    await WebviewManager.runCode('PRINT', 'demo.bas', { path: '/extension' });
  } catch (err) {
    error = err;
  }

  assert(error instanceof Error, 'Expected runCode to reject');
  assert(error.message.includes('rejected'), 'Expected a rejected message error');
});

test('HTML template injects CSP and resource URIs', async () => {
  const { WebviewManager } = loadWebviewManager();

  const webview = {
    cspSource: 'vscode-webview://test',
    asWebviewUri(uri) {
      return {
        toString() {
          return `webview:${uri.path}`;
        },
      };
    },
  };

  const html = await WebviewManager._getHtmlForWebview(webview, { path: '/extension' });

  assert(html.includes('vscode-webview://test'), 'CSP source should be injected');
  assert(html.includes('webview:/extension/src/webview/crt.css'), 'CSS URI should be injected');
  assert(html.includes('webview:/extension/src/webview/crtText.js'), 'CRT text URI should be injected');
  assert(
    html.includes('webview:/extension/src/webview/crtTranscript.js'),
    'CRT transcript URI should be injected',
  );
  assert(
    html.includes('webview:/extension/src/webview/crtOutputBuffer.js'),
    'CRT output buffer URI should be injected',
  );
  assert(html.includes('webview:/extension/src/webview/runtime.js'), 'JS URI should be injected');
});

test('CRT output run buffer coalesces adjacent matching colors', () => {
  const buffer = createTextRunBuffer();

  buffer.append('A', 10, 0);
  buffer.append('B', 10, 0);
  buffer.append('C', 12, 0);
  buffer.append('D', 12, 1);
  buffer.append('E', 12, 1);

  const runs = buffer.flush();
  assert(runs.length === 3, 'Expected adjacent matching styles to share one run');
  assert(runs[0].text === 'AB', 'Expected same-color text to be joined');
  assert(runs[0].fg === 10 && runs[0].bg === 0, 'Expected first run style to be preserved');
  assert(runs[1].text === 'C', 'Expected foreground changes to create a new run');
  assert(runs[2].text === 'DE', 'Expected background-matched text to be joined');
  assert(buffer.runCount === 0, 'Flush should reset the run buffer');
});

test('CRT output run buffer normalizes QBasic color ranges', () => {
  const buffer = createTextRunBuffer();

  buffer.append('wrapped', 31, 15);
  const [run] = buffer.flush();

  assert(normalizeColorIndex(31, 15) === 15, 'Foreground colors should wrap to 0-15');
  assert(normalizeColorIndex(15, 7) === 7, 'Background colors should wrap to 0-7');
  assert(run.fg === 15, 'Run foreground should be normalized');
  assert(run.bg === 7, 'Run background should be normalized');
});

test('CRT output run buffer treats negative background as transparent', () => {
  const buffer = createTextRunBuffer();

  buffer.append('plain', 13, -1);
  const [run] = buffer.flush();

  assert(run.fg === 13, 'Foreground should stay intact');
  assert(run.bg === 0, 'Negative background sentinel should not become white/gray');
});

test('CRT transcript helpers preserve rendered text and reset cleanly', () => {
  const outputEvent = createTranscriptEvent('output', {
    text: 'BMI Calculator\\nunderweight',
  });
  const promptEvent = createTranscriptEvent('prompt_open', {
    prompt: 'Enter value: ',
    promptId: 1,
  });
  const clearedState = appendTranscriptState(
    appendTranscriptState(
      appendTranscriptState(undefined, outputEvent),
      promptEvent,
    ),
    createTranscriptEvent('clear', { reason: 'cls' }),
  );

  assert(eventHasRenderableText(outputEvent) === true, 'Output events should be renderable');
  assert(
    eventHasRenderableText(promptEvent) === false,
    'Prompt lifecycle events should stay structured only',
  );
  assert(
    eventToText(outputEvent) === `BMI Calculator${CRT_NEWLINE}underweight`,
    'Rendered transcript text should use real newlines',
  );
  assert(clearedState.text === '', 'Clear events should reset transcript text');
  assert(clearedState.entries.length === 0, 'Clear events should reset transcript entries');
  assert(clearedState.lastEvent.kind === 'clear', 'Clear should remain visible as the last event');
});

test('CRT text normalization decodes multi-line escaped blocks', () => {
  const input = 'Gorillas - Demo!\\n== Player 1 ==\\nAngle (0-90): ';
  const output = normalizeCrtText(input);
  assert(output.includes('\n== Player 1 ==\n'), 'Expected escaped newlines to become real newlines');
});

test('CRT text normalization decodes single escaped newlines in dense output', () => {
  const input = 'BMI Calculator\\nunderweight';
  const output = normalizeCrtText(input);
  assert(
    output === `BMI Calculator${CRT_NEWLINE}underweight`,
    'Expected single escaped newlines to render as actual line breaks',
  );
});

test('CRT text normalization does not mangle path-like output', () => {
  const input = 'Save to C:\\temp\\notes.bas';
  const output = normalizeCrtText(input);
  assert(output === input, 'Expected Windows-style paths to remain unchanged');
});

test('CRT prompt splitting keeps the input cursor on the final line', () => {
  const parts = splitPromptText('Intro\\nAngle: ');
  assert(parts.leadingText === 'Intro\n', 'Expected leading prompt text to include completed lines');
  assert(parts.inlineText === 'Angle: ', 'Expected inline prompt text to stay on the active input line');
});

test('CRT newline helpers use actual newline characters', () => {
  const appended = appendCrtNewline('BMI Calculator');
  assert(appended === `BMI Calculator${CRT_NEWLINE}`, 'Expected helper to append a real newline');
  assert(!appended.includes('\\n'), 'Expected helper output to avoid literal backslash-n sequences');
});

test('CRT rendered line splitting uses real line breaks', () => {
  const parts = splitRenderedLines(`A${CRT_NEWLINE}${CRT_NEWLINE}B`);
  assert(parts.length === 3, 'Expected blank lines to be preserved when splitting rendered text');
  assert(parts[1] === '', 'Expected an empty middle line for double newlines');
});

test('Structured CRT events update transcript text and complete lessons', async () => {
  let panel = null;
  const tutorialStub = {
    clearHistoryCalled: 0,
    clearHistory() {
      this.clearHistoryCalled++;
    },
    checkRuntimeEvent(event, transcript) {
      return (
        event.kind === 'output' &&
        transcript.text === `BMI Calculator${CRT_NEWLINE}underweight`
      );
    },
  };
  const { WebviewManager } = loadWebviewManager({
    createWebviewPanel() {
      panel = createMockPanel();
      return panel;
    },
    tutorialManagerMock: tutorialStub,
  });
  const transcriptResetEvents = [];
  const runtimeEvents = [];
  const resetHandler = (payload) => transcriptResetEvents.push(payload);
  const runtimeHandler = (payload) => runtimeEvents.push(payload);

  WebviewManager.onWebviewEvent('transcriptReset', resetHandler);
  WebviewManager.onWebviewEvent('runtimeEvent', runtimeHandler);
  try {
    WebviewManager._tutorialManagerCache = tutorialStub;

    await WebviewManager.createOrShow({ path: '/extension' });
    assert(typeof panel.messageHandler === 'function', 'Expected webview message handler to be wired');

    panel.messageHandler({
      type: 'crt_event',
      event: { kind: 'clear', reason: 'cls' },
    });
    assert(
      transcriptResetEvents.some((payload) => payload.reason === 'runtime_clear' || payload.reason === 'cls'),
      'Clear events should emit transcript reset notifications',
    );
    assert(
      tutorialStub.clearHistoryCalled === 1,
      'Clear events should reset tutorial output history',
    );

    panel.messageHandler({
      type: 'crt_event',
      event: { kind: 'output', text: 'BMI Calculator\nunderweight' },
    });

    assert(
      WebviewManager.getTranscriptText() === `BMI Calculator${CRT_NEWLINE}underweight`,
      'Transcript text should mirror rendered output',
    );
    assert(
      runtimeEvents.some((payload) => payload.event.kind === 'output'),
      'Runtime output should be broadcast through the event bus',
    );
    assert(
      panel.postedMessages.some((message) => message.type === 'quest_complete'),
      'Completed lessons should post a quest completion event back to the CRT',
    );
  } finally {
    WebviewManager.offWebviewEvent('transcriptReset', resetHandler);
    WebviewManager.offWebviewEvent('runtimeEvent', runtimeHandler);
    WebviewManager.dispose();
  }
});

test('Legacy check_output messages still feed the structured transcript', async () => {
  let panel = null;
  const { WebviewManager } = loadWebviewManager({
    createWebviewPanel() {
      panel = createMockPanel();
      return panel;
    },
  });

  WebviewManager._tutorialManagerCache = {
    clearHistory() {},
    checkRuntimeEvent() {
      return false;
    },
  };

  await WebviewManager.createOrShow({ path: '/extension' });
  panel.messageHandler({
    type: 'check_output',
    content: 'Legacy\\nOutput',
  });

  assert(
    WebviewManager.getTranscriptText() === `Legacy${CRT_NEWLINE}Output`,
    'Legacy output chunks should normalize into the structured transcript',
  );
  WebviewManager.dispose();
});

test('createOrShow cleans up if HTML loading fails', async () => {
  let panel = null;
  const { WebviewManager, errorMessages } = loadWebviewManager({
    readFileError: new Error('missing template'),
    createWebviewPanel() {
      panel = createMockPanel();
      return panel;
    },
  });

  await WebviewManager.createOrShow({ path: '/extension' });

  assert(panel && panel.disposed, 'Panel should be disposed on load failure');
  assert(WebviewManager.currentPanel === undefined, 'Current panel should be cleared');
  assert(WebviewManager._disposables.length === 0, 'Disposables should be cleared');
  assert(WebviewManager._readyPromise === null, 'Ready promise should be cleared');
  assert(
    errorMessages.some((message) => message.includes('Failed to load CRT')),
    'Should surface a load error',
  );
});

async function run() {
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

  console.log('\n════════════════════════════════════════');
  console.log(`Results: ${passed} PASSED, ${failed} FAILED\n`);

  process.exit(failed > 0 ? 1 : 0);
}

void run();
