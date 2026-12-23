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

  let cursorRow = 1;
  let cursorCol = 1;
  let fgColor = 7; // Light gray
  let bgColor = 0; // Black
  let keyBuffer = '';
  let currentSourceLine = 0;
  let nextPromptId = 1;
  let consoleEnabled = true;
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
  const fileHandles = {};
  let currentVfsDir = VFS_ROOT;
  const startVfsDir = VFS_ROOT;
  let dirSearchPattern = null;
  let dirSearchMatches = [];
  let dirSearchIndex = 0;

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

  function removeVfsFile(filename) {
    const normalized = normalizeVfsPath(filename);
    if (!normalized || !(normalized in vfs)) return false;

    delete vfs[normalized];
    _saveVFS();
    return true;
  }

  function listVfsFiles() {
    return Object.keys(vfs)
      .filter((name) => !name.startsWith(VFS_DIR_PREFIX))
      .sort((left, right) => left.localeCompare(right));
  }

  function listCurrentDirectoryVfsFiles(filespec) {
    const pattern = String(filespec ?? '*').trim() || '*';
    const regex = new RegExp(
      '^' +
        pattern
          .replace(/[.+^$()|[\]{}\\]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.') +
        '$',
      'i',
    );
    const prefix = currentVfsDir === VFS_ROOT ? VFS_ROOT : currentVfsDir + '/';

    return listVfsFiles()
      .filter((name) => name.startsWith(prefix))
      .map((name) => name.slice(prefix.length))
      .filter((name) => name.length > 0 && !name.includes('/'))
      .filter((name) => regex.test(name))
      .sort((left, right) => left.localeCompare(right));
  }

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
  const COLORS = [...DEFAULT_COLORS];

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

    async playSound(frequency, duration) {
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

        const actualDuration = duration * this.mode;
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
      // Track background promises for proper awaiting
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

          if (nowait || !this.foreground) {
            // Fire-and-forget or background mode - collect promises
            const soundPromise = this.playSound(freq, duration);
            backgroundPromises.push(soundPromise);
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

  function print(text, newline = true) {
    const rawContent = String(text);
    let content = '';
    const parts = rawContent.split('\\x01');
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 1) { // It's a marker
        const marker = parts[i];
        const type = marker[0];
        const val = parseInt(marker.substring(1), 10);
        if (type === 'S') {
          const spaces = Math.max(0, val);
          content += ' '.repeat(spaces);
          cursorCol += spaces;
        } else if (type === 'T') {
          if (val >= cursorCol) {
            const spaces = val - cursorCol;
            content += ' '.repeat(spaces);
            cursorCol += spaces;
          }
        } else if (type === 'Z') {
          const nextZone = Math.floor((cursorCol - 1) / 14) * 14 + 14 + 1;
          const spaces = nextZone - cursorCol;
          content += ' '.repeat(spaces);
          cursorCol += spaces;
        } else {
          content += marker;
        }
      } else {
        const str = normalizeCrtText(parts[i]);
        content += str;
        const lines = splitRenderedLines(str, { decodeEscapedControls: false });
        if (lines.length > 1) {
          cursorCol = lines[lines.length - 1].length + 1;
        } else {
          cursorCol += str.length;
        }
      }
    }

    if (newline) {
      cursorCol = 1;
    }
    const spanContent = newline ? appendCrtNewline(content, { decodeEscapedControls: false }) : content;

    const stats = printBatch.append(spanContent, fgColor, bgColor);
    queueOutputChunk(spanContent, { newline });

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

  function cls() {
    // Clear pending batch to avoid ghost text
    printBatch.clear();
    clearOutputEventBatch();
    if (printBatchTimer) {
      cancelAnimationFrame(printBatchTimer);
      printBatchTimer = null;
    }

    // Fast DOM clear - textContent is faster than removeChild loop
    screen.textContent = '';

    // Reset span pool asynchronously to avoid blocking
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(() => SpanPool.clear());
    } else {
      setTimeout(() => SpanPool.clear(), 0);
    }

    cursorRow = 1;
    cursorCol = 1;
    emitRuntimeEvent('clear', {
      reason: 'cls',
      sourceLine: 0,
    });

    if (ctx && canvas.style.display !== 'none') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  function locate(row, col) {
    cursorRow = row;
    cursorCol = col;
    // Note: True locate would require a character grid, simplified here
  }

  function color(fg, bg) {
    if (fg !== undefined) fgColor = _colorNumber(fg);
    const numericBg = Number(bg);
    if (bg !== undefined && Number.isFinite(numericBg)) {
      bgColor = _colorNumber(numericBg, 8);
    }
  }

  // =========================================================================
  // VIRTUAL FILE SYSTEM (VFS)
  // =========================================================================

  function normalizeFileAccess(mode, access) {
    const explicit =
      access === undefined || access === null
        ? ''
        : String(access).toUpperCase().trim();
    if (
      explicit === 'READ' ||
      explicit === 'WRITE' ||
      explicit === 'READ WRITE'
    ) {
      return explicit;
    }
    if (mode === 'INPUT') return 'READ';
    if (mode === 'OUTPUT' || mode === 'APPEND') return 'WRITE';
    return 'READ WRITE';
  }

  function assertFileReadable(fh) {
    if (!fh) throw new Error('File is not open.');
    if (fh.access === 'WRITE') {
      throw new Error('File is not open for reading.');
    }
  }

  function assertFileWritable(fh) {
    if (!fh) throw new Error('File is not open.');
    if (fh.access === 'READ') {
      throw new Error('File is not open for writing.');
    }
  }

  async function vfsOpen(filename, mode, filenum, recordLength, options) {
    const normalizedName = normalizeVfsPath(filename);
    mode = String(mode || 'INPUT').toUpperCase();
    const content = getVfsFile(normalizedName);

    fileHandles[filenum] = {
      filename: normalizedName,
      mode: mode,
      content: content,
      position: 0,
      recordLength: Math.max(0, Math.floor(Number(recordLength) || 0)),
      fields: null,
      access: normalizeFileAccess(mode, options?.access),
      shared: Boolean(options?.shared),
      lockMode:
        options?.lockMode === undefined || options?.lockMode === null
          ? null
          : String(options.lockMode),
    };

    if (mode === 'OUTPUT') {
      fileHandles[filenum].content = '';
      fileHandles[filenum].position = 0;
    } else if (mode === 'APPEND') {
      fileHandles[filenum].position = fileHandles[filenum].content.length;
    }
  }

  async function vfsClose(filenum) {
    const fh = fileHandles[filenum];
    if (fh) {
      if (
        fh.mode === 'OUTPUT' ||
        fh.mode === 'APPEND' ||
        fh.mode === 'BINARY' ||
        fh.mode === 'RANDOM'
      ) {
        setVfsFile(fh.filename, fh.content);
      }
      delete fileHandles[filenum];
    }
  }

  // Maximum VFS buffer size to prevent memory issues
  const _MAX_VFS_BUFFER_SIZE = 10 * 1024 * 1024; // 10MB limit

  // QB64 ends the lines of a file with CR LF on Windows, and LOF counts both.
  const FILE_NEWLINE = /^Win/.test(globalThis.navigator?.platform || '') ? '\r\n' : '\n';

  async function vfsPrint(filenum, text) {
    const fh = fileHandles[filenum];
    if (fh) {
      assertFileWritable(fh);
      const content = String(text ?? '');
      if (fh.content.length + content.length > _MAX_VFS_BUFFER_SIZE) {
        console.warn('[QBasic Runtime] VFS buffer limit reached');
        return;
      }
      fh.content =
        fh.content.slice(0, fh.position) +
        content +
        fh.content.slice(fh.position);
      fh.position += content.length;
    }
  }

  function vfsEof(filenum) {
    const fh = fileHandles[filenum];
    if (!fh) return true;
    return fh.position >= fh.content.length;
  }

  function vfsLof(filenum) {
    const fh = fileHandles[filenum];
    if (!fh) return 0;
    return fh.content.length;
  }

  function vfsLoc(filenum) {
    const fh = fileHandles[filenum];
    if (!fh) return 0;
    return fh.position;
  }

  function vfsFreeFile() {
    let candidate = 1;
    while (fileHandles[candidate]) candidate++;
    return candidate;
  }

  function resolveVfsOffset(fh, position) {
    if (position === undefined || position === null) {
      return Math.max(0, Math.floor(Number(fh.position) || 0));
    }

    const numeric = Math.max(1, Math.floor(Number(position) || 1));
    if (fh.mode === 'RANDOM' && fh.recordLength > 0) {
      return (numeric - 1) * fh.recordLength;
    }
    return numeric - 1;
  }

  function overwriteVfsData(fh, offset, data) {
    const start = Math.max(0, Math.floor(Number(offset) || 0));
    const payload = String(data ?? '');

    if (start > fh.content.length) {
      fh.content += ' '.repeat(start - fh.content.length) + payload;
      return;
    }

    fh.content =
      fh.content.slice(0, start) +
      payload +
      fh.content.slice(start + payload.length);
  }

  function fieldRecordLength(fh) {
    if (!fh?.fields || fh.fields.length === 0) return 0;
    return fh.fields.reduce(
      (total, field) => total + Math.max(0, Math.floor(Number(field.length) || 0)),
      0,
    );
  }

  function buildFieldRecord(fh) {
    if (!fh?.fields || fh.fields.length === 0) return '';
    return fh.fields
      .map((field) => String(field.get?.() ?? '').padEnd(field.length).slice(0, field.length))
      .join('');
  }

  function applyFieldRecord(fh, data) {
    if (!fh?.fields || fh.fields.length === 0) return;
    let offset = 0;
    const source = String(data ?? '');

    for (const field of fh.fields) {
      const width = Math.max(0, Math.floor(Number(field.length) || 0));
      const chunk = source.slice(offset, offset + width).padEnd(width);
      field.set?.(chunk);
      offset += width;
    }
  }

  function serializeVfsValue(fh, value) {
    let serialized = String(value ?? '');
    const recordLength = Math.max(
      0,
      Math.floor(Number(fh?.recordLength || fieldRecordLength(fh)) || 0),
    );

    if (fh?.mode === 'RANDOM' && recordLength > 0) {
      serialized =
        serialized.length >= recordLength
          ? serialized.slice(0, recordLength)
          : serialized.padEnd(recordLength, ' ');
    }

    return serialized;
  }

  function readVfsChunk(fh, offset, length) {
    const start = Math.max(0, Math.floor(Number(offset) || 0));
    const recordLength = Math.max(
      0,
      Math.floor(Number(fh?.recordLength || fieldRecordLength(fh)) || 0),
    );
    const effectiveLength =
      length === undefined || length === null
        ? recordLength > 0
          ? recordLength
          : Math.max(0, fh.content.length - start)
        : Math.max(0, Math.floor(Number(length) || 0));
    return fh.content.slice(start, start + effectiveLength);
  }

  function skipVfsInputSeparators(fh) {
    while (fh.position < fh.content.length) {
      const ch = fh.content[fh.position];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === ',') {
        fh.position++;
      } else {
        break;
      }
    }
  }

  /** Reads one INPUT # item; a number also ends at a space. */
  async function vfsInputToken(filenum, isNumber = false) {
    const fh = fileHandles[filenum];
    if (!fh) return '';
    assertFileReadable(fh);

    skipVfsInputSeparators(fh);
    if (fh.position >= fh.content.length) {
      throw new Error('Input past end of file');
    }

    if (fh.content[fh.position] === '"') {
      fh.position++;
      let value = '';
      while (fh.position < fh.content.length) {
        const ch = fh.content[fh.position];
        if (ch === '"') {
          if (fh.content[fh.position + 1] === '"') {
            value += '"';
            fh.position += 2;
            continue;
          }
          fh.position++;
          skipVfsInputSeparators(fh);
          return value;
        }
        value += ch;
        fh.position++;
      }
      skipVfsInputSeparators(fh);
      return value;
    }

    const start = fh.position;
    while (fh.position < fh.content.length) {
      const ch = fh.content[fh.position];
      if (ch === ',' || ch === '\r' || ch === '\n' || (isNumber && ch === ' ')) break;
      fh.position++;
    }

    const value = fh.content.slice(start, fh.position).trim();
    skipVfsInputSeparators(fh);
    return value;
  }

  async function vfsInputLine(filenum) {
    const fh = fileHandles[filenum];
    if (!fh) return '';
    assertFileReadable(fh);
    if (fh.position >= fh.content.length) {
      throw new Error('Input past end of file');
    }

    const newlineIndex = fh.content.indexOf('\n', fh.position);
    const end = newlineIndex === -1 ? fh.content.length : newlineIndex;
    const line = fh.content.slice(fh.position, end).replace(/\r$/, '');
    fh.position = newlineIndex === -1 ? fh.content.length : newlineIndex + 1;
    return line;
  }

  function vfsInputChars(count, filenum) {
    const fh = fileHandles[filenum];
    if (!fh) return '';
    assertFileReadable(fh);

    const length = Math.max(0, Math.floor(Number(count) || 0));
    const end = Math.min(fh.position + length, fh.content.length);
    const chunk = fh.content.slice(fh.position, end);
    fh.position = end;
    return chunk;
  }

  async function vfsWrite(filenum, ...values) {
    const encoded = values
      .map((value) => {
        if (typeof value === 'string') {
          return '"' + String(value).replace(/"/g, '""') + '"';
        }
        return String(value);
      })
      .join(',') + FILE_NEWLINE;
    await vfsPrint(filenum, encoded);
  }

  function vfsField(filenum, definitions) {
    const fh = fileHandles[filenum];
    if (!fh) return;
    fh.fields = Array.isArray(definitions) ? definitions : [];
    const totalLength = fieldRecordLength(fh);
    if (totalLength > 0 && (!fh.recordLength || fh.recordLength < totalLength)) {
      fh.recordLength = totalLength;
    }
  }

  async function vfsPutValue(filenum, position, value) {
    const fh = fileHandles[filenum];
    if (!fh) return;
    assertFileWritable(fh);
    const offset = resolveVfsOffset(fh, position);
    const payload =
      value === undefined
        ? serializeVfsValue(fh, buildFieldRecord(fh))
        : String(value ?? '');
    overwriteVfsData(fh, offset, payload);
    fh.position = offset + payload.length;
  }

  async function vfsGetValue(filenum, position, length) {
    const fh = fileHandles[filenum];
    if (!fh) return '';
    assertFileReadable(fh);
    const offset = resolveVfsOffset(fh, position);
    const chunk = readVfsChunk(fh, offset, length);
    fh.position = offset + chunk.length;
    return chunk;
  }

  async function vfsGetFields(filenum, position) {
    const fh = fileHandles[filenum];
    if (!fh) return;
    assertFileReadable(fh);
    const offset = resolveVfsOffset(fh, position);
    const chunk = readVfsChunk(
      fh,
      offset,
      fh.recordLength || fieldRecordLength(fh),
    );
    applyFieldRecord(fh, chunk);
    fh.position = offset + chunk.length;
  }

  // =========================================================================
  // GRAPHICS ENGINE
  // =========================================================================

  const ctx = canvas
    ? canvas.getContext('2d', { alpha: true, desynchronized: true })
    : null;

  // Image buffers for GET/PUT
  // QBasic stores images in arrays. We will use a Map to simulate this.
  // Key: Array ID (or Name), Value: ImageData
  const imageBuffers = new Map();
  const MAX_IMAGE_BUFFERS = 50; // Limit number of GET buffers
  const MAX_BUFFER_PIXELS = 500000; // ~500K pixels max per buffer
  let _nextBufferId = 1;

  // Reusable temp canvas for composite operations (object pooling)
  let _tempCanvas = null;
  let _tempCtx = null;

  function _getTempCanvas(w, h) {
    if (!_tempCanvas) {
      _tempCanvas = document.createElement('canvas');
      _tempCtx = _tempCanvas.getContext('2d');
    }
    if (_tempCanvas.width !== w || _tempCanvas.height !== h) {
      _tempCanvas.width = w;
      _tempCanvas.height = h;
    }
    return { canvas: _tempCanvas, ctx: _tempCtx };
  }

  // Helper to get buffer from ID or create new
  function _getBuffer(id) {
    return imageBuffers.get(id);
  }

  function _get(x1, y1, x2, y2, id) {
    if (!ctx) return;
    const w = Math.abs(x2 - x1) + 1;
    const h = Math.abs(y2 - y1) + 1;

    // Check size limit
    if (w * h > MAX_BUFFER_PIXELS) {
      console.warn('[QBasic Runtime] GET: Image too large, skipping');
      return;
    }

    // Enforce buffer limit
    if (imageBuffers.size >= MAX_IMAGE_BUFFERS && !imageBuffers.has(id)) {
      const oldestKey = imageBuffers.keys().next().value;
      imageBuffers.delete(oldestKey);
    }

    const sx = Math.min(x1, x2);
    const sy = Math.min(y1, y2);

    const imageData = ctx.getImageData(sx, sy, w, h);

    // If id is a string (variable name), use it
    imageBuffers.set(id, imageData);
  }

  function _put(x, y, id, action) {
    if (!ctx) return;
    const imageData = imageBuffers.get(id);
    if (!imageData) return;

    if (!action || action.toUpperCase() === 'PSET') {
      ctx.putImageData(imageData, x, y);
    } else if (action.toUpperCase() === 'OR') {
      // Manual composition for OR, XOR, AND, etc if needed.
      // putImageData doesn't support composition directly.
      // Simplified: Draw temporary canvas
      createTempCanvas(imageData, x, y, 'lighter'); // 'lighter' is additive (plus) not exactly OR
    } else if (action.toUpperCase() === 'XOR') {
      createTempCanvas(imageData, x, y, 'xor');
    } else {
      ctx.putImageData(imageData, x, y);
    }
  }

  function createTempCanvas(imgData, x, y, compOp) {
    // Reuse temp canvas instead of creating new one each time
    const { canvas: t, ctx: tctx } = _getTempCanvas(
      imgData.width,
      imgData.height,
    );
    tctx.putImageData(imgData, 0, 0);

    const oldComp = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = compOp;
    ctx.drawImage(t, x, y);
    ctx.globalCompositeOperation = oldComp;
  }

  let lastX = 0;
  let lastY = 0;

  // Default resolutions - frozen for immutability
  const RESOLUTIONS = Object.freeze({
    0: Object.freeze({ w: 0, h: 0 }), // Text Mode (Canvas hidden)
    1: Object.freeze({ w: 320, h: 200 }),
    2: Object.freeze({ w: 640, h: 200 }),
    7: Object.freeze({ w: 320, h: 200 }),
    9: Object.freeze({ w: 640, h: 350 }),
    12: Object.freeze({ w: 640, h: 480 }),
    13: Object.freeze({ w: 320, h: 200 }),
  });

  function screenMode(mode) {
    if (!canvas) return;

    const res = RESOLUTIONS[mode] || RESOLUTIONS[12]; // Default to VGA

    if (mode === 0) {
      canvas.style.display = 'none';
    } else {
      canvas.style.display = 'block';
      canvas.width = res.w;
      canvas.height = res.h;

      // Clear
      ctx.fillStyle = '#000000'; // Default black background
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
    }

    // Reset state
    lastX = canvas.width / 2;
    lastY = canvas.height / 2;

    console.log(`SCREEN ${mode}: ${canvas.width}x${canvas.height}`);
  }

  function _pset(x, y, c, isStep) {
    if (!ctx) return;
    // Handle STEP - coordinates are relative to last point
    const absX = isStep ? lastX + x : x;
    const absY = isStep ? lastY + y : y;

    // Bitwise AND is faster than modulo for powers of 2
    ctx.fillStyle = _cssColor(c);
    ctx.fillRect(absX | 0, absY | 0, 1, 1); // Bitwise OR 0 for fast floor
    lastX = absX;
    lastY = absY;
  }

  function _preset(x, y, c, isStep) {
    if (!ctx) return;
    // Handle STEP - coordinates are relative to last point
    const absX = isStep ? lastX + x : x;
    const absY = isStep ? lastY + y : y;

    // If color omitted, use background (0 usually)
    ctx.fillStyle = _cssColor(c === undefined ? 0 : c);
    ctx.fillRect(absX | 0, absY | 0, 1, 1);
    lastX = absX;
    lastY = absY;
  }

  function _parsePaletteHex(hex) {
    const normalized = String(hex || '').replace('#', '');
    if (normalized.length !== 6) {
      return [0, 0, 0];
    }

    return [
      parseInt(normalized.slice(0, 2), 16) || 0,
      parseInt(normalized.slice(2, 4), 16) || 0,
      parseInt(normalized.slice(4, 6), 16) || 0,
    ];
  }

  function _point(x, y) {
    if (y === undefined) {
      const selector = Math.trunc(Number(x) || 0);
      if (selector === 0) return Math.trunc(lastX);
      if (selector === 1) return Math.trunc(lastY);
      return 0;
    }

    if (!ctx || !canvas || canvas.style.display === 'none') {
      return 0;
    }

    const px = Math.trunc(Number(x) || 0);
    const py = Math.trunc(Number(y) || 0);

    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) {
      return 0;
    }

    const pixel = ctx.getImageData(px, py, 1, 1).data;
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let index = 0; index < COLORS.length; index++) {
      const [r, g, b] = _parsePaletteHex(COLORS[index]);
      const distance =
        Math.abs(pixel[0] - r) +
        Math.abs(pixel[1] - g) +
        Math.abs(pixel[2] - b);

      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }

    return bestIndex;
  }

  // Shapes are plotted as whole pixels, as in QBasic. The canvas's own strokes
  // are smoothed, so no pixel has the exact colour and PAINT leaks through.

  /** Plots a line, joining the pixels of a row or column into one rectangle. */
  function _plotLine(x1, y1, x2, y2, cssColor) {
    const clipped = _clipLine(x1, y1, x2, y2);
    if (!clipped) return;
    const [startX, startY, endX, endY] = clipped.map(Math.round);
    const steep = Math.abs(endY - startY) > Math.abs(endX - startX);
    const [from, to, crossFrom, crossTo] = steep
      ? [startY, endY, startX, endX]
      : [startX, endX, startY, endY];
    const step = from <= to ? 1 : -1;
    const slope = from === to ? 0 : (crossTo - crossFrom) / (to - from);
    ctx.fillStyle = cssColor;

    let runStart = from;
    let runCross = crossFrom;
    for (let main = from; main !== to + step; main += step) {
      const next = main + step;
      const nextCross = Math.round(crossFrom + (next - from) * slope);
      if (main !== to && nextCross === runCross) continue;
      const low = Math.min(runStart, main);
      const length = Math.abs(main - runStart) + 1;
      if (steep) ctx.fillRect(runCross, low, 1, length);
      else ctx.fillRect(low, runCross, length, 1);
      runStart = next;
      runCross = nextCross;
    }
  }

  /** Cuts a line to the canvas; null when it is outside or not a number. */
  function _clipLine(x1, y1, x2, y2) {
    if (![x1, y1, x2, y2].every((value) => Number.isFinite(Number(value)))) return null;
    const startX = Number(x1);
    const startY = Number(y1);
    const dx = x2 - startX;
    const dy = y2 - startY;
    let from = 0;
    let to = 1;
    for (const [delta, distance] of [
      [-dx, startX + 1],
      [dx, canvas.width - startX],
      [-dy, startY + 1],
      [dy, canvas.height - startY],
    ]) {
      if (delta === 0) {
        if (distance < 0) return null;
      } else if (delta < 0) {
        from = Math.max(from, distance / delta);
      } else {
        to = Math.min(to, distance / delta);
      }
    }
    if (from > to) return null;
    return [startX + dx * from, startY + dy * from, startX + dx * to, startY + dy * to];
  }

  /** Plots a circle or ellipse; `isInArc` picks the part of an arc. */
  function _plotEllipse(centerX, centerY, radiusX, radiusY, isInArc, cssColor) {
    const plotted = new Set();
    const isOpaque = cssColor.startsWith('#');
    ctx.fillStyle = cssColor;

    const fillRun = (isRow, from, cross, length) => {
      if (isOpaque) {
        if (isRow) ctx.fillRect(from, cross, length, 1);
        else ctx.fillRect(cross, from, 1, length);
        return;
      }
      // See-through colours must not add up where two runs meet.
      for (let main = from; main < from + length; main++) {
        const key = isRow ? `${main},${cross}` : `${cross},${main}`;
        if (plotted.has(key)) continue;
        plotted.add(key);
        if (isRow) ctx.fillRect(main, cross, 1, 1);
        else ctx.fillRect(cross, main, 1, 1);
      }
    };

    // Follow the curve column by column where it is flat and row by row where
    // it is steep, so that the outline has no gaps.
    const diagonal = Math.hypot(radiusX, radiusY) || 1;
    for (const isRow of [true, false]) {
      const [center, crossCenter, radius, crossRadius, size] = isRow
        ? [centerX, centerY, radiusX, radiusY, canvas.width]
        : [centerY, centerX, radiusY, radiusX, canvas.height];
      const reach = Math.min(radius, (radius * radius) / diagonal + 1);
      const first = Math.max(0, Math.ceil(center - reach));
      const last = Math.min(size - 1, Math.floor(center + reach));

      for (const side of [-1, 1]) {
        let runStart = first;
        let runCross = null;
        for (let main = first; main <= last + 1; main++) {
          let cross = null;
          if (main <= last) {
            const offset = main - center;
            const crossOffset = radius
              ? side * crossRadius * Math.sqrt(Math.max(0, 1 - (offset / radius) ** 2))
              : 0;
            if (isRow ? isInArc(offset, crossOffset) : isInArc(crossOffset, offset)) {
              cross = Math.round(crossCenter + crossOffset);
            }
          }
          if (cross === runCross) continue;
          if (runCross !== null) fillRun(isRow, runStart, runCross, main - runStart);
          runStart = main;
          runCross = cross;
        }
      }
    }
  }

  function _line(x1, y1, x2, y2, c, box, fill, step1, step2) {
    if (!ctx) return;

    const colorVal = _cssColor(c);

    // Handle optional start point and STEP
    let startX = x1 ?? lastX;
    let startY = y1 ?? lastY;

    // If step1, first point is relative to last position
    if (step1 && x1 !== null) {
      startX = lastX + x1;
      startY = lastY + y1;
    }

    // If step2, second point is relative to first point
    let endX = step2 ? startX + x2 : x2;
    let endY = step2 ? startY + y2 : y2;

    if (box) {
      const left = Math.round(Math.min(startX, endX));
      const top = Math.round(Math.min(startY, endY));
      const w = Math.round(Math.max(startX, endX)) - left + 1;
      const h = Math.round(Math.max(startY, endY)) - top + 1;

      ctx.fillStyle = colorVal;
      if (fill || w <= 2 || h <= 2) {
        ctx.fillRect(left, top, w, h);
      } else {
        ctx.fillRect(left, top, w, 1);
        ctx.fillRect(left, top + h - 1, w, 1);
        ctx.fillRect(left, top + 1, 1, h - 2);
        ctx.fillRect(left + w - 1, top + 1, 1, h - 2);
      }
    } else {
      _plotLine(startX, startY, endX, endY, colorVal);
    }

    lastX = endX;
    lastY = endY;
  }

  function _circle(x, y, r, c, isStep, startAngle, endAngle, aspect) {
    if (!ctx) return;

    // Handle STEP - center is relative to last point
    const centerX = isStep ? lastX + x : x;
    const centerY = isStep ? lastY + y : y;

    const colorVal = _cssColor(c);
    const isGiven = (value) => value !== undefined && value !== 'undefined';

    // Aspect ratio handling (stretch circle into ellipse)
    const aspectRatio = isGiven(aspect) ? parseFloat(aspect) : 1;
    const radiusX = Number(r);
    const radiusY = aspectRatio > 0 ? radiusX * aspectRatio : radiusX;
    if (radiusX < 0) throw new RangeError('Illegal function call');

    // Angles are radians, 0 = right, and arcs run counter-clockwise from start
    // to end. A negative angle also draws a line from that end to the centre.
    const FULL_TURN = 2 * Math.PI;
    const start = isGiven(startAngle) ? parseFloat(startAngle) : 0;
    const end = isGiven(endAngle) ? parseFloat(endAngle) : FULL_TURN;
    let span = Math.abs(end) - Math.abs(start);
    if (span < 0) span += FULL_TURN;
    const isInArc = (dx, dy) => {
      if (span >= FULL_TURN) return true;
      const angle = Math.atan2(-dy / (radiusY || 1), dx / (radiusX || 1)) - Math.abs(start);
      return angle - FULL_TURN * Math.floor(angle / FULL_TURN) <= span;
    };

    _plotEllipse(centerX, centerY, radiusX, radiusY, isInArc, colorVal);
    for (const angle of span < FULL_TURN ? [start, end] : []) {
      const dx = radiusX * Math.cos(Math.abs(angle));
      const dy = -radiusY * Math.sin(Math.abs(angle));
      if (angle < 0) _plotLine(centerX, centerY, centerX + dx, centerY + dy, colorVal);
    }

    lastX = centerX;
    lastY = centerY;
  }

  function setWidth(cols, rows) {
    // Text mode width setting - stubs for now
    // Could adjust CSS font-size in future
    console.log('WIDTH', cols, rows);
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

  async function input(prompt = '') {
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

      // Create input line container (inline to stay on same line)
      const inputLine = document.createElement('span');
      inputLine.className = 'input-line';

      // Add prompt if provided
      if (promptParts.inlineText) {
        const promptSpan = document.createElement('span');
        promptSpan.className = 'prompt';
        promptSpan.textContent = promptParts.inlineText;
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
          const value = inputEl.value;
          const echoedContent = appendCrtNewline(
            (promptParts.inlineText || '') + value,
            { decodeEscapedControls: false },
          );

          // Remove event listener to prevent memory leak
          inputEl.removeEventListener('keydown', handleKeydown);

          // Replace input line with static text (prompt + value + newline)
          const resultSpan = createSpan(echoedContent);
          inputLine.replaceWith(resultSpan);
          cursorCol = 1;
          screen.scrollTop = screen.scrollHeight;
          emitOutputChunk(echoedContent, {
            kind: 'input_echo',
            newline: true,
            promptId,
            prompt: promptParts.inlineText || '',
            value,
          });
          emitRuntimeEvent('prompt_close', {
            promptId,
            value,
          });

          resolve(value);
        }
      }
      inputEl.addEventListener('keydown', handleKeydown);
    });
  }

  function inkey() {
    // QBasic INKEY$ returns only first character (or 2-char extended key code)
    if (keyBuffer.length === 0) return '';

    // Check for extended key (starts with \x00)
    if (keyBuffer.charCodeAt(0) === 0 && keyBuffer.length >= 2) {
      const key = keyBuffer.substring(0, 2);
      keyBuffer = keyBuffer.substring(2);
      return key;
    }

    // Return single character
    const key = keyBuffer.charAt(0);
    keyBuffer = keyBuffer.substring(1);
    return key;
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
  // GRAPHICS: PAINT (Optimized Scanline Flood Fill)
  // =========================================================================

  // Pre-computed RGB cache for colors
  const _colorRGBCache = new Map();

  function _getColorRGB(color) {
    const colorIndex = _colorNumber(color);
    if (colorIndex > 255) {
      return {
        r: (colorIndex >>> 16) & 255,
        g: (colorIndex >>> 8) & 255,
        b: colorIndex & 255,
      };
    }
    if (_colorRGBCache.has(colorIndex)) {
      return _colorRGBCache.get(colorIndex);
    }
    const hex = COLORS[colorIndex];
    const rgb = _hexToRgbFast(hex);
    _colorRGBCache.set(colorIndex, rgb);
    return rgb;
  }

  function _hexToRgbFast(hex) {
    // Fast hex parse without regex
    const val = parseInt(hex.slice(1), 16);
    return {
      r: (val >> 16) & 255,
      g: (val >> 8) & 255,
      b: val & 255,
    };
  }

  /**
   * The colours a see-through border leaves on a background: one for each time
   * it was drawn over the same pixel, as at the corners of a shape.
   */
  function _blendedBorderColors(border, background, alpha) {
    const colors = [];
    let last = background;
    for (let layer = 0; layer < 255; layer++) {
      const next = {
        r: last.r + (border.r - last.r) * alpha,
        g: last.g + (border.g - last.g) * alpha,
        b: last.b + (border.b - last.b) * alpha,
      };
      const change = Math.max(
        Math.abs(next.r - last.r),
        Math.abs(next.g - last.g),
        Math.abs(next.b - last.b),
      );
      if (change < 0.5) break;
      colors.push(next);
      last = next;
    }
    return colors;
  }

  function _paint(x, y, fillColor, borderColor) {
    if (!ctx) return;

    x = x | 0;
    y = y | 0;

    const width = canvas.width;
    const height = canvas.height;

    // Bounds check
    if (x < 0 || x >= width || y < 0 || y >= height) return;

    // Safety limit for very large canvases
    const maxPixels = width * height;
    if (maxPixels > 2000000) {
      console.warn('[QBasic Runtime] PAINT: Canvas too large, skipping');
      return;
    }

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    // Use cached RGB values
    const fillRGB = _getColorRGB(fillColor !== undefined ? fillColor : fgColor);

    // Get target color at starting point
    const startIdx = (y * width + x) << 2;
    const targetR = data[startIdx];
    const targetG = data[startIdx + 1];
    const targetB = data[startIdx + 2];

    // Early exit if fill equals target
    if (
      fillRGB.r === targetR &&
      fillRGB.g === targetG &&
      fillRGB.b === targetB
    ) {
      return;
    }

    // Border color
    let borderR = -1,
      borderG = -1,
      borderB = -1;
    let hasBorder = false;
    let blendedBorders = [];
    if (borderColor !== undefined) {
      const borderRGB = _getColorRGB(borderColor);
      borderR = borderRGB.r;
      borderG = borderRGB.g;
      borderB = borderRGB.b;
      hasBorder = true;
      const borderNumber = _colorNumber(borderColor);
      if (borderNumber > 255 && borderNumber >>> 24 < 255) {
        blendedBorders = _blendedBorderColors(
          borderRGB,
          { r: targetR, g: targetG, b: targetB },
          (borderNumber >>> 24) / 255,
        );
      }
    }
    // The canvas rounds each blend, so its colours can be off by a little.
    const isBlendedBorder = (r, g, b) =>
      (r !== targetR || g !== targetG || b !== targetB) &&
      blendedBorders.some(
        (color) =>
          Math.abs(color.r - r) <= 2 && Math.abs(color.g - g) <= 2 && Math.abs(color.b - b) <= 2,
      );

    // Flood fill. A pixel is marked when it is pushed, so each one is handled
    // once and the stack never holds more than all pixels.
    const visited = new Uint8Array(maxPixels);
    const stack = new Int32Array(maxPixels);
    let stackPtr = 0;
    const push = (key) => {
      if (visited[key]) return;
      visited[key] = 1;
      stack[stackPtr++] = key;
    };
    push(y * width + x);

    while (stackPtr > 0) {
      const key = stack[--stackPtr];
      const idx = key << 2;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      // Check boundary conditions
      if (hasBorder) {
        if (r === borderR && g === borderG && b === borderB) continue;
        if (blendedBorders.length > 0 && isBlendedBorder(r, g, b)) continue;
      } else {
        if (r !== targetR || g !== targetG || b !== targetB) continue;
      }

      // Fill pixel
      data[idx] = fillRGB.r;
      data[idx + 1] = fillRGB.g;
      data[idx + 2] = fillRGB.b;
      data[idx + 3] = 255;

      const column = key % width;
      if (column + 1 < width) push(key + 1);
      if (column > 0) push(key - 1);
      if (key + width < maxPixels) push(key + width);
      if (key >= width) push(key - width);
    }

    ctx.putImageData(imageData, 0, 0);
  }

  function _hexToRgb(hex) {
    return _hexToRgbFast(hex);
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
    if (value >= 1e21) return BigInt(value).toString() + (decimals ? '.' + '0'.repeat(decimals) : '');
    const shifted = Number(`${Number(value.toPrecision(15))}e${decimals}`);
    if (!Number.isFinite(shifted) || shifted > 1e15) return value.toFixed(decimals);
    return Number(`${Math.round(shifted)}e-${decimals}`).toFixed(decimals);
  }

  function _formatUsingNumber(field, value) {
    const number = Number(value) || 0;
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
      let power = number === 0 ? 0 : Math.floor(Math.log10(Math.abs(number))) - places + 1;
      digits = _usingDigits(Math.abs(number) / 10 ** power, decimals);
      if (digits.split('.')[0].replace(/^0$/, '').length > places) {
        power++;
        digits = _usingDigits(Math.abs(number) / 10 ** power, decimals);
      }
      exponent =
        (value?.exponentLetter || 'E') + (power < 0 ? '-' : '+') + String(Math.abs(power)).padStart(field.exponent, '0');
    } else {
      digits = _usingDigits(Math.abs(number), decimals);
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
  // WRITE # helpers — QB64 CSV quoting
  // =========================================================================

  function _writeQuoted(val) {
    if (typeof val === 'string') return '"' + val.replace(/"/g, '""') + '"';
    return String(val);
  }

  async function _writeFileLine(fileNum, line) {
    const fh = fileHandles[fileNum];
    if (!fh) throw new Error('File not open (#' + fileNum + ')');
    assertFileWritable(fh);
    fh.content += line + FILE_NEWLINE;
    setVfsFile(fh.filename, fh.content);
    fh.position = fh.content.length;
  }

  // =========================================================================
  // FONT SYSTEM — _LOADFONT / _FREEFONT / _FONT / _FONTWIDTH / _FONTHEIGHT
  // =========================================================================

  const _fontHandles = new Map();
  let _nextFontHandle = 1;
  let _currentFontHandle = 0;

  async function _loadFont(filename, size, opts) {
    const name = String(filename || '');
    const sizePx = isNaN(Number(size)) ? String(size) : Number(size) + 'px';
    const id = _nextFontHandle++;
    try {
      const nl = name.toLowerCase();
      let fontName;
      if (nl.startsWith('http://') || nl.startsWith('https://') || nl.startsWith('data:')) {
        fontName = 'QBFont_' + id;
        const ff = new window.FontFace(fontName, 'url(' + name + ')');
        document.fonts.add(ff);
        await ff.load();
      } else if (hasVfsFile(name)) {
        fontName = 'QBFont_' + id;
        const ff = new window.FontFace(fontName, 'url(data:font/truetype;base64,' + btoa(getVfsFile(name)) + ')');
        document.fonts.add(ff);
        await ff.load();
      } else {
        fontName = name;
      }
      const mc = ctx || document.createElement('canvas').getContext('2d');
      mc.font = sizePx + ' ' + fontName;
      const tm = mc.measureText('M');
      const h = tm.fontBoundingBoxAscent !== undefined
        ? tm.fontBoundingBoxAscent + tm.fontBoundingBoxDescent
        : (tm.actualBoundingBoxAscent + tm.actualBoundingBoxDescent) + 2;
      const w = mc.measureText('W').width !== mc.measureText('i').width ? 0 : tm.width;
      _fontHandles.set(id, { name: fontName, size: sizePx, style: String(opts || ''), width: w, height: Math.ceil(h) });
      return id;
    } catch (_e) {
      console.warn('[Font] Failed to load:', name, _e);
      return 0;
    }
  }

  function _freeFont(handle) {
    _fontHandles.delete(handle);
    if (_currentFontHandle === handle) _currentFontHandle = 0;
  }

  function _setFont(handle, _imgHandle) {
    _currentFontHandle = handle;
  }

  function _fontWidthFn(handle) {
    return (_fontHandles.get(handle || _currentFontHandle) || {}).width || 8;
  }

  function _fontHeightFn(handle) {
    return (_fontHandles.get(handle || _currentFontHandle) || {}).height || 16;
  }

  // =========================================================================
  // NEW RUNTIME FUNCTIONS - Additional QBasic/QB64 Commands
  // =========================================================================

  // DRAW command - turtle graphics
  async function _draw(cmdString) {
    if (!ctx) return;

    const cmds = String(cmdString).toUpperCase();
    let i = 0;
    let penDown = true;
    let angle = 0; // 0 = right, 90 = down, 180 = left, 270 = up
    let scale = 1;

    function getNumber() {
      let num = '';
      while (i < cmds.length && /[0-9.-]/.test(cmds[i])) {
        num += cmds[i++];
      }
      return parseFloat(num) || 0;
    }

    function move(dx, dy, draw) {
      dx *= scale;
      dy *= scale;
      // Apply angle rotation
      const rad = (angle * Math.PI) / 180;
      const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ry = dx * Math.sin(rad) + dy * Math.cos(rad);

      const newX = lastX + rx;
      const newY = lastY + ry;

      if (draw && penDown) {
        _plotLine(lastX, lastY, newX, newY, _cssColor());
      }

      lastX = newX;
      lastY = newY;
    }

    // Safety limit to prevent infinite loops
    const maxIterations = cmds.length * 10;
    let iterations = 0;

    while (i < cmds.length && iterations++ < maxIterations) {
      const c = cmds[i++];
      if (c === ' ') continue;

      try {
        switch (c) {
          case 'U':
            move(0, -getNumber(), true);
            break;
          case 'D':
            move(0, getNumber(), true);
            break;
          case 'L':
            move(-getNumber(), 0, true);
            break;
          case 'R':
            move(getNumber(), 0, true);
            break;
          case 'E': {
            const n = getNumber();
            move(n, -n, true);
            break;
          }
          case 'F': {
            const n = getNumber();
            move(n, n, true);
            break;
          }
          case 'G': {
            const n = getNumber();
            move(-n, n, true);
            break;
          }
          case 'H': {
            const n = getNumber();
            move(-n, -n, true);
            break;
          }
          case 'M': {
            // Move absolute or relative
            let relative = false;
            if (cmds[i] === '+' || cmds[i] === '-') {
              relative = cmds[i] === '+' || cmds[i] === '-';
              if (cmds[i] === '+') i++;
            }
            const x = getNumber();
            if (cmds[i] === ',') i++;
            const y = getNumber();
            if (relative || cmds[i - 1] === '-' || cmds[i - 2] === '+') {
              move(x, y, true);
            } else {
              if (penDown) {
                _plotLine(lastX, lastY, x, y, _cssColor());
              }
              lastX = x;
              lastY = y;
            }
            break;
          }
          case 'B':
            penDown = false;
            break; // Blank (move without drawing)
          case 'N':
            break; // Return to start after line (not fully implemented)
          case 'A':
            angle = getNumber() * 90;
            break; // Angle (0-3)
          case 'T':
            angle = getNumber();
            break; // Turn angle
          case 'C':
            fgColor = _colorNumber(getNumber());
            break; // Color
          case 'S':
            scale = Math.max(0.1, getNumber() / 4);
            break; // Scale with minimum
          case 'P': {
            const _fill = getNumber();
            if (cmds[i] === ',') i++;
            getNumber();
            break;
          } // Paint
          default:
            break; // Ignore unknown commands
        }
      } catch (_e) {
        console.warn('[DRAW] Error processing command:', c);
      }
    }

    if (iterations >= maxIterations) {
      console.warn('[DRAW] Iteration limit reached');
    }
  }

  // VIEW - set graphics viewport
  function _view(x1, y1, x2, y2, fill, border) {
    if (!ctx) return;
    // Store viewport for clipping
    if (x1 !== undefined) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x1, y1, x2 - x1, y2 - y1);
      ctx.clip();
      if (fill !== undefined) {
        ctx.fillStyle = _cssColor(fill);
        ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      }
      if (border !== undefined) {
        ctx.strokeStyle = _cssColor(border);
        ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      }
    } else {
      ctx.restore();
    }
  }

  // VIEW PRINT - set text viewport
  function _viewPrint(top, bottom) {
    // Store text viewport limits
    console.log('VIEW PRINT', top || 1, 'TO', bottom || 25);
  }

  // WINDOW - set logical coordinate system (placeholder - real implementation below)

  // PALETTE - set color palette
  function _palette(attr, color) {
    if (attr !== undefined && color !== undefined) {
      // In 32-bit mode, palette is direct RGB
      COLORS[attr & 15] = '#' + (color & 0xffffff).toString(16).padStart(6, '0');
    } else {
      // Reset palette to default
      for (let i = 0; i < 16; i++) {
        COLORS[i] = DEFAULT_COLORS[i];
      }
    }
    _glowCache.clear();
  }

  function _paletteUsing(arr) {
    // Set multiple palette entries from array
    if (Array.isArray(arr)) {
      for (let i = 0; i < Math.min(arr.length, 16); i++) {
        COLORS[i] = '#' + (arr[i] & 0xffffff).toString(16).padStart(6, '0');
      }
      _glowCache.clear();
    }
  }

  // PCOPY - copy screen page
  function _pcopy(src, dst) {
    console.log('PCOPY', src, 'TO', dst, '- single page in web mode');
  }

  // File system helpers (VFS-based)
  async function _rename(oldName, newName) {
    const currentName = normalizeVfsPath(oldName);
    const nextName = normalizeVfsPath(newName);

    if (currentName && nextName && hasVfsFile(currentName)) {
      vfs[nextName] = getVfsFile(currentName);
      delete vfs[currentName];
      _saveVFS();
    }
  }

  async function _kill(filename) {
    removeVfsFile(filename);
  }

  async function _mkdir(dirname) {
    try {
      const directoryName = normalizeVfsPath(dirname);
      if (!directoryName) return;
      vfs[VFS_DIR_PREFIX + directoryName] = true;
      _saveVFS();
    } catch (_e) {
      console.error('[VFS] MKDIR error:', _e);
    }
  }

  async function _rmdir(dirname) {
    try {
      const directoryName = normalizeVfsPath(dirname);
      if (!directoryName) return;
      delete vfs[VFS_DIR_PREFIX + directoryName];
      _saveVFS();
    } catch (_e) {
      console.error('[VFS] RMDIR error:', _e);
    }
  }

  async function _chdir(dirname) {
    const directoryName = normalizeVfsPath(dirname || '.');
    if (!directoryName) return;
    if (!hasVfsDirectory(directoryName)) {
      throw new Error('Directory not found: ' + String(dirname));
    }
    currentVfsDir = directoryName;
  }

  async function _files(spec) {
    try {
      const files = listCurrentDirectoryVfsFiles(spec || '*');
      if (files.length === 0) {
        print('(no files)', true);
      } else {
        files.forEach((f) => print(f, true));
      }
    } catch (_e) {
      console.error('[VFS] FILES error:', _e);
    }
  }

  function _seek(fileNum, pos) {
    try {
      if (fileHandles[fileNum]) {
        fileHandles[fileNum].position = Math.max(0, (pos || 1) - 1); // 1-based, clamp to 0
      }
    } catch (_e) {
      console.error('[VFS] SEEK error:', _e);
    }
  }

  function _lock(fileNum, start, end) {
    const fh = fileHandles[fileNum];
    if (fh) {
      fh.lock = {
        start: start ?? null,
        end: end ?? null,
      };
    }
  }

  function _unlock(fileNum, _start, _end) {
    const fh = fileHandles[fileNum];
    if (fh) {
      delete fh.lock;
    }
  }

  async function _resetFiles() {
    try {
      for (const fileNum of Object.keys(fileHandles)) {
        await vfsClose(fileNum);
      }
    } catch (_e) {
      console.error('[VFS] RESET error:', _e);
    }
  }

  function _fileExists(filename) {
    return hasVfsFile(filename);
  }

  function _dirExists(dirname) {
    return hasVfsDirectory(dirname);
  }

  function _cwd$() {
    return currentVfsDir;
  }

  function _startdir$() {
    return startVfsDir;
  }

  function _dir$(spec) {
    if (spec !== undefined && String(spec).length > 0) {
      dirSearchPattern = String(spec);
      dirSearchMatches = listCurrentDirectoryVfsFiles(dirSearchPattern);
      dirSearchIndex = 0;
    } else if (dirSearchPattern == null) {
      return '';
    }

    if (dirSearchIndex >= dirSearchMatches.length) {
      return '';
    }

    return dirSearchMatches[dirSearchIndex++] || '';
  }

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

  function _memimage(handle) {
    const imageHandle = images.get(Number(handle));
    if (!imageHandle?.ctx || !imageHandle?.canvas) {
      return _createMemBlock(new Uint8Array(0), {
        byteLength: 0,
        type: '_MEMIMAGE',
        imageHandle: Number(handle) || 0,
      });
    }

    const imageData = imageHandle.ctx.getImageData(
      0,
      0,
      imageHandle.canvas.width,
      imageHandle.canvas.height,
    );
    const view = new Uint8Array(
      imageData.data.buffer,
      imageData.data.byteOffset,
      imageData.data.byteLength,
    );

    return _createMemBlock(view, {
      byteLength: view.length,
      type: '_MEMIMAGE',
      imageHandle: Number(handle) || 0,
      sync() {
        imageHandle.ctx.putImageData(imageData, 0, 0);
      },
    });
  }

  // Shell stub
  async function _shell(cmd) {
    console.log('SHELL', cmd || '(interactive)', '- not supported in web');
    showError('SHELL command not available in web mode');
  }

  // Fullscreen
  function _fullscreen(mode) {
    try {
      if (mode === 0) {
        document.exitFullscreen?.();
      } else {
        document.documentElement.requestFullscreen?.();
      }
    } catch (_e) {
      console.warn('[Fullscreen] Not supported:', _e);
    }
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

  function _applyIconFromHandle(handle) {
    const numericHandle = Number(handle);
    const imageHandle = images.get(numericHandle);
    if (!imageHandle?.canvas) return false;
    const link = _ensureRuntimeFavicon();
    link.href = imageHandle.canvas.toDataURL('image/png');
    return true;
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

  function _getActiveDrawSurface(handle) {
    const numericHandle = Number(handle);
    if (Number.isFinite(numericHandle) && images.has(numericHandle)) {
      return images.get(numericHandle);
    }

    if (_destImage && images.has(_destImage)) {
      return images.get(_destImage);
    }

    if (!ctx || !canvas) return null;
    return {
      canvas,
      ctx,
      width: canvas.width,
      height: canvas.height,
    };
  }

  function _normalizeColorMatch(color) {
    if (color === undefined || color === null || color === '') {
      return null;
    }

    const numeric = Number(color);
    if (!Number.isFinite(numeric)) {
      return null;
    }

    if (Number.isInteger(numeric) && numeric >= 0 && numeric < COLORS.length) {
      const [r, g, b] = _parsePaletteHex(COLORS[numeric & 15]);
      return { r, g, b };
    }

    const packed = Math.trunc(numeric) >>> 0;
    return {
      r: (packed >>> 16) & 0xff,
      g: (packed >>> 8) & 0xff,
      b: packed & 0xff,
    };
  }

  function _buildColorMatcher(color, start, end) {
    const hasRange =
      start !== undefined &&
      start !== null &&
      start !== 'undefined' &&
      end !== undefined &&
      end !== null &&
      end !== 'undefined';

    if (hasRange) {
      const startIndex = Math.trunc(Number(start));
      const endIndex = Math.trunc(Number(end));
      const colors = new Set();

      if (
        Number.isFinite(startIndex) &&
        Number.isFinite(endIndex) &&
        startIndex >= 0 &&
        endIndex >= 0 &&
        startIndex < COLORS.length &&
        endIndex < COLORS.length
      ) {
        const from = Math.min(startIndex, endIndex);
        const to = Math.max(startIndex, endIndex);
        for (let index = from; index <= to; index++) {
          const rgb = _normalizeColorMatch(index);
          if (rgb) colors.add(`${rgb.r},${rgb.g},${rgb.b}`);
        }
      } else {
        const startColor = _normalizeColorMatch(start);
        const endColor = _normalizeColorMatch(end);
        if (startColor) colors.add(`${startColor.r},${startColor.g},${startColor.b}`);
        if (endColor) colors.add(`${endColor.r},${endColor.g},${endColor.b}`);
      }

      return (r, g, b) => colors.has(`${r},${g},${b}`);
    }

    const target = _normalizeColorMatch(color);
    if (!target) {
      return () => true;
    }

    return (r, g, b) => r === target.r && g === target.g && b === target.b;
  }

  function _mutateSurfacePixels(handle, mutator) {
    const surface = _getActiveDrawSurface(handle);
    if (!surface?.ctx || !surface?.canvas) return false;
    if (!surface.canvas.width || !surface.canvas.height) return false;

    try {
      const imageData = surface.ctx.getImageData(
        0,
        0,
        surface.canvas.width,
        surface.canvas.height,
      );
      const { data } = imageData;
      let changed = false;

      for (let index = 0; index < data.length; index += 4) {
        changed = mutator(data, index) || changed;
      }

      if (changed) {
        surface.ctx.putImageData(imageData, 0, 0);
      }

      return changed;
    } catch (error) {
      console.warn('[QBasic Runtime] Pixel mutation skipped:', error);
      return false;
    }
  }

  // _DEST and _SOURCE for image operations
  let _destImage = 0;
  let _sourceImage = 0;

  function _dest(handle) {
    _destImage = handle;
  }

  function _source(handle) {
    _sourceImage = handle;
  }

  function _font(fontHandle, imgHandle) {
    console.log(
      '_FONT',
      fontHandle,
      imgHandle,
      '- custom fonts not yet supported',
    );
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

  // Alpha/Transparency
  function _setAlpha(alpha, color, start, end, img) {
    const alphaValue = _normalizeByte(alpha);
    const matchesColor = _buildColorMatcher(color, start, end);
    return _mutateSurfacePixels(img, (data, index) => {
      if (!matchesColor(data[index], data[index + 1], data[index + 2])) {
        return false;
      }
      if (data[index + 3] === alphaValue) {
        return false;
      }
      data[index + 3] = alphaValue;
      return true;
    });
  }

  function _clearColor(color, img) {
    const matchesColor = _buildColorMatcher(color);
    return _mutateSurfacePixels(img, (data, index) => {
      if (!matchesColor(data[index], data[index + 1], data[index + 2])) {
        return false;
      }
      if (data[index + 3] === 0) {
        return false;
      }
      data[index + 3] = 0;
      return true;
    });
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
  // WINDOW COORDINATE SYSTEM (QBJS/QB64 Compatibility)
  // =========================================================================

  /** @type {[boolean|number, number, number]} */
  let _windowAspect = [false, 1, 1]; // [active, factorX, orientY*factorY]
  let _windowDef = [0, 0, 0, 0]; // [x0, y0, x1, y1]

  function _window(screenCoords, x0, y0, x1, y1) {
    if (screenCoords === undefined && x0 === undefined) {
      _windowAspect[0] = false;
      return;
    }
    const canvasW = canvas ? canvas.width : 640;
    const canvasH = canvas ? canvas.height : 400;
    const factorX = Math.abs(x1 - x0) / canvasW;
    const factorY = Math.abs(y1 - y0) / canvasH;
    const orientY = screenCoords ? 1 : -1;
    _windowAspect[0] = factorY / factorX;
    _windowAspect[1] = factorX;
    _windowAspect[2] = orientY * factorY;
    _windowDef[0] = x0;
    _windowDef[1] = y0;
    _windowDef[2] = x1;
    _windowDef[3] = y1;
  }

  function _windowContendX(u, w) {
    return w * (u - _windowDef[0]) / (_windowDef[2] - _windowDef[0]);
  }

  function _windowContendY(v, h) {
    if (_windowAspect[2] < 0) {
      return h - h * (v - _windowDef[1]) / (_windowDef[3] - _windowDef[1]);
    }
    return h * (v - _windowDef[1]) / (_windowDef[3] - _windowDef[1]);
  }

  function _windowUnContendX(u, w) {
    return _windowDef[0] + u * (_windowDef[2] - _windowDef[0]) / w;
  }

  function _windowUnContendY(v, h) {
    if (_windowAspect[2] < 0) {
      return _windowDef[3] - (v / h) * (_windowDef[3] - _windowDef[1]);
    }
    return _windowDef[1] + (v / h) * (_windowDef[3] - _windowDef[1]);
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
  // EXPOSE RUNTIME API
  // =========================================================================

  window.runtime = {
    // Output
    print,
    cls,
    locate,
    color,
    screen: screenMode,
    width: setWidth,
    error: reportRuntimeError,
    setSourceLine,
    runId: () => runId,

    // Graphics
    pset: _pset,
    preset: _preset,
    point: _point,
    line: _line,
    circle: _circle,
    get: _get,
    put: _put,

    // Advanced Image
    loadimage: _loadImage,
    newimage: _newImage,
    copyimage: _copyImage,
    freeimage: _freeImage,
    putimage: _putImage,
    printstring: _printString,

    // Mouse
    mouseinput: _mouseInput,
    mousex: () => mouseX,
    mousey: () => mouseY,
    mousebutton: (b) => {
      // If b is supplied, check specific button
      if (b === 1) return mouseButtons & 1 ? -1 : 0;
      if (b === 2) return mouseButtons & 2 ? -1 : 0;
      if (b === 3) return mouseButtons & 4 ? -1 : 0;
      return mouseButtons ? -1 : 0;
    },
    mousewheel: _mouseWheel,
    mousehide: _mouseHide,
    mouseshow: _mouseShow,

    // Advanced Keyboard
    keydown: _keyDown,
    keyhit: _keyHit,
    keyclear: _keyClear,

    // VFS
    open: vfsOpen,
    close: vfsClose,
    printFile: vfsPrint,
    writeFile: vfsWrite,
    inputFile: vfsInputLine,
    inputFileLine: vfsInputLine,
    inputFileToken: vfsInputToken,
    inputFileChars: vfsInputChars,
    freefile: vfsFreeFile,
    eof: vfsEof,
    lof: vfsLof,
    loc: vfsLoc,
    field: vfsField,
    putFileValue: vfsPutValue,
    getFileValue: vfsGetValue,
    getFileFields: vfsGetFields,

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
    sndrawlen: _sndRawLen,
    sndrate: _sndRate,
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
    display: _display,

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

    // Graphics - PAINT
    paint: _paint,

    // NEW: DRAW command
    draw: _draw,

    // NEW: VIEW and WINDOW
    view: _view,
    viewPrint: _viewPrint,
    window: _window,

    // NEW: Palette
    palette: _palette,
    paletteUsing: _paletteUsing,
    pcopy: _pcopy,

    // NEW: File system
    rename: _rename,
    kill: _kill,
    mkdir: _mkdir,
    rmdir: _rmdir,
    chdir: _chdir,
    files: _files,
    seek: _seek,
    lock: _lock,
    unlock: _unlock,
    resetFiles: _resetFiles,
    fileexists: _fileExists,
    direxists: _dirExists,
    'dir$': _dir$,
    'cwd$': _cwd$,
    'startdir$': _startdir$,
    'command$': _command$,
    'environ$': _environ$,

    // NEW: Memory
    peek: _peek,
    poke: _poke,
    inp: _inp,
    out: _out,
    wait: _wait,
    defseg: _defSeg,

    // NEW: Shell
    shell: _shell,

    // NEW: Fullscreen
    fullscreen: _fullscreen,
    screenmove: _screenMove,
    screenicon: _screenIcon,
    icon: _icon,

    // NEW: Image destinations
    dest: _dest,
    source: _source,
    font: _setFont,
    loadfont: _loadFont,
    freefont: _freeFont,
    fontwidth: _fontWidthFn,
    fontheight: _fontHeightFn,

    // NEW: PRINT USING
    printusing: _printusing,

    // NEW: WRITE # helpers
    writeQuoted: _writeQuoted,
    fileNewline: FILE_NEWLINE,
    writeFileLine: _writeFileLine,

    // NEW: Memory operations
    memfree: _memfree,
    memcopy: _memcopy,
    memfill: _memfill,
    memimage: _memimage,

    // NEW: Alpha/Transparency
    setAlpha: _setAlpha,
    clearColor: _clearColor,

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
  windowContendX: _windowContendX,
  windowContendY: _windowContendY,
  windowUnContendX: _windowUnContendX,
  windowUnContendY: _windowUnContendY,
  
  // Character Mapping
  convertToUTF: _convertToUTF,
  convertTo437: _convertTo437,
  
  // Utility
  sub_Swap: _swap,
  toInteger: (v) => { const r = parseInt(v); return isNaN(r) ? 0 : r; },
  toFloat: (v) => { const r = parseFloat(v); return isNaN(r) ? 0 : r; },
  toBoolean: (v) => v ? -1 : 0,
  
  // Graphics
  sub_Circle: _circle,
  sub_Line: _line,
  sub_PSet: _pset,
  sub_PReset: _preset,
  sub_Paint: _paint,
  func_Point: _point,

    // Time
    timer,
    date$: dateStr,
    time$: timeStr,
    sleep,
    delay,

    // State accessors
    get CSRLIN() {
      return cursorRow;
    },
    get POS() {
      return cursorCol;
    },
    screenWidth: _screenWidth,
    screenHeight: _screenHeight,

    // Internal
    _keyBuffer: '',
    _fgColor: fgColor,
    _bgColor: bgColor,
  };

  // =========================================================================
  // MOUSE HANDLER
  // =========================================================================

  let mouseX = 0;
  let mouseY = 0;
  let mouseButtons = 0;
  let _mouseScroll = 0;
  let _hasMouseInput = false;

  // Mouse event handlers - optimized with RAF throttling
  // Cache button mapping for efficiency
  const BUTTON_MAP_DOWN = [1, 4, 2]; // JS button -> QB mask for mousedown
  const BUTTON_MAP_UP = [~1, ~4, ~2]; // JS button -> QB mask for mouseup (inverted)

  // Throttle mousemove with RAF for smooth performance
  let _mouseMoveQueued = false;
  let _lastMouseEvent = null;

  function _processMouseMove() {
    _mouseMoveQueued = false;
    if (!_lastMouseEvent) return;
    _hasMouseInput = true;

    const e = _lastMouseEvent;
    if (!canvas || canvas.style.display === 'none') {
      const rect = screen.getBoundingClientRect();
      mouseX = ((e.clientX - rect.left) / 9) | 0;
      mouseY = ((e.clientY - rect.top) / 18) | 0;
    } else {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      mouseX = ((e.clientX - rect.left) * scaleX) | 0;
      mouseY = ((e.clientY - rect.top) * scaleY) | 0;
    }
  }

  document.addEventListener(
    'mousemove',
    (e) => {
      _lastMouseEvent = e;
      if (!_mouseMoveQueued) {
        _mouseMoveQueued = true;
        requestAnimationFrame(_processMouseMove);
      }
    },
    { passive: true },
  );

  document.addEventListener(
    'mousedown',
    (e) => {
      // QB: 1=Left, 2=Right, 4=Middle
      // JS: 0=Left, 1=Middle, 2=Right
      const mask = BUTTON_MAP_DOWN[e.button];
      if (mask) mouseButtons |= mask;
      _hasMouseInput = true;
    },
    { passive: true },
  );

  document.addEventListener(
    'mouseup',
    (e) => {
      const mask = BUTTON_MAP_UP[e.button];
      if (mask) mouseButtons &= mask;
      _hasMouseInput = true;
    },
    { passive: true },
  );

  document.addEventListener('contextmenu', (e) => e.preventDefault());

  function _mouseInput() {
    // True once after new input, so that `WHILE _MOUSEINPUT: WEND` ends.
    const hadInput = _hasMouseInput;
    _hasMouseInput = false;
    return hadInput ? -1 : 0;
  }

  function _mouseWheel() {
    const val = _mouseScroll;
    _mouseScroll = 0; // Reset after reading
    return val;
  }

  function _mouseHide() {
    document.body.style.cursor = 'none';
    if (canvas) canvas.style.cursor = 'none';
  }

  function _mouseShow(style) {
    const cursorStyle = style || 'default';
    document.body.style.cursor = cursorStyle;
    if (canvas) canvas.style.cursor = cursorStyle;
  }

  // Mouse wheel event - passive for better performance
  document.addEventListener(
    'wheel',
    (e) => {
      _mouseScroll += e.deltaY > 0 ? 1 : -1;
      _hasMouseInput = true;
    },
    { passive: true },
  );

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

  window.addEventListener('dragover', (event) => {
    if (!acceptFileDropEnabled) return;
    event.preventDefault();
  });

  window.addEventListener('drop', (event) => {
    if (!acceptFileDropEnabled) return;
    event.preventDefault();
    droppedFiles = Array.from(event.dataTransfer?.files || []).map(
      (file) => file.path || file.name || '',
    );
  });

  // =========================================================================
  // ADVANCED KEYBOARD HANDLER
  // =========================================================================

  const keysDown = new Set();
  let keyHitBuffer = [];
  // keyBuffer is already declared at line 34 in the STATE section

  // Map special keys to QBasic scan codes
  const specialKeys = {
    ArrowUp: '\x00H',
    ArrowDown: '\x00P',
    ArrowLeft: '\x00K',
    ArrowRight: '\x00M',
    Home: '\x00G',
    End: '\x00O',
    PageUp: '\x00I',
    PageDown: '\x00Q',
    Insert: '\x00R',
    Delete: '\x00S',
    F1: '\x00;',
    F2: '\x00<',
    F3: '\x00=',
    F4: '\x00>',
    F5: '\x00?',
    F6: '\x00@',
    F7: '\x00A',
    F8: '\x00B',
    F9: '\x00C',
    F10: '\x00D',
    F11: '\x00\x85',
    F12: '\x00\x86',
    Enter: '\r',
    Escape: '\x1b',
    Backspace: '\b',
    Tab: '\t',
  };

  // Keyboard event listeners with buffer limits
  const MAX_KEY_BUFFER_SIZE = 256; // Limit buffer size to prevent memory bloat
  const MAX_INKEY_BUFFER_SIZE = 64;

  document.addEventListener('keydown', (e) => {
    const keyCode = e.keyCode || e.which;
    keysDown.add(keyCode);

    // Limit keyHitBuffer size
    if (keyHitBuffer.length < MAX_KEY_BUFFER_SIZE) {
      keyHitBuffer.push(keyCode);
    }

    // Add to INKEY$ buffer with size limit
    if (keyBuffer.length < MAX_INKEY_BUFFER_SIZE) {
      if (specialKeys[e.key]) {
        keyBuffer += specialKeys[e.key];
      } else if (e.key.length === 1) {
        keyBuffer += e.key;
      }
    }

    // Prevent default for arrow keys and other game keys to avoid scrolling
    if (
      [
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Space',
        ' ',
      ].includes(e.key)
    ) {
      e.preventDefault();
    }
  });

  document.addEventListener('keyup', (e) => {
    const keyCode = e.keyCode || e.which;
    keysDown.delete(keyCode);
  });

  // inkey function is already defined at line 729

  function _keyDown(keyCode) {
    // Check if a key is currently held down
    // QB64 uses scan codes, we'll support both
    return keysDown.has(keyCode) ? -1 : 0;
  }

  function _keyHit() {
    // Return the next key from buffer, or 0 if empty
    if (keyHitBuffer.length > 0) {
      return keyHitBuffer.shift();
    }
    return 0;
  }

  function _keyClear(_buffer) {
    // Clear all key buffers - use .length = 0 for better performance
    keyHitBuffer.length = 0;
    keyBuffer = '';
    keysDown.clear();
  }

  // =========================================================================
  // ADVANCED IMAGE HANDLING
  // =========================================================================

  const images = new Map(); // Image handles
  const MAX_IMAGES = 100; // Limit number of loaded images
  let nextImageId = -1000; // Negative IDs for user images

  // Helper to enforce image limit
  function _enforceImageLimit() {
    if (images.size >= MAX_IMAGES) {
      // Remove oldest image (first entry)
      const oldestId = images.keys().next().value;
      const oldImg = images.get(oldestId);
      if (oldImg) {
        if (oldImg.canvas) {
          oldImg.canvas.width = 0;
          oldImg.canvas.height = 0;
        }
        oldImg.ctx = null;
      }
      images.delete(oldestId);
      console.warn('[QBasic Runtime] Image limit reached, oldest image removed');
    }
  }

  async function _loadImage(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        _enforceImageLimit(); // Ensure we don't exceed limit
        const id = nextImageId--;
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = img.width;
        tempCanvas.height = img.height;
        const tempCtx = tempCanvas.getContext('2d');
        tempCtx.drawImage(img, 0, 0);
        images.set(id, {
          canvas: tempCanvas,
          ctx: tempCtx,
          width: img.width,
          height: img.height,
        });
        resolve(id);
      };
      img.onerror = () => resolve(-1); // Return -1 on error
      img.src = url;
    });
  }

  function _newImage(width, height, _mode) {
    _enforceImageLimit(); // Ensure we don't exceed limit
    const id = nextImageId--;
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = width;
    tempCanvas.height = height;
    const tempCtx = tempCanvas.getContext('2d');
    // Fill with black by default
    tempCtx.fillStyle = '#000000';
    tempCtx.fillRect(0, 0, width, height);
    images.set(id, {
      canvas: tempCanvas,
      ctx: tempCtx,
      width: width,
      height: height,
    });
    return id;
  }

  function _copyImage(srcId) {
    const src = images.get(srcId);
    if (!src) return -1;

    _enforceImageLimit(); // Ensure we don't exceed limit
    const id = nextImageId--;
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = src.width;
    tempCanvas.height = src.height;
    const tempCtx = tempCanvas.getContext('2d');
    tempCtx.drawImage(src.canvas, 0, 0);
    images.set(id, {
      canvas: tempCanvas,
      ctx: tempCtx,
      width: src.width,
      height: src.height,
    });
    return id;
  }

  function _freeImage(imageId) {
    const img = images.get(imageId);
    if (img) {
      // Release canvas memory by setting dimensions to 0
      if (img.canvas) {
        img.canvas.width = 0;
        img.canvas.height = 0;
      }
      img.ctx = null;
      images.delete(imageId);
    }
  }

  function _putImage(dx1, dy1, dx2, dy2, srcId, dstId, sx1, sy1, sx2, sy2) {
    // Get source image
    const src = srcId ? images.get(srcId) : null;
    const srcCanvas = src ? src.canvas : canvas;

    // Get destination context
    let dstCtx = ctx;
    if (dstId && images.has(dstId)) {
      dstCtx = images.get(dstId).ctx;
    }

    if (!srcCanvas || !dstCtx) return;

    // Calculate dimensions
    const srcW = sx2 !== undefined ? Math.abs(sx2 - sx1) : srcCanvas.width;
    const srcH = sy2 !== undefined ? Math.abs(sy2 - sy1) : srcCanvas.height;
    const dstW = dx2 !== undefined ? Math.abs(dx2 - dx1) : srcW;
    const dstH = dy2 !== undefined ? Math.abs(dy2 - dy1) : srcH;
    const normalizedSrcW = Math.max(0, Math.trunc(Number(srcW) || 0));
    const normalizedSrcH = Math.max(0, Math.trunc(Number(srcH) || 0));
    const normalizedDstW = Math.max(0, Math.trunc(Number(dstW) || 0));
    const normalizedDstH = Math.max(0, Math.trunc(Number(dstH) || 0));

    if (
      normalizedSrcW <= 0 ||
      normalizedSrcH <= 0 ||
      normalizedDstW <= 0 ||
      normalizedDstH <= 0
    ) {
      return;
    }

    dstCtx.drawImage(
      srcCanvas,
      sx1 || 0,
      sy1 || 0,
      normalizedSrcW,
      normalizedSrcH,
      dx1 || 0,
      dy1 || 0,
      normalizedDstW,
      normalizedDstH,
    );
  }

  function _printString(x, y, text, fontHandle) {
    if (!ctx) return;
    const fh = _fontHandles.get(fontHandle != null ? fontHandle : _currentFontHandle);
    ctx.font = fh ? fh.size + ' ' + fh.name : '16px monospace';
    ctx.fillStyle = _cssColor();
    const lineH = fh ? fh.height : 16;
    ctx.fillText(String(text), x, y + lineH);
  }

  // =========================================================================
  // ADVANCED SOUND HANDLING
  // =========================================================================

  const sounds = new Map();
  const MAX_SOUNDS = 32; // Limit number of loaded sounds
  let nextSoundId = 1;
  const rawSoundState = {
    handle: 0,
    sampleRate: 44100,
    samplesQueued: 0,
  };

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
    return new Promise((resolve) => {
      _enforceSoundLimit(); // Ensure we don't exceed limit

      const audio = new Audio(filename);
      audio.preload = 'auto';
      audio.volume = 1;
      audio.dataset.qbasicBalance = '0';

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
        resolve(-1);
      };

      audio.addEventListener('canplaythrough', onReady, { once: true });
      audio.addEventListener('error', onError, { once: true });
      audio.src = filename;
    });
  }

  function _sndPlay(sid) {
    const audio = _getSoundHandle(sid);
    if (audio) {
      audio.currentTime = 0;
      audio.loop = false;
      _safePlayAudio(audio);
    }
  }

  function _sndLoop(sid) {
    const audio = _getSoundHandle(sid);
    if (audio) {
      audio.currentTime = 0;
      audio.loop = true;
      _safePlayAudio(audio);
    }
  }

  async function _sndPlayFile(filename, volume) {
    const soundId = await _sndOpen(filename);
    if (soundId === -1) return -1;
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

  function _sndBal(sid, balance) {
    const audio = _getSoundHandle(sid);
    if (!audio) return 0;
    const pan = Math.max(-1, Math.min(1, Number(balance) || 0));
    audio.dataset.qbasicBalance = String(pan);
    return pan;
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

  function _sndOpenRaw(sampleRate) {
    rawSoundState.handle = nextSoundId++;
    rawSoundState.sampleRate = Math.max(8000, Math.trunc(Number(sampleRate) || 44100));
    rawSoundState.samplesQueued = 0;
    return rawSoundState.handle;
  }

  function _sndRaw(left, right) {
    if (!rawSoundState.handle) {
      _sndOpenRaw(44100);
    }
    const leftSample = Math.max(-1, Math.min(1, Number(left) || 0));
    const rightSample = right === undefined
      ? leftSample
      : Math.max(-1, Math.min(1, Number(right) || 0));
    if (Number.isFinite(leftSample) && Number.isFinite(rightSample)) {
      rawSoundState.samplesQueued++;
    }
    return rawSoundState.samplesQueued;
  }

  function _sndRawLen() {
    return rawSoundState.samplesQueued / rawSoundState.sampleRate;
  }

  function _sndRate() {
    return rawSoundState.sampleRate;
  }

  function _sndRawDone() {
    rawSoundState.samplesQueued = 0;
    return -1;
  }

  function _console(enabled) {
    consoleEnabled = Boolean(enabled);
    const visibility = consoleEnabled ? 'visible' : 'hidden';
    if (screen) screen.style.visibility = visibility;
    if (canvas) canvas.style.visibility = visibility;
  }

  function _consoletitle(title) {
    const normalized = normalizeCrtText(title);
    document.title = normalized || 'QBasic Nexus CRT';
  }

  function _consoleinput() {
    return keyBuffer.length > 0 ? inkey() : '';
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

  function _screenWidth(imageHandle) {
    const image = images.get(Number(imageHandle));
    if (image?.width) return image.width;
    return Math.max(1, Math.round(canvas?.width || 640));
  }

  function _screenHeight(imageHandle) {
    const image = images.get(Number(imageHandle));
    if (image?.height) return image.height;
    return Math.max(1, Math.round(canvas?.height || 400));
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

  function _display() {
    // In browser, canvas auto-displays. This is a no-op but included for compatibility.
    // Could be used for double-buffering in future.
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

  async function resetRuntimeState() {
    runId++;
    await _resetFiles();

    // Stop all sounds and reset audio system
    soundSystem.reset();

    // Clear all images from memory - release canvas resources
    for (const [_id, img] of images) {
      try {
        if (img.canvas) {
          img.canvas.width = 0;
          img.canvas.height = 0;
        }
        if (img.ctx) {
          img.ctx = null;
        }
      } catch (_e) {
        /* ignore */
      }
    }
    images.clear();

    // Clear image buffers (GET/PUT) - ImageData doesn't need explicit cleanup
    imageBuffers.clear();
    _nextBufferId = 1;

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

    // Clear any remaining VFS file handles
    for (const key of Object.keys(fileHandles)) {
      delete fileHandles[key];
    }

    // Clear keyboard/mouse state
    keysDown.clear();
    keyHitBuffer.length = 0; // Faster than reassigning
    _mouseScroll = 0;
    mouseButtons = 0;
    _lastMouseEvent = null;
    _mouseMoveQueued = false;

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
    _colorRGBCache.clear();
    resetChunkTransfer();

    // Clear screen - use textContent for faster DOM clear
    screen.textContent = '';

    // Reset state
    cursorRow = 1;
    cursorCol = 1;
    fgColor = 7;
    bgColor = 0;
    keyBuffer = '';
    currentSourceLine = 0;
    nextPromptId = 1;
    lastFrameTime = 0;
    lastX = 0;
    lastY = 0;
    nextImageId = -1000;
    _defSegBase = 0;
    _mainMemory.fill(0);
    _ioPorts.fill(0);
    consoleEnabled = true;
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

    // Reset font system
    _fontHandles.clear();
    _nextFontHandle = 1;
    _currentFontHandle = 0;

    for (let i = 0; i < DEFAULT_COLORS.length; i++) {
      COLORS[i] = DEFAULT_COLORS[i];
    }

    // Clear graphics canvas
    if (ctx && canvas) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // Clear temp canvas to free memory
    if (_tempCanvas) {
      _tempCanvas.width = 0;
      _tempCanvas.height = 0;
    }

    emitRuntimeEvent('clear', {
      reason: 'runtime_reset',
      sourceLine: 0,
    });
  }

  function executeProgram(code, filename) {
    emitRuntimeEvent('run_start', {
      filename: filename || 'Program',
      sourceLine: 0,
    });
    print('▶ RUNNING: ' + (filename || 'Program'), true);
    print('', true);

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
