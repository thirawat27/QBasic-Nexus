/**
 * Finds where blocks (SUB, IF, FOR, ...) start and end, one statement at a
 * time, so `FOR i = 1 TO 3: PRINT i: NEXT` and a condition that goes on after
 * `_` are read as QB64 reads them. Pure functions, no VS Code dependency.
 */

import { PATTERNS } from '../providers/patterns';
import { maskCode } from './sourceText';

type BlockStep = 'open' | 'close' | 'mid' | 'other';

const LINE_NUMBER_RE = /^\s*\d+(?=\s)/;
// DECLARE LIBRARY, DECLARE DYNAMIC LIBRARY, ...
const LIBRARY_START_RE = /^DECLARE\s+(?:[A-Z]+\s+)?LIBRARY\b/i;
const LIBRARY_END_RE = /^END\s+DECLARE\b/i;
const PROCEDURE_RE = /^(?:SUB|FUNCTION)\b/i;

/**
 * The line without its comment and the contents of its strings.
 * `IF x THEN ' note` opens a block, but REM is a statement: QB64 reads
 * `IF x THEN REM note` as a complete one-line IF.
 */
function getBlockCode(line: string): string {
  const code = maskCode(line).trimEnd();
  return /\bTHEN$/i.test(code) && /^\s*REM\b/i.test(line.slice(code.length))
    ? `${code} REM`
    : code;
}

/** `_` continues a line only as its very last character, not before a comment. */
function isContinued(line: string): boolean {
  const text = line.trimEnd();
  return text.endsWith('_') && maskCode(text).endsWith('_');
}

/**
 * Read the statement line that starts at `start`, with the lines it continues on.
 * @returns the code in one piece, and the index of its last line
 */
function readContinuedLine(lines: string[], start: number): { code: string; end: number } {
  let code = '';
  let end = start;
  while (end < lines.length - 1 && isContinued(lines[end])) {
    code += `${getBlockCode(lines[end]).slice(0, -1)} `;
    end++;
  }
  return { code: code + getBlockCode(lines[end]), end };
}

/**
 * Make a reader that tells what each statement of a line does to the blocks
 * around it, in order. Give it the lines from top to bottom: a SUB between
 * DECLARE LIBRARY and END DECLARE only names a procedure and opens no block.
 */
function createBlockReader(inLibrary = false): (code: string) => BlockStep[] {
  return (code) => {
    const steps: BlockStep[] = [];
    const statements = code.replace(LINE_NUMBER_RE, '').split(':');

    for (let index = 0; index < statements.length; index++) {
      const statement = statements[index].trim();
      if (!statement) continue;

      const opens = PATTERNS.BLOCK_START.test(statement);
      if (/^IF\b/i.test(statement) && !(opens && index === statements.length - 1)) {
        // A one-line IF: the rest of the line belongs to it.
        steps.push('other');
        break;
      }

      if (LIBRARY_START_RE.test(statement)) {
        inLibrary = true;
        steps.push('open');
      } else if (LIBRARY_END_RE.test(statement)) {
        inLibrary = false;
        steps.push('close');
      } else if (inLibrary && PROCEDURE_RE.test(statement)) {
        steps.push('other');
      } else if (opens) {
        steps.push('open');
      } else if (PATTERNS.BLOCK_END.test(statement)) {
        steps.push('close');
        // The library above is not finished yet.
        if (/^END\s+(?:SUB|FUNCTION)\b/i.test(statement)) inLibrary = false;
        // NEXT j, i ends two loops.
        if (/^NEXT\b/i.test(statement)) {
          for (const char of statement) if (char === ',') steps.push('close');
        }
      } else {
        steps.push(PATTERNS.BLOCK_MID.test(statement) ? 'mid' : 'other');
      }
    }

    return steps;
  };
}

/** Whether the line is between DECLARE LIBRARY and END DECLARE. */
function isInLibrary(lineAt: (index: number) => string, line: number): boolean {
  for (let index = line - 1; index >= 0; index--) {
    const code = getBlockCode(lineAt(index)).trim();
    if (LIBRARY_START_RE.test(code)) return true;
    if (LIBRARY_END_RE.test(code) || /^END\s+(?:SUB|FUNCTION)\b/i.test(code)) return false;
  }
  return false;
}

export {
  LIBRARY_END_RE,
  LIBRARY_START_RE,
  LINE_NUMBER_RE,
  PROCEDURE_RE,
  createBlockReader,
  isContinued,
  isInLibrary,
  readContinuedLine,
};
