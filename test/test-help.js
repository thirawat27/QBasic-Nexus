'use strict';

/**
 * Help pages: names of files and addresses as in the IDE of QB64 and QB64-PE,
 * and the wiki text of QB64-PE as Markdown.
 */

const {
  findHelpPages,
  linkMarkdownPages,
  markdownFileName,
  pageOfWikiUrl,
  parseHelpLinks,
  wikiTextFileName,
  wikiTextToMarkdown,
  wikiUrl,
} = require('../src/shared/helpPages');

console.log('\n📦 Help Page Tests\n');

let passed = 0;
let failed = 0;

function assertEqual(actual, expected) {
  const [got, want] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (got !== want) throw new Error(`Expected ${want}, got ${got}`);
}

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (error) {
    failed++;
    console.log(`  ❌ ${name}\n     ${error.message}`);
  }
}

test('Files of QB64 have dashes, except for the first underscore', () => {
  assertEqual(
    ['_NEWIMAGE', 'MID$ (statement)', 'OPTION _EXPLICIT', 'ON ERROR'].map(markdownFileName),
    ['_NEWIMAGE.md', 'MID$-(statement).md', 'OPTION--EXPLICIT.md', 'ON-ERROR.md'],
  );
});

test('Files of QB64-PE have escaped characters and the case of their letters', () => {
  assertEqual(
    ['PRINT', 'MID$ (statement)', '_RGB32', '../a\\b'].map(wikiTextFileName),
    ['PRINT_11111.txt', 'MID%24_(statement)_111%24_(000000000).txt', '_RGB32__11132.txt', '..%2Fa%5Cb_..%210%510.txt'],
  );
});

test('Addresses of pages go to the wiki of the compiler', () => {
  assertEqual(
    [wikiUrl('MID$ (statement)'), wikiUrl('ERROR Codes#Other Errors'), wikiUrl('MID$-(statement)', false), wikiUrl('_NEWIMAGE', false)],
    [
      'https://qb64phoenix.com/qb64wiki/index.php?title=MID%24_%28statement%29',
      'https://qb64phoenix.com/qb64wiki/index.php?title=ERROR_Codes#Other_Errors',
      'https://github.com/QB64Official/qb64/wiki/MID%24-%28statement%29',
      'https://github.com/QB64Official/qb64/wiki/_NEWIMAGE',
    ],
  );
});

test('An address of the wiki leads back to the page and its file', () => {
  const pages = ['MID$ (statement)', '_NEWIMAGE', 'OPTION _EXPLICIT', 'SELECT CASE', 'ERROR Codes#Other Errors'];
  assertEqual(pages.map((page) => pageOfWikiUrl(wikiUrl(page))), pages);
  const names = ['MID$ (statement)', '_NEWIMAGE', 'OPTION _EXPLICIT', 'SELECT CASE'];
  assertEqual(names.map((page) => markdownFileName(pageOfWikiUrl(wikiUrl(page, false), false))), names.map(markdownFileName));
  assertEqual(['https://example.com/PRINT', wikiUrl('PRINT', false), `${wikiUrl('PRINT')}%`].map((url) => pageOfWikiUrl(url)), [null, null, null]);
});

test('A keyword finds its pages, its own page first and each page once', () => {
  const links = parseHelpLinks('PRINT,PRINT USING\r\nPRINT,PRINT\r\nLINE,LINE\nLINE,LINE-INPUT\nLOOP,DO...LOOP\nLOOP,DO...LOOP\nbroken\n');
  assertEqual(
    ['print', 'LINE INPUT', 'LOOP', 'total'].map((keyword) => findHelpPages(links, keyword)),
    [['PRINT', 'PRINT USING'], ['LINE-INPUT'], ['DO...LOOP'], []],
  );
});

test('Wiki text becomes Markdown', () => {
  const text = `{{QBDLDATE:12-24-2026}}
{{DISPLAYTITLE:_DEMO}}
The '''_DEMO''' function uses [[_DEST]] and a [[SCREEN|screen]], ''not'' a * b_c.
[[#Notes|below]] [[Wikipedia:ASCII|ASCII]] [[Category:Demo]]
{{PageSyntax}}
: {{Parameter|handle&}} = [[_DEMO]]({{Parameter|a&}}[, {''0''|''1''}])
:: second
{{PageParameters}}
* One &lt;two&gt;
** Three
{{PageExamples}}
{{CodeStart}}
{{Cl|IF}} a &lt; 2 {{Cl|THEN}} {{Text|'note|#919191}}
{{CodeEnd}}
{| class="wikitable"
! A !! B
|-
| 1 || align="center" | 2
|}
{{PageNavigation}}`;
  const wiki = 'https://qb64phoenix.com/qb64wiki/index.php?title=';
  assertEqual(wikiTextToMarkdown(text).split(/\n+/), [
    `The **\\_DEMO** function uses [\\_DEST](${wiki}_DEST) and a [screen](${wiki}SCREEN), *not* a \\* b\\_c.`,
    'below [ASCII](https://en.wikipedia.org/wiki/ASCII) ',
    '## Syntax',
    `> *handle\\&* = [\\_DEMO](${wiki}_DEMO)(*a\\&*\\[, {*0*\\|*1*}\\])\\`,
    '> &emsp;second',
    '## Parameters',
    '- One \\<two\\>',
    '   - Three',
    '## Examples',
    '```qbasic',
    "IF a < 2 THEN 'note",
    '```',
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
  ]);
});

test('Links between the Markdown pages of QB64 go to its wiki, but not in code', () => {
  assertEqual(
    linkMarkdownPages('[a](MID$-(statement)) [b](https://x.y) [CHR$](CHR$)(34)\n```vb\nx](y)\n```\n[c](_DEST)'),
    '[a](https://github.com/QB64Official/qb64/wiki/MID%24-%28statement%29) [b](https://x.y) [CHR$](https://github.com/QB64Official/qb64/wiki/CHR%24)(34)\n```vb\nx](y)\n```\n[c](https://github.com/QB64Official/qb64/wiki/_DEST)',
  );
});

console.log(`\nResults: ${passed} PASSED, ${failed} FAILED\n`);
process.exit(failed > 0 ? 1 : 0);
