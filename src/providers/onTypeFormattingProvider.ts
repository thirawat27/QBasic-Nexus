/**
 * QBasic Nexus - Provider: On-Type Formatting
 * Auto-indent triggered after pressing Enter inside a QBasic block
 */

import vscode = require('vscode');
import { PROCEDURE_RE, isContinued, isInLibrary } from '../shared/blockScanner';
import { getOnTypeIndentText } from '../shared/editorLayout';

class QBasicOnTypeFormattingEditProvider {
  /**
   * Provides on-type formatting edits (triggered after newline)
   * @param {vscode.TextDocument} document
   * @param {vscode.Position} position
   * @param {string} ch - The character that triggered formatting
   * @returns {vscode.TextEdit[]}
   */
  provideOnTypeFormattingEdits(document, position, ch) {
    if (ch !== '\n' || position.line === 0) {
      return [];
    }

    let statement = document.lineAt(position.line - 1).text;
    let first = position.line - 1;
    for (; first > 0; first--) {
      const text = document.lineAt(first - 1).text;
      if (!isContinued(text)) break;
      statement = `${text}\n${statement}`;
    }
    const inLibrary =
      PROCEDURE_RE.test(statement.trimStart()) &&
      isInLibrary((line) => document.lineAt(line).text, first);
    const indentText = getOnTypeIndentText(statement, undefined, inLibrary);
    return indentText ? [vscode.TextEdit.insert(position, indentText)] : [];
  }
}

export {
  QBasicOnTypeFormattingEditProvider,
};
