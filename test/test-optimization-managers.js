// @ts-nocheck -- tests mock vscode and poke at internals.
'use strict';

const Module = require('module');
const { EventEmitter } = require('events');

console.log('\n📦 Optimization Manager Tests\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function createVscodeMock() {
  let buildCount = 0;

  class SemanticTokensLegend {
    constructor(tokenTypes, tokenModifiers) {
      this.tokenTypes = tokenTypes;
      this.tokenModifiers = tokenModifiers;
    }
  }

  class SemanticTokensBuilder {
    constructor(legend) {
      this.legend = legend;
      this.entries = [];
    }

    push(line, start, length, tokenType, modifierMask) {
      this.entries.push({ line, start, length, tokenType, modifierMask });
    }

    build() {
      buildCount++;
      return {
        buildId: buildCount,
        entries: this.entries.slice(),
      };
    }
  }

  return {
    SemanticTokensLegend,
    SemanticTokensBuilder,
  };
}

function loadSemanticTokenProvider() {
  const vscodeMock = createVscodeMock();
  const originalLoad = Module._load;

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') return vscodeMock;
    return originalLoad.call(this, request, parent, isMain);
  };

  const modulePath = require.resolve('../src/providers/semanticTokenProvider');
  delete require.cache[modulePath];

  try {
    return require(modulePath);
  } finally {
    Module._load = originalLoad;
  }
}

test('Semantic token provider reuses cached tokens for the same document version', () => {
  const {
    QBasicDocumentSemanticTokenProvider,
    invalidateSemanticTokenCache,
  } = loadSemanticTokenProvider();
  const provider = new QBasicDocumentSemanticTokenProvider();
  const document = {
    uri: { toString: () => 'test://demo.bas' },
    version: 1,
    getText: () => 'DIM sharedValue\nsharedValue = 1',
  };

  const first = provider.provideDocumentSemanticTokens(document);
  const second = provider.provideDocumentSemanticTokens(document);

  assert(first === second, 'Expected semantic token result to be cached for the same version');

  document.version = 2;
  const third = provider.provideDocumentSemanticTokens(document);
  assert(third !== first, 'Expected cache miss after document version changes');

  invalidateSemanticTokenCache(document.uri);
  const fourth = provider.provideDocumentSemanticTokens(document);
  assert(fourth !== third, 'Expected explicit invalidation to drop semantic token cache');
});

test('LintWorkerClient returns diagnostics for invalid source', async () => {
  const { LintWorkerClient } = require('../src/managers/LintWorkerClient');
  const client = new LintWorkerClient();

  try {
    const okErrors = await client.lint('PRINT "Hello"', {});
    const badErrors = await client.lint('FOR = 1 TO 10', {});

    assert(Array.isArray(okErrors) && okErrors.length === 0, 'Valid source should not produce lint errors');
    assert(Array.isArray(badErrors) && badErrors.length > 0, 'Invalid source should produce lint diagnostics');
  } finally {
    client.dispose();
  }
});

test('LintWorkerClient scales across multiple worker threads under concurrent load', async () => {
  const { LintWorkerClient } = require('../src/managers/LintWorkerClient');
  const createdWorkers = [];

  class FakeWorker extends EventEmitter {
    constructor() {
      super();
      this.messages = [];
      this.id = createdWorkers.length + 1;
      createdWorkers.push(this);
    }

    postMessage(message) {
      this.messages.push(message);

      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      setTimeout(() => {
        this.emit('message', {
          id: message.id,
          errors: [{ workerId: this.id, source: message.source }],
        });
      }, this.id === 1 ? 20 : 0);
    }

    terminate() {
      this.terminated = true;
      return Promise.resolve();
    }
  }

  const client = new LintWorkerClient({
    WorkerClass: FakeWorker,
    maxWorkers: 2,
    fallbackTranspiler: { lint: () => [] },
  });

  try {
    client.prepare();
    const [first, second] = await Promise.all([
      client.lint('first-source', {}),
      client.lint('second-source', {}),
    ]);

    assert(createdWorkers.length === 2, 'Expected concurrent linting to scale out to a second worker');
    assert(
      createdWorkers.every((worker) => worker.messages.some((message) => message.type !== 'warmup')),
      'Expected each worker to process at least one lint request',
    );
    assert(first[0].workerId !== second[0].workerId, 'Expected concurrent lint requests to be distributed across workers');

    const stats = client.getStats();
    assert(stats.maxWorkers === 2, 'Expected worker stats to expose the configured pool size');
    assert(stats.activeWorkers === 2, 'Expected worker stats to reflect the active worker pool');
  } finally {
    client.dispose();
  }
});

test('LintWorkerClient cancels superseded document work by restarting the stale worker', async () => {
  const { LintWorkerClient } = require('../src/managers/LintWorkerClient');
  const createdWorkers = [];

  class FakeWorker extends EventEmitter {
    constructor() {
      super();
      this.messages = [];
      this.terminated = false;
      this.id = createdWorkers.length + 1;
      createdWorkers.push(this);
    }

    postMessage(message) {
      this.messages.push(message);

      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      if (this.id === 1) {
        return;
      }

      setImmediate(() => {
        this.emit('message', {
          id: message.id,
          errors: [{ workerId: this.id, source: message.source }],
        });
      });
    }

    terminate() {
      this.terminated = true;
      return Promise.resolve();
    }
  }

  const client = new LintWorkerClient({
    WorkerClass: FakeWorker,
    maxWorkers: 2,
    fallbackTranspiler: { lint: () => [] },
  });

  try {
    client.prepare();

    const firstPromise = client.lint('stale-source', {
      sourcePath: 'demo.bas',
      cancelKey: 'demo.bas',
    });

    await new Promise((resolve) => setImmediate(resolve));

    const secondResult = await client.lint('fresh-source', {
      sourcePath: 'demo.bas',
      cancelKey: 'demo.bas',
    });
    const firstResult = await firstPromise;

    assert(createdWorkers.length >= 2, 'Expected superseded lint work to spin up a replacement worker');
    assert(createdWorkers[0].terminated, 'Expected stale worker to be terminated when a newer document version arrived');
    assert(Array.isArray(firstResult) && firstResult.length === 0, 'Expected the superseded lint request to resolve as cancelled');
    assert(secondResult[0].workerId === 2, 'Expected the fresh lint request to complete on the replacement worker');
  } finally {
    client.dispose();
  }
});

test('CompileWorkerClient returns hydrated compilation results from worker threads', async () => {
  const { CompileWorkerClient } = require('../src/managers/CompileWorkerClient');
  const createdWorkers = [];

  class FakeCompileWorker extends EventEmitter {
    constructor() {
      super();
      this.messages = [];
      createdWorkers.push(this);
    }

    postMessage(message) {
      this.messages.push(message);

      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      setImmediate(() => {
        this.emit('message', {
          id: message.id,
          result: {
            code: 'compiled-js',
            diagnostics: [],
            metadata: { cached: false, totalTime: 1.5 },
            success: true,
          },
        });
      });
    }

    terminate() {
      return Promise.resolve();
    }
  }

  const client = new CompileWorkerClient({
    WorkerClass: FakeCompileWorker,
    maxWorkers: 1,
  });

  try {
    client.prepare();
    const result = await client.compile(
      'PRINT "hi"',
      { sourcePath: 'demo.bas' },
      { target: 'web', cache: true },
    );

    assert(result.isSuccess(), 'Expected hydrated worker result to expose success helpers');
    assert(result.getCode() === 'compiled-js', 'Expected hydrated worker result to expose generated code');
    assert(result.getMetadata().totalTime === 1.5, 'Expected worker metadata to be preserved');
    assert(
      createdWorkers[0].messages.some((message) => message.type === 'compile'),
      'Expected compile request to be posted to the worker',
    );
  } finally {
    client.dispose();
  }
});

test('CompileWorkerClient scales across multiple worker threads under concurrent load', async () => {
  const { CompileWorkerClient } = require('../src/managers/CompileWorkerClient');
  const createdWorkers = [];

  class FakeCompileWorker extends EventEmitter {
    constructor() {
      super();
      this.messages = [];
      this.id = createdWorkers.length + 1;
      createdWorkers.push(this);
    }

    postMessage(message) {
      this.messages.push(message);

      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      setTimeout(() => {
        this.emit('message', {
          id: message.id,
          result: {
            code: `compiled-${this.id}`,
            diagnostics: [],
            metadata: { workerId: this.id },
            success: true,
          },
        });
      }, this.id === 1 ? 20 : 0);
    }

    terminate() {
      return Promise.resolve();
    }
  }

  const client = new CompileWorkerClient({
    WorkerClass: FakeCompileWorker,
    maxWorkers: 2,
  });

  try {
    client.prepare();
    const [first, second] = await Promise.all([
      client.compile('PRINT "one"', {}, { target: 'web' }),
      client.compile('PRINT "two"', {}, { target: 'web' }),
    ]);

    assert(createdWorkers.length === 2, 'Expected concurrent compile requests to scale out to a second worker');
    assert(first.getMetadata().workerId !== second.getMetadata().workerId, 'Expected compile requests to be distributed across workers');

    const stats = client.getStats();
    assert(stats.activeWorkers === 2, 'Expected compile worker stats to report the active pool');
    assert(stats.maxWorkers === 2, 'Expected compile worker stats to preserve the configured pool size');
  } finally {
    client.dispose();
  }
});

test('CompileWorkerClient drains queued work by priority before older low-priority jobs', async () => {
  const { CompileWorkerClient } = require('../src/managers/CompileWorkerClient');
  const processedSources = [];

  class FakeCompileWorker extends EventEmitter {
    constructor() {
      super();
      this.messages = [];
      this.compileCount = 0;
    }

    postMessage(message) {
      this.messages.push(message);

      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      this.compileCount += 1;
      const source = message.source;
      processedSources.push(source);

      const emitResult = () =>
        this.emit('message', {
          id: message.id,
          result: {
            code: `compiled-${source}`,
            diagnostics: [],
            metadata: { source },
            success: true,
          },
        });

      if (this.compileCount === 1) {
        setTimeout(emitResult, 20);
      } else {
        setImmediate(emitResult);
      }
    }

    terminate() {
      return Promise.resolve();
    }
  }

  const client = new CompileWorkerClient({
    WorkerClass: FakeCompileWorker,
    maxWorkers: 1,
  });

  try {
    client.prepare();
    await new Promise((resolve) => setImmediate(resolve));

    const first = client.compile('first', {}, { priority: 0 });
    const low = client.compile('low', {}, { priority: 1 });
    const high = client.compile('high', {}, { priority: 50 });

    const results = await Promise.all([first, low, high]);
    assert(
      JSON.stringify(processedSources) === JSON.stringify(['first', 'high', 'low']),
      `Expected queued compile order ["first","high","low"], got ${JSON.stringify(processedSources)}`,
    );
    assert(
      results[1].getMetadata().source === 'low' && results[2].getMetadata().source === 'high',
      'Expected compile results to stay bound to their original requests',
    );
  } finally {
    client.dispose();
  }
});

test('CompileWorkerClient ages queued work so long-waiting jobs can overtake newer medium priority work', async () => {
  const { CompileWorkerClient } = require('../src/managers/CompileWorkerClient');
  const processedSources = [];
  let now = 0;

  class FakeCompileWorker extends EventEmitter {
    constructor() {
      super();
      this.compileCount = 0;
    }

    postMessage(message) {
      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      this.compileCount += 1;
      const source = message.source;
      processedSources.push(source);

      const emitResult = () => {
        if (this.compileCount === 1) {
          now = 120;
        } else {
          now += 5;
        }

        this.emit('message', {
          id: message.id,
          result: {
            code: `compiled-${source}`,
            diagnostics: [],
            metadata: { source },
            success: true,
          },
        });
      };

      if (this.compileCount === 1) {
        setTimeout(emitResult, 5);
      } else {
        setImmediate(emitResult);
      }
    }

    terminate() {
      return Promise.resolve();
    }
  }

  const client = new CompileWorkerClient({
    WorkerClass: FakeCompileWorker,
    maxWorkers: 1,
    now: () => now,
    agingIntervalMs: 10,
    agingBoostPerInterval: 5,
  });

  try {
    client.prepare();
    await new Promise((resolve) => setImmediate(resolve));

    const first = client.compile('first', {}, { priority: 0 });
    now = 10;
    const agedLow = client.compile('aged-low', {}, { priority: 1 });
    now = 105;
    const medium = client.compile('medium', {}, { priority: 10 });

    await Promise.all([first, agedLow, medium]);

    assert(
      JSON.stringify(processedSources) === JSON.stringify(['first', 'aged-low', 'medium']),
      `Expected aged queue order ["first","aged-low","medium"], got ${JSON.stringify(processedSources)}`,
    );
  } finally {
    client.dispose();
  }
});

test('Pooled worker stats expose queue timing and cancellation metrics', async () => {
  const { LintWorkerClient } = require('../src/managers/LintWorkerClient');
  const createdWorkers = [];
  let now = 0;

  class FakeWorker extends EventEmitter {
    constructor() {
      super();
      this.id = createdWorkers.length + 1;
      this.messages = [];
      this.terminated = false;
      createdWorkers.push(this);
    }

    postMessage(message) {
      this.messages.push(message);

      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      if (this.id === 1) {
        return;
      }

      setImmediate(() => {
        now += 15;
        this.emit('message', {
          id: message.id,
          errors: [{ workerId: this.id }],
        });
      });
    }

    terminate() {
      this.terminated = true;
      return Promise.resolve();
    }
  }

  const client = new LintWorkerClient({
    WorkerClass: FakeWorker,
    maxWorkers: 2,
    fallbackTranspiler: { lint: () => [] },
    now: () => now,
    agingIntervalMs: 20,
  });

  try {
    client.prepare();
    const stalePromise = client.lint('stale-source', {
      cancelKey: 'demo.bas',
      sourcePath: 'demo.bas',
      priority: 5,
    });

    await new Promise((resolve) => setImmediate(resolve));

    now = 25;
    const freshPromise = client.lint('fresh-source', {
      cancelKey: 'demo.bas',
      sourcePath: 'demo.bas',
      priority: 5,
    });
    now = 55;
    const [freshResult, staleResult] = await Promise.all([freshPromise, stalePromise]);
    const stats = client.getStats();

    assert(Array.isArray(staleResult) && staleResult.length === 0, 'Expected stale lint work to resolve as cancelled');
    assert(Array.isArray(freshResult) && freshResult.length === 1, 'Expected fresh lint work to complete normally');
    assert(stats.metrics.canceledRequests === 1, `Expected 1 canceled request, got ${stats.metrics.canceledRequests}`);
    assert(stats.metrics.completedRequests === 2, `Expected 2 completed requests, got ${stats.metrics.completedRequests}`);
    assert(stats.metrics.fallbackRequests === 0, `Expected 0 fallback requests, got ${stats.metrics.fallbackRequests}`);
    assert(stats.metrics.dispatchedRequests === 2, `Expected 2 dispatched requests, got ${stats.metrics.dispatchedRequests}`);
    assert(stats.metrics.totalQueueWaitMs >= 30, `Expected queued wait time to be recorded, got ${stats.metrics.totalQueueWaitMs}`);
    assert(stats.metrics.averageRunTimeMs >= 0, 'Expected average run time metric to be present');
    assert(stats.metrics.longestQueueWaitMs >= 30, `Expected longest queue wait to be recorded, got ${stats.metrics.longestQueueWaitMs}`);
    assert(createdWorkers[0].terminated, 'Expected cancellation path to terminate the stale worker');
  } finally {
    client.dispose();
  }
});

test('PooledWorkerClient keeps worker IDs unique after worker failure and replacement', async () => {
  const { PooledWorkerClient } = require('../src/managers/PooledWorkerClient');
  const createdWorkers = [];

  class FakeWorker extends EventEmitter {
    constructor() {
      super();
      this.serial = createdWorkers.length + 1;
      this.messages = [];
      createdWorkers.push(this);
    }

    postMessage(message) {
      this.messages.push(message);

      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      const payload = message.payload;
      if (payload === 'slow') {
        setTimeout(() => {
          this.emit('message', { id: message.id, value: `${payload}-${this.serial}` });
        }, 25);
        return;
      }

      setImmediate(() => {
        this.emit('message', { id: message.id, value: `${payload}-${this.serial}` });
      });
    }

    terminate() {
      this.terminated = true;
      return Promise.resolve();
    }
  }

  class TestClient extends PooledWorkerClient {
    run(payload, options = {}) {
      return this._dispatch({ type: 'job', payload }, options);
    }

    _resolveWorkerMessage(_pending, message) {
      return { value: message.value };
    }
  }

  const client = new TestClient({ WorkerClass: FakeWorker, maxWorkers: 2 });

  try {
    client.prepare();
    await new Promise((resolve) => setImmediate(resolve));

    const first = client.run('slow');
    const second = client.run('fast');
    await new Promise((resolve) => setImmediate(resolve));

    createdWorkers[0].emit('error', new Error('simulated worker failure'));

    const third = client.run('slow');
    const fourth = client.run('fast');
    await Promise.all([first, second, third, fourth]);

    const activeIds = client._workers.map((entry) => entry.id);
    assert(activeIds.length === 2, `Expected exactly 2 active workers, got ${activeIds.length}`);
    assert(new Set(activeIds).size === activeIds.length, `Expected unique worker IDs, got ${JSON.stringify(activeIds)}`);
    assert(Math.max(...activeIds) >= 3, `Expected replacement worker to get a new ID, got ${JSON.stringify(activeIds)}`);
  } finally {
    client.dispose();
  }
});

test('PooledWorkerClient times out stuck worker requests and recovers with a replacement worker', async () => {
  const { PooledWorkerClient } = require('../src/managers/PooledWorkerClient');
  const createdWorkers = [];

  class FakeWorker extends EventEmitter {
    constructor() {
      super();
      this.serial = createdWorkers.length + 1;
      this.terminated = false;
      createdWorkers.push(this);
    }

    postMessage(message) {
      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      if (this.serial === 1) {
        return;
      }

      setImmediate(() => {
        this.emit('message', { id: message.id, value: `${message.payload}-${this.serial}` });
      });
    }

    terminate() {
      this.terminated = true;
      return Promise.resolve();
    }
  }

  class TestClient extends PooledWorkerClient {
    run(payload, options = {}) {
      return this._dispatch({ type: 'job', payload }, { payload, ...options });
    }

    _resolveWorkerMessage(_pending, message) {
      return { value: message.value };
    }

    _runFallbackForPending(pending) {
      this._metrics.fallbackRequests++;
      return `fallback-${pending.payload}`;
    }
  }

  const client = new TestClient({
    WorkerClass: FakeWorker,
    maxWorkers: 1,
    requestTimeoutMs: 20,
    maintenanceIntervalMs: 5,
  });

  try {
    client.prepare();
    await new Promise((resolve) => setImmediate(resolve));

    const stuckPromise = Promise.resolve(client.run('stuck'));
    await new Promise((resolve) => setTimeout(resolve, 35));

    const freshPromise = Promise.resolve(client.run('fresh'));
    const [stuckResult, freshResult] = await Promise.all([stuckPromise, freshPromise]);
    const stats = client.getStats();

    assert(stuckResult === 'fallback-stuck', `Expected stuck request to fallback, got ${stuckResult}`);
    assert(freshResult === 'fresh-2', `Expected fresh request to run on replacement worker, got ${freshResult}`);
    assert(createdWorkers.length >= 2, `Expected replacement worker after timeout, got ${createdWorkers.length}`);
    assert(createdWorkers[0].terminated, 'Expected timed-out worker to be terminated');
    assert(stats.metrics.timedOutRequests >= 1, `Expected at least one timeout metric, got ${stats.metrics.timedOutRequests}`);
  } finally {
    client.dispose();
  }
});

test('PooledWorkerClient applies queue backpressure and falls back when queue is full', async () => {
  const { PooledWorkerClient } = require('../src/managers/PooledWorkerClient');

  class FakeWorker extends EventEmitter {
    postMessage(message) {
      if (message.type === 'warmup') {
        setImmediate(() => this.emit('message', { type: 'ready' }));
        return;
      }

      setTimeout(() => {
        this.emit('message', { id: message.id, value: message.payload });
      }, 25);
    }

    terminate() {
      return Promise.resolve();
    }
  }

  class TestClient extends PooledWorkerClient {
    run(payload, options = {}) {
      return this._dispatch({ type: 'job', payload }, { payload, ...options });
    }

    _resolveWorkerMessage(_pending, message) {
      return { value: message.value };
    }

    _runFallbackForPending(pending) {
      this._metrics.fallbackRequests++;
      return `fallback-${pending.payload}`;
    }
  }

  const client = new TestClient({
    WorkerClass: FakeWorker,
    maxWorkers: 1,
    maxQueueSize: 1,
    requestTimeoutMs: 0,
  });

  try {
    client.prepare();
    await new Promise((resolve) => setImmediate(resolve));

    const first = Promise.resolve(client.run('one'));
    const second = Promise.resolve(client.run('two'));
    const third = await Promise.resolve(client.run('three'));
    const [firstResult, secondResult] = await Promise.all([first, second]);
    const stats = client.getStats();

    assert(firstResult === 'one', `Expected first request to complete on worker, got ${firstResult}`);
    assert(secondResult === 'two', `Expected second request to complete from queue, got ${secondResult}`);
    assert(third === 'fallback-three', `Expected overflow request fallback, got ${third}`);
    assert(stats.metrics.queueOverflowRequests === 1, `Expected one queue overflow, got ${stats.metrics.queueOverflowRequests}`);
  } finally {
    client.dispose();
  }
});

/** Loads a module of its own, with other modules in place of those it asks for. */
function loadWithMocks(file, mocks) {
  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    return request in mocks ? mocks[request] : originalLoad.call(this, request, parent, isMain);
  };
  const modulePath = require.resolve(file);
  delete require.cache[modulePath];
  try {
    return require(modulePath);
  } finally {
    Module._load = originalLoad;
  }
}

test('The compiler is not loaded on the main thread before it is needed', async () => {
  const { execFileSync } = require('child_process');
  const managers = ['CompileWorkerClient', 'LintWorkerClient'].map((name) =>
    require.resolve(`../src/managers/${name}`),
  );
  const script = `for (const file of ${JSON.stringify(managers)}) require(file);
    console.log(Object.keys(require.cache).filter((file) => /[\\\\/]compiler[\\\\/]/.test(file)).length);`;
  const loaded = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim();
  assert(loaded === '0', `Expected no compiler modules, got ${loaded}`);
});

test('IncrementalLinter waits for a pause when checking the file takes long', async () => {
  const { IncrementalLinter } = loadWithMocks('../src/managers/IncrementalLinter', { vscode: {} });

  const originalSetTimeout = global.setTimeout;
  const delays = [];
  global.setTimeout = (_fn, delay) => {
    delays.push(delay);
    return undefined;
  };
  try {
    const linter = new IncrementalLinter();
    const doc = { uri: { toString: () => 'file:///a.bas' }, languageId: 'qbasic', version: 1, getText: () => 'x' };
    for (const lastLintMs of [10, 240, 9000]) {
      linter._getOrCreateState('file:///a.bas').lastLintMs = lastLintMs;
      doc.version++;
      delays.length = 0;
      linter.schedule(doc, { set() {} }, 500);
      const expected = { 10: 100, 240: 240, 9000: 500 }[lastLintMs];
      assert(delays[0] === expected, `Expected ${expected} ms after a ${lastLintMs} ms check, got ${delays[0]}`);
    }
  } finally {
    global.setTimeout = originalSetTimeout;
  }
});

test('A running check finishes, then only the newest text is checked', async () => {
  const requests = [];
  const client = {
    prepare() {},
    dispose() {},
    lint: (source) => new Promise((resolve) => requests.push({ source, finish: () => resolve([]) })),
  };
  const { IncrementalLinter } = loadWithMocks('../src/managers/IncrementalLinter', {
    vscode: {},
    './LintWorkerClient': { getLintWorkerClient: () => client },
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 15));
  const linter = new IncrementalLinter();
  const doc = {
    uri: { fsPath: 'a.bas', toString: () => 'file:///a.bas' },
    languageId: 'qbasic',
    version: 0,
    lineCount: 1,
    getText: () => `text ${doc.version}`,
  };
  const type = async () => {
    doc.version++;
    linter.schedule(doc, { set() {} }, 1);
    await settle();
  };

  await type();
  await type();
  await type();
  assert(requests.length === 1, `Expected the running check alone, got ${requests.length}`);
  requests[0].finish();
  await settle();
  assert(requests.length === 2 && requests[1].source === 'text 3', 'Expected one more check, of the newest text');
  requests[1].finish();
  await settle();
  const state = linter._docStates.get('file:///a.bas');
  assert(state.lastLintVersion === 3 && state.pendingVersion === null, 'Expected the result of the newest text');

  // A file closed meanwhile is not checked again.
  await type();
  await type();
  linter.removeDocument('file:///a.bas');
  requests[2].finish();
  await settle();
  assert(requests.length === 3, `Expected no check of a closed file, got ${requests.length}`);

  // A check that hangs does not hold up the next one for ever.
  await type();
  linter._docStates.get('file:///a.bas').runningSince -= 10_000;
  await type();
  assert(requests.length === 5, `Expected a new check after a long one, got ${requests.length}`);
  linter.dispose();
});

test('The CRT screen opens while the program compiles, and closes if it cannot run', async () => {
  const run = async ({ errors = [], compiles = true, isOpen = false }) => {
    const events = [];
    const makePanel = () => ({
      dispose() {
        events.push('dispose');
        manager.currentPanel = null;
      },
    });
    const manager = {
      currentPanel: isOpen ? makePanel() : null,
      async createOrShow() {
        events.push('open');
        manager.currentPanel = makePanel();
      },
      async runCode(code) {
        events.push(`run ${code}`);
      },
    };
    const result = {
      isSuccess: () => compiles,
      getErrors: () => [{ message: 'bad' }],
      getCode: () => 'js',
      getMetadata: () => ({}),
    };
    const client = {
      prepare: () => events.push('prepare'),
      async compile() {
        events.push('compile');
        return result;
      },
    };
    const document = { languageId: 'qbasic', uri: { fsPath: 'a.bas' }, getText: () => 'CLS', isDirty: false };
    const { runInCrt } = loadWithMocks('../src/extension/crtRunner', {
      vscode: {
        window: { activeTextEditor: { document }, showErrorMessage: () => events.push('message') },
        DiagnosticSeverity: { Error: 0 },
      },
      './constants': { CONFIG: { LANGUAGE_ID: 'qbasic' } },
      './state': { state: { extensionContext: {}, diagnosticCollection: { get: () => errors } } },
      './utils': { log() {} },
      './lazyModules': { getWebviewManager: () => manager },
      '../managers/CompileWorkerClient': { getCompileWorkerClient: () => client },
    });
    await runInCrt();
    return events.join(', ');
  };
  const check = async (options, expected) => {
    const actual = await run(options);
    assert(actual === expected, `Expected "${expected}", got "${actual}"`);
  };
  await check({}, 'prepare, open, compile, run js');
  await check({ compiles: false }, 'prepare, open, compile, dispose, message');
  await check({ compiles: false, errors: [{ severity: 0 }] }, 'prepare, compile, message');
  await check({ compiles: false, isOpen: true }, 'prepare, compile, message');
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
