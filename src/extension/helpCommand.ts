/**
 * QBasic Nexus - Help
 * Opens the help page of the keyword at the cursor, as F1 does in the IDE of
 * QB64: from the folder of the compiler, or else the wiki. The page has a panel
 * of its own, as the Markdown preview of VS Code sends the links between pages
 * to the browser and does not stay in a window it was moved to.
 */

import crypto = require('crypto');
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
  pageOfWikiUrl,
  parseHelpLinks,
  wikiTextFileName,
  wikiTextToMarkdown,
  wikiUrl,
} from '../shared/helpPages';

const KEYWORD_SEARCH_ENTRIES = buildKeywordSearchEntries(KEYWORDS);

let helpPanel: vscode.WebviewPanel | null = null;
/** The pages shown before, for the way back, and the page shown now. */
let shownPages: HelpPage[] = [];

interface HelpPage {
  page: string;
  folder: string | null;
  isQB64PE: boolean;
}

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

  // Like "Beside", but of the code, as the focus may have moved on by now.
  await showPage({ page, folder, isQB64PE }, (editor.viewColumn || vscode.ViewColumn.One) + 1);
}

/** Shows a page in the panel, or in the browser when the compiler does not have it. */
async function showPage(target: HelpPage, viewColumn = vscode.ViewColumn.Beside) {
  const { page, folder, isQB64PE } = target;
  const [name, part] = page.split('#');
  const text = folder && (await readText(path.join(folder, isQB64PE ? wikiTextFileName(name) : markdownFileName(name))));
  if (!text) {
    await vscode.env.openExternal(vscode.Uri.parse(wikiUrl(page, isQB64PE), true));
    return;
  }

  const body = await vscode.commands.executeCommand<string>(
    'markdown.api.render',
    isQB64PE ? wikiTextToMarkdown(text) : linkMarkdownPages(text),
  );
  if (shownPages[shownPages.length - 1]?.page === page) shownPages.pop();
  shownPages.push(target);
  if (helpPanel) helpPanel.reveal(undefined, true);
  else helpPanel = createPanel(viewColumn);
  helpPanel.title = name;
  helpPanel.webview.html = pageHtml(helpPanel.webview, target, name, part, body);
}

function createPanel(viewColumn) {
  const styles = vscode.extensions.getExtension('vscode.markdown-language-features')?.extensionUri;
  const panel = vscode.window.createWebviewPanel(
    'qbasicHelp',
    'QBasic Help',
    { viewColumn, preserveFocus: true },
    { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true, localResourceRoots: styles ? [styles] : [] },
  );
  panel.webview.onDidReceiveMessage(openHelpLink);
  panel.onDidDispose(() => {
    helpPanel = null;
    shownPages = [];
  });
  return panel;
}

/** A click in the page: on a link to another page, or on the way back. */
async function openHelpLink({ url, back }: { url?: string; back?: boolean }) {
  const current = shownPages[shownPages.length - 1];
  if (!current) return;
  if (back) {
    if (shownPages.length < 2) return;
    shownPages.pop();
    await showPage(shownPages[shownPages.length - 1]);
    return;
  }
  const page = pageOfWikiUrl(url, current.isQB64PE);
  if (page) await showPage({ ...current, page });
}

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

function pageHtml(webview, { page, isQB64PE }: HelpPage, name, part, body) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const styles = vscode.extensions.getExtension('vscode.markdown-language-features')?.extensionUri;
  const links = ['markdown.css', 'highlight.css'].map((file) =>
    styles ? `<link rel="stylesheet" href="${webview.asWebviewUri(vscode.Uri.joinPath(styles, 'media', file))}">` : '',
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
${links.join('\n')}
<title>${escapeHtml(name)}</title>
</head>
<body>
<h1>${escapeHtml(name)}</h1>
<p>${shownPages.length > 1 ? '<a id="back" href="#">Back</a> | ' : ''}<a id="wiki" href="${escapeHtml(wikiUrl(page, isQB64PE))}">Open this page in the wiki</a></p>
<main data-part="${escapeHtml(part || '')}">${body}</main>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const wiki = ${JSON.stringify(wikiUrl('', isQB64PE))};
  const main = document.querySelector('main');
  // Before VS Code sees the click, as it opens every address in the browser.
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    const url = link?.getAttribute('href') || '';
    const back = link?.id === 'back';
    if (!back && (link?.id === 'wiki' || !url.startsWith(wiki))) return;
    event.preventDefault();
    event.stopPropagation();
    vscode.postMessage(back ? { back } : { url });
  }, true);
  const part = main.dataset.part.toLowerCase();
  if (part) [...main.querySelectorAll('h1, h2, h3, h4')].find((item) => item.textContent.trim().toLowerCase() === part)?.scrollIntoView();
</script>
</body>
</html>`;
}

export {
  openHelp,
  openHelpLink,
};
