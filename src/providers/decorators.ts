import vscode = require('vscode');
import { mightContainTodoKeyword, scanTodoComments } from '../shared/todoComments';
import { BoundedCache } from '../shared/boundedCache';

// Matches: _RGB32(r, g, b), _RGBA32(r, g, b, a), _RGB(r, g, b), _RGBA(r, g, b, a)
// The optional 4th argument is the alpha value, except for _RGB, where it is an
// image handle.
const COLOR_PATTERN = /\b(_RGB32|_RGBA32|_RGB|_RGBA)\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*(\d+))?\s*\)/gi;

class QBasicColorProvider {
  /**
   * Provide colors for the current document.
   * This is called by VS Code to find colors in the document to display color boxes next to them.
   */
  provideDocumentColors(document, _token) {
    const colors = [];
    const text = document.getText();
    const upperText = text.toUpperCase();

    // Fast path: if there are no occurrences of "_RGB", skip everything
    if (!upperText.includes('_RGB')) {
      return colors;
    }

    let match;
    COLOR_PATTERN.lastIndex = 0;
    while ((match = COLOR_PATTERN.exec(text)) !== null) {
      const type = match[1].toUpperCase();
      const isAlpha = type !== '_RGB';
      
      const r = parseInt(match[2], 10);
      const g = parseInt(match[3], 10);
      const b = parseInt(match[4], 10);
      let a = 255;
      
      if (isAlpha && match[5] !== undefined) {
        a = parseInt(match[5], 10);
      }

      // Ensure RGB values are within 0-255 range
      if (r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255 && (!isAlpha || (a >= 0 && a <= 255))) {
        // VS Code expects colors to be float values from 0.0 to 1.0
        const color = new vscode.Color(r / 255, g / 255, b / 255, a / 255);
        
        const startPos = document.positionAt(match.index);
        const endPos = document.positionAt(match.index + match[0].length);
        const range = new vscode.Range(startPos, endPos);
        
        colors.push(new vscode.ColorInformation(range, color));
      }
    }

    return colors;
  }

  /**
   * Provide the string representations of the color when the user picks a new color in the color picker.
   */
  provideColorPresentations(color, context, _token) {
    const r = Math.round(color.red * 255);
    const g = Math.round(color.green * 255);
    const b = Math.round(color.blue * 255);
    const a = Math.round(color.alpha * 255);

    // Keep the function the code calls, and its 4th argument
    COLOR_PATTERN.lastIndex = 0;
    const original = COLOR_PATTERN.exec(context.document.getText(context.range));
    const type = original ? original[1].toUpperCase() : '_RGB';
    let fourth = original?.[5];
    if (type !== '_RGB' && (type !== '_RGB32' || fourth !== undefined || a !== 255)) {
      fourth = String(a);
    }

    const args = [r, g, b, ...(fourth === undefined ? [] : [fourth])];
    return [new vscode.ColorPresentation(`${type}(${args.join(', ')})`)];
  }
}

// ── Inline TODO Highlighter ──────────────────────────────────────────────────

let timeout = null;
// Bounded: one entry per document that has been decorated. Previously only
// pruned on close, so opening many files in one session grew it unbounded.
const DECORATION_CACHE_LIMIT = 24;
const decorationCache = new BoundedCache(DECORATION_CACHE_LIMIT);

const todoDecorationType = vscode.window.createTextEditorDecorationType({
  backgroundColor: 'rgba(255, 165, 0, 0.2)', // Orange background
  color: '#ffa500',                          // Orange text
  fontWeight: 'bold',
  borderRadius: '2px'
});

const fixmeDecorationType = vscode.window.createTextEditorDecorationType({
  backgroundColor: 'rgba(255, 0, 0, 0.2)',   // Red background
  color: '#ff4444',                          // Red text
  fontWeight: 'bold',
  borderRadius: '2px'
});

const noteDecorationType = vscode.window.createTextEditorDecorationType({
  backgroundColor: 'rgba(50, 150, 255, 0.2)', // Blue background
  color: '#4db8ff',                           // Blue text
  fontWeight: 'bold',
  borderRadius: '2px'
});

function setDecorationGroups(editor, groups) {
  editor.setDecorations(todoDecorationType, groups.todoOptions);
  editor.setDecorations(fixmeDecorationType, groups.fixmeOptions);
  editor.setDecorations(noteDecorationType, groups.noteOptions);
}

function buildDecorationGroups(matches) {
  const groups = {
    todoOptions: [],
    fixmeOptions: [],
    noteOptions: [],
  };

  for (const match of matches) {
    const startPos = new vscode.Position(match.line, match.start);
    const endPos = new vscode.Position(match.line, match.end);
    const decoration = { range: new vscode.Range(startPos, endPos) };

    if (match.keyword === 'TODO') {
      groups.todoOptions.push(decoration);
    } else if (
      match.keyword === 'FIXME' ||
      match.keyword === 'FIXIT' ||
      match.keyword === 'HACK' ||
      match.keyword === 'BUG'
    ) {
      groups.fixmeOptions.push(decoration);
    } else if (match.keyword === 'NOTE') {
      groups.noteOptions.push(decoration);
    }
  }

  return groups;
}

function updateDecorations(editor) {
  if (!editor || editor.document.languageId !== 'qbasic') {
    return;
  }

  const cacheKey = editor.document.uri.toString();
  const cached = decorationCache.get(cacheKey);
  if (cached && cached.version === editor.document.version) {
    setDecorationGroups(editor, cached.groups);
    return;
  }

  const text = editor.document.getText();

  // Fast path to completely bypass regex testing if no matched words exist
  if (!mightContainTodoKeyword(text)) {
    const emptyGroups = {
      todoOptions: [],
      fixmeOptions: [],
      noteOptions: [],
    };
    decorationCache.set(cacheKey, {
      version: editor.document.version,
      groups: emptyGroups,
    });
    setDecorationGroups(editor, emptyGroups);
    return;
  }

  const groups = buildDecorationGroups(scanTodoComments(text));
  decorationCache.set(cacheKey, {
    version: editor.document.version,
    groups,
  });
  setDecorationGroups(editor, groups);
}

function triggerUpdateDecorations(editor) {
  if (timeout) {
      clearTimeout(timeout);
      timeout = undefined;
  }
  timeout = setTimeout(() => updateDecorations(editor), 300);
}

function activateDecorators(context) {
    let activeEditor = vscode.window.activeTextEditor;

    if (activeEditor) {
        triggerUpdateDecorations(activeEditor);
    }

    vscode.window.onDidChangeActiveTextEditor(editor => {
        activeEditor = editor;
        if (editor) {
            triggerUpdateDecorations(activeEditor);
        }
    }, null, context.subscriptions);

    vscode.workspace.onDidChangeTextDocument(event => {
        if (activeEditor && event.document === activeEditor.document) {
            triggerUpdateDecorations(activeEditor);
        }
    }, null, context.subscriptions);

    vscode.workspace.onDidCloseTextDocument((document) => {
        decorationCache.delete(document.uri.toString());
    }, null, context.subscriptions);
}

export {
  QBasicColorProvider,
  activateDecorators,
};
