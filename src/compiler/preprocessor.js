'use strict';

const fs = require('fs');
const path = require('path');
const { DiagnosticCollector, ErrorCategory } = require('./error-recovery');
const { colorConstants } = require('./color-constants');
const { INCLUDE_START, INCLUDE_END } = require('./constants');

// QBasic writes $INCLUDE, $DYNAMIC and $STATIC in a comment.
const DIRECTIVE_RE =
  /^\s*(?:(?:'|REM\s)\s*)?\$(INCLUDE|DYNAMIC|STATIC)\b(.*)$|^\s*\$(IF|ELSEIF|ELSE|ENDIF|END|LET|ERROR|COLOR|INCLUDEONCE|EMBED)\b(.*)$/i;
const HAS_DIRECTIVE_RE = new RegExp(DIRECTIVE_RE.source, 'im');
const MAX_INCLUDE_DEPTH = 32;

// The QB64-PE release whose rules `$IF VERSION` programs can count on.
const QB64PE_VERSION = '4.8.1';

function formatPreprocessorErrors(diagnostics) {
  return diagnostics
    .getAll()
    .filter((diag) => diag.severity === 'error')
    .map((diag) => {
      const line = Number.isInteger(diag.line) ? diag.line + 1 : '?';
      const column = Number.isInteger(diag.column) ? diag.column : 0;
      return `line ${line}:${column} ${diag.message}`;
    })
    .join('; ');
}

function preprocessSource(source, options = {}) {
  const diagnostics = new DiagnosticCollector();
  const metadata = {
    directives: {
      dynamic: false,
      static: false,
    },
    includedFiles: [],
  };

  const sourcePath = options.sourcePath
    ? path.resolve(String(options.sourcePath))
    : null;
  const cwd = options.cwd ? path.resolve(String(options.cwd)) : process.cwd();
  const rootDir = sourcePath ? path.dirname(sourcePath) : cwd;

  const expandedSource = expandSource(String(source ?? ''), {
    diagnostics,
    metadata,
    currentDir: rootDir,
    sourcePath,
    includeSet: sourcePath ? new Set([sourcePath]) : new Set(),
    depth: 0,
    rootDir,
    flags: predefinedFlags(),
    conditions: [],
    includedOnce: new Set(),
    color: null,
  });

  return {
    source: expandedSource.replace(COLOR_MARK, (_mark, set) =>
      colorConstants(Number(set), expandedSource),
    ),
    diagnostics,
    metadata,
  };
}

const COLOR_WORD = "'\u0001COLOR";
const COLOR_MARK = new RegExp(`^${COLOR_WORD}(\\d+)$`, 'gm');

/** The names that $IF knows before the first $LET. */
function predefinedFlags() {
  const flag = (value) => (value ? '-1' : '0');
  const is64Bit = !['ia32', 'arm'].includes(process.arch);
  return new Map([
    ['WINDOWS', flag(process.platform === 'win32')],
    ['WIN', flag(process.platform === 'win32')],
    ['LINUX', flag(process.platform === 'linux')],
    ['MAC', flag(process.platform === 'darwin')],
    ['MACOSX', flag(process.platform === 'darwin')],
    ['32BIT', flag(!is64Bit)],
    ['64BIT', flag(is64Bit)],
    ['VERSION', QB64PE_VERSION],
    ['_QB64PE_', '-1'],
    ['_ARM_', flag(process.arch.startsWith('arm'))],
    ...['_EXPLICIT_', '_EXPLICITARRAY_', '_ASSERTS_', '_CONSOLE_', '_DEBUG_', '_SOCKETS_'].map(
      (name) => /** @type {[string, string]} */ ([name, '0']),
    ),
  ]);
}

function compareVersions(left, right) {
  const [a, b] = [left, right].map((version) => version.split('.').map(Number));
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] || 0) - (b[i] || 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

/** One part of a $IF condition: `NAME` or `NAME = value`. */
function evaluateComparison(text, flags) {
  const isSet = (value) => value !== undefined && value !== '' && value !== '0';
  const match = /^(.+?)\s*(<=|=<|>=|=>|<>|><|=|<|>)\s*(.+)$/.exec(text);
  if (!match) return /^-?[\d.]+$/.test(text) ? Number(text) !== 0 : isSet(flags.get(text));

  const [, name, operator, expected] = match;
  const actual = flags.get(name);
  const isNot = operator === '<>' || operator === '><';
  if (expected === 'UNDEFINED') return (actual === undefined) !== isNot;
  if (expected === 'DEFINED') return (actual !== undefined) !== isNot;
  if (actual === undefined) return isNot;

  let order = actual < expected ? -1 : actual > expected ? 1 : 0;
  if (name === 'VERSION') order = compareVersions(actual, expected);
  else if (!Number.isNaN(Number(actual)) && !Number.isNaN(Number(expected))) {
    order = Math.sign(Number(actual) - Number(expected));
  }
  return (
    (order === 0 && !isNot && operator.includes('=')) ||
    (order < 0 && operator.includes('<')) ||
    (order > 0 && operator.includes('>'))
  );
}

/** AND, OR and XOR count from left to right, as in QB64-PE. */
function evaluateCondition(text, flags) {
  const parts = text.toUpperCase().trim().split(/\s+(AND|OR|XOR)\s+/);
  let result = evaluateComparison(parts[0], flags);
  for (let i = 1; i < parts.length; i += 2) {
    const next = evaluateComparison(parts[i + 1], flags);
    if (parts[i] === 'AND') result = result && next;
    else if (parts[i] === 'OR') result = result || next;
    else result = result !== next;
  }
  return result;
}

/**
 * $IF, $ELSEIF, $ELSE and $END IF. Returns a message for a line that does not
 * fit, else null.
 */
function applyCondition(directive, rest, context) {
  const { conditions, flags } = context;
  const current = conditions[conditions.length - 1];
  const text = rest.replace(/'.*$/, '').trim();

  if (directive === 'END') {
    if (!/^IF$/i.test(text)) return 'Expected $END IF';
    if (conditions.length <= context.outerConditions) return '$END IF without $IF';
    conditions.pop();
    return null;
  }
  if (directive !== 'IF' && conditions.length <= context.outerConditions) {
    return `$${directive} without $IF`;
  }
  if (directive === 'ELSE') {
    if (current.hasElse) return '$IF block already has $ELSE statement in it';
    Object.assign(current, { active: current.outer && !current.done, done: true, hasElse: true });
    return null;
  }

  const condition = /^(.+?)\s*THEN$/i.exec(text)?.[1];
  if (!condition) return `Expected $${directive} condition THEN`;
  // Two words without a comparison, as in `NOT LINUX`, mean nothing to $IF.
  const hasGap = (part) => !/[=<>]/.test(part) && /\S\s+\S/.test(part.trim());
  if (condition.split(/\s+(?:AND|OR|XOR)\s+/i).some(hasGap)) return 'Invalid Resolution of $IF; check statements';
  if (directive === 'IF') {
    const outer = current ? current.active : true;
    const active = outer && evaluateCondition(condition, flags);
    conditions.push({ outer, active, done: active, hasElse: false });
    return null;
  }
  if (current.hasElse) return '$ELSEIF after $ELSE';
  current.active = current.outer && !current.done && evaluateCondition(condition, flags);
  current.done = current.done || current.active;
  return null;
}

/** Remembers the metacommands and options that $IF can ask for. */
function noteFlag(line, flags) {
  const match =
    /^\s*(?:\$(ASSERTS|CONSOLE|DEBUG)\b|\$UNSTABLE\s*:\s*(SOCKETS|HTTP)|OPTION\s+(_EXPLICITARRAY|_EXPLICIT)\b)/i.exec(line);
  if (!match) return;
  if (match[1]) flags.set(`_${match[1].toUpperCase()}_`, '-1');
  else if (match[2]) flags.set('_SOCKETS_', '-1');
  else flags.set(`${match[3].toUpperCase()}_`, '-1');
}

/** The statement that carries the bytes of an $EMBED file into the program. */
function embedFile(rest, context) {
  const match = /^\s*:\s*'([^']+)'\s*,\s*'([^']+)'/.exec(rest);
  if (!match) return { message: "Expected $EMBED:'filename','handle'" };
  let data = null;
  for (const directory of [context.currentDir, context.rootDir]) {
    try {
      data = fs.readFileSync(path.resolve(directory, match[1].replace(/\\/g, '/')));
      break;
    } catch (_error) {
      // Not here: try the folder of the main program.
    }
  }
  if (!data) return { missing: `Could not find the $EMBED file "${match[1]}"` };
  return { code: `_EMBEDDATA "${match[2]}", "${data.toString('base64')}"` };
}

function expandSource(source, context) {
  if (context.depth > MAX_INCLUDE_DEPTH) {
    context.diagnostics.error(
      ErrorCategory.SYNTAX,
      `Maximum $INCLUDE depth of ${MAX_INCLUDE_DEPTH} exceeded`,
      0,
      0,
    );
    return source;
  }

  // Fast-path: completely skip array allocation + split + join if there's
  // no hint of a directive anywhere in the source block.
  if (source.indexOf('$') === -1 || !HAS_DIRECTIVE_RE.test(source)) {
    return source;
  }

  const lines = source.split(/\r?\n/);
  const output = [];
  const outerConditions = context.conditions.length;
  const conditionContext = { ...context, outerConditions };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const match = DIRECTIVE_RE.exec(line);
    const isActive = context.conditions.every((condition) => condition.active);

    if (!match) {
      if (isActive) noteFlag(line, context.flags);
      output.push(isActive ? line : `' ${line}`);
      continue;
    }

    let directive = (match[1] || match[3]).toUpperCase();
    let rest = match[2] || match[4] || '';
    if (directive === 'ELSE' && /^\s+IF\b/i.test(rest)) {
      directive = 'ELSEIF';
      rest = rest.replace(/^\s+IF\b/i, '');
    }
    if (directive === 'ENDIF') {
      directive = 'END';
      rest = `IF${rest}`;
    }
    const fail = (message) =>
      context.diagnostics.error(
        ErrorCategory.SYNTAX,
        message,
        index,
        0,
        Math.max(line.length, 1),
      );

    if (['IF', 'ELSEIF', 'ELSE', 'END'].includes(directive)) {
      const message = applyCondition(directive, rest, conditionContext);
      if (message) fail(message);
      output.push(`' ${line.trim()}`);
      continue;
    }

    if (!isActive) {
      output.push(`' ${line.trim()}`);
      continue;
    }

    if (directive === 'LET') {
      const assignment = /^\s*([A-Z0-9_]+)\s*=\s*([^']*)/i.exec(rest);
      if (assignment) {
        context.flags.set(assignment[1].toUpperCase(), assignment[2].trim().toUpperCase());
      } else {
        fail('Expected $LET name = value');
      }
      output.push(`' ${line.trim()}`);
      continue;
    }

    if (directive === 'ERROR') {
      fail(rest.trim() || '$ERROR');
      output.push(`' ${line.trim()}`);
      continue;
    }

    if (directive === 'COLOR') {
      const set = /^\s*:\s*(0|32)\s*(?:'.*)?$/.exec(rest)?.[1];
      const other = context.flags.get('$COLOR');
      if (!set) fail('Expected $COLOR:0 or $COLOR:32');
      else if (other && other !== set) {
        fail(`$COLOR:${other} already set, cannot use both color sets together`);
      }
      output.push(set && !other ? `${COLOR_WORD}${set}` : `' ${line.trim()}`);
      if (set) context.flags.set('$COLOR', set);
      continue;
    }

    if (directive === 'INCLUDEONCE') {
      if (context.sourcePath) context.includedOnce.add(context.sourcePath);
      output.push(`' ${line.trim()}`);
      continue;
    }

    if (directive === 'EMBED') {
      const embedded = embedFile(rest, context);
      if (embedded.message) fail(embedded.message);
      if (embedded.missing) {
        context.diagnostics.warning(ErrorCategory.SYNTAX, embedded.missing, index, 0, line.length);
      }
      output.push(embedded.code || `' ${line.trim()}`);
      continue;
    }

    if (directive === 'DYNAMIC') {
      context.metadata.directives.dynamic = true;
      context.metadata.directives.static = false;
      output.push(`' ${line.trim()}`);
      continue;
    }

    if (directive === 'STATIC') {
      context.metadata.directives.static = true;
      context.metadata.directives.dynamic = false;
      output.push(`' ${line.trim()}`);
      continue;
    }

    const includePath = parseIncludePath(rest);
    if (!includePath) {
      context.diagnostics.error(
        ErrorCategory.SYNTAX,
        'Invalid $INCLUDE directive. Expected a quoted path.',
        index,
        0,
        Math.max(line.length, 1),
      );
      output.push(`' ${line.trim()}`);
      continue;
    }

    // QB64 looks beside the including file first, then beside the program.
    const resolvedPath =
      [context.currentDir, context.rootDir]
        .map((directory) => path.resolve(directory, includePath.replace(/\\/g, '/')))
        .find((candidate) => fs.existsSync(candidate)) ||
      path.resolve(context.currentDir, includePath);
    if (context.includedOnce.has(resolvedPath)) {
      output.push(`' ${line.trim()}`);
      continue;
    }
    if (context.includeSet.has(resolvedPath)) {
      context.diagnostics.error(
        ErrorCategory.SYNTAX,
        `Circular $INCLUDE detected for "${resolvedPath}"`,
        index,
        0,
        Math.max(line.length, 1),
      );
      output.push(`' ${line.trim()}`);
      continue;
    }

    let includeSource;
    try {
      includeSource = fs.readFileSync(resolvedPath, 'utf8');
    } catch (_error) {
      context.diagnostics.error(
        ErrorCategory.SYNTAX,
        `Could not resolve $INCLUDE "${includePath}" from "${context.currentDir}"`,
        index,
        0,
        Math.max(line.length, 1),
      );
      output.push(`' ${line.trim()}`);
      continue;
    }

    context.metadata.includedFiles.push(resolvedPath);
    const nextIncludeSet = new Set(context.includeSet);
    nextIncludeSet.add(resolvedPath);
    // Between the marks the lexer keeps the line of the $INCLUDE itself.
    output.push(
      `${INCLUDE_START}${includePath}`,
      expandSource(includeSource, {
        ...context,
        currentDir: path.dirname(resolvedPath),
        sourcePath: resolvedPath,
        includeSet: nextIncludeSet,
        depth: context.depth + 1,
      }),
      INCLUDE_END,
    );
  }

  if (context.conditions.length > outerConditions) {
    context.diagnostics.error(ErrorCategory.SYNTAX, '$IF without $END IF', lines.length - 1, 0);
    context.conditions.length = outerConditions;
  }

  return output.join('\n');
}

function parseIncludePath(input) {
  const trimmed = String(input || '').trim().replace(/^:/, '').trim();
  const quotedMatch = trimmed.match(/^(['"])(.+?)\1/);

  if (quotedMatch) {
    return quotedMatch[2];
  }

  return null;
}

module.exports = {
  formatPreprocessorErrors,
  preprocessSource,
};
