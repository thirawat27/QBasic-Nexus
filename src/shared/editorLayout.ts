import { KEYWORDS, FUNCTIONS } from '../../languageData';
import { PATTERNS } from '../providers/patterns';
import { LINE_NUMBER_RE, createBlockReader, readContinuedLine } from './blockScanner';

const UPPER_KEYWORDS = new Set(
  [
    ...Object.keys(KEYWORDS),
    ...Object.keys(FUNCTIONS),
    'AS',
    'TO',
    'STEP',
    'UNTIL',
    'IS',
    'AND',
    'OR',
    'NOT',
    'MOD',
    'XOR',
    'EQV',
    'IMP',
    'SHARED',
    'PRESERVE',
    'ANY',
    'APPEND',
    'BINARY',
    'OUTPUT',
    'INPUT',
    'RANDOM',
    'BEEP',
  ].map((keyword) => keyword.toUpperCase()),
);

// Group 2: the name after ALIAS is the one in the library, where case matters.
const FORMAT_TOKEN_RE = /("(?:[^"]|"")*"|'.*|\bREM\b.*)|(?<=\bALIAS\s+)([\w:.]+)|([a-zA-Z_][a-zA-Z0-9_$%!#&]*)/gi;

function capitalizeQBasicLine(text = '') {
  return text.replace(FORMAT_TOKEN_RE, (match, literal, alias, word) => {
    if (literal || alias) return match;
    if (word && UPPER_KEYWORDS.has(word.toUpperCase())) {
      return word.toUpperCase();
    }
    return match;
  });
}

function formatQBasicLines(
  lines: string[] = [],
  options: { insertSpaces?: boolean; tabSize?: number } = {},
): string[] {
  const insertSpaces = options.insertSpaces !== false;
  const tabSize = Number.isInteger(options.tabSize) ? options.tabSize : 4;
  const indentUnit = insertSpaces ? ' '.repeat(tabSize) : '\t';
  const texts = lines.map((line) => (typeof line === 'string' ? line : ''));
  const readBlocks = createBlockReader();
  const formattedLines = [];
  let level = 0;

  for (let index = 0; index < texts.length; index++) {
    if (!texts[index].trim()) {
      formattedLines.push(texts[index]);
      continue;
    }

    const { code, end } = readContinuedLine(texts, index);
    // Indenting a numbered line would move its number.
    const steps = LINE_NUMBER_RE.test(code) ? [] : readBlocks(code);

    // Only what the line starts with moves the line itself.
    let next = 0;
    while (steps[next] === 'close') {
      level = Math.max(0, level - 1);
      next++;
    }
    const lineLevel = steps[next] === 'mid' ? Math.max(0, level - 1) : level;
    formattedLines.push(indentUnit.repeat(lineLevel) + capitalizeQBasicLine(texts[index]).trimStart());

    // The lines it continues on are part of what it opened, as in `SUB x (a, _`.
    if (end > index) {
      const opened = steps[0] === 'open' && !/^\s*IF\b/i.test(code) ? 1 : 0;
      const indent = indentUnit.repeat(lineLevel + opened);
      while (index < end) {
        index++;
        const text = texts[index];
        formattedLines.push(text.trim() ? indent + capitalizeQBasicLine(text).trimStart() : text);
      }
    }

    for (; next < steps.length; next++) {
      if (steps[next] === 'open') level++;
      else if (steps[next] === 'close') level = Math.max(0, level - 1);
      // A stray ELSE or CASE still indents what follows it.
      else if (steps[next] === 'mid') level = Math.max(1, level);
    }
  }

  return formattedLines;
}

function collectQBasicFoldingRanges(lines = []) {
  const ranges = [];
  const stack = [];
  const texts = lines.map((line) => (typeof line === 'string' ? line : ''));
  const readBlocks = createBlockReader();
  let commentStart = -1;
  let statementEnd = -1;

  for (let index = 0; index < texts.length; index++) {
    const line = texts[index];
    
    // Fast path skip blank lines somewhat
    if (!line.trim()) {
      continue;
    }

    if (index > statementEnd) {
      const { code, end } = readContinuedLine(texts, index);
      statementEnd = end;
      for (const step of readBlocks(code)) {
        if (step === 'open') {
          stack.push(index);
        } else if (step === 'close' && stack.length > 0) {
          const start = stack.pop();
          if (end > start) {
            ranges.push({ start, end, kind: undefined });
          }
        }
      }
    }

    const isComment = PATTERNS.COMMENT.test(line);
    if (isComment && commentStart === -1) {
      commentStart = index;
    } else if (!isComment && commentStart !== -1) {
      if (index - 1 > commentStart) {
        ranges.push({ start: commentStart, end: index - 1, kind: 'comment' });
      }
      commentStart = -1;
    }
  }

  if (commentStart !== -1 && lines.length - 1 > commentStart) {
    ranges.push({
      start: commentStart,
      end: lines.length - 1,
      kind: 'comment',
    });
  }

  return ranges;
}

/**
 * The indentation of the line after `prevLine`, or null to leave it alone.
 * `prevLine` can be several lines when a statement continues with `_`.
 * `inLibrary` tells that it is between DECLARE LIBRARY and END DECLARE.
 */
function getOnTypeIndentText(prevLine = '', tabUnit = '    ', inLibrary = false) {
  const lines = String(prevLine ?? '').split('\n');
  const { code } = readContinuedLine(lines, 0);
  if (LINE_NUMBER_RE.test(code)) return null;

  const indent = lines[0].match(/^\s*/)?.[0] || '';
  const steps = createBlockReader(inLibrary)(code);
  let depth = 0;
  let next = 0;
  while (steps[next] === 'close') next++;
  if (steps[next] === 'mid') depth++;
  for (; next < steps.length; next++) {
    if (steps[next] === 'open') depth++;
    else if (steps[next] === 'close') depth--;
  }

  if (depth > 0) return indent + tabUnit.repeat(depth);
  return steps[0] === 'close' && depth === 0 ? indent : null;
}

export {
  capitalizeQBasicLine,
  collectQBasicFoldingRanges,
  formatQBasicLines,
  getOnTypeIndentText,
};
