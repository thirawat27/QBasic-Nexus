/**
 * QBasic Nexus - Next-Gen Neon CRT Runtime
 * The heartbeat of QBasic Nexus's execution environment
 * Simulates a retro CRT experience with modern Neon aesthetics
 * while ensuring peak performance and stability
 *
 * Key Improvements & Optimizations:
 *
 * 1. Robust Resource Management:
 *    - Strict limits on Images (100), Sounds (32), and Buffers to prevent memory leaks
 *    - Intelligent auto-cleanup strategies that recycle oldest resources first
 *    - Input event listener sanitation to ensure clean restarts
 *
 * 2. Persistent Virtual File System (VFS):
 *    - Fully functional in-memory filesystem with 10MB storage limit
 *    - Persistent data storage powered by localStorage for specific use cases
 *
 * 3. High-Performance Graphics:
 *    - Optimized Canvas API usage with limited repaints
 *    - Cached Glow effects and RGB calculations for buttery smooth rendering
 *    - SpanPool architecture to minimize DOM thrashing and GC pressure
 *
 * 4. Enhanced Audio Engine:
 *    - Async audio context handling with precise oscillator tracking
 *    - Proper gain node management for clear, artifact-free sound
 */

/* global requestAnimationFrame, cancelAnimationFrame, Image, Audio, requestIdleCallback */

;(function () {
  'use strict';

  // =========================================================================
  // VS CODE API & DOM
  // =========================================================================

  const vscode = acquireVsCodeApi();
  const monitor = document.getElementById('monitor');
  const screen = document.getElementById('screen');
  const canvas = /** @type {HTMLCanvasElement} */ (
    document.getElementById('gfx-layer')
  );
  const crtText = globalThis.QBasicCrtText || {};
  const crtTranscript = globalThis.QBasicCrtTranscript || {};
  const crtOutputBuffer = globalThis.QBasicCrtOutputBuffer || {};
  const CRT_NEWLINE = typeof crtText.CRT_NEWLINE === 'string'
    ? crtText.CRT_NEWLINE
    : '\n';
  const appendCrtNewline = typeof crtText.appendCrtNewline === 'function'
    ? crtText.appendCrtNewline
    : (value) => String(value ?? '') + CRT_NEWLINE;
  const normalizeCrtText = typeof crtText.normalizeCrtText === 'function'
    ? crtText.normalizeCrtText
    : (value) => String(value ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const splitRenderedLines = typeof crtText.splitRenderedLines === 'function'
    ? crtText.splitRenderedLines
    : (value) => normalizeCrtText(value).split(CRT_NEWLINE);
  const splitPromptText = typeof crtText.splitPromptText === 'function'
    ? crtText.splitPromptText
    : (value) => {
        const text = normalizeCrtText(value);
        const lastBreakIndex = text.lastIndexOf(CRT_NEWLINE);
        if (lastBreakIndex === -1) {
          return { leadingText: '', inlineText: text };
        }
        return {
          leadingText: text.slice(0, lastBreakIndex + 1),
          inlineText: text.slice(lastBreakIndex + 1),
        };
      };
  const createTranscriptEvent =
    typeof crtTranscript.createTranscriptEvent === 'function'
      ? crtTranscript.createTranscriptEvent
      : (kind, payload = {}) => ({ kind, ...payload });
  const createTextRunBuffer =
    typeof crtOutputBuffer.createTextRunBuffer === 'function'
      ? crtOutputBuffer.createTextRunBuffer
      : () => {
          const runs = [];
          return {
            append(text, fg, bg) {
              const value = text == null ? '' : String(text);
              if (!value) return this.stats();
              const fgNumber = Number.isFinite(Number(fg)) ? Math.trunc(Number(fg)) : 0;
              const normalizedFg = fgNumber > 255 ? fgNumber : fgNumber & 15;
              const bgNumber = Number(bg);
              const normalizedBg =
                Number.isFinite(bgNumber) && bgNumber >= 0
                  ? bgNumber > 255 ? Math.trunc(bgNumber) : Math.trunc(bgNumber) & 7
                  : 0;
              const lastRun = runs[runs.length - 1];
              if (lastRun && lastRun.fg === normalizedFg && lastRun.bg === normalizedBg) {
                lastRun.text += value;
              } else {
                runs.push({ fg: normalizedFg, bg: normalizedBg, text: value });
              }
              return this.stats();
            },
            clear() {
              runs.length = 0;
            },
            flush() {
              const output = runs.slice();
              runs.length = 0;
              return output;
            },
            stats() {
              return {
                charCount: runs.reduce((sum, run) => sum + run.text.length, 0),
                runCount: runs.length,
              };
            },
            get charCount() {
              return this.stats().charCount;
            },
            get runCount() {
              return runs.length;
            },
          };
        };

  // Global directives for linters
  // =========================================================================
  // STATE
  // =========================================================================

  let fgColor = 7; // Light gray
  let bgColor = 0; // Black
  let currentSourceLine = 0;
  let nextPromptId = 1;
  let acceptFileDropEnabled = false;
  let droppedFiles = [];
  let resizeMode = 'ON';
  let nextNetworkHandle = 1;
  const networkHandles = new Map();
  const _MAIN_MEMORY_SIZE = 1024 * 1024;
  const _mainMemory = new Uint8Array(_MAIN_MEMORY_SIZE);
  const _ioPorts = new Uint8Array(65536);
  let _defSegBase = 0;

  // Virtual File System (VFS) - localStorage based
  const VFS_KEY = 'qbasic_nexus_vfs';
  const VFS_MAX_SIZE = 10 * 1024 * 1024; // 10MB limit
  const VFS_DIR_PREFIX = '__dir__';
  const VFS_ROOT = '/';
  let vfs = {};
  let currentVfsDir = VFS_ROOT;
  // Files from the folder of the program that this run has read.
  const programFiles = new Map();

  // Load VFS from localStorage
  function _loadVFS() {
    try {
      const stored = localStorage.getItem(VFS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        vfs = parsed && typeof parsed === 'object' ? parsed : {};
      }
    } catch (_e) {
      vfs = {};
    }
  }

  // Save VFS to localStorage (with size limit)
  function _saveVFS() {
    try {
      const data = JSON.stringify(vfs);
      if (data.length <= VFS_MAX_SIZE) {
        localStorage.setItem(VFS_KEY, data);
      } else {
        console.warn('[QBasic VFS] Size limit exceeded, not saving');
      }
    } catch (_e) {
      console.error('[QBasic VFS] Failed to save:', _e);
    }
  }

  function normalizeVfsPath(filename) {
    const rawName = String(filename ?? '')
      .trim()
      .replace(/\\/g, '/');
    if (!rawName) return '';

    const combined = rawName.startsWith('/')
      ? rawName
      : (currentVfsDir.endsWith('/') ? currentVfsDir : currentVfsDir + '/') +
        rawName;
    const parts = combined.split('/');
    const normalized = [];

    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') {
        normalized.pop();
      } else {
        normalized.push(part);
      }
    }

    return '/' + normalized.join('/');
  }

  function hasVfsDirectory(dirname) {
    const normalized = normalizeVfsPath(dirname);
    return (
      normalized === VFS_ROOT ||
      Boolean(normalized && vfs[VFS_DIR_PREFIX + normalized])
    );
  }

  function trackVfsDirectories(filename) {
    const normalized = normalizeVfsPath(filename);
    const parts = normalized.split('/').filter(Boolean);
    let current = '';
    for (let i = 0; i < parts.length - 1; i++) {
      current += '/' + parts[i];
      vfs[VFS_DIR_PREFIX + current] = true;
    }
  }

  function getVfsFile(filename) {
    const normalized = normalizeVfsPath(filename);
    if (!normalized) return '';
    const entry = vfs[normalized];
    return typeof entry === 'string' ? entry : '';
  }

  function hasVfsFile(filename) {
    const normalized = normalizeVfsPath(filename);
    return Boolean(
      normalized &&
        Object.prototype.hasOwnProperty.call(vfs, normalized) &&
        typeof vfs[normalized] === 'string',
    );
  }

  function setVfsFile(filename, content) {
    const normalized = normalizeVfsPath(filename);
    if (!normalized) return false;

    trackVfsDirectories(normalized);
    vfs[normalized] = String(content ?? '');
    _saveVFS();
    return true;
  }

  /** The files of the CRT, for the file statements of a program. */
  const fileStore = {
    root: VFS_ROOT,
    resolve(folder, name) {
      currentVfsDir = folder;
      return normalizeVfsPath(name);
    },
    parent: (path) => path.replace(/\/[^/]*$/, '') || VFS_ROOT,
    /** Loads a file from the folder of the program, unless the CRT has its own. */
    async prepare(path) {
      if (hasVfsFile(path) || programFiles.has(path)) return;
      const data = await readProgramFile(path.slice(1));
      if (data !== null) programFiles.set(path, data);
    },
    isFile: (path) => hasVfsFile(path) || programFiles.has(path),
    isFolder: hasVfsDirectory,
    // The folder may be there on the disk, next to the program.
    takesFiles: () => true,
    read: (path) => programFiles.get(path) ?? getVfsFile(path),
    write(path, text) {
      programFiles.delete(path);
      setVfsFile(path, text);
    },
    remove(path) {
      programFiles.delete(path);
      delete vfs[path];
      _saveVFS();
    },
    rename(from, to) {
      const data = fileStore.read(from);
      fileStore.remove(from);
      setVfsFile(to, data);
    },
    makeFolder(path) {
      vfs[VFS_DIR_PREFIX + path] = true;
      _saveVFS();
    },
    removeFolder(path) {
      delete vfs[VFS_DIR_PREFIX + path];
      _saveVFS();
    },
    list(folder) {
      const names = Object.keys(vfs).map((key) =>
        key.startsWith(VFS_DIR_PREFIX) ? { path: key.slice(VFS_DIR_PREFIX.length), isFolder: true } : { path: key, isFolder: false });
      for (const path of programFiles.keys()) names.push({ path, isFolder: false });
      return names
        .filter(({ path }) => path !== VFS_ROOT && fileStore.parent(path) === folder)
        .map(({ path, isFolder }) => ({ name: path.slice(path.lastIndexOf('/') + 1), isFolder }));
    },
  };

  // Initialize VFS
  _loadVFS();

  // QBasic 16-color palette - Enhanced Neon for visibility on dark backgrounds
  // Brighter than original CGA/EGA for modern displays
  const DEFAULT_COLORS = Object.freeze([
    '#0a0a0a',
    '#3388FF',
    '#00DD44',
    '#00DDDD',
    '#DD3333',
    '#DD44DD',
    '#DD8800',
    '#CCCCCC',
    '#808080',
    '#6699FF',
    '#66FF66',
    '#66FFFF',
    '#FF6666',
    '#FF66FF',
    '#FFFF66',
    '#FFFFFF',
  ]);
  const COLORS = DEFAULT_COLORS;

  /**
   * Colour number of a QBasic colour argument: 0-255 is wrapped into the
   * palette, anything else is a 32-bit colour from _RGB32 (negative when it
   * was stored in a LONG) and comes back as an unsigned number.
   */
  function _colorNumber(value, paletteSize = 16) {
    const number = Math.trunc(Number(value) || 0);
    return number >= 0 && number <= 255 ? number % paletteSize : number >>> 0;
  }

  /** CSS colour of a QBasic colour argument, or of COLOR when it is left out. */
  function _cssColor(value = fgColor, paletteSize = 16) {
    const number = _colorNumber(value, paletteSize);
    if (number <= 255) return COLORS[number];
    const alpha = number >>> 24;
    if (alpha === 255) return '#' + (number & 0xffffff).toString(16).padStart(6, '0');
    return `rgba(${(number >>> 16) & 255}, ${(number >>> 8) & 255}, ${number & 255}, ${Math.round((alpha / 255) * 1000) / 1000})`;
  }

  /** Text glows except in the dark palette colours and see-through colours. */
  function _hasGlow(number) {
    return number > 0 && number !== 8 && (number <= 255 || number >>> 24 === 255);
  }

  // =========================================================================
  // OBJECT POOLING - Reduce GC pressure with memory limits
  // =========================================================================

  const SpanPool = {
    _pool: [],
    _maxSize: 200, // Increased for better reuse
    _totalCreated: 0,
    _maxTotal: 500, // Hard limit on total spans created

    acquire() {
      if (this._pool.length > 0) {
        return this._pool.pop();
      }
      // Limit total span creation to prevent memory bloat
      if (this._totalCreated < this._maxTotal) {
        this._totalCreated++;
        return document.createElement('span');
      }
      // Fallback: force reuse by returning new span anyway
      console.warn('[QBasic Runtime] SpanPool: Maximum spans reached');
      return document.createElement('span');
    },

    release(span) {
      if (this._pool.length < this._maxSize && span) {
        // Clean up span completely
        span.textContent = '';
        span.style.cssText = '';
        span.className = '';
        span.removeAttribute('style');
        this._pool.push(span);
      }
      // If pool is full, let GC handle it
    },

    clear() {
      this._pool.length = 0;
      this._totalCreated = 0;
    },

    // Get memory usage stats
    stats() {
      return {
        poolSize: this._pool.length,
        totalCreated: this._totalCreated,
        maxSize: this._maxSize,
      };
    },
  };

  // =========================================================================
  // AUDIO ENGINE
  // =========================================================================

  // Pre-computed constants for audio
  const AUDIO_CONSTANTS = Object.freeze({
    C6_FREQ: 1047,
    DEFAULT_TEMPO: 120,
    RAMP_TIME: 0.01,
    DEFAULT_GAIN: 0.3,
  });

  class QBasicSound {
    constructor() {
      this.octave = 4;
      this.noteLength = 4;
      /** @type {number} */
      this.tempo = AUDIO_CONSTANTS.DEFAULT_TEMPO;
      this.mode = 0.875; // 7/8 pre-computed
      this.foreground = true;
      /** @type {OscillatorType} */
      this.type = 'square';
      this._audioContext = null;
      this._gainNode = null; // Reusable gain node for simple sounds
      this._isResuming = false;
      this._activeOscillators = new Set(); // Track active oscillators for cleanup
      this._activeGainNodes = new Set(); // Track gain nodes for cleanup
      this._maxConcurrentSounds = 8; // Limit concurrent sounds to prevent resource exhaustion
      this._cleanupScheduled = false;
      this.queued = 0; // notes that wait in the background
      this._background = Promise.resolve();
      this._epoch = 0; // a new program drops the notes of the last one
    }

    // Periodic cleanup of finished oscillators
    _scheduleCleanup() {
      if (this._cleanupScheduled) return;
      this._cleanupScheduled = true;

      setTimeout(() => {
        this._cleanupScheduled = false;

        // Clean up disconnected oscillators
        for (const osc of this._activeOscillators) {
          try {
            // Check if oscillator is still playing
            if (osc._ended) {
              this._activeOscillators.delete(osc);
            }
          } catch (_e) {
            this._activeOscillators.delete(osc);
          }
        }

        // Clean up gain nodes
        this._activeGainNodes.clear();
      }, 1000); // Cleanup every second if needed
    }

    stop() {
      // Stop all active oscillators first
      for (const osc of this._activeOscillators) {
        try {
          osc.stop(0);
          osc.disconnect();
        } catch (_e) {
          // Ignore errors on already stopped oscillators
        }
      }
      this._activeOscillators.clear();

      // Disconnect all gain nodes
      for (const gain of this._activeGainNodes) {
        try {
          gain.disconnect();
        } catch (_e) {
          /* ignore */
        }
      }
      this._activeGainNodes.clear();

      if (this._audioContext) {
        try {
          // Check state before closing
          if (this._audioContext.state !== 'closed') {
            // Suspend first, then close
            this._audioContext
              .suspend()
              .then(() => {
                if (
                  this._audioContext &&
                  this._audioContext.state !== 'closed'
                ) {
                  this._audioContext.close().catch(() => {});
                }
              })
              .catch(() => {
                // Try to close anyway
                if (
                  this._audioContext &&
                  this._audioContext.state !== 'closed'
                ) {
                  this._audioContext.close().catch(() => {});
                }
              });
          }
        } catch (_e) {
          // Ignore close errors
        }
        this._audioContext = null;
        this._gainNode = null;
      }
    }

    // Reset to initial state (for program restart)
    reset() {
      this.stop();
      this.octave = 4;
      this.noteLength = 4;
      this.tempo = AUDIO_CONSTANTS.DEFAULT_TEMPO;
      this.mode = 0.875;
      this.foreground = true;
      this.type = 'square';
      this._cleanupScheduled = false;
      this.queued = 0;
      this._background = Promise.resolve();
      this._epoch++;
    }

    // Lazy initialization with singleton pattern
    _ensureContext() {
      if (!this._audioContext) {
        this._audioContext = new (
          window.AudioContext || window.webkitAudioContext
        )();

        // Single resume helper with flag to prevent multiple attempts
        const resume = () => {
          if (
            this._audioContext &&
            this._audioContext.state === 'suspended' &&
            !this._isResuming
          ) {
            this._isResuming = true;
            this._audioContext.resume().finally(() => {
              this._isResuming = false;
            });
          }
        };
        document.addEventListener('click', resume, {
          once: true,
          passive: true,
        });
        document.addEventListener('keydown', resume, {
          once: true,
          passive: true,
        });
      }
      return this._audioContext;
    }

    async playSound(frequency, duration, mode = this.mode) {
      const ctx = this._ensureContext();

      // Check if context is in valid state
      if (ctx.state === 'closed') {
        this._audioContext = null;
        return;
      }

      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch (_e) {
          // Ignore, waits for interaction
          return;
        }
      }

      // A 0 frequency means a pause
      if (frequency === 0) {
        await this.delay(duration);
        return;
      }

      // Validate parameters
      if (!isFinite(frequency) || !isFinite(duration) || duration <= 0) {
        return;
      }

      // Limit concurrent sounds to prevent resource exhaustion
      if (this._activeOscillators.size >= this._maxConcurrentSounds) {
        // Stop oldest oscillator
        const oldest = this._activeOscillators.values().next().value;
        if (oldest) {
          try {
            oldest.stop();
            oldest.disconnect();
          } catch (_e) {
            /* ignore */
          }
          this._activeOscillators.delete(oldest);
        }
      }

      const currentTime = ctx.currentTime;
      const o = /** @type {OscillatorNode & {_ended?: boolean}} */ (
        ctx.createOscillator()
      );
      const g = ctx.createGain();

      // Track oscillator and gain node for cleanup
      this._activeOscillators.add(o);
      this._activeGainNodes.add(g);

      // Mark oscillator when ended for cleanup
      o.onended = () => {
        o._ended = true;
        this._activeOscillators.delete(o);
        this._activeGainNodes.delete(g);
      };

      // Schedule periodic cleanup
      this._scheduleCleanup();

      try {
        o.connect(g);
        g.connect(ctx.destination);

        // Ramp up to avoid click at start
        g.gain.setValueAtTime(0, currentTime);
        g.gain.linearRampToValueAtTime(
          AUDIO_CONSTANTS.DEFAULT_GAIN,
          currentTime + AUDIO_CONSTANTS.RAMP_TIME,
        );

        o.frequency.value = frequency;
        o.type = this.type;
        o.start(currentTime);

        const actualDuration = duration * mode;
        const pause = duration - actualDuration;

        await this.delay(actualDuration);

        // Ramp down to avoid clicking
        const stopTime = ctx.currentTime;
        g.gain.linearRampToValueAtTime(0, stopTime + AUDIO_CONSTANTS.RAMP_TIME);
        o.stop(stopTime + AUDIO_CONSTANTS.RAMP_TIME);

        if (pause > 0) {
          await this.delay(pause);
        }
      } catch (_e) {
        try {
          o.stop();
        } catch (_e2) {
          /* ignore */
        }
      } finally {
        // Remove from tracking regardless of success/failure
        this._activeOscillators.delete(o);
      }
    }

    getNoteValue(octave, note) {
      const octaveNotes = 'C D EF G A B';
      const index = octaveNotes.indexOf(note.toUpperCase());
      if (index < 0) {
        throw new Error(note + ' is not a valid note');
      }
      return octave * 12 + index;
    }

    async play(commandString) {
      if (!commandString) return;
      commandString = String(commandString).replace(/ /g, '').toUpperCase();

      // Compatible Regex
      const reg =
        /(?<octave>O\d+)|(?<octaveUp>>)|(?<octaveDown><)|(?<note>[A-G][#+-]?\d*\.?[,]?)|(?<noteN>N\d+\.?)|(?<length>L\d+)|(?<legato>ML)|(?<normal>MN)|(?<staccato>MS)|(?<pause>P\d+\.?)|(?<tempo>T\d+)|(?<foreground>MF)|(?<background>MB)/gi;

      let match = reg.exec(commandString);
      const epoch = this._epoch;
      if (this.foreground) await this._background;
      // Notes that sound together
      const backgroundPromises = [];

      while (match) {
        let noteValue = null;
        let longerNote = false;
        let temporaryLength = 0;
        let nowait = false;

        const g = match.groups || {}; // Safety check

        if (g.octave) this.octave = parseInt(match[0].substring(1));
        if (g.octaveUp) this.octave++;
        if (g.octaveDown) this.octave--;

        if (g.note) {
          const noteMatch =
            /(?<note>[A-G])(?<suffix>[#+-]?)(?<shorthand>\d*)(?<longerNote>\.?)(?<nowait>,?)/i.exec(
              match[0],
            );
          const ng = noteMatch.groups || {};

          if (ng.longerNote) longerNote = true;
          if (ng.shorthand) temporaryLength = parseInt(ng.shorthand);
          if (ng.nowait) nowait = true;

          noteValue = this.getNoteValue(this.octave, ng.note);
          switch (ng.suffix) {
            case '#':
            case '+':
              noteValue++;
              break;
            case '-':
              noteValue--;
              break;
          }
        }

        if (g.noteN) {
          const noteNMatch = /N(?<noteValue>\d+)(?<longerNote>\.?)/i.exec(
            match[0],
          );
          const ng = noteNMatch.groups || {};
          if (ng.longerNote) longerNote = true;
          noteValue = parseInt(ng.noteValue);
        }

        if (g.length) this.noteLength = parseInt(match[0].substring(1));
        if (g.legato) this.mode = 1;
        if (g.normal) this.mode = 7 / 8;
        if (g.staccato) this.mode = 3 / 4;

        if (g.pause) {
          const pauseMatch = /P(?<length>\d+)(?<longerNote>\.?)/i.exec(match[0]);
          const ng = pauseMatch.groups || {};
          if (ng.longerNote) longerNote = true;
          noteValue = 0;
          temporaryLength = parseInt(ng.length);
        }

        if (g.tempo) this.tempo = parseInt(match[0].substring(1));
        if (g.foreground) this.foreground = true;
        if (g.background) this.foreground = false;

        if (noteValue !== null) {
          // Pre-compute note duration base
          const noteDuration = 240000 / this.tempo; // (60000 * 4 / tempo) simplified
          let duration = temporaryLength
            ? noteDuration / temporaryLength
            : noteDuration / this.noteLength;
          if (longerNote) duration *= 1.5;

          // Use pre-computed C6 constant
          const freq =
            noteValue === 0
              ? 0
              : AUDIO_CONSTANTS.C6_FREQ * Math.pow(2, (noteValue - 48) / 12);

          if (!this.foreground) {
            // The program goes on while the notes play one after another
            const { mode } = this;
            this.queued++;
            this._background = this._background.then(async () => {
              if (epoch === this._epoch) await this.playSound(freq, duration, mode);
              this.queued = Math.max(0, this.queued - 1);
            });
          } else if (nowait) {
            backgroundPromises.push(this.playSound(freq, duration));
          } else {
            // Foreground mode - wait for each note
            await this.playSound(freq, duration);
          }
        }
        match = reg.exec(commandString);
      }

      // Wait for all background sounds to finish if in foreground mode at end
      if (this.foreground && backgroundPromises.length > 0) {
        await Promise.all(backgroundPromises);
      }
    }

    delay(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }
  }

  const soundSystem = new QBasicSound();

  // =========================================================================
  // SCREEN FUNCTIONS
  // =========================================================================

  // Print batching for performance - coalesces same-style output before DOM work
  const printBatch = createTextRunBuffer();
  let printBatchTimer = null;
  const outputEventBatch = {
    parts: [],
    charCount: 0,
    newline: false,
  };
  const _BATCH_DELAY = 16; // ~60fps (for documentation)
  // SPC, TAB, commas and the space between items in the text of PRINT.
  const MARK = '\x01';
  const PC_SYMBOLS = new RegExp(`[${MARK}-\x06\x0e-\x1b\x7f-\xff]`, 'g');
  const PRINT_MARKS = new RegExp(`${MARK}([STZM]-?\\d*)${MARK}`);
  const PRINT_BATCH_MAX_RUNS = 128;
  const PRINT_BATCH_MAX_CHARS = 64 * 1024;
  const OUTPUT_EVENT_BATCH_MAX_CHARS = 32 * 1024;

  function flushPrintBatch() {
    const runs = printBatch.flush();
    if (runs.length > 0) {
      const fragment = document.createDocumentFragment();
      for (const run of runs) {
        fragment.appendChild(createSpan(run.text, run.fg, run.bg));
      }
      screen.appendChild(fragment);

      // Single scroll at end of batch
      screen.scrollTop = screen.scrollHeight;
    }
    flushOutputEventBatch();
    printBatchTimer = null;
  }

  function schedulePrintBatchFlush() {
    if (!printBatchTimer) {
      printBatchTimer = requestAnimationFrame(flushPrintBatch);
    }
  }

  function clearOutputEventBatch() {
    outputEventBatch.parts.length = 0;
    outputEventBatch.charCount = 0;
    outputEventBatch.newline = false;
  }

  // Pre-computed glow cache for performance with size limit
  const _glowCache = new Map();
  const _MAX_GLOW_CACHE_SIZE = 32; // 16 colors * 2 for safety

  function _getGlowStyle(color) {
    if (!_glowCache.has(color)) {
      // Prevent cache from growing unbounded
      if (_glowCache.size >= _MAX_GLOW_CACHE_SIZE) {
        // Clear oldest entry (first key)
        const firstKey = _glowCache.keys().next().value;
        _glowCache.delete(firstKey);
      }
      // Lighter glow for better performance (single layer)
      _glowCache.set(color, `0 0 5px ${color}66`);
    }
    return _glowCache.get(color);
  }

  function createSpan(text, fg = fgColor, bg = bgColor) {
    const span = SpanPool.acquire();
    span.textContent = text;

    const color = _cssColor(fg);
    span.style.color = color;

    // Apply lightweight glow (skip for black/dark colors)
    if (_hasGlow(fg)) {
      span.style.textShadow = _getGlowStyle(color);
    } else {
      span.style.textShadow = '';
    }

    if (bg > 0) {
      span.style.backgroundColor = _cssColor(bg, 8);
    } else {
      span.style.backgroundColor = '';
    }
    return span;
  }

  function emitRuntimeEvent(kind, payload = {}) {
    const event = createTranscriptEvent(kind, {
      ...payload,
      sourceLine:
        payload.sourceLine === undefined ? currentSourceLine : payload.sourceLine,
      fg: payload.fg === undefined ? fgColor : payload.fg,
      bg: payload.bg === undefined ? bgColor : payload.bg,
    });
    vscode.postMessage({
      type: 'crt_event',
      event,
    });
    return event;
  }

  function emitOutputChunk(content, metadata = {}) {
    return emitRuntimeEvent(metadata.kind || 'output', {
      ...metadata,
      text: normalizeCrtText(content, {
        decodeEscapedControls: false,
      }),
    });
  }

  function flushOutputEventBatch() {
    if (outputEventBatch.parts.length === 0) return null;

    const text =
      outputEventBatch.parts.length === 1
        ? outputEventBatch.parts[0]
        : outputEventBatch.parts.join('');
    const newline = outputEventBatch.newline;
    clearOutputEventBatch();

    return emitOutputChunk(text, {
      kind: 'output',
      newline,
    });
  }

  function queueOutputChunk(content, metadata = {}) {
    const text = normalizeCrtText(content, {
      decodeEscapedControls: false,
    });
    if (!text) return null;

    outputEventBatch.parts.push(text);
    outputEventBatch.charCount += text.length;
    outputEventBatch.newline =
      outputEventBatch.newline || Boolean(metadata.newline);

    if (outputEventBatch.charCount >= OUTPUT_EVENT_BATCH_MAX_CHARS) {
      return flushOutputEventBatch();
    }

    return null;
  }

  /** What a character of the PC looks like; Latin letters stay in a program that has them. */
  function toDisplayText(text) {
    return usesLatinText ? text : text.replace(PC_SYMBOLS, _convertToUTF);
  }

  /** A program with letters such as é in its texts; other programs mean CP437. */
  function setLatinText() {
    usesLatinText = true;
  }

  /** Writes out SPC, TAB and commas for the text layer, from the given column on. */
  function layOutText(rawText, startColumn) {
    let column = startColumn;
    const columns = qbScreen.columns();
    return rawText
      .split(PRINT_MARKS)
      .map((part, i) => {
        if (i % 2 === 0) {
          const text = toDisplayText(normalizeCrtText(part));
          const lines = splitRenderedLines(text, { decodeEscapedControls: false });
          column = lines.length > 1 ? lines[lines.length - 1].length + 1 : column + text.length;
          return text;
        }
        const count = parseInt(part.slice(1), 10);
        if (part[0] === 'M') return '';
        let spaces;
        if (part[0] === 'S') {
          spaces = Math.max(0, count) % columns;
        } else if (part[0] === 'T') {
          const to = Math.max(1, count > columns ? count % columns : count);
          if (to < column) {
            column = to;
            return CRT_NEWLINE + ' '.repeat(to - 1);
          }
          spaces = to - column;
        } else {
          spaces = 14 - ((column - 1) % 14);
          if (column + spaces > columns - 13) {
            column = 1;
            return CRT_NEWLINE;
          }
        }
        column += spaces;
        return ' '.repeat(spaces);
      })
      .join('');
  }

  function print(text, newline = true) {
    const rawText = String(text);
    const { column } = qbScreen.cursor();
    const isImage = !qbScreen.isPage(qbScreen.target);
    statements.print(rawText, newline);
    // The text of an image is not on the screen.
    if (isImage) return;

    const content = layOutText(rawText, column);
    const spanContent = newline ? appendCrtNewline(content, { decodeEscapedControls: false }) : content;
    queueOutputChunk(spanContent, { newline });
    showInTextLayer(spanContent);
  }

  function showInTextLayer(text) {
    const stats = isOnCanvas() ? printBatch.stats() : printBatch.append(text, fgColor, bgColor);
    if (
      stats.runCount >= PRINT_BATCH_MAX_RUNS ||
      stats.charCount >= PRINT_BATCH_MAX_CHARS
    ) {
      if (printBatchTimer) {
        cancelAnimationFrame(printBatchTimer);
      }
      flushPrintBatch();
      return;
    }

    schedulePrintBatchFlush();
  }

  function clearTextLayer() {
    // Clear pending batch to avoid ghost text
    printBatch.clear();
    if (printBatchTimer) {
      cancelAnimationFrame(printBatchTimer);
      printBatchTimer = null;
    }

    // Fast DOM clear - textContent is faster than removeChild loop
    screen.textContent = '';
  }

  function cls(method, colorNumber) {
    const isImage = !qbScreen.isPage(qbScreen.target);
    statements.cls(method, colorNumber);
    if (isImage) return;
    clearOutputEventBatch();
    clearTextLayer();

    // Reset span pool asynchronously to avoid blocking
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(() => SpanPool.clear());
    } else {
      setTimeout(() => SpanPool.clear(), 0);
    }

    emitRuntimeEvent('clear', {
      reason: 'cls',
      sourceLine: 0,
    });
  }

  function locate(row, col) {
    const { row: oldRow, column } = qbScreen.cursor();
    statements.locate(row, col);
    const cursor = qbScreen.cursor();
    // The text layer only knows where the next text goes.
    if (cursor.row !== oldRow || cursor.column !== column) useCells();
  }

  function color(fg, bg) {
    const toColor = (value) => {
      const number = Math.trunc(Number(value));
      return value === undefined || !Number.isFinite(number) || (number >= 0 && number <= 255)
        ? value
        : number >>> 0;
    };
    statements.color(toColor(fg), toColor(bg));
    syncColors();
    // Colours 16 to 31 blink.
    if (fgColor > 15 && fgColor < 32) useCells();
  }

  /** The colours of COLOR belong to the image or page that is written to. */
  function syncColors() {
    fgColor = qbScreen.target.fg;
    bgColor = qbScreen.target.bg;
  }

  // =========================================================================
  // VIRTUAL FILE SYSTEM (VFS)
  // =========================================================================

  // =========================================================================
  // THE SCREEN
  // =========================================================================
  // qbScreen.js knows every pixel and character of the program. Plain text is
  // shown in the text layer, where it scrolls and wraps like in a terminal. The
  // canvas takes over in the graphics modes, and in SCREEN 0 as soon as the
  // program puts text at a place of its own (LOCATE, WIDTH, PCOPY, ...).

  const ctx = canvas
    ? canvas.getContext('2d', { alpha: true, desynchronized: true })
    : null;

  /** So many boxes in one frame; more are drawn faster as one picture. */
  const MAX_FILLS_PER_FRAME = 2000;
  const BLINK_INTERVAL_MS = 500;
  let isReady = false;
  let usesCells = false;
  let usesLatinText = false;
  let fillsInFrame = 0;
  let needsPaint = false;
  let frameImage = null;
  let hidesBlinking = false;
  let blinkTimer = null;

  const ERROR_NAMES = { 5: 'Illegal function call', 6: 'Overflow', 258: 'Invalid handle' };
  function runtimeFailure(code) {
    const error = /** @type {Error & {qbasicErrorCode?: number}} */ (new Error(ERROR_NAMES[code] || `Error ${code}`));
    error.qbasicErrorCode = code;
    return error;
  }

  const qbScreen = globalThis.QBasicScreen.createQbScreen({
    fail: runtimeFailure,
    fill: fillOnCanvas,
    redraw(isNow) {
      if (!isReady || !isOnCanvas()) return;
      if (isNow) paintCanvas();
      else requestPaint();
    },
    resized: () => isReady && showScreen(),
    beep: () => void soundSystem.playSound(800, 200),
    glyph: drawGlyph,
    usesLatinText: () => usesLatinText,
  });
  const { statements } = qbScreen;
  isReady = true;

  // The first 16 colours of the PC are shown as the neon colours of the CRT.
  const neonColors = new Map(
    [...qbScreen.mainPage.palette].slice(0, 16).map((rgb, i) => [rgb, i === 0 ? '#000000' : COLORS[i]]),
  );
  const cssOfRgb = (rgb) => neonColors.get(rgb) || '#' + rgb.toString(16).padStart(6, '0');

  /** CSS colour of a pixel of the visible page. */
  function canvasColor(value) {
    const { palette } = qbScreen.shown;
    if (palette && value <= 255) return cssOfRgb(palette[value]);
    return palette ? _cssColor(value) : '#' + (value & 0xffffff).toString(16).padStart(6, '0');
  }

  /** The same colour as the number that the pixels of a canvas have. */
  function canvasPixel(value) {
    const rgb = parseInt(canvasColor(value).slice(1), 16);
    return (0xff000000 | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >>> 16)) >>> 0;
  }

  function isOnCanvas() {
    return Boolean(ctx) && (usesCells || !qbScreen.shown.isText);
  }

  /** From now on SCREEN 0 is drawn cell by cell. */
  function useCells() {
    if (usesCells || !qbScreen.shown.isText) return;
    usesCells = true;
    showScreen();
  }

  /** Another page, or another size, is visible. */
  function showScreen() {
    if (!canvas) return;
    const isCanvasUsed = isOnCanvas();
    canvas.style.display = isCanvasUsed ? 'block' : 'none';
    if (!isCanvasUsed) return;
    clearTextLayer();
    const { width, height } = qbScreen.sizeInPixels();
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      frameImage = null;
    }
    paintCanvas();
  }

  function fillOnCanvas(x, y, width, height, value) {
    if (!isReady || needsPaint || !isOnCanvas()) return;
    if (fillsInFrame === 0) requestAnimationFrame(endFrame);
    if (++fillsInFrame > MAX_FILLS_PER_FRAME) {
      needsPaint = true;
      return;
    }
    ctx.fillStyle = canvasColor(value);
    ctx.fillRect(x, y, width, height);
  }

  function requestPaint() {
    if (needsPaint) return;
    needsPaint = true;
    if (fillsInFrame === 0) requestAnimationFrame(endFrame);
  }

  function endFrame() {
    const isDue = needsPaint;
    fillsInFrame = 0;
    needsPaint = false;
    if (isDue && isOnCanvas() && qbScreen.isAutoDisplay) paintCanvas();
  }

  /** Draws the whole visible page. */
  function paintCanvas() {
    needsPaint = false;
    frameImage ||= ctx.getImageData(0, 0, canvas.width, canvas.height);
    qbScreen.render(new Uint32Array(frameImage.data.buffer), canvasPixel, hidesBlinking);
    ctx.putImageData(frameImage, 0, 0);
    const isBlinking = qbScreen.hasBlinkingText();
    if (isBlinking && !blinkTimer) {
      blinkTimer = setInterval(() => {
        hidesBlinking = !hidesBlinking;
        if (isOnCanvas()) requestPaint();
      }, BLINK_INTERVAL_MS);
    } else if (!isBlinking && blinkTimer) {
      clearInterval(blinkTimer);
      blinkTimer = null;
      hidesBlinking = false;
    }
  }

  let glyphContext = null;
  /** A character that the font of the PC does not have, e.g. a Thai letter. */
  function drawGlyph(text, height) {
    const WIDTH = 8;
    glyphContext ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!glyphContext?.fillText) return null;
    const { canvas: glyph } = glyphContext;
    glyph.width = WIDTH;
    glyph.height = height;
    glyphContext.font = `${Math.round(height * 0.8)}px Consolas, "Courier New", Tahoma, monospace`;
    glyphContext.textBaseline = 'alphabetic';
    glyphContext.fillStyle = '#ffffff';
    glyphContext.fillText(text, 0, Math.round(height * 0.78), WIDTH);
    const { data } = glyphContext.getImageData(0, 0, WIDTH, height);
    return Array.from({ length: height }, (_, y) => {
      let bits = 0;
      for (let x = 0; x < WIDTH; x++) if (data[(y * WIDTH + x) * 4 + 3] > 90) bits |= 128 >> x;
      return bits;
    });
  }

  function screenMode(mode, colorSwitch, activePage, visiblePage) {
    const wasMode = qbScreen.mainPage;
    if (mode !== undefined && Number(mode) === 0 && !wasMode.isText) usesCells = false;
    statements.screen(mode, colorSwitch, activePage, visiblePage);
    syncColors();
    if (activePage !== undefined || visiblePage !== undefined || Number(mode) < 0) useCells();
  }

  /** Calls a statement that puts text at a place of its own. */
  const onCells = (statement) => (...args) => {
    const { shown } = qbScreen;
    statement(...args);
    syncColors();
    if (shown.isText && qbScreen.isPage(qbScreen.target)) useCells();
  };

  function _viewPrint(top, bottom) {
    statements.viewPrint(top, bottom);
    if (top !== undefined || usesCells) useCells();
  }

  function _dest(handle) {
    statements.dest(handle === CONSOLE_HANDLE ? 0 : handle);
    syncColors();
  }

  // WINDOW for programs that were translated by QBJS.
  function _window(screenCoords, x0, y0, x1, y1) {
    if (x0 === undefined) statements.window();
    else statements.window(x0, y0, x1, y1, Boolean(screenCoords));
  }

  function formatRuntimeErrorText(msg) {
    const linePrefix =
      currentSourceLine > 0 ? `Line ${currentSourceLine}: ` : '';
    return `${CRT_NEWLINE}❌ Runtime Error: ${linePrefix}${normalizeCrtText(msg)}${CRT_NEWLINE}`;
  }

  function showError(msg) {
    flushPrintBatch(); // Ensure previous output is visible
    const span = document.createElement('span');
    span.textContent = formatRuntimeErrorText(msg);
    span.style.color = '#FF5555';
    if (isOnCanvas()) span.style.backgroundColor = '#000000';
    screen.appendChild(span);
  }

  function reportRuntimeError(msg, error = null) {
    const message = normalizeCrtText(
      String(error?.message || msg || 'Unknown runtime error'),
    );
    showError(message);
    emitOutputChunk(formatRuntimeErrorText(message), {
      kind: 'runtime_error',
      newline: true,
    });
    if (error) {
      console.error('[QBasic Runtime]', error);
    }
    vscode.postMessage({
      type: 'error',
      content: message,
      line: currentSourceLine,
    });
  }

  function setSourceLine(line) {
    const numericLine = Number(line);
    currentSourceLine = Number.isFinite(numericLine)
      ? Math.max(0, Math.trunc(numericLine))
      : 0;
  }

  // =========================================================================
  // INPUT FUNCTIONS
  // =========================================================================

  /** @param {string} [prompt] @param {boolean} [staysOnLine] INPUT ; leaves the cursor behind the answer */
  async function input(prompt = '', staysOnLine = false) {
    return new Promise((resolve) => {
      flushPrintBatch(); // Force flush so prompt appears before input box
      const promptParts = splitPromptText(prompt);
      const promptId = nextPromptId++;
      const fullPromptText =
        String(promptParts.leadingText || '') + String(promptParts.inlineText || '');

      emitRuntimeEvent('prompt_open', {
        promptId,
        prompt: fullPromptText,
        sourceLine: currentSourceLine,
      });

      if (promptParts.leadingText) {
        print(promptParts.leadingText, false);
        flushPrintBatch();
      }

      const finish = (value) => {
        const shownText = toDisplayText(promptParts.inlineText || '') + value;
        const echoedContent = staysOnLine
          ? shownText
          : appendCrtNewline(shownText, { decodeEscapedControls: false });
        emitOutputChunk(echoedContent, {
          kind: 'input_echo',
          newline: !staysOnLine,
          promptId,
          prompt: promptParts.inlineText || '',
          value,
        });
        emitRuntimeEvent('prompt_close', {
          promptId,
          value,
        });
        resolve(usesLatinText ? value : _convertTo437(value));
        return echoedContent;
      };
      if (isOnCanvas()) {
        readLineOnCanvas(promptParts.inlineText, staysOnLine, finish);
        return;
      }

      // Create input line container (inline to stay on same line)
      const inputLine = document.createElement('span');
      inputLine.className = 'input-line';

      // Add prompt if provided
      if (promptParts.inlineText) {
        const promptSpan = document.createElement('span');
        promptSpan.className = 'prompt';
        promptSpan.textContent = toDisplayText(promptParts.inlineText);
        promptSpan.style.color = _cssColor();
        // Apply color-matched glow
        if (_hasGlow(fgColor)) {
          promptSpan.style.textShadow = `0 0 4px ${_cssColor()}88, 0 0 8px ${_cssColor()}44`;
        }
        inputLine.appendChild(promptSpan);
      }

      const inputEl = document.createElement('input');
      inputEl.type = 'text';
      inputEl.className = 'cmd-input';
      inputEl.style.color = _cssColor();
      // Apply color-matched glow to input
      if (_hasGlow(fgColor)) {
        inputEl.style.textShadow = `0 0 4px ${_cssColor()}88, 0 0 8px ${_cssColor()}44`;
      }
      inputEl.autofocus = true;

      inputLine.appendChild(inputEl);
      screen.appendChild(inputLine);

      // Focus and scroll
      inputEl.focus();
      screen.scrollTop = screen.scrollHeight;

      // Use named handler for proper cleanup
      function handleKeydown(e) {
        if (e.key === 'Enter') {
          // Remove event listener to prevent memory leak
          inputEl.removeEventListener('keydown', handleKeydown);

          // Replace input line with static text (prompt + value + newline)
          const { value } = inputEl;
          statements.print((promptParts.inlineText || '') + value, !staysOnLine);
          inputLine.replaceWith(createSpan(finish(value)));
          screen.scrollTop = screen.scrollHeight;
        }
      }
      inputEl.addEventListener('keydown', handleKeydown);
    });
  }

  /** Reads a line for INPUT where the canvas shows the text. */
  function readLineOnCanvas(prompt, staysOnLine, onDone) {
    if (prompt) statements.print(prompt, false);
    // The field takes the keys, so that input methods and pasting work.
    const field = document.createElement('input');
    field.type = 'text';
    field.className = 'cmd-input canvas-input';
    monitor.appendChild(field);
    field.focus();

    let { row, column } = qbScreen.cursor();
    let shownLength = 0;
    const show = (hasCursor) => {
      const page = qbScreen.target;
      const columns = qbScreen.columns();
      const caret = field.selectionStart ?? field.value.length;
      const value = usesLatinText ? field.value : _convertTo437(field.value);
      const text = hasCursor ? value.slice(0, caret) + '_' + value.slice(caret + 1) : value;
      const length = Math.max(text.length, shownLength);
      shownLength = text.length;
      // What does not fit scrolls the screen, and the line goes up with it.
      const lastRow = row + Math.floor((column - 2 + length) / columns);
      statements.locate(row, column);
      statements.print(text.padEnd(length), false);
      row = Math.max(1, row - Math.max(0, lastRow - page.bottom));
      const end = column - 1 + value.length;
      statements.locate(Math.min(page.bottom, row + Math.floor(end / columns)), (end % columns) + 1);
    };
    show(true);
    const update = () => show(true);
    field.addEventListener('input', update);
    field.addEventListener('keyup', update);
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      show(false);
      if (!staysOnLine) statements.print('', true);
      field.remove();
      onDone(field.value);
    });
  }

  // =========================================================================
  // TIMER FUNCTIONS
  // =========================================================================

  function timer() {
    const d = new Date();
    return (
      d.getHours() * 3600 +
      d.getMinutes() * 60 +
      d.getSeconds() +
      d.getMilliseconds() / 1000
    );
  }

  function dateStr() {
    const d = new Date();
    return (
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0') +
      '-' +
      d.getFullYear()
    );
  }

  function timeStr() {
    const d = new Date();
    return (
      String(d.getHours()).padStart(2, '0') +
      ':' +
      String(d.getMinutes()).padStart(2, '0') +
      ':' +
      String(d.getSeconds()).padStart(2, '0')
    );
  }

  async function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function delay(seconds) {
    return sleep(seconds * 1000);
  }

  // =========================================================================
  // STRING FUNCTIONS
  // =========================================================================

  function _left$(str, n) {
    if (n === undefined || n < 0) return '';
    return String(str).substring(0, n);
  }

  function _right$(str, n) {
    if (n === undefined || n < 0) return '';
    const s = String(str);
    // Handle n >= length case - return entire string
    if (n >= s.length) return s;
    return s.substring(s.length - n);
  }

  function _mid$(str, start, len) {
    const s = String(str);
    if (len === undefined) {
      return s.substring(start - 1);
    }
    return s.substring(start - 1, start - 1 + len);
  }

  function _ltrim$(str) {
    return String(str).trimStart();
  }

  function _rtrim$(str) {
    return String(str).trimEnd();
  }

  function _trim$(str) {
    return String(str).trim();
  }

  function _instr(arg1, arg2, arg3) {
    let start = 1;
    let source, search;

    if (arg3 !== undefined) {
      start = arg1;
      source = String(arg2);
      search = String(arg3);
    } else {
      source = String(arg1);
      search = String(arg2);
    }

    const idx = source.indexOf(search, start - 1);
    return idx < 0 ? 0 : idx + 1;
  }

  function _instrrev(arg1, arg2, arg3) {
    let source, search, start;

    if (arg3 !== undefined) {
      source = String(arg1);
      search = String(arg2);
      start = arg3 - 1;
    } else {
      source = String(arg1);
      search = String(arg2);
      start = source.length;
    }

    const idx = source.lastIndexOf(search, start);
    return idx < 0 ? 0 : idx + 1;
  }

  function _ucase$(str) {
    return String(str).toUpperCase();
  }

  function _lcase$(str) {
    return String(str).toLowerCase();
  }

  function _string$(count, charOrCode) {
    if (count <= 0) return '';
    let char =
      typeof charOrCode === 'number'
        ? String.fromCharCode(charOrCode)
        : String(charOrCode).charAt(0);
    return char.repeat(count);
  }

  function _space$(n) {
    return n > 0 ? ' '.repeat(n) : '';
  }

  function _asc(str, pos) {
    const s = String(str);
    if (s.length === 0) return 0;
    const index = pos !== undefined ? pos - 1 : 0;
    return s.charCodeAt(index) || 0;
  }

  function _chr$(code) {
    return String.fromCharCode(code);
  }

  function _len(str) {
    return String(str).length;
  }

  function _str$(num) {
    const s = String(num);
    return num >= 0 ? ' ' + s : s;
  }

  function _val(str) {
    const result = parseFloat(str);
    return isNaN(result) ? 0 : result;
  }

  // =========================================================================
  // EXTENDED MATH FUNCTIONS
  // =========================================================================

  function _acos(x) {
    return Math.acos(x);
  }

  function _asin(x) {
    return Math.asin(x);
  }

  function _atan2(y, x) {
    return Math.atan2(y, x);
  }

  function _fix(x) {
    // FIX truncates toward zero (like INT but for negatives)
    return x < 0 ? Math.ceil(x) : Math.floor(x);
  }

  function _sgn(x) {
    if (x > 0) return 1;
    if (x < 0) return -1;
    return 0;
  }

  function _int(x) {
    return Math.floor(x);
  }

  function _abs(x) {
    return Math.abs(x);
  }

  function _sqr(x) {
    return Math.sqrt(x);
  }

  function _log(x) {
    return Math.log(x);
  }

  function _exp(x) {
    return Math.exp(x);
  }

  function _sin(x) {
    return Math.sin(x);
  }

  function _cos(x) {
    return Math.cos(x);
  }

  function _tan(x) {
    return Math.tan(x);
  }

  function _atn(x) {
    return Math.atan(x);
  }

  // Seeded random number generator state
  let _rndSeed = Date.now() % 233280;

  function _randomize(seed) {
    _rndSeed = seed !== undefined ? seed % 233280 : Date.now() % 233280;
  }

  function _rnd(n) {
    // QBasic RND behavior:
    // n < 0: Uses n as new seed, returns consistent value
    // n = 0: Returns last random number (not implemented, returns new)
    // n > 0 or omitted: Returns next random number
    if (n !== undefined && n < 0) {
      _rndSeed = Math.abs(n) % 233280;
    }

    // Linear Congruential Generator (same as transpiler)
    _rndSeed = (_rndSeed * 9301 + 49297) % 233280;
    return _rndSeed / 233280;
  }

  // =========================================================================
  // SYSTEM FUNCTIONS
  // =========================================================================

  function _desktopWidth() {
    return window.screen.width * (window.devicePixelRatio || 1);
  }

  function _desktopHeight() {
    return window.screen.height * (window.devicePixelRatio || 1);
  }

  async function _clipboard$() {
    try {
      return await navigator.clipboard.readText();
    } catch {
      return '';
    }
  }

  async function _setClipboard(text) {
    try {
      await navigator.clipboard.writeText(String(text));
    } catch {
      console.error('Clipboard write failed');
    }
  }

  // =========================================================================
  // PRINT USING — QB64-compatible format string handler
  // =========================================================================

  // One number field: sign, `**` or `$$` in front, digits, `^^^^`, sign behind.
  const USING_NUMBER_RE =
    /^(\+?)(\*\*\$|\*\*|\$\$)?([#,]*)(?:(\.)(#*))?(\^{4,5})?([+-]?)/;

  function _matchUsingField(format, index) {
    const text = format.slice(index);
    if (text[0] === '_') return { kind: 'literal', length: Math.min(2, text.length), text: text[1] ?? '_' };
    if (text[0] === '&') return { kind: 'string', length: 1 };
    if (text[0] === '!') return { kind: 'string', length: 1, width: 1 };
    const fixed = /^\\ *\\/.exec(text);
    if (fixed) return { kind: 'string', length: fixed[0].length, width: fixed[0].length };

    const match = USING_NUMBER_RE.exec(text);
    const [whole, plus, prefix = '', digits, point, decimals = '', exponent, trailing] = match;
    if (!prefix && !digits.includes('#') && !decimals) return null;
    if (digits.startsWith(',')) return null;
    return {
      kind: 'number',
      length: whole.length,
      plus: Boolean(plus),
      prefix,
      hasComma: digits.includes(','),
      // `**` and `$$` stand for digits too.
      integerWidth: prefix.length + digits.length,
      decimals: point ? decimals.length : -1,
      exponent: exponent ? exponent.length - 2 : 0,
      trailing: plus ? '' : trailing,
    };
  }

  /** Rounds like QB64: halves of the decimal number go away from zero. */
  function _usingDigits(value, decimals) {
    if (typeof value === 'bigint') return String(value) + (decimals ? '.' + '0'.repeat(decimals) : '');
    if (value >= 1e21) return BigInt(value).toString() + (decimals ? '.' + '0'.repeat(decimals) : '');
    const shifted = Number(`${Number(value.toPrecision(15))}e${decimals}`);
    if (!Number.isFinite(shifted) || shifted > 1e15) return value.toFixed(decimals);
    return Number(`${Math.round(shifted)}e-${decimals}`).toFixed(decimals);
  }

  function _formatUsingNumber(field, value) {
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
      digits = _usingDigits(Math.abs(number) / 10 ** power, decimals);
      if (digits.split('.')[0].replace(/^0$/, '').length > places) {
        power++;
        digits = _usingDigits(Math.abs(number) / 10 ** power, decimals);
      }
      exponent =
        (value?.exponentLetter || 'E') + (power < 0 ? '-' : '+') + String(Math.abs(power)).padStart(field.exponent, '0');
    } else {
      digits = _usingDigits(size64, decimals);
    }

    let [integer, fraction] = digits.split('.');
    if (field.hasComma) integer = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const width = field.integerWidth;
    const dollar = field.prefix.includes('$') ? '$' : '';
    // `.50` rather than `0.50` when there is no room for the zero.
    if (integer === '0' && decimals > 0 && (sign + dollar + integer).length > width) integer = '';

    // A sign asked for with `+` stays at the left edge of the field.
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

  function _printusing(format, ...values) {
    const fmt = String(format);
    let result = '';
    let next = 0;

    // The format starts over while there are values left.
    do {
      const before = next;
      for (let i = 0; i < fmt.length; ) {
        const field = _matchUsingField(fmt, i);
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
        if (field.kind === 'number') result += _formatUsingNumber(field, value);
        else {
          const text = String(value ?? '');
          result += field.width ? text.slice(0, field.width).padEnd(field.width) : text;
        }
      }
      if (next === before) break;
    } while (next < values.length);
    return result;
  }

  // =========================================================================
  // FILES OF THE PROGRAM - pictures, sounds and fonts next to the source file
  // =========================================================================

  const FILE_REQUEST_TIMEOUT_MS = 10000;
  const fileRequests = new Map();
  let nextFileRequest = 1;

  /** Sends a request to the extension; undefined when no answer comes. */
  function askExtension(type, name) {
    return new Promise((resolve) => {
      const id = nextFileRequest++;
      const finish = (data) => {
        fileRequests.delete(id);
        clearTimeout(timer);
        resolve(data);
      };
      const timer = setTimeout(finish, FILE_REQUEST_TIMEOUT_MS);
      fileRequests.set(id, finish);
      vscode.postMessage({ type, id, name: String(name) });
    });
  }

  /** Asks the extension for a file in the folder of the program; null without one. */
  async function readProgramFile(name) {
    const data = await askExtension('read_file', name);
    return typeof data === 'string' ? atob(data) : null;
  }

  // =========================================================================
  // RUN AND CHAIN OF ANOTHER PROGRAM
  // =========================================================================

  let commonValues = [];

  /** The values of COMMON for the program that starts after `startProgram`. */
  function startProgram({ code, name }, common, keepsScreen) {
    const id = runId;
    setTimeout(async () => {
      if (id !== runId) return; // the user started something else
      await resetRuntimeState({ keepsFiles: true, keepsScreen });
      commonValues = common;
      executeProgram(code, name, keepsScreen);
    }, 0);
  }

  /** The URL of a file: a web address, a file of the program, or one from the disk. */
  async function _assetUrl(name, type) {
    const text = String(name ?? '');
    if (/^(?:https?|data|blob):/i.test(text)) return text;
    const bytes = hasVfsFile(text) ? getVfsFile(text) : await readProgramFile(text);
    return bytes === null ? null : `data:${type};base64,${btoa(bytes)}`;
  }

  // =========================================================================
  // FONTS
  // =========================================================================

  const WINDOWS_FONTS = {
    arial: 'Arial', arialbd: 'bold Arial', cour: 'Courier New', courbd: 'bold Courier New', times: 'Times New Roman',
    timesbd: 'bold Times New Roman', verdana: 'Verdana', tahoma: 'Tahoma', consola: 'Consolas', calibri: 'Calibri',
    comic: 'Comic Sans MS', georgia: 'Georgia', impact: 'Impact', lucon: 'Lucida Console', segoeui: 'Segoe UI',
    trebuc: 'Trebuchet MS', leelawad: 'Leelawadee', leelawui: 'Leelawadee UI', cordia: 'Cordia New', angsa: 'Angsana New',
  };
  let nextFontFace = 1;

  const fontContext = () => document.createElement('canvas').getContext('2d', { willReadFrequently: true });

  /** The family of a font that this computer has, or null. */
  function installedFont(name) {
    const base = String(name).split(/[\\/]/).pop().replace(/\.\w+$/, '');
    const known = WINDOWS_FONTS[base.toLowerCase()] || base;
    const family = known.replace(/^bold /, '');
    const context = fontContext();
    const width = (font) => {
      context.font = `64px ${font}`;
      return context.measureText('mmmMMMiiilllWWW1234').width;
    };
    const isInstalled = ['monospace', 'serif'].some((other) => width(`"${family}", ${other}`) !== width(other));
    return isInstalled ? { family, isBold: known !== family } : null;
  }

  async function _loadFont(filename, size, options = '') {
    const height = Math.trunc(Number(size));
    if (!(height > 0)) throw runtimeFailure(5);
    const words = String(options).toUpperCase();
    let font = null;
    try {
      const url = await _assetUrl(filename, 'font/ttf');
      if (url) {
        font = { family: 'QBFont' + nextFontFace++, isBold: false };
        const face = new window.FontFace(font.family, `url(${url})`);
        document.fonts.add(await face.load());
      } else {
        font = installedFont(filename);
      }
    } catch (error) {
      console.warn('[Font] Failed to load:', filename, error);
      font = null;
    }
    if (!font) return 0;

    const style = [words.includes('ITALIC') && 'italic', (font.isBold || words.includes('BOLD')) && 'bold'];
    const css = (pixels) => `${style.filter(Boolean).join(' ')} ${pixels}px "${font.family}"`.trim();
    const context = fontContext();
    context.font = css(100);
    const box = context.measureText('Mg');
    const pixels = (height * 100) / (box.fontBoundingBoxAscent + box.fontBoundingBoxDescent);
    const baseline = Math.round((box.fontBoundingBoxAscent * pixels) / 100);
    context.font = css(pixels);
    const cell = words.includes('MONOSPACE') ? Math.ceil(context.measureText('W').width) : 0;
    const toText = (text) => toDisplayText(String(text));
    const measure = (text) => cell * text.length || Math.ceil(context.measureText(toText(text)).width);
    const rendered = new Map();
    const render = (text) => {
      if (rendered.has(text)) return rendered.get(text);
      const width = Math.max(1, measure(text));
      context.canvas.width = width;
      context.canvas.height = height;
      context.font = css(pixels);
      context.fillStyle = '#ffffff';
      if (cell) [...toText(text)].forEach((char, i) => context.fillText(char, i * cell, baseline));
      else context.fillText(toText(text), 0, baseline);
      if (words.includes('UNDERLINE')) context.fillRect(0, Math.min(height - 1, baseline + 1), width, 1);
      const { data } = context.getImageData(0, 0, width, height);
      const alpha = new Uint8Array(width * height);
      for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
      if (rendered.size > 500) rendered.clear();
      rendered.set(text, { width, height, alpha });
      return rendered.get(text);
    };
    return qbScreen.addFont({ width: cell, height, isSharp: words.includes('DONTBLEND'), render, measure });
  }

  // _UPRINTSTRING and its functions take text in UTF-8 (or 16, 32) bytes.
  function decodeUnicode(text, encoding = 0) {
    const bytes = Uint8Array.from(String(text), (char) => char.charCodeAt(0) & 255);
    const kind = Math.trunc(Number(encoding) || 0);
    if (kind === 0 || [...String(text)].some((char) => char > '\xff')) return toDisplayText(String(text));
    if (kind === 32) {
      const view = new DataView(bytes.buffer);
      return Array.from({ length: bytes.length >> 2 }, (_, i) => String.fromCodePoint(view.getUint32(i * 4, true) % 0x110000)).join('');
    }
    return new TextDecoder(kind === 16 ? 'utf-16le' : 'utf-8').decode(bytes);
  }

  function _uprintString(x, y, text, maxWidth, encoding, font, handle) {
    const oldFont = statements.getFont(handle);
    if (font !== undefined) statements.font(font, handle);
    let string = decodeUnicode(text, encoding);
    if (Number(maxWidth) > 0) {
      while (string && statements.printwidth(string, handle) > Number(maxWidth)) string = string.slice(0, -1);
    }
    statements.printstring(x, y, string, handle);
    if (font !== undefined) statements.font(oldFont, handle);
  }

  function _widthInFont(string, font) {
    if (font === undefined) return statements.printwidth(string);
    const oldFont = statements.getFont();
    statements.fontheight(font);
    statements.font(font);
    const width = statements.printwidth(string);
    statements.font(oldFont);
    return width;
  }

  const _uprintWidth = (text, encoding, font) => _widthInFont(decodeUnicode(text, encoding), font);

  /** _UCHARPOS(text$, positions(), ...): how many characters, and where each one starts. */
  function _ucharPos(text, positions, encoding, font) {
    const string = decodeUnicode(text, encoding);
    if (Array.isArray(positions)) {
      const first = Number(Object.keys(positions)[0]) || 0;
      for (let i = 0; i <= string.length && first + i < positions.length; i++) {
        positions[first + i] = _widthInFont(string.slice(0, i), font);
      }
    }
    return string.length;
  }

  // =========================================================================
  // NEW RUNTIME FUNCTIONS - Additional QBasic/QB64 Commands
  // =========================================================================

  function _command$() {
    return '';
  }

  function _environ$(_key) {
    return '';
  }

  function _normalizeByte(value) {
    return Math.trunc(Number(value) || 0) & 0xff;
  }

  function _normalizeWord(value) {
    return Math.trunc(Number(value) || 0) & 0xffff;
  }

  function _resolveMemoryAddress(addr) {
    const numeric = Math.trunc(Number(addr) || 0);
    const absolute = _defSegBase + numeric;
    if (absolute < 0) return 0;
    if (absolute >= _mainMemory.length) return _mainMemory.length - 1;
    return absolute;
  }

  function _coerceMemoryView(target) {
    if (target?.freed) {
      return new Uint8Array(0);
    }
    if (target?._qbasicMem && target.view instanceof Uint8Array) {
      return target.view;
    }
    if (target === undefined || target === null || target === 0) {
      return _mainMemory;
    }
    if (target instanceof Uint8Array) return target;
    if (ArrayBuffer.isView(target)) {
      return new Uint8Array(target.buffer, target.byteOffset, target.byteLength);
    }
    if (target instanceof ArrayBuffer) return new Uint8Array(target);
    if (target && target.buffer instanceof ArrayBuffer) {
      const byteOffset = Number(target.byteOffset) || 0;
      const byteLength = Number(target.byteLength) || target.buffer.byteLength;
      return new Uint8Array(target.buffer, byteOffset, byteLength);
    }
    return _mainMemory;
  }

  function _peek(addr) {
    return _mainMemory[_resolveMemoryAddress(addr)];
  }

  function _poke(addr, value) {
    _mainMemory[_resolveMemoryAddress(addr)] = _normalizeByte(value);
  }

  function _inp(port) {
    return _ioPorts[_normalizeWord(port)];
  }

  function _out(port, value) {
    const normalizedPort = _normalizeWord(port);
    _ioPorts[normalizedPort] = _normalizeByte(value);
    return _ioPorts[normalizedPort];
  }

  async function _wait(port, andMask, xorMask) {
    const normalizedPort = _normalizeWord(port);
    const andValue = _normalizeByte(andMask);
    const xorValue = _normalizeByte(xorMask);

    while (((_ioPorts[normalizedPort] ^ xorValue) & andValue) === 0) {
      await sleep(1);
    }
  }

  function _defSeg(segment) {
    if (segment === undefined || segment === null || segment === '') {
      _defSegBase = 0;
      return;
    }
    _defSegBase = Math.max(0, Math.trunc(Number(segment) || 0) << 4);
  }

  function _createMemBlock(view, metadata = {}) {
    const memView = _coerceMemoryView(view);
    return {
      _qbasicMem: true,
      view: memView,
      byteOffset: Number(metadata.byteOffset) || memView.byteOffset || 0,
      byteLength: Number(metadata.byteLength) || memView.length || 0,
      type: metadata.type || '_MEM',
      imageHandle: metadata.imageHandle ?? null,
      sync: typeof metadata.sync === 'function' ? metadata.sync : null,
      freed: false,
    };
  }

  // Shell stub
  async function _shell(cmd) {
    console.log('SHELL', cmd || '(interactive)', '- not supported in web');
    showError('SHELL command not available in web mode');
  }

  function _ensureRuntimeFavicon() {
    let link = /** @type {HTMLLinkElement|null} */ (
      document.querySelector('link[rel="icon"][data-qbasic-runtime="true"]')
    );
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      link.setAttribute('data-qbasic-runtime', 'true');
      document.head.appendChild(link);
    }
    return link;
  }

  function _screenMove(x, y) {
    if (!monitor) return;

    if (String(x).toUpperCase() === '_MIDDLE') {
      monitor.style.left = '0px';
      monitor.style.top = '0px';
      monitor.style.transform = 'translate3d(0, 0, 0)';
      monitor.dataset.screenMove = '_MIDDLE';
      return;
    }

    const offsetX = Math.trunc(Number(x) || 0);
    const offsetY = Math.trunc(Number(y) || 0);
    monitor.style.left = '0px';
    monitor.style.top = '0px';
    monitor.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
    monitor.dataset.screenMove = `${offsetX},${offsetY}`;
  }

  function _screenIcon(handle) {
    if (handle === undefined) return false;
    return _applyIconFromHandle(handle);
  }

  function _icon(handle) {
    if (handle === undefined) return false;
    return _applyIconFromHandle(handle);
  }

  function _memfree(mem) {
    if (mem && typeof mem === 'object') {
      mem.freed = true;
    }
  }

  function _memcopy(src, srcOff, bytes, dst, dstOff) {
    const sourceView = _coerceMemoryView(src);
    const destinationView = _coerceMemoryView(dst);
    const sourceOffset = Math.max(0, Math.trunc(Number(srcOff) || 0));
    const destinationOffset = Math.max(0, Math.trunc(Number(dstOff) || 0));
    const byteCount = Math.max(0, Math.trunc(Number(bytes) || 0));
    const safeCount = Math.min(
      byteCount,
      Math.max(0, sourceView.length - sourceOffset),
      Math.max(0, destinationView.length - destinationOffset),
    );

    if (safeCount <= 0) return;

    const sourceEnd = sourceOffset + safeCount;
    destinationView.set(sourceView.subarray(sourceOffset, sourceEnd), destinationOffset);
  }

  function _memfill(mem, off, bytes, val) {
    const view = _coerceMemoryView(mem);
    const offset = Math.max(0, Math.trunc(Number(off) || 0));
    const byteCount = Math.max(0, Math.trunc(Number(bytes) || 0));

    if (offset >= view.length || byteCount <= 0) return;

    view.fill(
      _normalizeByte(val),
      offset,
      Math.min(view.length, offset + byteCount),
    );
  }

  // =========================================================================
  // COMPATIBILITY LAYER
  // =========================================================================

  // Type Map for custom TYPE definitions
  let _typeMap = {};

  // Data statements support (QBJS compatibility)
  let _dataBulk = [];
  let _dataLabelMap = {};
  let _readCursorPosition = 0;

  // Halted flag for program control
  let _haltedFlag = false;
  let _runningFlag = false;

  // QB.start() - Initialize runtime (QBJS compatibility)
  function _start() {
    _haltedFlag = false;
    _runningFlag = true;
    _readCursorPosition = 0;
    _typeMap = {};
    _dataBulk = [];
    _dataLabelMap = {};
  }

  // QB.end() - End program (QBJS compatibility)
  function _end() {
    _runningFlag = false;
  }

  // QB.halt() - Halt execution (QBJS compatibility)
  function _halt() {
    _haltedFlag = true;
    _runningFlag = false;
  }

  // QB.halted() - Check if halted (QBJS compatibility)
  function _halted() {
    return _haltedFlag;
  }

  // QB.setData() - Set DATA statement values (QBJS compatibility)
  function _setData(data) {
    _dataBulk = Array.isArray(data) ? data : [];
    _readCursorPosition = 0;
  }

  // QB.setDataLabel() - Set DATA label position (QBJS compatibility)
  function _setDataLabel(label, index) {
    _dataLabelMap[String(label).toUpperCase()] = index;
  }

  // QB.setTypeMap() - Set type definitions (QBJS compatibility)
  function _setTypeMap(typeMap) {
    _typeMap = typeMap || {};
  }

  // QB.getTypeMap() - Get type definitions
  function _getTypeMap() {
    return _typeMap;
  }

  // Array helpers (QBJS compatibility)
  function _initArray(dimensions, defaultValue) {
    const result = { _dimensions: dimensions, _newObj: { value: defaultValue } };
    return result;
  }

  function _resizeArray(arr, dimensions, defaultValue, preserve) {
    if (!arr) return _initArray(dimensions, defaultValue);
    arr._dimensions = dimensions;
    if (!preserve) {
      // Clear existing values
      for (const key of Object.keys(arr)) {
        if (key !== '_dimensions' && key !== '_newObj') {
          delete arr[key];
        }
      }
    }
    return arr;
  }

  function _arrayValue(arr, indexes) {
    let value = arr;
    for (let i = 0; i < indexes.length; i++) {
      if (value[indexes[i]] === undefined) {
        if (i === indexes.length - 1) {
          value[indexes[i]] = JSON.parse(JSON.stringify(arr._newObj));
        } else {
          value[indexes[i]] = {};
        }
      }
      value = value[indexes[i]];
    }
    return value;
  }

  // Auto-limit for infinite loop prevention (QBJS compatibility)
  let _lastAutoLimit = Date.now();
  async function _autoLimit() {
    const now = Date.now();
    if (now - _lastAutoLimit > 1000) {
      await new Promise(r => setTimeout(r, 0));
      _lastAutoLimit = now;
    }
  }

  // READ statement implementation (QBJS compatibility)
  function _read(values) {
    for (let i = 0; i < values.length; i++) {
      if (_readCursorPosition < _dataBulk.length) {
        values[i] = _dataBulk[_readCursorPosition];
        _readCursorPosition++;
      }
    }
  }

  // RESTORE statement implementation (QBJS compatibility)
  function _restore(label) {
    if (label === undefined || label === '') {
      _readCursorPosition = 0;
    } else {
      const pos = _dataLabelMap[String(label).toUpperCase()];
      if (pos !== undefined) {
        _readCursorPosition = pos;
      }
    }
  }

  // Define type helper (QBJS compatibility)
  function _defineType(typeName, fields) {
    const result = function() {
      const obj = {};
      for (const [name, spec] of Object.entries(fields)) {
        if (spec.kind === 'string') {
          obj[name] = '';
        } else if (spec.kind === 'fixedString') {
          obj[name] = ' '.repeat(spec.length || 0);
        } else if (spec.kind === 'type') {
          obj[name] = (_typeMap[spec.typeName] || function(){ return {}; })();
        } else {
          obj[name] = 0;
        }
      }
      return obj;
    };
    _typeMap[typeName] = result;
    return result;
  }

  // Make array helper
  function _makeArray(initializer, ...dimensions) {
    const arr = [];
    if (dimensions.length === 1) {
      for (let i = 0; i <= dimensions[0]; i++) {
        arr.push(typeof initializer === 'function' ? initializer() : initializer);
      }
    } else if (dimensions.length === 2) {
      for (let i = 0; i <= dimensions[0]; i++) {
        arr[i] = [];
        for (let j = 0; j <= dimensions[1]; j++) {
          arr[i][j] = typeof initializer === 'function' ? initializer() : initializer;
        }
      }
    }
    return arr;
  }

  // Fixed string helper
  function _fixedString(value, length) {
    return String(value).padEnd(length).substring(0, length);
  }

  // UBound/LBound helpers (QBJS compatibility)
  function _ubound(arr, dimension) {
    if (!arr || !arr._dimensions) return 0;
    const dim = dimension === undefined ? 0 : dimension - 1;
    return arr._dimensions[dim] ? arr._dimensions[dim].u : 0;
  }

  function _lbound(arr, dimension) {
    if (!arr || !arr._dimensions) return 0;
    const dim = dimension === undefined ? 0 : dimension - 1;
    return arr._dimensions[dim] ? arr._dimensions[dim].l : 0;
  }

  // =========================================================================
  // EXTENDED MATH FUNCTIONS (QBJS/QB64 Compatibility)
  // =========================================================================

  function _pi(multiplier) {
    const m = multiplier === undefined ? 1 : Number(multiplier);
    return Math.PI * m;
  }

  function _acosh(x) {
    return Math.acosh(x);
  }

  function _asinh(x) {
    return Math.asinh(x);
  }

  function _atanh(x) {
    return Math.atanh(x);
  }

  function _sec(x) {
    const c = Math.cos(x);
    if (c === 0) return Infinity;
    return 1 / c;
  }

  function _csc(x) {
    const s = Math.sin(x);
    if (s === 0) return Infinity;
    return 1 / s;
  }

  function _cot(x) {
    const t = Math.tan(x);
    if (t === 0) return Infinity;
    return 1 / t;
  }

  function _sech(x) {
    return 1 / Math.cosh(x);
  }

  function _csch(x) {
    return 1 / Math.sinh(x);
  }

  function _coth(x) {
    return 1 / Math.tanh(x);
  }

  function _arccot(x) {
    return Math.atan(1 / x);
  }

  function _arcsec(x) {
    return Math.acos(1 / x);
  }

  function _arccsc(x) {
    return Math.asin(1 / x);
  }

  // =========================================================================
  // BIT OPERATIONS (QBJS/QB64 Compatibility)
  // =========================================================================

  function _readbit(value, bit) {
    const mask = 1 << bit;
    return (value & mask) !== 0 ? -1 : 0;
  }

  function _setbit(value, bit) {
    const mask = 1 << bit;
    return value | mask;
  }

  function _resetbit(value, bit) {
    const mask = 1 << bit;
    return value & ~mask;
  }

  function _togglebit(value, bit) {
    const mask = 1 << bit;
    return value ^ mask;
  }

  function _shl(value, shift) {
    return value << shift;
  }

  function _shr(value, shift) {
    return value >>> shift;
  }

  // =========================================================================
  // STRING FUNCTIONS (QBJS/QB64 Compatibility)
  // =========================================================================

  function _hex$(value) {
    return Math.floor(value).toString(16).toUpperCase();
  }

  function _oct$(value) {
    return Math.floor(value).toString(8).toUpperCase();
  }

  function _strcmp(str1, str2) {
    if (str1 === str2) return 0;
    return str1 > str2 ? 1 : -1;
  }

  function _stricmp(str1, str2) {
    const s1 = String(str1).toLowerCase();
    const s2 = String(str2).toLowerCase();
    if (s1 === s2) return 0;
    return s1 > s2 ? 1 : -1;
  }

  function _trimFull(value) {
    return String(value).trim();
  }

  // =========================================================================
  // TYPE CONVERSION FUNCTIONS (QBJS/QB64 Compatibility)
  // =========================================================================

  function _cvi(str) {
    const s = String(str);
    if (s.length < 2) return 0;
    return s.charCodeAt(0) | (s.charCodeAt(1) << 8);
  }

  function _cvl(str) {
    const s = String(str);
    if (s.length < 4) return 0;
    return s.charCodeAt(0) | (s.charCodeAt(1) << 8) | 
           (s.charCodeAt(2) << 16) | (s.charCodeAt(3) << 24);
  }

  function _mki$(num) {
    const n = Math.floor(num);
    return String.fromCharCode(n & 0xFF, (n >> 8) & 0xFF);
  }

  function _mkl$(num) {
    const n = Math.floor(num);
    return String.fromCharCode(n & 0xFF, (n >> 8) & 0xFF, 
                               (n >> 16) & 0xFF, (n >> 24) & 0xFF);
  }

  function _cdbl(value) {
    return Number(value);
  }

  function _cint(value) {
    const n = Number(value);
    if (n >= 0) return Math.floor(n + 0.5);
    return Math.ceil(n - 0.5);
  }

  function _clng(value) {
    return _cint(value);
  }

  function _csng(value) {
    return Number(value);
  }

  // =========================================================================
  // DEGREE/RADIAN/GRADIAN CONVERSIONS (QBJS/QB64 Compatibility)
  // =========================================================================

  function _d2g(degrees) {
    return degrees * (10 / 9);
  }

  function _d2r(degrees) {
    return degrees * (Math.PI / 180);
  }

  function _g2d(gradians) {
    return gradians * (9 / 10);
  }

  function _g2r(gradians) {
    return gradians * (9 / 10) * (Math.PI / 180);
  }

  function _r2d(radians) {
    return radians * (180 / Math.PI);
  }

  function _r2g(radians) {
    return radians * (180 / Math.PI) * (10 / 9);
  }

  // =========================================================================
  // SWAP STATEMENT (QBJS/QB64 Compatibility)
  // =========================================================================

  function _swap(values) {
    if (!Array.isArray(values) || values.length < 2) return;
    const temp = values[0];
    values[0] = values[1];
    values[1] = temp;
  }

  // =========================================================================
  // CHARACTER MAPPING - DOS CP437 to Unicode (QBJS Compatibility)
  // =========================================================================

  const _ucharMap = {};
  const _ccharMap = {};

  function _initCharMap() {
    _mapChar(1, 0x263A); _mapChar(2, 0x263B); _mapChar(3, 0x2665); _mapChar(4, 0x2666);
    _mapChar(5, 0x2663); _mapChar(6, 0x2660); _mapChar(7, 0x2022); _mapChar(8, 0x25D8);
    _mapChar(9, 0x25CB); _mapChar(11, 0x2642); _mapChar(12, 0x2640); _mapChar(13, 0x266A);
    _mapChar(14, 0x266B); _mapChar(15, 0x263C); _mapChar(16, 0x25BA); _mapChar(17, 0x25C4);
    _mapChar(18, 0x2195); _mapChar(19, 0x203C); _mapChar(20, 0x00B6); _mapChar(21, 0x00A7);
    _mapChar(22, 0x25AC); _mapChar(23, 0x21A8); _mapChar(24, 0x2191); _mapChar(25, 0x2193);
    _mapChar(26, 0x2192); _mapChar(27, 0x2190); _mapChar(28, 0x221F); _mapChar(29, 0x2194);
    _mapChar(30, 0x25B2); _mapChar(31, 0x25BC); _mapChar(127, 0x2302);
    _mapChar(128, 0x00C7); _mapChar(129, 0x00FC); _mapChar(130, 0x00E9); _mapChar(131, 0x00E2);
    _mapChar(132, 0x00E4); _mapChar(133, 0x00E0); _mapChar(134, 0x00E5); _mapChar(135, 0x00E7);
    _mapChar(136, 0x00EA); _mapChar(137, 0x00EB); _mapChar(138, 0x00E8); _mapChar(139, 0x00EF);
    _mapChar(140, 0x00EE); _mapChar(141, 0x00EC); _mapChar(142, 0x00C4); _mapChar(143, 0x00C5);
    _mapChar(144, 0x00C9); _mapChar(145, 0x00E6); _mapChar(146, 0x00C6); _mapChar(147, 0x00F4);
    _mapChar(148, 0x00F6); _mapChar(149, 0x00F2); _mapChar(150, 0x00FB); _mapChar(151, 0x00F9);
    _mapChar(152, 0x00FF); _mapChar(153, 0x00D6); _mapChar(154, 0x00DC); _mapChar(155, 0x00A2);
    _mapChar(156, 0x00A3); _mapChar(157, 0x00A5); _mapChar(158, 0x20A7); _mapChar(159, 0x0192);
    _mapChar(160, 0x00E1); _mapChar(161, 0x00ED); _mapChar(162, 0x00F3); _mapChar(163, 0x00FA);
    _mapChar(164, 0x00F1); _mapChar(165, 0x00D1); _mapChar(166, 0x00AA); _mapChar(167, 0x00BA);
    _mapChar(168, 0x00BF); _mapChar(169, 0x2310); _mapChar(170, 0x00AC); _mapChar(171, 0x00BD);
    _mapChar(172, 0x00BC); _mapChar(173, 0x00A1); _mapChar(174, 0x00AB); _mapChar(175, 0x00BB);
    _mapChar(176, 0x2591); _mapChar(177, 0x2592); _mapChar(178, 0x2593); _mapChar(179, 0x2502);
    _mapChar(180, 0x2524); _mapChar(181, 0x2561); _mapChar(182, 0x2562); _mapChar(183, 0x2556);
    _mapChar(184, 0x2555); _mapChar(185, 0x2563); _mapChar(186, 0x2551); _mapChar(187, 0x2557);
    _mapChar(188, 0x255D); _mapChar(189, 0x255C); _mapChar(190, 0x255B); _mapChar(191, 0x2510);
    _mapChar(192, 0x2514); _mapChar(193, 0x2534); _mapChar(194, 0x252C); _mapChar(195, 0x251C);
    _mapChar(196, 0x2500); _mapChar(197, 0x253C); _mapChar(198, 0x255E); _mapChar(199, 0x255F);
    _mapChar(200, 0x255A); _mapChar(201, 0x2554); _mapChar(202, 0x2569); _mapChar(203, 0x2566);
    _mapChar(204, 0x2560); _mapChar(205, 0x2550); _mapChar(206, 0x256C); _mapChar(207, 0x2567);
    _mapChar(208, 0x2568); _mapChar(209, 0x2564); _mapChar(210, 0x2565); _mapChar(211, 0x2559);
    _mapChar(212, 0x2558); _mapChar(213, 0x2552); _mapChar(214, 0x2553); _mapChar(215, 0x256B);
    _mapChar(216, 0x256A); _mapChar(217, 0x2518); _mapChar(218, 0x250C); _mapChar(219, 0x2588);
    _mapChar(220, 0x2584); _mapChar(221, 0x258C); _mapChar(222, 0x2590); _mapChar(223, 0x2580);
    _mapChar(224, 0x03B1); _mapChar(225, 0x00DF); _mapChar(226, 0x0393); _mapChar(227, 0x03C0);
    _mapChar(228, 0x03A3); _mapChar(229, 0x03C3); _mapChar(230, 0x00B5); _mapChar(231, 0x03C4);
    _mapChar(232, 0x03A6); _mapChar(233, 0x0398); _mapChar(234, 0x03A9); _mapChar(235, 0x03B4);
    _mapChar(236, 0x221E); _mapChar(237, 0x03C6); _mapChar(238, 0x03B5); _mapChar(239, 0x2229);
    _mapChar(240, 0x2261); _mapChar(241, 0x00B1); _mapChar(242, 0x2265); _mapChar(243, 0x2264);
    _mapChar(244, 0x2320); _mapChar(245, 0x2321); _mapChar(246, 0x00F7); _mapChar(247, 0x2248);
    _mapChar(248, 0x00B0); _mapChar(249, 0x2219); _mapChar(250, 0x00B7); _mapChar(251, 0x221A);
    _mapChar(252, 0x207F); _mapChar(253, 0x00B2); _mapChar(254, 0x25A0); _mapChar(255, 0x00A0);
  }

  function _mapChar(ccode, ucode) {
    _ucharMap[ccode] = ucode;
    _ccharMap[ucode] = ccode;
  }

  function _convertToUTF(str) {
    let result = '';
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      const uc = _ucharMap[c];
      result += String.fromCharCode(uc !== undefined ? uc : c);
    }
    return result;
  }

  function _convertTo437(str) {
    let result = '';
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      const cc = _ccharMap[c];
      result += String.fromCharCode(cc !== undefined ? cc : c);
    }
    return result;
  }

  // Initialize character mapping
  _initCharMap();

  // =========================================================================
  // MOUSE HANDLER
  // =========================================================================

  // What the program sees; _MOUSEINPUT moves on to the next message.
  const mouse = { x: 0, y: 0, buttons: 0, wheel: 0, movementX: 0, movementY: 0 };
  const MAX_MOUSE_MESSAGES = 512;
  let mouseMessages = [];
  let isMouseHidden = false;
  let liveMouseButtons = 0;

  const MOUSE_MASKS = [1, 4, 2]; // JS button (left, middle, right) -> QB mask

  /** The place of the mouse on the screen of the program. */
  function mousePosition(event) {
    if (!isOnCanvas()) {
      const rect = screen.getBoundingClientRect();
      const { width, height } = qbScreen.shown;
      return [
        Math.min(width, Math.max(1, Math.floor((event.clientX - rect.left) / 9) + 1)),
        Math.min(height, Math.max(1, Math.floor((event.clientY - rect.top) / 23.4) + 1)),
      ];
    }
    // The picture keeps its shape, so there can be a border around it.
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height) || 1;
    const left = rect.left + (rect.width - canvas.width * scale) / 2;
    const top = rect.top + (rect.height - canvas.height * scale) / 2;
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((event.clientX - left) / scale)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((event.clientY - top) / scale)));
    if (!qbScreen.shown.isText) return [x, y];
    const { width, height } = qbScreen.shown;
    return [Math.floor((x * width) / canvas.width) + 1, Math.floor((y * height) / canvas.height) + 1];
  }

  function addMouseMessage(event, wheel = 0) {
    const [x, y] = mousePosition(event);
    const message = {
      x, y, wheel, buttons: liveMouseButtons, movementX: event.movementX || 0, movementY: event.movementY || 0,
    };
    const last = mouseMessages[mouseMessages.length - 1];
    if (last && last.buttons === message.buttons && !last.wheel && !wheel) {
      // Moves in a row are one message.
      message.movementX += last.movementX;
      message.movementY += last.movementY;
      mouseMessages[mouseMessages.length - 1] = message;
    } else if (mouseMessages.length < MAX_MOUSE_MESSAGES) {
      mouseMessages.push(message);
    }
  }

  document.addEventListener('mousemove', (event) => addMouseMessage(event), { passive: true });

  document.addEventListener(
    'mousedown',
    (event) => {
      liveMouseButtons |= MOUSE_MASKS[event.button] || 0;
      addMouseMessage(event);
    },
    { passive: true },
  );

  document.addEventListener(
    'mouseup',
    (event) => {
      liveMouseButtons &= ~(MOUSE_MASKS[event.button] || 0);
      addMouseMessage(event);
    },
    { passive: true },
  );

  document.addEventListener('contextmenu', (event) => event.preventDefault());

  function _mouseInput() {
    const message = mouseMessages.shift();
    if (!message) return 0;
    Object.assign(mouse, message, {
      wheel: mouse.wheel + message.wheel,
      movementX: mouse.movementX + message.movementX,
      movementY: mouse.movementY + message.movementY,
    });
    return -1;
  }

  function takeMouse(name) {
    const value = mouse[name];
    mouse[name] = 0;
    return value;
  }

  function setCursorStyle(style) {
    document.body.style.cursor = style;
    if (canvas) canvas.style.cursor = style;
  }

  function _mouseHide() {
    isMouseHidden = true;
    setCursorStyle('none');
  }

  const CURSOR_STYLES = {
    DEFAULT: 'default', LINK: 'pointer', TEXT: 'text', CROSSHAIR: 'crosshair', VERTICAL: 'ns-resize',
    HORIZONTAL: 'ew-resize', TOPLEFT_BOTTOMRIGHT: 'nwse-resize', TOPRIGHT_BOTTOMLEFT: 'nesw-resize',
  };

  function _mouseShow(style) {
    isMouseHidden = false;
    setCursorStyle(CURSOR_STYLES[String(style || 'default').toUpperCase()] || style);
  }

  /** _MOUSECURSOR: a picture as the mouse pointer. */
  function _mouseCursor(handle, x = 0, y = 0) {
    isMouseHidden = false;
    setCursorStyle(`url(${toCanvas(handle).toDataURL('image/png')}) ${Number(x) || 0} ${Number(y) || 0}, default`);
  }

  // Mouse wheel event - passive for better performance
  document.addEventListener('wheel', (event) => addMouseMessage(event, Math.sign(event.deltaY)), {
    passive: true,
  });

  // Global click handler to maintain focus on input fields
  document.addEventListener('click', () => {
    const activeInput = /** @type {HTMLInputElement|null} */ (
      document.querySelector('input.cmd-input')
    );
    if (activeInput && document.activeElement !== activeInput) {
      activeInput.focus();
    }
  });

  // Re-focus input when the webview regains focus from VSCode
  window.addEventListener('focus', () => {
    const activeInput = /** @type {HTMLInputElement|null} */ (
      document.querySelector('input.cmd-input')
    );
    if (activeInput) {
      activeInput.focus();
    }
  });

  // A key that goes up in another window is not seen here.
  window.addEventListener('blur', () => {
    keysDown.clear();
    liveMouseButtons = 0;
  });

  window.addEventListener('dragover', (event) => {
    if (!acceptFileDropEnabled) return;
    event.preventDefault();
  });

  window.addEventListener('drop', async (event) => {
    if (!acceptFileDropEnabled) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer?.files || []);
    // The program can open what was dropped by its name.
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      setVfsFile(file.name, text);
    }
    droppedFiles = files.map((file) => file.name || '');
  });

  // =========================================================================
  // ADVANCED KEYBOARD HANDLER
  // =========================================================================

  const keysDown = new Set(); // codes of _KEYDOWN
  const keyHitBuffer = [];
  /** Keys for INKEY$: what it returns, the scan code, and the flags of KEY n. */
  const keyQueue = [];
  /** Counts the keys, for SLEEP. */
  let keyPresses = 0;
  const MAX_KEY_BUFFER_SIZE = 256; // Limit buffer size to prevent memory bloat

  // [scan code, second byte of INKEY$ with nothing, Shift, Ctrl, Alt]
  const EXTENDED_KEYS = {
    Home: [71, 71, 71, 119, 151], ArrowUp: [72, 72, 72, 141, 152], PageUp: [73, 73, 73, 132, 153],
    ArrowLeft: [75, 75, 75, 115, 155], ArrowRight: [77, 77, 77, 116, 157], End: [79, 79, 79, 117, 159],
    ArrowDown: [80, 80, 80, 145, 160], PageDown: [81, 81, 81, 118, 161], Insert: [82, 82, 82, 146, 162],
    Delete: [83, 83, 83, 147, 163],
    ...Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`F${i + 1}`, [59 + i, 59 + i, 84 + i, 94 + i, 104 + i]]),
    ),
    F11: [133, 133, 135, 137, 139],
    F12: [134, 134, 136, 138, 140],
  };
  const PLAIN_KEYS = { Enter: '\r', Escape: '\x1b', Backspace: '\b', Tab: '\t' };
  const HOLD_KEYS = {
    ShiftRight: 100303, ShiftLeft: 100304, ControlRight: 100305, ControlLeft: 100306, AltRight: 100307, AltLeft: 100308,
    MetaRight: 100309, MetaLeft: 100310, NumLock: 100300, CapsLock: 100301, ScrollLock: 100302, Pause: 100019,
  };
  const SCAN_ROWS = [
    [1, 'Escape Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal Backspace'],
    [15, 'Tab KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight Enter ControlLeft'],
    [30, 'KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote Backquote ShiftLeft Backslash'],
    [44, 'KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash ShiftRight NumpadMultiply AltLeft Space CapsLock'],
  ];
  const SCAN_CODES = Object.fromEntries(
    SCAN_ROWS.flatMap(([first, names]) => String(names).split(' ').map((name, i) => [name, Number(first) + i])),
  );
  const lockStates = { CapsLock: false, NumLock: false, ScrollLock: false };

  const scanCodeOf = (event) => EXTENDED_KEYS[event.key]?.[0] ?? SCAN_CODES[event.code] ?? 0;

  /** What INKEY$ returns for a key; empty for Shift and its like. */
  function inkeyText(event) {
    const extended = EXTENDED_KEYS[event.key];
    if (extended) {
      const column = event.altKey ? 4 : event.ctrlKey ? 3 : event.shiftKey ? 2 : 1;
      return '\0' + String.fromCharCode(extended[column]);
    }
    if (event.key === 'Tab' && event.shiftKey) return '\0\x0f';
    if (event.key === 'Backspace' && event.ctrlKey) return '\x7f';
    if (PLAIN_KEYS[event.key]) return PLAIN_KEYS[event.key];
    if (event.key.length !== 1) return '';
    const isAltGr = event.ctrlKey && event.altKey;
    if (event.altKey && !isAltGr) {
      const digit = /^Digit(\d)$/.exec(event.code);
      const scan = digit ? 119 + (Number(digit[1]) || 10) : SCAN_CODES[event.code];
      return scan ? '\0' + String.fromCharCode(scan) : '';
    }
    if (event.ctrlKey && !isAltGr) {
      return /^[a-z]$/i.test(event.key) ? String.fromCharCode(event.key.toUpperCase().charCodeAt(0) - 64) : '';
    }
    return usesLatinText ? event.key : _convertTo437(event.key);
  }

  /** The code of _KEYHIT and _KEYDOWN. */
  function keyCodeOf(event) {
    if (HOLD_KEYS[event.code]) return HOLD_KEYS[event.code];
    if (EXTENDED_KEYS[event.key]) return EXTENDED_KEYS[event.key][0] * 256;
    if (PLAIN_KEYS[event.key]) return PLAIN_KEYS[event.key].charCodeAt(0);
    return event.key.length === 1 ? _convertTo437(event.key).charCodeAt(0) : 0;
  }

  const isTyping = (event) => event.target?.classList?.contains('cmd-input') || event.target?.closest?.('.qb-dialog');

  // Before the field of INPUT: its Enter must not end the SLEEP after it.
  // INP(&H60): the scan codes of the keys, 128 more when one goes up.
  const scanEvents = [129];
  function addScanEvent(event, isUp) {
    const scan = scanCodeOf(event);
    const value = isUp ? scan + 128 : scan;
    if (scan === 0 || scan > 127 || scanEvents[scanEvents.length - 1] === value) return;
    if (scanEvents.length === 256) scanEvents.shift();
    scanEvents.push(value);
  }

  document.addEventListener('keydown', () => keyPresses++, true);
  document.addEventListener('keydown', (event) => {
    for (const name of Object.keys(lockStates)) lockStates[name] = Boolean(event.getModifierState?.(name));
    // INPUT and the dialogs take their keys themselves.
    if (isTyping(event)) return;
    addScanEvent(event, false);
    const code = keyCodeOf(event);
    if (code) {
      keysDown.add(code);
      if (keyHitBuffer.length < MAX_KEY_BUFFER_SIZE) keyHitBuffer.push(code);
    }
    const text = inkeyText(event);
    if (keyQueue.length < MAX_KEY_BUFFER_SIZE) {
      const flags = (event.shiftKey ? 3 : 0) | (event.ctrlKey ? 4 : 0) | (event.altKey ? 8 : 0);
      keyQueue.push({ text, scan: scanCodeOf(event), flags });
    }

    // Prevent default for arrow keys and other game keys to avoid scrolling
    if (EXTENDED_KEYS[event.key]?.[0] > 70 || [' ', 'Tab', 'Backspace'].includes(event.key)) {
      event.preventDefault();
    }
  });

  document.addEventListener('keyup', (event) => {
    if (!isTyping(event)) addScanEvent(event, true);
    const code = keyCodeOf(event);
    if (!code) return;
    // Shift may have changed while the letter was down.
    const char = String.fromCharCode(code);
    for (const same of code < 256 ? [char.toLowerCase(), char.toUpperCase()] : []) keysDown.delete(same.charCodeAt(0));
    keysDown.delete(code);
    if (!isTyping(event) && keyHitBuffer.length < MAX_KEY_BUFFER_SIZE) keyHitBuffer.push(-code);
  });

  function inkey() {
    while (keyQueue.length > 0) {
      const { text } = keyQueue.shift();
      if (text) return text;
    }
    return '';
  }

  /** ON KEY: takes a key out of the queue, by its text or by its scan code. */
  function takeKey(text, flags) {
    const index = keyQueue.findIndex((key) => {
      if (flags === undefined) return key.text === text;
      const isShifted = (value) => (value & 3) !== 0;
      return (
        key.scan === text.charCodeAt(0) &&
        isShifted(key.flags) === isShifted(flags) &&
        (key.flags & 12) === (flags & 12)
      );
    });
    if (index < 0) return false;
    keyQueue.splice(index, 1);
    return true;
  }

  const _keyDown = (code) => (keysDown.has(Math.trunc(Number(code))) ? -1 : 0);
  const _keyHit = () => keyHitBuffer.shift() || 0;

  function _keyClear(buffer) {
    // 1: INKEY$ and INPUT, 2: _KEYHIT
    if (Number(buffer) !== 2) keyQueue.length = 0;
    if (Number(buffer) !== 1) keyHitBuffer.length = 0;
  }

  // =========================================================================
  // GAMEPADS
  // =========================================================================

  const pressedSince = new Set();
  const gamepad = (index) => navigator.getGamepads?.()[index] || null;

  /** STICK: 1 to 254, 127 in the middle. */
  function _stick(index) {
    const number = Math.trunc(Number(index) || 0);
    const value = gamepad(number >> 1)?.axes[number & 1] || 0;
    return Math.max(1, Math.min(254, Math.round(127 + value * 127)));
  }

  /** STRIG: odd is held now, even was pressed since the last call. */
  function _strig(index) {
    const number = Math.trunc(Number(index) || 0);
    const button = gamepad((number >> 1) & 1)?.buttons[number >> 2];
    const key = number | 1;
    if (number & 1) return button?.pressed ? -1 : 0;
    const wasPressed = pressedSince.has(key);
    if (button?.pressed) pressedSince.add(key);
    else pressedSince.delete(key);
    return button?.pressed && !wasPressed ? -1 : 0;
  }

  // _DEVICES: the keyboard, the mouse, and the gamepads.
  let deviceState = null;
  /** @returns {{ name: string, buttons: number, axes: number, wheels: number, pad?: Gamepad }[]} */
  const deviceList = () => [
    { name: '[KEYBOARD][BUTTON]', buttons: 512, axes: 0, wheels: 0 },
    { name: '[MOUSE][BUTTON][AXIS][WHEEL]', buttons: 3, axes: 2, wheels: 3 },
    ...[...(navigator.getGamepads?.() || [])].filter(Boolean).map((pad) => ({
      name: `[CONTROLLER][[NAME][${pad.id}]][BUTTON][AXIS]`, buttons: pad.buttons.length, axes: pad.axes.length, wheels: 0, pad,
    })),
  ];
  const deviceOf = (number) => {
    const device = deviceList()[Math.trunc(Number(number)) - 1];
    if (!device) throw runtimeFailure(5);
    return device;
  };
  const deviceButtons = (device, number) => {
    if (device.pad) return device.pad.buttons.map((button) => button.pressed);
    if (number === 2) return [1, 4, 2].map((mask) => (liveMouseButtons & mask) !== 0);
    return Array.from({ length: 512 }, (_, i) => keysDown.has(i));
  };

  /** _DEVICEINPUT: the number of a device whose buttons or axes changed. */
  function _deviceInput(wanted) {
    const devices = deviceList();
    const now = devices.map((device, i) => ({
      buttons: deviceButtons(device, i + 1),
      axes: device.pad ? [...device.pad.axes] : i === 1 ? mouseAxes() : [],
    }));
    deviceState ||= { current: now, before: now };
    const isChanged = (state, i) => JSON.stringify(state) !== JSON.stringify(deviceState.current[i]);
    const index = wanted === undefined ? now.findIndex(isChanged) : Math.trunc(Number(wanted)) - 1;
    if (index < 0 || !now[index] || !isChanged(now[index], index)) return 0;
    const current = [...deviceState.current];
    const before = [...deviceState.current];
    current[index] = now[index];
    deviceState = { current, before, device: index };
    return wanted === undefined ? index + 1 : -1;
  }
  const mouseAxes = () => {
    const last = mouseMessages[mouseMessages.length - 1] || mouse;
    const { width, height } = qbScreen.shown;
    return [(last.x / width) * 2 - 1, (last.y / height) * 2 - 1];
  };
  const activeDevice = () => deviceState?.device ?? 0;
  const deviceFunctions = {
    devices: () => deviceList().length,
    device: (number) => deviceOf(number ?? activeDevice() + 1).name,
    deviceinput: _deviceInput,
    lastbutton: (number) => deviceOf(number ?? activeDevice() + 1).buttons,
    lastaxis: (number) => deviceOf(number ?? activeDevice() + 1).axes,
    lastwheel: (number) => deviceOf(number ?? activeDevice() + 1).wheels,
    // The parser passes (device, number) or only the number.
    button: (device, number = device) => (deviceState?.current[activeDevice()].buttons[number - 1] ? -1 : 0),
    buttonchange(device, number = device) {
      if (!deviceState) return 0;
      const read = (state) => Number(Boolean(state[activeDevice()].buttons[number - 1]));
      return read(deviceState.before) - read(deviceState.current);
    },
    axis: (device, number = device) => deviceState?.current[activeDevice()].axes[number - 1] || 0,
  };

  // =========================================================================
  // PICTURES
  // =========================================================================

  async function _loadImage(name, mode) {
    const url = await _assetUrl(name, 'image/png');
    if (!url) return -1;
    return new Promise((resolve) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        const { width, height } = image;
        const context = document.createElement('canvas').getContext('2d');
        context.canvas.width = width;
        context.canvas.height = height;
        context.drawImage(image, 0, 0);
        resolve(qbScreen.addImage(width, height, context.getImageData(0, 0, width, height).data, mode));
      };
      image.onerror = () => resolve(-1);
      image.src = url;
    });
  }

  /** An image of the program on a canvas of its own. */
  function toCanvas(handle) {
    const { width, height, bytes } = qbScreen.toBytes(handle);
    const context = document.createElement('canvas').getContext('2d');
    context.canvas.width = width;
    context.canvas.height = height;
    context.putImageData(new window.ImageData(bytes, width, height), 0, 0);
    return context.canvas;
  }

  function _saveImage(name, handle) {
    if (/\.bmp$/i.test(name)) {
      setVfsFile(String(name), Array.from(qbScreen.toBmp(handle), (byte) => String.fromCharCode(byte)).join(''));
      return;
    }
    const type = /\.jpe?g$/i.test(name) ? 'image/jpeg' : 'image/png';
    const file = /\.\w+$/.test(name) ? String(name) : `${name}.png`;
    setVfsFile(file, atob(toCanvas(handle).toDataURL(type).split(',')[1]));
  }

  function _setClipboardImage(handle) {
    toCanvas(handle).toBlob((blob) => {
      navigator.clipboard?.write?.([new window.ClipboardItem({ 'image/png': blob })]).catch(() => {});
    });
  }

  /** _SCREENIMAGE: a webview cannot see the desktop, so this is the CRT itself. */
  function _screenImage() {
    const { width, height, bytes } = qbScreen.toBytes(0);
    return qbScreen.addImage(width, height, bytes);
  }

  function _applyIconFromHandle(handle) {
    const link = _ensureRuntimeFavicon();
    link.href = toCanvas(handle).toDataURL('image/png');
    return true;
  }

  // =========================================================================
  // ADVANCED SOUND HANDLING
  // =========================================================================

  const sounds = new Map();
  const MAX_SOUNDS = 32; // Limit number of loaded sounds
  let nextSoundId = 1;
  // Helper to enforce sound limit
  function _enforceSoundLimit() {
    if (sounds.size >= MAX_SOUNDS) {
      // Remove oldest sound (first entry)
      const oldestId = sounds.keys().next().value;
      const oldAudio = sounds.get(oldestId);
      if (oldAudio) {
        try {
          oldAudio.pause();
          oldAudio.removeAttribute('src');
          oldAudio.load();
        } catch (_e) {
          /* ignore */
        }
      }
      sounds.delete(oldestId);
      console.warn('[QBasic Runtime] Sound limit reached, oldest sound removed');
    }
  }

  function _getSoundHandle(sid) {
    return sounds.get(Number(sid));
  }

  function _normalizeSoundVolume(volume) {
    const numeric = Number(volume);
    if (!Number.isFinite(numeric)) return 1;
    if (numeric > 1) return Math.max(0, Math.min(1, numeric / 100));
    return Math.max(0, Math.min(1, numeric));
  }

  function _safePlayAudio(audio) {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {});
    }
  }

  async function _sndOpen(filename) {
    const url = await _assetUrl(filename, 'audio/mpeg');
    if (!url) return 0;
    return new Promise((resolve) => {
      _enforceSoundLimit(); // Ensure we don't exceed limit

      const audio = new Audio();
      audio.preload = 'auto';
      audio.volume = 1;

      // Use one-time event handlers
      const onReady = () => {
        audio.removeEventListener('canplaythrough', onReady);
        audio.removeEventListener('error', onError);
        const id = nextSoundId++;
        sounds.set(id, audio);
        resolve(id);
      };

      const onError = () => {
        audio.removeEventListener('canplaythrough', onReady);
        audio.removeEventListener('error', onError);
        resolve(0);
      };

      audio.addEventListener('canplaythrough', onReady, { once: true });
      audio.addEventListener('error', onError, { once: true });
      audio.src = url;
    });
  }

  function _sndPlay(sid) {
    const audio = _getSoundHandle(sid);
    if (audio) {
      prepareSamples(audio);
      audio.currentTime = 0;
      audio.loop = false;
      _safePlayAudio(audio);
    }
  }

  function _sndLoop(sid) {
    const audio = _getSoundHandle(sid);
    if (audio) {
      prepareSamples(audio);
      audio.currentTime = 0;
      audio.loop = true;
      _safePlayAudio(audio);
    }
  }

  async function _sndPlayFile(filename, volume) {
    const soundId = await _sndOpen(filename);
    if (!soundId) return 0;
    _sndVol(soundId, volume);
    _sndPlay(soundId);
    return soundId;
  }

  function _sndStop(sid) {
    const audio = _getSoundHandle(sid);
    if (!audio) return;
    audio.pause();
    try {
      audio.currentTime = 0;
    } catch (_e) {
      /* ignore */
    }
  }

  function _sndVol(sid, volume) {
    const audio = _getSoundHandle(sid);
    if (!audio) return 0;
    audio.volume = _normalizeSoundVolume(volume);
    return audio.volume;
  }

  function _sndPause(sid) {
    const audio = _getSoundHandle(sid);
    if (!audio) return;
    audio.pause();
  }

  function _sndSetPos(sid, position) {
    const audio = _getSoundHandle(sid);
    if (!audio) return 0;
    const seconds = Math.max(0, Number(position) || 0);
    try {
      audio.currentTime = seconds;
    } catch (_e) {
      /* ignore */
    }
    return Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  }

  function _sndGetPos(sid) {
    const audio = _getSoundHandle(sid);
    if (!audio) return 0;
    return Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  }

  function _sndLen(sid) {
    const audio = _getSoundHandle(sid);
    if (!audio) return 0;
    const samples = audio.qbSamples;
    if (samples) return samples.bytes.length / (samples.channels * samples.size * samples.rate);
    return Number.isFinite(audio.duration) ? audio.duration : 0;
  }

  function _sndPlaying(sid) {
    const audio = _getSoundHandle(sid);
    if (!audio) return 0;
    return !audio.paused && !audio.ended ? -1 : 0;
  }

  function _sndClose(sid) {
    const audio = _getSoundHandle(sid);
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      sounds.delete(sid);
    }
  }

  // Sound that the program computes: _SNDRAW, _SNDNEW and _MEMSOUND.
  const RAW_CHUNK_FRAMES = 1024;
  const rawSound = { left: [], right: [], playUntil: 0, handle: 0, timer: null };

  const _sndRate = () => soundSystem._ensureContext().sampleRate;

  function _sndOpenRaw() {
    rawSound.handle = nextSoundId++;
    return rawSound.handle;
  }

  function _sndRaw(left, right) {
    const limit = (value) => Math.max(-1, Math.min(1, Number(value) || 0));
    rawSound.left.push(limit(left));
    rawSound.right.push(limit(right ?? left));
    if (rawSound.left.length >= RAW_CHUNK_FRAMES) flushRawSound();
    else rawSound.timer ||= setTimeout(flushRawSound, 20);
  }

  /** _SNDRAWBATCH: a whole array of samples, at any rate. */
  function _sndRawBatch(samples, channels = 1, rate = _sndRate()) {
    const values = Array.from(samples).filter((value) => value !== undefined);
    const parts = Number(channels) === 2 ? 2 : 1;
    const step = Number(rate) / _sndRate();
    for (let at = 0; step > 0 && Math.trunc(at) * parts < values.length; at += step) {
      const frame = Math.trunc(at) * parts;
      _sndRaw(values[frame], values[frame + parts - 1]);
    }
  }

  /** _WAVE: how the notes of PLAY and SOUND sound. */
  function _wave(_channel, type) {
    /** @type {OscillatorType[]} */
    const shapes = ['square', 'sawtooth', 'triangle', 'sine'];
    soundSystem.type = shapes[Math.trunc(Number(type)) - 1] || 'square';
  }

  /** Plays what was queued, right after what plays now. */
  function flushRawSound() {
    clearTimeout(rawSound.timer);
    rawSound.timer = null;
    const frames = rawSound.left.length;
    if (frames === 0) return;
    const audio = soundSystem._ensureContext();
    const buffer = audio.createBuffer(2, frames, audio.sampleRate);
    buffer.getChannelData(0).set(rawSound.left);
    buffer.getChannelData(1).set(rawSound.right);
    rawSound.left.length = 0;
    rawSound.right.length = 0;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    const start = Math.max(audio.currentTime, rawSound.playUntil);
    source.start(start);
    rawSound.playUntil = start + buffer.duration;
  }

  function _sndRawLen() {
    if (rawSound.left.length === 0 && rawSound.playUntil === 0) return 0;
    const audio = soundSystem._ensureContext();
    return rawSound.left.length / audio.sampleRate + Math.max(0, rawSound.playUntil - audio.currentTime);
  }

  function _sndRawDone() {
    flushRawSound();
    return -1;
  }

  function addSound(audio) {
    _enforceSoundLimit();
    const id = nextSoundId++;
    sounds.set(id, audio);
    return id;
  }

  /** _SNDNEW(frames, channels, bits): a sound whose samples the program writes. */
  function _sndNew(frames, channels = 1, bits = 16) {
    const count = Math.trunc(Number(frames));
    const parts = Math.trunc(Number(channels));
    const size = Math.trunc(Number(bits)) / 8;
    if (!(count > 0) || ![1, 2].includes(parts) || ![1, 2, 4].includes(size)) throw runtimeFailure(5);
    const audio = new Audio();
    audio.qbSamples = { bytes: new Uint8Array(count * parts * size), channels: parts, size, rate: _sndRate(), isStale: true };
    return addSound(audio);
  }

  function _memSound(sid) {
    const samples = _getSoundHandle(sid)?.qbSamples;
    const view = samples?.bytes || new Uint8Array(0);
    const block = _createMemBlock(view, { byteLength: view.length, type: '_MEMSOUND' });
    const frame = samples ? samples.size * samples.channels : 0;
    return Object.assign(block, {
      SIZE: view.length, ELEMENTSIZE: frame, OFFSET: 0, TYPE: { 1: 1153, 2: 130, 4: 260 }[samples?.size] || 0,
      store: () => samples && (samples.isStale = true),
    });
  }

  /** Turns written samples into a WAV file that the browser can play. */
  function prepareSamples(audio) {
    const samples = audio.qbSamples;
    if (!samples?.isStale) return;
    samples.isStale = false;
    const { bytes, channels, size, rate } = samples;
    const head = new DataView(new ArrayBuffer(44));
    const word = (offset, text) => [...text].forEach((char, i) => head.setUint8(offset + i, char.charCodeAt(0)));
    word(0, 'RIFF');
    head.setUint32(4, 36 + bytes.length, true);
    word(8, 'WAVEfmt ');
    head.setUint32(16, 16, true);
    head.setUint16(20, size === 4 ? 3 : 1, true);
    head.setUint16(22, channels, true);
    head.setUint32(24, rate, true);
    head.setUint32(28, rate * channels * size, true);
    head.setUint16(32, channels * size, true);
    head.setUint16(34, size * 8, true);
    word(36, 'data');
    head.setUint32(40, bytes.length, true);
    if (audio.src) URL.revokeObjectURL(audio.src);
    audio.src = URL.createObjectURL(new Blob([head, bytes], { type: 'audio/wav' }));
  }

  function _sndCopy(sid) {
    const audio = _getSoundHandle(sid);
    if (!audio) return 0;
    prepareSamples(audio);
    const copy = new Audio(audio.src);
    copy.volume = audio.volume;
    return addSound(copy);
  }

  function _sndPlayCopy(sid, volume, x, y, z) {
    const copy = _sndCopy(sid);
    if (!copy) return;
    if (volume !== undefined) _sndVol(copy, volume);
    if (x !== undefined) _sndBal(copy, x, y, z);
    _getSoundHandle(copy).addEventListener('ended', () => sounds.delete(copy), { once: true });
    _sndPlay(copy);
  }

  function _sndPaused(sid) {
    const audio = _getSoundHandle(sid);
    return audio?.paused && !audio.ended && audio.currentTime > 0 ? -1 : 0;
  }

  /** _SNDLIMIT: the sound stops after so many seconds. */
  function _sndLimit(sid, seconds) {
    const audio = _getSoundHandle(sid);
    if (!audio) return;
    const limit = Number(seconds) || 0;
    if (audio.qbLimit) audio.removeEventListener('timeupdate', audio.qbLimit);
    audio.qbLimit = limit > 0 ? () => audio.currentTime >= limit && _sndStop(sid) : null;
    if (audio.qbLimit) audio.addEventListener('timeupdate', audio.qbLimit);
  }

  /** _SNDBAL: x is left and right, y and z are the distance. */
  function _sndBal(sid, x, y, z) {
    const audio = _getSoundHandle(sid);
    if (!audio) return 0;
    const pan = Math.max(-1, Math.min(1, Number(x) || 0));
    const context = soundSystem._ensureContext();
    if (!audio.qbPanner) {
      audio.qbPanner = context.createStereoPanner();
      audio.qbGain = context.createGain();
      context.createMediaElementSource(audio).connect(audio.qbPanner).connect(audio.qbGain).connect(context.destination);
    }
    audio.qbPanner.pan.value = pan;
    const distance = Math.hypot(Number(x) || 0, Number(y) || 0, Number(z) || 0);
    audio.qbGain.gain.value = distance > 1 ? 1 / distance : 1;
    return pan;
  }

  // The console is another window in QB64; here the CRT is both.
  function _console() {}

  function _consoletitle(title) {
    const normalized = normalizeCrtText(title);
    document.title = normalized || 'QBasic Nexus CRT';
  }

  function _consoleinput() {
    return inkey();
  }

  function _acceptFileDrop(enabled) {
    acceptFileDropEnabled = Boolean(enabled);
    if (monitor) {
      monitor.dataset.acceptFileDrop = acceptFileDropEnabled ? 'true' : 'false';
    }
  }

  function _totalDroppedFiles() {
    return droppedFiles.length;
  }

  function _droppedFile(index) {
    const idx = Math.max(0, Math.floor(Number(index) || 1) - 1);
    return droppedFiles[idx] || '';
  }

  function _finishDrop() {
    droppedFiles = [];
    return '';
  }

  function _screenHide() {
    if (monitor) {
      monitor.style.visibility = 'hidden';
    }
  }

  function _screenShow() {
    if (monitor) {
      monitor.style.visibility = 'visible';
    }
  }

  function _screenExists() {
    return monitor ? -1 : 0;
  }

  function _resize(mode) {
    resizeMode = String(mode ?? 'ON').toUpperCase();
    if (monitor) {
      monitor.dataset.resizeMode = resizeMode;
    }
  }

  function _resizeWidth() {
    return Math.max(
      1,
      Math.round(
        canvas?.clientWidth ||
          screen?.clientWidth ||
          monitor?.clientWidth ||
          window.innerWidth ||
          640,
      ),
    );
  }

  function _resizeHeight() {
    return Math.max(
      1,
      Math.round(
        canvas?.clientHeight ||
          screen?.clientHeight ||
          monitor?.clientHeight ||
          window.innerHeight ||
          400,
      ),
    );
  }

  function _openhost(protocol) {
    const id = nextNetworkHandle++;
    networkHandles.set(id, {
      mode: 'host',
      protocol: String(protocol ?? ''),
      connected: true,
      address: `host:${String(protocol ?? '').toLowerCase()}`,
    });
    return id;
  }

  function _openclient(protocol, address) {
    const id = nextNetworkHandle++;
    networkHandles.set(id, {
      mode: 'client',
      protocol: String(protocol ?? ''),
      connected: true,
      address: String(address ?? ''),
    });
    return id;
  }

  function _openconnection(handle) {
    const numericHandle = Number(handle);
    return networkHandles.has(numericHandle) ? numericHandle : -1;
  }

  function _connected(handle) {
    return networkHandles.get(Number(handle))?.connected ? -1 : 0;
  }

  function _connectionaddress(handle) {
    return networkHandles.get(Number(handle))?.address || '';
  }

  // =========================================================================
  // WINDOW, KEY LABELS, DIALOGS AND THE PRINTER
  // =========================================================================

  /** The handle that _DEST _CONSOLE uses; the CRT is the console here. */
  const CONSOLE_HANDLE = -10;
  const windowState = { fullscreen: 0, isSmooth: false, mayBeFullscreen: true, canBlink: true };

  const isOn = (value) => !['OFF', '_OFF', '0', 'false'].includes(String(value));

  /** _FULLSCREEN: 0 off, 1 stretched, 2 with square pixels. */
  function _fullscreen(mode = 2, smooth = undefined) {
    windowState.fullscreen = Math.trunc(Number(mode)) || 0;
    if (canvas) {
      canvas.style.objectFit = windowState.fullscreen === 1 ? 'fill' : 'contain';
      canvas.style.imageRendering = smooth ? 'auto' : 'pixelated';
    }
    windowState.isSmooth = Boolean(smooth);
    try {
      if (windowState.fullscreen === 0) document.exitFullscreen?.()?.catch?.(() => {});
      else if (windowState.mayBeFullscreen) document.documentElement.requestFullscreen?.()?.catch?.(() => {});
    } catch (_e) {
      console.warn('[Fullscreen] Not supported:', _e);
    }
  }

  /** KEY ON: the texts of F1 to F10 in the last row. */
  function _showKeys(texts) {
    const page = qbScreen.mainPage;
    if (!page.isText) return;
    const { row, column } = qbScreen.cursor();
    const { top, bottom } = page;
    const labels = (texts || []).slice(0, 10).map(([id, text]) => `${id}${String(text).slice(0, 6).padEnd(6)}`);
    page.bottom = page.height;
    statements.locate(page.height, 1);
    statements.print(labels.join(' ').slice(0, page.width - 1).padEnd(page.width - 1), false);
    Object.assign(page, { top, bottom });
    statements.locate(row, column);
    useCells();
  }

  function _lprint(line) {
    emitOutputChunk(`[LPRINT] ${toDisplayText(line)}${CRT_NEWLINE}`, { newline: true });
  }

  function makeElement(name, className, text = '') {
    const element = document.createElement(name);
    element.className = className;
    element.textContent = text;
    return element;
  }

  /** A message box or a prompt over the screen; resolves to the button or the text. */
  function _dialog({ kind, title, message, buttons = ['OK', 'Cancel'], value }) {
    return new Promise((resolve) => {
      const box = makeElement('div', 'qb-dialog');
      box.setAttribute('role', 'dialog');
      box.appendChild(makeElement('div', 'qb-dialog-title', toDisplayText(String(title ?? ''))));
      box.appendChild(makeElement('div', 'qb-dialog-text', toDisplayText(String(message ?? ''))));
      const field = kind === 'input' ? /** @type {HTMLInputElement} */ (makeElement('input', 'qb-dialog-input')) : null;
      if (field) {
        field.value = value;
        box.appendChild(field);
      }
      const finish = (answer) => {
        box.remove();
        resolve(field ? (answer === 'OK' ? field.value : '') : answer);
      };
      const row = makeElement('div', 'qb-dialog-buttons');
      for (const name of buttons) {
        const button = makeElement('button', 'qb-dialog-button', name);
        button.addEventListener('click', () => finish(name));
        row.appendChild(button);
        if (!field && name === value) setTimeout(() => button.focus());
      }
      box.appendChild(row);
      box.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') finish(buttons.includes('Cancel') ? 'Cancel' : buttons[buttons.length - 1]);
        else if (event.key === 'Enter' && field) finish('OK');
      });
      monitor.appendChild(box);
      field?.focus();
    });
  }

  function _notify(title, message) {
    const note = makeElement('div', 'qb-note', [title, message].filter(Boolean).map((text) => toDisplayText(String(text))).join('\n'));
    monitor.appendChild(note);
    setTimeout(() => note.remove(), 5000);
  }

  // What a webview has no way to do is accepted without an effect.
  const noEffect = () => {};
  const windowFunctions = {
    getFullscreen: () => windowState.fullscreen,
    getSmooth: () => (windowState.isSmooth ? -1 : 0),
    allowfullscreen: (mode) => void (windowState.mayBeFullscreen = isOn(mode)),
    blink: (mode) => void (windowState.canBlink = isOn(mode)),
    getBlink: () => (windowState.canBlink ? -1 : 0),
    screenx: () => window.screenX || 0,
    screeny: () => window.screenY || 0,
    windowhandle: () => 1,
    windowhasfocus: () => (document.hasFocus?.() ? -1 : 0),
    isScreenIcon: () => (document.hidden ? -1 : 0),
    isScreenHidden: () => (monitor?.style.visibility === 'hidden' ? -1 : 0),
    exitRequest: () => 0,
    getConsole: () => CONSOLE_HANDLE,
    desktoprefreshrate: () => 60,
    scaledwidth: () => Math.round(canvas?.clientWidth || _resizeWidth()),
    scaledheight: () => Math.round(canvas?.clientHeight || _resizeHeight()),
    getCapslock: () => (lockStates.CapsLock ? -1 : 0),
    getNumlock: () => (lockStates.NumLock ? -1 : 0),
    getScrolllock: () => (lockStates.ScrollLock ? -1 : 0),
    statuscode: () => 0,
    printimage: noEffect,
    screenprintText: noEffect,
    screenclick: noEffect,
    fps: noEffect,
    displayorder: noEffect,
    glrender: noEffect,
    midisoundbank: noEffect,
    setCapslock: noEffect,
    setNumlock: noEffect,
    setScrolllock: noEffect,
    consolefont: noEffect,
    consolecursor: noEffect,
    windowsizelimit: noEffect,
  };

  // =========================================================================
  // RGB COLOR FUNCTIONS
  // =========================================================================

  function _rgb32(r, g, b, a) {
    if (a === undefined) a = 255;
    return (
      (((a & 0xff) << 24) | ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)) >>> 0
    );
  }

  function _rgba32(r, g, b, a) {
    return _rgb32(r, g, b, a);
  }

  function _red32(rgb) {
    return (rgb >> 16) & 0xff;
  }

  function _green32(rgb) {
    return (rgb >> 8) & 0xff;
  }

  function _blue32(rgb) {
    return rgb & 0xff;
  }

  function _alpha32(rgb) {
    return (rgb >> 24) & 0xff;
  }

  // =========================================================================
  // PERFORMANCE CONTROLS
  // =========================================================================

  let _limitFps = 0;
  let lastFrameTime = 0;

  async function _limit(fps) {
    if (fps <= 0) return;

    const frameTime = 1000 / fps;
    const now = performance.now();
    const elapsed = now - lastFrameTime;

    if (elapsed < frameTime) {
      await sleep(frameTime - elapsed);
    }
    lastFrameTime = performance.now();
  }

  // =========================================================================
  // ADVANCED MATH FUNCTIONS
  // =========================================================================

  function _ceil(x) {
    return Math.ceil(x);
  }

  function _round(x) {
    return Math.round(x);
  }

  function _hypot(x, y) {
    return Math.hypot(x, y);
  }

  // d2r and r2d are defined in QBJS Compatibility section below

  // =========================================================================
  // EXPOSE RUNTIME API
  // =========================================================================

  window.runtime = {
    // Output
    error: reportRuntimeError,
    setSourceLine,
    runId: () => runId,

    // Everything that qbScreen.js draws, see there
    ...statements,
    print,
    cls,
    color,
    locate,
    screen: screenMode,
    width: onCells(statements.width),
    font: onCells(statements.font),
    printstring: onCells(statements.printstring),
    uprintstring: onCells(_uprintString),
    palette: onCells(statements.palette),
    paletteUsing: onCells(statements.paletteUsing),
    setPaletteColor: onCells(statements.setPaletteColor),
    pcopy: onCells(statements.pcopy),
    viewPrint: _viewPrint,
    dest: _dest,
    latintext: setLatinText,
    loadimage: _loadImage,
    saveimage: _saveImage,
    screenimage: _screenImage,
    clipboardimage: _setClipboardImage,
    getClipboardImage: () => -1,
    uprintwidth: _uprintWidth,
    ucharpos: _ucharPos,
    ufontheight: (font) => statements.fontheight(font),
    ulinespacing: (font) => statements.fontheight(font),

    // Mouse
    mouseinput: _mouseInput,
    mousex: () => mouse.x,
    mousey: () => mouse.y,
    mousebutton: (button) => (mouse.buttons & [0, 1, 2, 4][Math.trunc(Number(button) || 1)] ? -1 : 0),
    // INT 33h: text cells count as 8 x 8, and narrow modes as 640 wide.
    mousescale: () => (statements.screenInfo().isText ? [[8, 8], 0.5] : [[[1, 7, 13].includes(statements.screenInfo().mode) ? 2 : 1, 1], 0]),
    mousewheel: () => takeMouse('wheel'),
    mousemovementx: () => takeMouse('movementX'),
    mousemovementy: () => takeMouse('movementY'),
    mousecursor: _mouseCursor,
    mousehide: _mouseHide,
    getMouseHidden: () => (isMouseHidden ? -1 : 0),
    getMouseDisabled: () => 0,
    mouseshow: _mouseShow,

    // Advanced Keyboard
    keydown: _keyDown,
    keyhit: _keyHit,
    keyclear: _keyClear,
    keyPresses: () => keyPresses,
    takeKey,
    takeStrig: (index) => _strig(index & ~1) !== 0,
    stick: _stick,
    strig: _strig,
    ...deviceFunctions,
    ...windowFunctions,
    fullscreen: _fullscreen,
    showkeys: _showKeys,
    dialog: _dialog,
    notify: _notify,
    lprint: _lprint,
    getAcceptFileDrop: () => (acceptFileDropEnabled ? -1 : 0),
    readWholeFile: getVfsFile,
    writeWholeFile: setVfsFile,

    // VFS
    fileStore,

    // Input
    input,
    inkey$: inkey,

    // Sound
    beep: async () => await soundSystem.playSound(800, 200),
    sound: async (f, d) => await soundSystem.playSound(f, (d / 18.2) * 1000),
    play: async (cmd) => await soundSystem.play(cmd),

    // Advanced Sound
    sndopen: _sndOpen,
    sndplay: _sndPlay,
    sndloop: _sndLoop,
    sndplayfile: _sndPlayFile,
    sndstop: _sndStop,
    sndvol: _sndVol,
    sndpause: _sndPause,
    sndbal: _sndBal,
    sndsetpos: _sndSetPos,
    sndgetpos: _sndGetPos,
    sndlen: _sndLen,
    sndplaying: _sndPlaying,
    sndclose: _sndClose,
    sndopenraw: _sndOpenRaw,
    sndraw: _sndRaw,
    loadProgram: (name) => askExtension('load_program', name),
    startProgram,
    takeCommon: () => commonValues.shift(),
    sndrawbatch: _sndRawBatch,
    wave: _wave,
    sndrawlen: _sndRawLen,
    sndrate: _sndRate,
    sndnew: _sndNew,
    memsound: _memSound,
    sndcopy: _sndCopy,
    sndplaycopy: _sndPlayCopy,
    sndlimit: _sndLimit,
    sndpaused: _sndPaused,
    playCount: () => soundSystem.queued,
    sndrawdone: _sndRawDone,

    // RGB Color
    rgb32: _rgb32,
    rgba32: _rgba32,
    red32: _red32,
    green32: _green32,
    blue32: _blue32,
    alpha32: _alpha32,

    // Performance
    limit: _limit,

    // Advanced Math (existing)
    ceil: _ceil,
    round: _round,
    hypot: _hypot,
    d2r: _d2r,
    r2d: _r2d,

    // Extended Math
    acos: _acos,
    asin: _asin,
    atan2: _atan2,
    fix: _fix,
    sgn: _sgn,
    int: _int,
    abs: _abs,
    sqr: _sqr,
    log: _log,
    exp: _exp,
    sin: _sin,
    cos: _cos,
    tan: _tan,
    atn: _atn,
    rnd: _rnd,

    // String Functions
    left$: _left$,
    right$: _right$,
    mid$: _mid$,
    ltrim$: _ltrim$,
    rtrim$: _rtrim$,
    trim$: _trim$,
    instr: _instr,
    instrrev: _instrrev,
    ucase$: _ucase$,
    lcase$: _lcase$,
    string$: _string$,
    space$: _space$,
    asc: _asc,
    chr$: _chr$,
    len: _len,
    str$: _str$,
    val: _val,

    // System Functions
    desktopwidth: _desktopWidth,
    desktopheight: _desktopHeight,
    clipboard$: _clipboard$,
    clipboard: _setClipboard,
    console: _console,
    consoletitle: _consoletitle,
    consoleinput: _consoleinput,
    acceptfiledrop: _acceptFileDrop,
    totaldroppedfiles: _totalDroppedFiles,
    droppedfile: _droppedFile,
    finishdrop: _finishDrop,
    screenhide: _screenHide,
    screenshow: _screenShow,
    screenexists: _screenExists,
    resize: _resize,
    resizewidth: _resizeWidth,
    resizeheight: _resizeHeight,
    openhost: _openhost,
    openclient: _openclient,
    openconnection: _openconnection,
    connected: _connected,
    connectionaddress: _connectionaddress,

    // NEW: File system
    'command$': _command$,
    'environ$': _environ$,

    // NEW: Memory
    peek: _peek,
    poke: _poke,
    inp: _inp,
    out: _out,
    wait: _wait,
    readPort: (port) => {
      if (port !== 0x60) return statements.readPort(port);
      return scanEvents.length > 1 ? scanEvents.shift() : scanEvents[0];
    },
    writePort: statements.writePort,
    peekScreen: statements.peekScreen,
    pokeScreen(address, value) {
      statements.pokeScreen(address, value);
      if (qbScreen.mainPage.isText && address >= 0xb8000) useCells();
    },
    defseg: _defSeg,

    // NEW: Shell
    shell: _shell,

    // NEW: Window
    screenmove: _screenMove,
    screenicon: _screenIcon,
    icon: _icon,

    // NEW: Fonts
    loadfont: _loadFont,

    // NEW: PRINT USING
    printusing: _printusing,

    // NEW: WRITE # helpers

    // NEW: Memory operations
    memfree: _memfree,
    memcopy: _memcopy,
    memfill: _memfill,

  // QBJS Compatibility Layer
  start: _start,
  end: _end,
  halt: _halt,
  halted: _halted,
  setData: _setData,
  setDataLabel: _setDataLabel,
  setTypeMap: _setTypeMap,
  getTypeMap: _getTypeMap,
  initArray: _initArray,
  resizeArray: _resizeArray,
  arrayValue: _arrayValue,
  autoLimit: _autoLimit,
  read: _read,
  restore: _restore,
  defineType: _defineType,
  makeArray: _makeArray,
  fixedString: _fixedString,
  ubound: _ubound,
  lbound: _lbound,
  
  // Extended Math
  func__PI: _pi,
  func__Acos: _acos,
  func__Asin: _asin,
  func__Atan2: _atan2,
  func__Acosh: _acosh,
  func__Asinh: _asinh,
  func__Atanh: _atanh,
  func__Sec: _sec,
  func__Csc: _csc,
  func__Cot: _cot,
  func__Sech: _sech,
  func__Csch: _csch,
  func__Coth: _coth,
  func__Arccot: _arccot,
  func__Arcsec: _arcsec,
  func__Arccsc: _arccsc,
  
  // Bit Operations
  func__ReadBit: _readbit,
  func__SetBit: _setbit,
  func__ResetBit: _resetbit,
  func__ToggleBit: _togglebit,
  func__Shl: _shl,
  func__Shr: _shr,
  
  // Angle Conversions
  func__D2G: _d2g,
  func__D2R: _d2r,
  func__G2D: _g2d,
  func__G2R: _g2r,
  func__R2D: _r2d,
  func__R2G: _r2g,
  
  // String Functions
  func__Hex: _hex$,
  func__Oct: _oct$,
  func__Strcmp: _strcmp,
  func__Stricmp: _stricmp,
  func__Trim: _trimFull,
  
  // Type Conversion
  func_Cvi: _cvi,
  func_Cvl: _cvl,
  func_Mki: _mki$,
  func_Mkl: _mkl$,
  func_Cdbl: _cdbl,
  func_Cint: _cint,
  func_Clng: _clng,
  func_Csng: _csng,
  
  // Window Coordinate System
  sub_Window: _window,
  
  // Character Mapping
  convertToUTF: _convertToUTF,
  convertTo437: _convertTo437,
  
  // Utility
  sub_Swap: _swap,
  toInteger: (v) => { const r = parseInt(v); return isNaN(r) ? 0 : r; },
  toFloat: (v) => { const r = parseFloat(v); return isNaN(r) ? 0 : r; },
  toBoolean: (v) => v ? -1 : 0,
  
  // Graphics
  sub_Circle: statements.circle,
  sub_Line: statements.line,
  sub_PSet: statements.pset,
  sub_PReset: statements.preset,
  sub_Paint: statements.paint,
  func_Point: statements.point,

    // Time
    timer,
    date$: dateStr,
    time$: timeStr,
    sleep,
    delay,

    // State accessors
    get CSRLIN() {
      return qbScreen.cursor().row;
    },
    get POS() {
      return qbScreen.cursor().column;
    },
  };

  // =========================================================================
  // QUEST HUD
  // =========================================================================

  function updateQuestHud(visible, quest = null) {
    const hud = document.getElementById('quest-hud');
    const title = document.getElementById('quest-title');
    const desc = document.getElementById('quest-desc');

    if (!hud) return;

    hud.style.display = visible ? 'block' : 'none';
    if (quest) {
      title.textContent = normalizeCrtText(quest.title || 'OBJECTIVE');
      desc.textContent = normalizeCrtText(quest.objective || '');
    }
  }

  const chunkTransfer = {
    chunks: undefined,
    filename: '',
    nextChunkIdx: 0,
    totalChunks: 0,
  };

  function resetChunkTransfer() {
    chunkTransfer.chunks = undefined;
    chunkTransfer.filename = '';
    chunkTransfer.nextChunkIdx = 0;
    chunkTransfer.totalChunks = 0;
  }

  // Counts the programs, so that loops of an earlier one can stop.
  let runId = 0;

  async function resetRuntimeState({ keepsFiles = false, keepsScreen = false } = {}) {
    runId++;
    commonValues = [];
    // Stop all sounds and reset audio system
    soundSystem.reset();
    clearTimeout(rawSound.timer);
    Object.assign(rawSound, { left: [], right: [], playUntil: 0, handle: 0, timer: null });

    // Close all audio handles - properly release audio resources
    for (const [_id, audio] of sounds) {
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load(); // Reset audio element
      } catch (_e) {
        /* ignore */
      }
    }
    sounds.clear();
    nextSoundId = 1;

    if (!keepsFiles) {
      programFiles.clear();
      currentVfsDir = VFS_ROOT;
    }

    // Clear keyboard/mouse state
    keysDown.clear();
    keyHitBuffer.length = 0; // Faster than reassigning
    keyQueue.length = 0;
    mouseMessages = [];
    Object.assign(mouse, { x: 0, y: 0, buttons: 0, wheel: 0, movementX: 0, movementY: 0 });
    deviceState = null;
    pressedSince.clear();
    for (const element of document.querySelectorAll?.('.canvas-input, .qb-dialog, .qb-note') || []) element.remove();

    // Cancel any pending print batch
    if (printBatchTimer) {
      cancelAnimationFrame(printBatchTimer);
      printBatchTimer = null;
    }
    printBatch.clear();
    clearOutputEventBatch();

    // Clear and reset SpanPool
    SpanPool.clear();

    // Clear caches to free memory (they will repopulate on use)
    _glowCache.clear();
    resetChunkTransfer();

    // Clear screen - use textContent for faster DOM clear
    if (!keepsScreen) {
      screen.textContent = '';
      usesCells = false;
      usesLatinText = false;
      qbScreen.reset();
      showScreen();
      syncColors();
    }

    // Reset state
    currentSourceLine = 0;
    nextPromptId = 1;
    lastFrameTime = 0;
    _defSegBase = 0;
    _mainMemory.fill(0);
    _ioPorts.fill(0);
    acceptFileDropEnabled = false;
    droppedFiles = [];
    resizeMode = 'ON';
    nextNetworkHandle = 1;
    networkHandles.clear();
    if (monitor) {
      monitor.style.visibility = 'visible';
      monitor.dataset.acceptFileDrop = 'false';
      monitor.dataset.resizeMode = 'ON';
    }
    if (screen) screen.style.visibility = 'visible';
    if (canvas) canvas.style.visibility = 'visible';

    emitRuntimeEvent('clear', {
      reason: 'runtime_reset',
      sourceLine: 0,
    });
  }

  function executeProgram(code, filename, keepsScreen = false) {
    emitRuntimeEvent('run_start', {
      filename: filename || 'Program',
      sourceLine: 0,
    });
    // Only a note in the text layer: the screen of the program is still empty.
    if (!keepsScreen) {
      const banner = '▶ RUNNING: ' + (filename || 'Program') + CRT_NEWLINE + CRT_NEWLINE;
      queueOutputChunk(banner, { newline: true });
      showInTextLayer(banner);
    }

    try {
      const execution = (0, eval)(code);
      if (execution && typeof execution.catch === 'function') {
        execution.catch((err) => reportRuntimeError(err, err));
      }
    } catch (err) {
      reportRuntimeError(err, err);
    }
  }

  function failChunkTransfer(message) {
    resetChunkTransfer();
    reportRuntimeError(message);
  }

  // =========================================================================
  // MESSAGE HANDLER
  // =========================================================================

  window.addEventListener('message', async (event) => {
    const message = event.data;

    switch (message.type) {
      case 'execute':
        await resetRuntimeState();
        executeProgram(message.code, message.filename);
        break;

      case 'clear':
        cls();
        break;

      case 'file_data':
        fileRequests.get(message.id)?.(message.data);
        break;

      // ── Chunked transfer support (Phase 3.1) ─────────────────────
      case 'execute_start':
        // Begin receiving a large program in chunks
        chunkTransfer.chunks = [String(message.chunk || '')];
        chunkTransfer.filename = message.filename || '';
        chunkTransfer.nextChunkIdx = 1;
        chunkTransfer.totalChunks = Number(message.totalChunks) || 0;
        break;

      case 'execute_chunk':
        // Accumulate subsequent chunks
        if (!chunkTransfer.chunks) {
          failChunkTransfer('CRT chunk stream was not initialized.');
          break;
        }
        if (message.chunkIdx !== chunkTransfer.nextChunkIdx) {
          failChunkTransfer('CRT chunk stream arrived out of order.');
          break;
        }
        chunkTransfer.chunks.push(String(message.chunk || ''));
        chunkTransfer.nextChunkIdx++;
        break;

      case 'execute_end': {
        // Final chunk – assemble and execute
        if (!chunkTransfer.chunks) {
          failChunkTransfer('CRT chunk stream ended before it started.');
          break;
        }
        if (message.chunkIdx !== chunkTransfer.nextChunkIdx) {
          failChunkTransfer('CRT chunk stream finished out of order.');
          break;
        }
        if (
          chunkTransfer.totalChunks &&
          message.chunkIdx !== chunkTransfer.totalChunks - 1
        ) {
          failChunkTransfer('CRT chunk stream ended with an unexpected chunk count.');
          break;
        }

        chunkTransfer.chunks.push(String(message.chunk || ''));
        const assembledCode = chunkTransfer.chunks.join('');
        const assembledFilename = chunkTransfer.filename;
        resetChunkTransfer();

        await resetRuntimeState();
        executeProgram(assembledCode, assembledFilename);
        break;
      }

      case 'start_quest':
        updateQuestHud(true, message.quest);
        break;

      case 'quest_complete': {
        const desc = document.getElementById('quest-desc');
        if (desc) {
          desc.innerHTML =
            '<span style="color:#0f0">✅ MISSION COMPLETE!</span>';
        }
        break;
      }
    }
  });

  // =========================================================================
  // INITIALIZATION
  // =========================================================================

  console.log('[QBasic Nexus] Runtime loaded (Extended Edition)');
  vscode.postMessage({ type: 'ready' });

  // UX Hint for Audio Context
  function showActivationHint() {
    const hint = document.createElement('div');
    hint.id = 'activation-hint';
    hint.textContent = '🔊 CLICK SCREEN TO START';
    hint.style.cssText =
      'position:fixed;bottom:10px;right:10px;background:rgba(0,0,0,0.7);color:#0f0;padding:5px 10px;font-family:monospace;z-index:9999;border:1px solid #0f0;font-size:12px;pointer-events:none;transition:opacity 0.5s;';
    document.body.appendChild(hint);

    const removeHint = () => {
      hint.style.opacity = '0';
      setTimeout(() => {
        if (hint.parentNode) hint.parentNode.removeChild(hint);
      }, 500);
      document.removeEventListener('click', removeHint);
      document.removeEventListener('keydown', removeHint);
    };

    document.addEventListener('click', removeHint);
    document.addEventListener('keydown', removeHint);
  }
  showActivationHint();
})();
