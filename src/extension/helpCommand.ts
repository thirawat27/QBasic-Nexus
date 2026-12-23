/**
 * QBasic Nexus - Help
 * Opens the help page of the keyword at the cursor, as F1 does in the IDE of
 * QB64: from the folder of the compiler, or else the wiki.
 */

import fs = require('fs');
import path = require('path');
import vscode = require('vscode');
import { KEYWORDS, FUNCTIONS } from '../../languageData';
import { CONFIG } from './constants';
import { getConfig } from './utils';
import { getCompilerIdentity } from './qb64AutoDetect';
import { resolveCompilerPath } from './qb64Compiler';
import { buildKeywordSearchEntries, findKeywordEntryAtPosition, getTokenAtPosition } from '../shared/keywordLookup';
import { isQB64PEIdentity } from '../shared/qb64peCompat';
import {
  findHelpPages,
  linkMarkdownPages,
  markdownFileName,
  parseHelpLinks,
  wikiTextFileName,
  wikiTextToMarkdown,
  wikiUrl,
} from '../shared/helpPages';

const HELP_SCHEME = 'qbasic-help';
const KEYWORD_SEARCH_ENTRIES = buildKeywordSearchEntries(KEYWORDS);

/** Text of the open help pages, by address. */
const pageTexts = new Map<string, string>();

const readText = (file) => fs.promises.readFile(file, 'utf8').catch(() => null);

/** The help folder of the compiler in use, and which of the two compilers it is. */
async function findHelpFolder() {
  const { compilerPath } = await resolveCompilerPath(getConfig(CONFIG.COMPILER_PATH));
  if (!compilerPath) return { folder: null, isQB64PE: true };
  // The command on the PATH may be a link to the real program.
  const program = await fs.promises.realpath(compilerPath).catch(() => compilerPath);
  return {
    folder: path.join(path.dirname(program), 'internal', 'help'),
    isQB64PE: isQB64PEIdentity(await getCompilerIdentity(compilerPath)),
  };
}

/** What the cursor is on, from the longest keyword to the bare word. */
function keywordsAt(document, position) {
  const line = document.lineAt(position.line).text;
  const keyword = findKeywordEntryAtPosition(line, position.character, KEYWORD_SEARCH_ENTRIES);
  const token = getTokenAtPosition(line, position.character);
  const word = /^[$_]?[A-Z]\w*\$?/.exec(token)?.[0] || '';
  return [...new Set([keyword?.label, token, word].filter(Boolean))];
}

async function choosePage(document, position, links) {
  const keywords = keywordsAt(document, position);
  for (const keyword of keywords) {
    const pages = findHelpPages(links, keyword);
    if (pages.length === 1) return pages[0];
    if (pages.length > 1) {
      return vscode.window.showQuickPick(pages, { title: `Help for ${keyword}`, placeHolder: 'Select a help page' });
    }
  }
  const known = keywords.find((keyword) => KEYWORDS[keyword] || FUNCTIONS[keyword]);
  if (!known) {
    void vscode.window.showInformationMessage(
      keywords.length ? `There is no help page for "${keywords[0]}".` : 'Place the cursor on a QBasic keyword to open its help page.',
    );
  }
  return known;
}

async function openHelp() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== CONFIG.LANGUAGE_ID) return;

  const { folder, isQB64PE } = await findHelpFolder();
  const links = parseHelpLinks((folder && (await readText(path.join(folder, 'links.bin')))) || '');
  const page = await choosePage(editor.document, editor.selection.active, links);
  if (!page) return;

  const [name] = page.split('#');
  const text = folder && (await readText(path.join(folder, isQB64PE ? wikiTextFileName(name) : markdownFileName(name))));
  const url = wikiUrl(page, isQB64PE);
  if (!text) {
    await vscode.env.openExternal(vscode.Uri.parse(url, true));
    return;
  }

  const uri = vscode.Uri.from({ scheme: HELP_SCHEME, path: `/${name.replace(/[/\\]/g, '-')}.md` });
  const body = isQB64PE ? wikiTextToMarkdown(text) : linkMarkdownPages(text);
  pageTexts.set(uri.toString(), `# ${name.replace(/[\\`*_<>[\]]/g, '\\$&')}\n\n[Open this page in the wiki](${url})\n\n${body}\n`);
  // The page opens beside the active editor, which may be another one by now.
  await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, selection: editor.selection });
  await vscode.commands.executeCommand('markdown.showPreviewToSide', uri);
}

const helpContentProvider = {
  provideTextDocumentContent: (uri) => pageTexts.get(uri.toString()) || '',
};

export {
  HELP_SCHEME,
  helpContentProvider,
  openHelp,
};
