/**
 * Help pages of QB64 and QB64-PE. Both keep the pages of their wiki in
 * internal/help, with the list links.bin of keywords and their pages. QB64
 * stores Markdown and QB64-PE stores the text of its wiki.
 */

const QB64PE_WIKI = 'https://qb64phoenix.com/qb64wiki/index.php?title=';
const QB64_WIKI = 'https://github.com/QB64Official/qb64/wiki/';

/** Names of pages are the same page with a space, a dash or an underscore. */
const normalized = (name) => String(name).toUpperCase().replace(/[\s_-]+/g, ' ').trim();

/** The file of a page in QB64. */
const markdownFileName = (page) => `${page.replace(/_/g, '-').replace(/^-/, '_').replace(/[ /\\]/g, '-')}.md`;

/** The file of a page in QB64-PE. Its end keeps names apart that differ in case only. */
function wikiTextFileName(page) {
  const name = page
    .replace(/ /g, '_')
    .replace(/["$&*+/:<>?\\|]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${name}_${name.replace(/[A-Z]/g, '1').replace(/[a-z]/g, '0')}.txt`;
}

/** The address of a page. A page may name a part of it after a "#". */
function wikiUrl(page, isQB64PE = true) {
  const [name, part] = page.split('#');
  const address = isQB64PE
    ? QB64PE_WIKI + encodeURIComponent(name.trim().replace(/ /g, '_'))
    : QB64_WIKI + encodeURIComponent(markdownFileName(name.trim()).slice(0, -3));
  // Parentheses would end a link of Markdown.
  return (address + (part ? `#${encodeURIComponent(part.replace(/ /g, '_'))}` : ''))
    .replace(/[()]/g, (char) => (char === '(' ? '%28' : '%29'));
}

/** The page of an address of the wiki, or null for any other address. */
function pageOfWikiUrl(url, isQB64PE = true) {
  const wiki = isQB64PE ? QB64PE_WIKI : QB64_WIKI;
  if (!String(url).startsWith(wiki)) return null;
  try {
    // The second underscore of OPTION__EXPLICIT belongs to the name.
    const withSpaces = (text) => decodeURIComponent(text).replace(/([^_])_/g, '$1 ');
    const [name, part] = url.slice(wiki.length).split('#');
    return (isQB64PE ? withSpaces(name) : decodeURIComponent(name)) + (part ? `#${withSpaces(part)}` : '');
  } catch {
    return null;
  }
}

/** links.bin has lines like MID$,MID$ (statement). */
function parseHelpLinks(text): [string, string][] {
  return String(text)
    .split(/\r?\n/)
    .map((line): [string, string] => [line.slice(0, line.indexOf(',')), line.slice(line.indexOf(',') + 1)])
    .filter(([keyword, page]) => keyword && page);
}

/** The pages about a keyword; the one with its name comes first. */
function findHelpPages(links: [string, string][], keyword) {
  const name = normalized(keyword);
  const pages = new Set<string>();
  for (const [, page] of links) if (normalized(page) === name) pages.add(page);
  for (const [word, page] of links) if (word.toUpperCase() === keyword.toUpperCase()) pages.add(page);
  return [...pages];
}

const HEADINGS = Object.freeze({
  PageSyntax: 'Syntax',
  PageParameters: 'Parameters',
  PageDescription: 'Description',
  PageAvailability: 'Availability',
  PageExamples: 'Examples',
  PageSeeAlso: 'See also',
  PageErrors: 'Errors',
  PageUsage: 'Usage',
  PageNotes: 'Notes',
});

const INLINE =
  /'''(.+?)'''|''(.+?)''|\[\[([^\]|]+)(?:\|([^\]]*))?\]\]|\[(https?:\/\/[^\s\]]+)(?: ([^\]]*))?\]|\{\{InlineCode\}\}(.*?)\{\{InlineCodeEnd\}\}|\{\{(\w+)[^{}|]*(?:\|((?:[^{}]|\{\{[^{}]*\}\}|\{(?!\{)|\}(?!\}))*))?\}\}|<br ?\/?>|<\/?[a-z][^<>]*>/gi;

const decodeEntities = (text) =>
  text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

const escapeMarkdown = (text) => decodeEntities(text).replace(/[\\`*_<>[\]|~#&]/g, '\\$&');

/** Text of the wiki without its markup, for blocks of code. */
function plainText(text) {
  return decodeEntities(
    text
      .replace(/\{\{\w+\|([^{}|]*)(?:\|[^{}]*)?\}\}/g, '$1')
      .replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1')
      .replace(/<\/?(?:nowiki|pre|br)[^<>]*>/gi, ''),
  );
}

function inlineToMarkdown(text) {
  let result = '';
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [all, bold, italic, page, label, url, urlLabel, code, template, argument] = match;
    result += escapeMarkdown(text.slice(end, match.index));
    end = match.index + all.length;
    if (bold) result += `**${inlineToMarkdown(bold)}**`;
    else if (italic) result += `*${inlineToMarkdown(italic)}*`;
    else if (page) {
      const name = inlineToMarkdown(label || page.replace(/^#/, ''));
      if (page.startsWith('#')) result += name;
      else if (/^Wikipedia:/.test(page)) result += `[${name}](https://en.wikipedia.org/wiki/${encodeURIComponent(page.slice(10))})`;
      else if (!/^(?:Category|File|Image):/i.test(page)) result += `[${name}](${wikiUrl(page)})`;
    } else if (url) result += `[${escapeMarkdown(urlLabel || url)}](${url.replace(/[()]/g, encodeURIComponent)})`;
    else if (code) result += `\`${plainText(code)}\``;
    else if (template) {
      const [first] = (argument || '').split(/\|(?![^{]*\}\})/);
      if (/^C[blm]$/.test(template)) result += `[${escapeMarkdown(first)}](${wikiUrl(first)})`;
      else if (template === 'Parameter') result += `*${inlineToMarkdown(first)}*`;
      else if (template !== 'DISPLAYTITLE' && !/^QBDL/.test(template)) result += inlineToMarkdown(first);
    } else if (/^<br/i.test(all)) result += '<br>';
  }
  return result + escapeMarkdown(text.slice(end));
}

/** A page of the QB64-PE wiki as Markdown. */
function wikiTextToMarkdown(text) {
  const output = [];
  let block = null;
  let cells = null;
  let rows = 0;
  const endRow = () => {
    if (cells?.length) {
      output.push(`| ${cells.join(' | ')} |`);
      if (rows++ === 0) output.push(`|${' --- |'.repeat(cells.length)}`);
    }
    cells = [];
  };

  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    if (block) {
      const end = line.indexOf(`{{${block}End}}`);
      const code = end < 0 ? line : line.slice(0, end);
      if (end < 0 || code.trim()) output.push(plainText(code));
      if (end >= 0) {
        output.push('```', '');
        block = null;
      }
      continue;
    }

    const start = /\{\{(Code|Output|Text|Pre|Fixed)Start\w*[^{}]*\}\}/.exec(line);
    if (start) {
      if (line.slice(0, start.index).trim()) output.push(inlineToMarkdown(line.slice(0, start.index)), '');
      block = start[1];
      output.push('', block === 'Code' ? '```qbasic' : '```text');
      const rest = line.slice(start.index + start[0].length);
      const end = rest.indexOf(`{{${block}End}}`);
      if (rest.trim()) output.push(plainText(end < 0 ? rest : rest.slice(0, end)));
      if (end >= 0) {
        output.push('```', '');
        block = null;
      }
      continue;
    }

    if (/^\s*\{\|/.test(line)) {
      output.push('');
      cells = [];
      rows = 0;
      continue;
    }
    if (cells) {
      if (/^\s*\|\}/.test(line)) {
        endRow();
        output.push('');
        cells = null;
      } else if (/^\s*\|-/.test(line)) endRow();
      else if (/^\s*[|!](?!\+)/.test(line)) {
        for (const cell of line.trim().slice(1).split(/\|\||!!/)) {
          // Attributes such as align="center" stand before a single "|".
          cells.push(inlineToMarkdown(cell.replace(/^[^|[{]*=[^|[{]*\|/, '').trim()));
        }
      } else if (cells.length && line.trim()) cells[cells.length - 1] += `<br>${inlineToMarkdown(line.trim())}`;
      continue;
    }

    const indented = /^([:;]+)\s*(.*)$/.exec(line);
    const isAfterIndented = /^> /.test(output[output.length - 1] || '');
    if (indented) {
      // Lines that follow each other stay one block; a backslash ends a line.
      if (isAfterIndented) output[output.length - 1] += '\\';
      else output.push('');
      output.push(`> ${'&emsp;'.repeat(indented[1].length - 1)}${inlineToMarkdown(indented[2])}`);
      continue;
    }
    if (isAfterIndented) output.push('');

    const template = /^\{\{(\w+)(?:\|[^{}]*)?\}\}\s*$/.exec(line);
    const heading = /^(={2,4})\s*(.+?)\s*\1\s*$/.exec(line);
    const list = /^([*#]+)\s*(.*)$/.exec(line);
    if (template && HEADINGS[template[1]]) output.push('', `## ${HEADINGS[template[1]]}`, '');
    else if (template && /^(?:Page|DISPLAYTITLE)|Plugin$/.test(template[1])) output.push('');
    else if (heading) output.push('', `${'#'.repeat(heading[1].length)} ${inlineToMarkdown(heading[2])}`, '');
    else if (/^(?:----|<hr)/.test(line)) output.push('', '---', '');
    else if (list) {
      const mark = list[1].endsWith('#') ? '1.' : '-';
      output.push(`${'   '.repeat(list[1].length - 1)}${mark} ${inlineToMarkdown(list[2])}`);
    } else output.push(inlineToMarkdown(line));
  }
  if (block) output.push('```');
  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Links between the pages of QB64 are names of pages; make them addresses. */
function linkMarkdownPages(text) {
  return String(text)
    .split(/^(```.*[\s\S]*?^```.*$)/m)
    .map((part) =>
      part.startsWith('```')
        ? part
        : part.replace(/\]\(((?:[^()\s]|\([^()]*\))+)\)/g, (link, page) =>
            /^(?:https?:|#)/.test(page) ? link : `](${wikiUrl(page, false)})`,
          ),
    )
    .join('');
}

export {
  findHelpPages,
  linkMarkdownPages,
  markdownFileName,
  pageOfWikiUrl,
  parseHelpLinks,
  wikiTextFileName,
  wikiTextToMarkdown,
  wikiUrl,
};
