import { CONFIG } from '../extension/constants';
import { maskCode } from '../shared/sourceText';

const LINE_NUMBER_PATTERN = /^\s*(\d+)\s*/;
/**
 * Code that names a line number: GOTO 100, GOSUB 100, IF ... THEN 100 ELSE
 * 200, RESTORE / RESUME / RUN / RETURN 100, the lists of ON x GOTO 100, 200,
 * and ERL = 100.
 */
const LINE_REFERENCE_RE =
  /\b(?:((?:GO\s*TO|GO\s*SUB|THEN|ELSE|RESTORE|RESUME|RUN|RETURN)\s+)(\d+(?:\s*,\s*\d+)*)|(ERL\s*[<>=]+\s*)(\d+))/gi;

/** An inclusive range of 0-based line indexes. */
interface LineBlock {
  start: number;
  end: number;
}

function sanitizePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getVscode() {
  return require('vscode');
}

function getConfigValue(key, fallback) {
  const { getConfig } = require('../extension/utils');
  return getConfig(key, fallback);
}

function stripLineNumber(line) {
  return line.replace(LINE_NUMBER_PATTERN, '');
}

/** The line's own number ("010" -> 10), or null. */
function lineNumberOf(line: string): number | null {
  const match = LINE_NUMBER_PATTERN.exec(line);
  return match ? Number(match[1]) : null;
}

/** The line numbers a line refers to, with their column. */
function findLineReferences(line: string) {
  const references: Array<{ number: number; index: number; length: number }> = [];
  for (const match of maskCode(line).matchAll(LINE_REFERENCE_RE)) {
    const prefix = match[1] ?? match[3];
    for (const digits of (match[2] ?? match[4]).matchAll(/\d+/g)) {
      const number = Number(digits[0]);
      // ON ERROR GOTO 0 and RESUME 0 do not name a line.
      if (number === 0) continue;
      references.push({
        number,
        index: match.index + prefix.length + digits.index,
        length: digits[0].length,
      });
    }
  }
  return references;
}

function findReferencedNumbers(lines: string[]): Set<number> {
  return new Set(lines.flatMap((line) => findLineReferences(line).map(({ number }) => number)));
}

/** Rewrite the line numbers a line refers to (`renamed`: old -> new). */
function rewriteLineReferences(line: string, renamed: Map<number, number>) {
  let out = line;
  for (const { number, index, length } of findLineReferences(line).reverse()) {
    const next = renamed.get(number);
    if (next !== undefined) out = out.slice(0, index) + next + out.slice(index + length);
  }
  return out;
}

function wholeDocument(lines: string[]): LineBlock[] {
  return [{ start: 0, end: lines.length - 1 }];
}

function countChanged(before: string[], after: string[]) {
  return before.filter((line, index) => line !== after[index]).length;
}

function splitTextLines(text) {
  const eolMatch = text.match(/\r\n|\n/);
  const eol = eolMatch ? eolMatch[0] : '\n';
  const hasTrailingEol = /(?:\r\n|\n)$/.test(text);
  const lines = text.length === 0 ? [''] : text.split(/\r\n|\n/);

  if (hasTrailingEol) lines.pop();

  return { lines, eol, hasTrailingEol };
}

function joinTextLines(lines, eol, hasTrailingEol) {
  const joined = lines.join(eol);
  return hasTrailingEol ? `${joined}${eol}` : joined;
}

/**
 * Remove the line numbers in `blocks`, except the numbers that code anywhere
 * in the document still refers to: without them the program would not run.
 * @param lines every line of the document
 */
function removeLineNumbersInLines(lines: string[], blocks: LineBlock[] = wholeDocument(lines)) {
  const referenced = findReferencedNumbers(lines);
  const nextLines = [...lines];
  let kept = 0;

  for (const { start, end } of blocks) {
    for (let index = start; index <= end; index++) {
      const number = lineNumberOf(lines[index]);
      if (number === null) continue;
      if (referenced.has(number)) kept++;
      else nextLines[index] = stripLineNumber(lines[index]);
    }
  }

  return { lines: nextLines, changed: countChanged(lines, nextLines), kept };
}

/**
 * Number the lines in `blocks` in one sequence, and update the code anywhere
 * in the document that refers to a number that changed. Blank lines get no
 * number, unless something jumps to them.
 *
 * When a new number is already used outside the blocks, nothing changes and
 * `conflicts` lists those numbers.
 * @param lines every line of the document
 */
function renumberLinesInLines(
  lines: string[],
  options: { start?: number; step?: number } = {},
  blocks: LineBlock[] = wholeDocument(lines),
) {
  const start = sanitizePositiveInteger(options.start, 1);
  const step = sanitizePositiveInteger(options.step, 1);
  const referenced = findReferencedNumbers(lines);
  const renamed = new Map<number, number>();
  const assigned = new Set<number>();
  const inBlocks = new Set<number>();
  const nextLines = [...lines];

  let current = start;
  let blankLines = 0;

  for (const block of blocks) {
    for (let index = block.start; index <= block.end; index++) {
      inBlocks.add(index);
      const oldNumber = lineNumberOf(lines[index]);
      const stripped = stripLineNumber(lines[index]);
      const isBlank = !stripped.trim();

      if (isBlank && !referenced.has(oldNumber)) {
        nextLines[index] = stripped;
        blankLines++;
        continue;
      }

      if (oldNumber !== null && !renamed.has(oldNumber)) renamed.set(oldNumber, current);
      nextLines[index] = isBlank ? String(current) : `${current} ${stripped}`;
      assigned.add(current);
      current += step;
    }
  }

  const conflicts = lines
    .filter((_line, index) => !inBlocks.has(index))
    .map(lineNumberOf)
    .filter((number) => assigned.has(number));
  if (conflicts.length > 0) {
    return { lines: [...lines], changed: 0, numberedLines: 0, blankLines: 0, start, step, conflicts };
  }

  const rewritten = nextLines.map((line) => rewriteLineReferences(line, renamed));
  return {
    lines: rewritten,
    changed: countChanged(lines, rewritten),
    numberedLines: assigned.size,
    blankLines,
    start,
    step,
    conflicts,
  };
}

function removeLineNumbersFromText(text) {
  const { lines, eol, hasTrailingEol } = splitTextLines(text);
  const result = removeLineNumbersInLines(lines);

  return {
    ...result,
    text: joinTextLines(result.lines, eol, hasTrailingEol),
  };
}

function renumberLinesFromText(text: string, options: { start?: number; step?: number } = {}) {
  const { lines, eol, hasTrailingEol } = splitTextLines(text);
  const result = renumberLinesInLines(lines, options);

  return {
    ...result,
    text: joinTextLines(result.lines, eol, hasTrailingEol),
  };
}

function getActiveQBasicEditor() {
  const vscode = getVscode();
  const editor = vscode.window.activeTextEditor;

  if (!editor || editor.document.languageId !== CONFIG.LANGUAGE_ID) {
    vscode.window.showWarningMessage('Please open a QBasic file first.');
    return null;
  }

  return editor;
}

function getTargetLineRanges(editor) {
  const selections = editor.selections.filter((selection) => !selection.isEmpty);

  if (selections.length === 0) {
    return [{ start: 0, end: editor.document.lineCount - 1 }];
  }

  const ranges = selections
    .map((selection) => {
      const start = selection.start.line;
      let end = selection.end.line;

      if (selection.end.character === 0 && end > start) end--;

      return { start, end: Math.max(start, end) };
    })
    .sort((left, right) => left.start - right.start);

  return ranges.reduce((merged, range) => {
    const previous = merged[merged.length - 1];

    if (!previous || range.start > previous.end + 1) {
      merged.push({ ...range });
      return merged;
    }

    previous.end = Math.max(previous.end, range.end);
    return merged;
  }, []);
}

/**
 * Run a transform over the whole document, because code anywhere can refer to
 * a line, limited to the selected blocks, and apply the lines it changed.
 */
async function applyLineTransform(editor, transform, buildMessage, emptyMessage) {
  const vscode = getVscode();
  const document = editor.document;
  const originalLines = [];
  for (let lineNumber = 0; lineNumber < document.lineCount; lineNumber++) {
    originalLines.push(document.lineAt(lineNumber).text);
  }

  const result = transform(originalLines, getTargetLineRanges(editor));

  if (result.conflicts?.length > 0) {
    vscode.window.showErrorMessage(
      `Cannot renumber the selection: line number ${result.conflicts.slice(0, 5).join(', ')} is already used ` +
        'outside it. Choose another start number, or renumber the whole file.',
    );
    return false;
  }

  if (result.changed === 0) {
    vscode.window.showInformationMessage(emptyMessage(result));
    return false;
  }

  const edit = new vscode.WorkspaceEdit();
  result.lines.forEach((line, index) => {
    if (line !== originalLines[index]) {
      edit.replace(document.uri, document.lineAt(index).range, line);
    }
  });

  const applied = await vscode.workspace.applyEdit(edit);

  if (!applied) {
    vscode.window.showErrorMessage('Failed to update line numbers.');
    return false;
  }

  vscode.window.showInformationMessage(buildMessage(result));
  return true;
}

function describeKept(kept: number) {
  return kept > 0 ? ` Kept ${kept} that GOTO, GOSUB or other code refers to.` : '';
}

async function removeLineNumbers() {
  const editor = getActiveQBasicEditor();
  if (!editor) return;

  await applyLineTransform(
    editor,
    removeLineNumbersInLines,
    (result) =>
      `Removed line numbers from ${result.changed} line(s).${describeKept(result.kept)}`,
    (result) =>
      result.kept > 0
        ? `No line numbers were removed.${describeKept(result.kept)}`
        : 'No line numbers were found in the current selection.',
  );
}

async function renumberLines() {
  const editor = getActiveQBasicEditor();
  if (!editor) return;

  const start = sanitizePositiveInteger(
    getConfigValue(CONFIG.LINE_NUMBER_START, 1),
    1,
  );
  const step = sanitizePositiveInteger(
    getConfigValue(CONFIG.LINE_NUMBER_STEP, 1),
    1,
  );

  await applyLineTransform(
    editor,
    (lines, blocks) => renumberLinesInLines(lines, { start, step }, blocks),
    (result) =>
      `Renumbered ${result.numberedLines} line(s) from ${start} with step ${step}.`,
    () => 'Nothing to renumber in the current selection.',
  );
}

export {
  stripLineNumber,
  removeLineNumbersInLines,
  renumberLinesInLines,
  removeLineNumbersFromText,
  renumberLinesFromText,
  removeLineNumbers,
  renumberLines,
};
