/**
 * QBasic Nexus - Document Analysis
 * Provides comprehensive analysis of QBasic documents including symbols, variables, and statistics
 */

import { KEYWORDS } from '../../languageData';
import { PATTERNS, makeAssignRegex, makeDimRegex, makeIdentifierRegex } from '../providers/patterns';
import { BoundedCache } from './boundedCache';
import { maskCode } from './sourceText';

// A full analysis retains the document split into lines (plus a lazily built
// uppercase copy), so this cache is the largest heap consumer in the extension
// host. Cap it: entries are pure recomputable speed cache.
const ANALYSIS_CACHE_LIMIT = 24;
// Per-analysis identifier match memo. One entry per distinct identifier looked
// up in that document; unbounded it grows with every rename/reference query.
const IDENTIFIER_MATCH_CACHE_LIMIT = 128;

// O(1) keyword lookup set (avoids object property access overhead)
const KEYWORDS_UPPER_SET = new Set(Object.keys(KEYWORDS).map(k => k.toUpperCase()));

/**
 * Symbol kinds for QBasic code elements
 * @readonly
 * @enum {string}
 */
const SYMBOL_KIND = Object.freeze({
  FUNCTION: 'function',
  METHOD: 'method',
  STRUCT: 'struct',
  CONSTANT: 'constant',
  EVENT: 'event',
});

/** Where a name is declared. Lines and columns are 0-based. */
export interface Definition {
  line: number;
  start: number;
  end: number;
  detail: string;
  kind: string;
  file?: string;
}

/** A SUB, FUNCTION, TYPE, CONST or label shown in the outline. */
export interface SymbolEntry {
  name: string;
  detail: string;
  kind: string;
  line: number;
  file?: string;
}

export interface DocumentAnalysis {
  lines: string[];
  linesUpper: string[] | null;
  totalLines: number;
  codeLines: number;
  commentLines: number;
  blankLines: number;
  subCount: number;
  funcCount: number;
  typeCount: number;
  constCount: number;
  dimCount: number;
  labelCount: number;
  gotoCount: number;
  gosubCount: number;
  selectCount: number;
  textLength: number;
  variables: string[];
  symbols: SymbolEntry[];
  definitions: Map<string, Definition>;
  identifierMatchCache: BoundedCache | null;
  /** Memo slot used by the completion provider. */
  dynamicCompletionItems?: unknown[];
}

export interface IdentifierMatch {
  line: number;
  start: number;
  end: number;
}

/**
 * Cache for document analysis results
 * @type {InstanceType<typeof BoundedCache>}
 */
const analysisCache = new BoundedCache(ANALYSIS_CACHE_LIMIT);

const GOTO_RE = /\bGOTO\b/gi;
const GOSUB_RE = /\bGOSUB\b/gi;
const SELECT_CASE_RE = /^\s*SELECT\s+CASE\b/i;
const DECLARATION_CONTEXT_RE = /\b(?:DIM|SUB|FUNCTION|TYPE|CONST)\s*$/i;
// Inside a DATA statement, whose unquoted items are text, not names.
const DATA_CONTEXT_RE = /(?:^\s*\d*|:)\s*DATA\s[^:]*$/i;
const DIM_PREFIX_RE = /^\s*DIM\s+(?:SHARED\s+)?/i;

function countRegexMatches(regex, text) {
  regex.lastIndex = 0;
  let count = 0;
  while (regex.exec(text) !== null) {
    count++;
  }
  regex.lastIndex = 0;
  return count;
}

function getUppercaseLines(analysis) {
  if (!Array.isArray(analysis?.lines)) {
    return null;
  }

  if (!Array.isArray(analysis.linesUpper)) {
    analysis.linesUpper = analysis.lines.map((line) => line.toUpperCase());
  }

  return analysis.linesUpper;
}

function getIdentifierMatchCache(analysis) {
  if (!analysis || typeof analysis !== 'object') {
    return null;
  }

  if (!(analysis.identifierMatchCache instanceof BoundedCache)) {
    analysis.identifierMatchCache = new BoundedCache(
      IDENTIFIER_MATCH_CACHE_LIMIT,
    );
  }

  return analysis.identifierMatchCache;
}

/**
 * Register a definition in the definitions map
 * @param {Map<string, Definition>} definitions - Definitions map
 * @param {string} name - Symbol name
 * @param {Definition} definition - Definition object
 */
function registerDefinition(definitions, name, definition) {
  const key = name.toUpperCase();
  if (!definitions.has(key)) {
    definitions.set(key, definition);
  }
}

/**
 * Get the range of a captured group in a regex match
 * @param {RegExpExecArray} match - Regex match result
 * @param {string} groupValue - Captured group value
 * @returns {{start: number, end: number}} Character range
 */
function getCaptureRange(match, groupValue) {
  if (!match || typeof groupValue !== 'string') {
    return { start: 0, end: 0 };
  }

  const fullMatch = match[0] || '';
  const relativeStart = fullMatch.toUpperCase().lastIndexOf(groupValue.toUpperCase());
  const start =
    (match.index ?? 0) + (relativeStart >= 0 ? relativeStart : 0);

  return {
    start,
    end: start + groupValue.length,
  };
}

/**
 * Extract DIM declarations from a line, handling comma-separated variables
 * @param {string} line - Source code line
 * @returns {Array<{name: string, start: number, end: number}>} Extracted declarations
 */
function extractDimDeclarations(line = '') {
  const prefixMatch = DIM_PREFIX_RE.exec(line);
  if (!prefixMatch) return [];

  const declarations = [];
  const bodyStart = prefixMatch[0].length;
  const body = line.slice(bodyStart);

  let segmentStart = 0;
  let depth = 0;

  const pushSegment = (segmentEnd) => {
    const rawSegment = body.slice(segmentStart, segmentEnd);
    const leadingWhitespace = rawSegment.match(/^\s*/)?.[0].length || 0;
    const trimmedSegment = rawSegment.slice(leadingWhitespace);
    const nameMatch = /^([a-zA-Z_][a-zA-Z0-9_$%!#&]*)/.exec(trimmedSegment);

    if (nameMatch) {
      const start = bodyStart + segmentStart + leadingWhitespace;
      declarations.push({
        name: nameMatch[1],
        start,
        end: start + nameMatch[1].length,
      });
    }

    segmentStart = segmentEnd + 1;
  };

  for (let index = 0; index < body.length; index++) {
    const char = body[index];

    if (char === '(') {
      depth++;
      continue;
    }

    if (char === ')') {
      depth = Math.max(0, depth - 1);
      continue;
    }

    if (char === ',' && depth === 0) {
      pushSegment(index);
    }
  }

  pushSegment(body.length);
  return declarations;
}

/**
 * Analyze QBasic source code and extract symbols, variables, and statistics
 * @param {string} text - QBasic source code
 * @returns {DocumentAnalysis} Analysis result with symbols, variables, and stats
 */
function analyzeQBasicText(text = '') {
  if (typeof text !== 'string') {
    text = String(text ?? '');
  }

  // Fast split: avoid regex engine overhead by scanning char-codes directly
  const lines = [];
  let lineStart = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = i < text.length ? text.charCodeAt(i) : 10;
    if (c === 10) { // \n
      // If previous char was \r, exclude it
      const end = (i > lineStart && text.charCodeAt(i - 1) === 13) ? i - 1 : i;
      lines.push(text.slice(lineStart, end));
      lineStart = i + 1;
    }
  }

  const dimRe = makeDimRegex();
  const assignRe = makeAssignRegex();
  const variables = new Set();
  const symbols = [];
  const definitions = new Map();

  let codeLines = 0;
  let commentLines = 0;
  let blankLines = 0;
  let subCount = 0;
  let funcCount = 0;
  let typeCount = 0;
  let constCount = 0;
  let dimCount = 0;
  let labelCount = 0;
  let gotoCount = 0;
  let gosubCount = 0;
  let selectCount = 0;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      blankLines++;
      continue;
    }

    const upperTrimmed = trimmed.toUpperCase();
    if (upperTrimmed.startsWith("'") || upperTrimmed.startsWith('REM ') || upperTrimmed === 'REM') {
      commentLines++;
      continue;
    }

    codeLines++;

    if (upperTrimmed.startsWith('DECLARE ')) {
      continue;
    }

    const upperLine = upperTrimmed; // Instead of re-doing it, we already have upperTrimmed which is good enough for inclusion checks. Wait, line.toUpperCase() might have spaces intact but upperTrimmed lacks leading spaces, which is totally fine for includes().
    let match;

    if (upperLine.includes('GOTO')) {
      gotoCount += countRegexMatches(GOTO_RE, line);
    }

    if (upperLine.includes('GOSUB')) {
      gosubCount += countRegexMatches(GOSUB_RE, line);
    }
    
    if (upperLine.includes('SELECT CASE')) {
      if (SELECT_CASE_RE.test(line)) selectCount++;
    }

    if (upperLine.includes('DIM')) {
      const dimDeclarations = extractDimDeclarations(line);
      if (dimDeclarations.length > 0) {
        dimCount++;
        for (const declaration of dimDeclarations) {
          variables.add(declaration.name);
          registerDefinition(definitions, declaration.name, {
            line: index,
            start: declaration.start,
            end: declaration.end,
            detail: 'DIM',
            kind: 'variable',
          });
        }
      } else {
        dimRe.lastIndex = 0;
        while ((match = dimRe.exec(line)) !== null) {
          dimCount++;
          variables.add(match[1]);
          const range = getCaptureRange(match, match[1]);
          registerDefinition(definitions, match[1], {
            line: index,
            start: range.start,
            end: range.end,
            detail: 'DIM',
            kind: 'variable',
          });
        }
      }
    }

    if (line.includes('=')) {
      assignRe.lastIndex = 0;
      while ((match = assignRe.exec(line)) !== null) {
        const variableName = match[1];
        if (!KEYWORDS_UPPER_SET.has(variableName.toUpperCase())) {
          variables.add(variableName);
        }
      }
    }

    if (upperTrimmed.startsWith('SUB ') || upperTrimmed.startsWith('FUNCTION ')) {
      if ((match = PATTERNS.SUB_DEF.exec(line))) {
        const kind =
          match[1].toUpperCase() === 'FUNCTION'
            ? SYMBOL_KIND.FUNCTION
            : SYMBOL_KIND.METHOD;

        if (kind === SYMBOL_KIND.FUNCTION) {
          funcCount++;
        } else {
          subCount++;
        }

        symbols.push({
          name: match[2],
          detail: match[1].toUpperCase(),
          kind,
          line: index,
        });
        const range = getCaptureRange(match, match[2]);
        registerDefinition(definitions, match[2], {
          line: index,
          start: range.start,
          end: range.end,
          detail: match[1].toUpperCase(),
          kind,
        });
        continue;
      }
    }

    if (upperTrimmed.startsWith('TYPE ')) {
      if ((match = PATTERNS.TYPE_DEF.exec(line))) {
        typeCount++;
        symbols.push({
          name: match[1],
          detail: 'TYPE',
          kind: SYMBOL_KIND.STRUCT,
          line: index,
        });
        const range = getCaptureRange(match, match[1]);
        registerDefinition(definitions, match[1], {
          line: index,
          start: range.start,
          end: range.end,
          detail: 'TYPE',
          kind: SYMBOL_KIND.STRUCT,
        });
        continue;
      }
    }

    if (upperTrimmed.startsWith('CONST ')) {
      if ((match = PATTERNS.CONST_DEF.exec(line))) {
        constCount++;
        symbols.push({
          name: match[1],
          detail: 'CONST',
          kind: SYMBOL_KIND.CONSTANT,
          line: index,
        });
        const range = getCaptureRange(match, match[1]);
        registerDefinition(definitions, match[1], {
          line: index,
          start: range.start,
          end: range.end,
          detail: 'CONST',
          kind: SYMBOL_KIND.CONSTANT,
        });
        continue;
      }
    }

    if (trimmed.includes(':')) {
      if ((match = PATTERNS.LABEL.exec(line))) {
        labelCount++;
        symbols.push({
          name: match[1],
          detail: 'Label',
          kind: SYMBOL_KIND.EVENT,
          line: index,
        });
        const range = getCaptureRange(match, match[1]);
        registerDefinition(definitions, match[1], {
          line: index,
          start: range.start,
          end: range.end,
          detail: 'Label',
          kind: SYMBOL_KIND.EVENT,
        });
      }
    }
  }

  return {
    lines,
    linesUpper: null,
    totalLines: lines.length,
    codeLines,
    commentLines,
    blankLines,
    subCount,
    funcCount,
    typeCount,
    constCount,
    dimCount,
    labelCount,
    gotoCount,
    gosubCount,
    selectCount,
    textLength: text.length,
    variables: Array.from(variables),
    symbols,
    definitions,
    identifierMatchCache: null,
  };
}

/**
 * Get cached analysis for a VS Code document
 * @param {import('vscode').TextDocument} document - VS Code document
 * @returns {DocumentAnalysis} Cached or fresh analysis result
 */
function getDocumentAnalysis(document) {
  if (!document || typeof document.getText !== 'function' || !document.uri) {
    return analyzeQBasicText('');
  }

  const key = document.uri.toString();
  const cached = analysisCache.get(key);
  if (cached && cached.version === document.version) {
    return cached.analysis;
  }

  const analysis = analyzeQBasicText(document.getText());
  analysisCache.set(key, { version: document.version, analysis });
  return analysis;
}

/**
 * Invalidate cached analysis for a document
 * @param {import('vscode').Uri | string} uri - Document URI
 */
function invalidateDocumentAnalysis(uri) {
  if (!uri) return;
  const key = typeof uri === 'string' ? uri : uri.toString();
  analysisCache.delete(key);
}

/**
 * Clear all cached document analyses
 */
function clearDocumentAnalysisCache() {
  analysisCache.clear();
}

/**
 * Find definition of an identifier in analysis result
 * @param {DocumentAnalysis} analysis - Document analysis
 * @param {string} identifier - Identifier to find
 * @returns {Definition | null} Definition or null if not found
 */
function findDefinitionInAnalysis(analysis, identifier) {
  if (!analysis?.definitions || !identifier) {
    return null;
  }

  return analysis.definitions.get(identifier.toUpperCase()) || null;
}

/**
 * Find all matches of an identifier in the code of an analysis result (not in
 * strings, comments or DATA)
 * @param {DocumentAnalysis} analysis - Document analysis
 * @param {string} identifier - Identifier to find
 * @param {{includeDeclaration?: boolean}} options - Search options
 * @returns {Array<{line: number, start: number, end: number}>} Match locations
 */
function findIdentifierMatchesInAnalysis(
  analysis: { lines: string[]; definitions?: Map<string, Definition>; linesUpper?: string[] | null; identifierMatchCache?: BoundedCache | null } | null | undefined,
  identifier: string,
  options: { includeDeclaration?: boolean } = {},
): IdentifierMatch[] {
  if (!analysis || !Array.isArray(analysis.lines) || !identifier) {
    return [];
  }

  const includeDeclaration = options.includeDeclaration !== false;
  const definition = includeDeclaration
    ? null
    : findDefinitionInAnalysis(analysis, identifier);
  const cacheKey = `${identifier.toUpperCase()}\x00${includeDeclaration ? '1' : '0'}`;
  const identifierMatchCache = getIdentifierMatchCache(analysis);

  if (identifierMatchCache?.has(cacheKey)) {
    return identifierMatchCache.get(cacheKey);
  }

  const matches = [];
  const wordPattern = makeIdentifierRegex(identifier, 'gi');

  const identifierUpper = identifier.toUpperCase();
  // Use precomputed uppercase lines if available for fast substring checks
  const linesUpper = getUppercaseLines(analysis);

  for (let lineNumber = 0; lineNumber < analysis.lines.length; lineNumber++) {
    const line = analysis.lines[lineNumber];
    
    // Fast path: skip lines that definitely don't contain the identifier
    const lineU = linesUpper ? linesUpper[lineNumber] : line.toUpperCase();
    if (!lineU.includes(identifierUpper)) {
      continue;
    }

    let match;
    const code = maskCode(line);

    wordPattern.lastIndex = 0;

    while ((match = wordPattern.exec(code)) !== null) {
      const beforeMatch = code.substring(0, match.index);
      if (DATA_CONTEXT_RE.test(beforeMatch)) {
        continue;
      }

      if (!includeDeclaration) {
        const isDefinitionMatch =
          definition &&
          definition.line === lineNumber &&
          definition.start === match.index &&
          definition.end === match.index + match[0].length;

        if (isDefinitionMatch) {
          continue;
        }

        if (DECLARATION_CONTEXT_RE.test(beforeMatch)) {
          continue;
        }
      }

      matches.push({
        line: lineNumber,
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  identifierMatchCache?.set(cacheKey, matches);
  return matches;
}

/**
 * Find all matches of an identifier in a VS Code document
 * @param {import('vscode').TextDocument} document - VS Code document
 * @param {string} identifier - Identifier to find
 * @param {{includeDeclaration?: boolean}} options - Search options
 * @returns {Array<{line: number, start: number, end: number}>} Match locations
 */
function findDocumentIdentifierMatches(
  document: import('vscode').TextDocument,
  identifier: string,
  options: { includeDeclaration?: boolean } = {},
): IdentifierMatch[] {
  return findIdentifierMatchesInAnalysis(
    getDocumentAnalysis(document),
    identifier,
    options,
  );
}

export {
  SYMBOL_KIND,
  analyzeQBasicText,
  getDocumentAnalysis,
  invalidateDocumentAnalysis,
  clearDocumentAnalysisCache,
  extractDimDeclarations,
  findDefinitionInAnalysis,
  findIdentifierMatchesInAnalysis,
  findDocumentIdentifierMatches,
};
