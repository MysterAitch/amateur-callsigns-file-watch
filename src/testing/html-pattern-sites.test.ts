import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { assertNonEmpty } from './non-vacuity.ts';
import { htmlPatternSites, scriptsToRead } from './html-pattern-sites.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

// Markup is parsed, not matched (issue #993). A pattern is tolerated where both
// sides of it are this project's own fixed text, or where the reason below
// says what else makes it safe.
const OWN_RENDERER = 'reads what render-markdown.ts wrote, which escapes every quote and angle bracket of the document\'s own text';
const REVIEWED: Record<string, { patterns: string[]; because: string }> = {
  'site/v1/el.js': {
    patterns: ['/^<[^>]*\\sis="/'],
    because: 'reads one start tag the browser itself has just written, because the DOM has no way to ask for this value',
  },
  'src/ci/build-data-status.ts': {
    patterns: ['\'<span id="build-sha"></span>\''],
    because: 'a fixed marker in a committed page, swapped for fixed markup and a commit id',
  },
  'src/ci/build-home-aggregates.ts': {
    patterns: ['\'<span id="build-sha"></span>\''],
    because: 'a fixed marker in a committed page, swapped for fixed markup and a commit id',
  },
  'src/ci/build-dataset-pages.ts': {
    patterns: ['/href="([^":/?#]+\\.md)"/g', '/href="([^":/?#][^":?#]*\\.md)"/g', '/href="([^"]+)"/g', '`href="${path.basename(sibling.source)}"`'],
    because: `${OWN_RENDERER}, so href=" can only be an attribute`,
  },
  'src/ci/render/glossary.ts': {
    patterns: ['`<strong>\\\\[(${EPISTEMICS_TAGS.join(\'|\')})\\\\]</strong>`'],
    because: `${OWN_RENDERER}, and matches four fixed words in one fixed tag`,
  },
  'src/ci/build-root-discovery.ts': {
    patterns: ['/<meta name="robots" content="([^"]*)">/g'],
    because: 'a tag in committed pages; the build stops unless each page has exactly one, with one of two values',
  },
  'src/ci/build-v1-history-static.ts': {
    patterns: ['/data-component="([^"]*)"/g'],
    because: 'reads names out of markup this build has just written, and changes nothing; text that looked like one would stop the build',
  },
  'src/ci/build-v1-shell.ts': {
    patterns: ['/<!-- v1-header: ([A-Za-z-]+) -->/g'],
    because: 'a fixed comment in committed pages that marks where the header goes',
  },
  'src/ci/smoke-test.ts': {
    patterns: ['`href="(file-${lane}-[a-z0-9-]+\\\\.html)"`'],
    because: 'finds one link to follow on a page of our own, and changes nothing; finding none fails the check',
  },
  'src/shared/render-markdown.ts': {
    patterns: [
      '/^<summary>[^<]*<\\/summary>$/',
      '`&lt;details&gt;&lt;summary&gt;${SPARKLINE_DISCLOSURE_SUMMARY}&lt;/summary&gt;((?:${SPARKLINE_ATTR_CHAR}|<br>)*)&lt;/details&gt;`',
      '`&lt;span role=&quot;img&quot; aria-label=&quot;(${SPARKLINE_ATTR})&quot; title=&quot;(${SPARKLINE_ATTR})&quot;&gt;([^&<>\\\\n]*)&lt;/span&gt;`',
    ],
    because: 'this is the parser: it reads markdown, and each pattern is an exact form it lets through as markup, with everything else escaped',
  },
  'src/shared/xlsx-extract.ts': {
    patterns: [
      '/<!DOCTYPE/i', '/<!ENTITY/i', '/<Relationship [^>]*\\/>/g', '/<c [^>]*\\/>|<c [^>]*>[\\s\\S]*?<\\/c>/g',
      '/<cellXfs[^>]*>([\\s\\S]*?)<\\/cellXfs>/', '/<numFmt [^>]*\\/>/g', '/<row[^>]*\\/>|<row[^>]*>[\\s\\S]*?<\\/row>/g',
      '/<sheet [^>]*\\/>/g', '/<si\\/>|<si[ >][\\s\\S]*?<\\/si>/g', '/<t(?: [^>]*)?\\/>|<t(?: [^>]*)?>([\\s\\S]*?)<\\/t>/g',
      '/<v(?: [^>]*)?>([\\s\\S]*?)<\\/v>/', '/<v(?: [^>]*)?>([\\s\\S]*?)<\\/v>/',
      '/<workbookPr[^>]*date1904="(?:1|true)"/', '/<xf [^>]*?\\/?>/g',
    ],
    because: 'spreadsheet XML and not HTML, so outside the rule, and listed only because the check cannot tell the two apart',
  },
  'src/testing/html-pattern-sites.ts': {
    patterns: ['/<(?:\\\\?\\/)?(?:[a-z!]|\\(|\\[a-z)/i', '/\\(\\?<(?:[=!]|\\w+>)/g'],
    because: 'the check\'s own patterns, read against source code',
  },
};

describe('Markup in the source', { tags: ['unit'] }, () => {
  it('HtmlPatterns_AcrossTheSource_AreExactlyTheReviewedOnes', () => {
    const scripts = assertNonEmpty(scriptsToRead(ROOT), 'scripts to read');
    const found = Object.fromEntries(scripts
      .map(file => [file, htmlPatternSites(file, fs.readFileSync(path.join(ROOT, file), 'utf8')).map(({ text }) => text).sort()] as const)
      .filter(([, texts]) => texts.length > 0));
    const reviewed = Object.fromEntries(Object.entries(REVIEWED).map(([file, { patterns }]) => [file, [...patterns].sort()]));
    expect(found, 'markup is read or rewritten with a pattern somewhere not listed in REVIEWED (or a listed one has gone). Parse it with jsdom instead; if a pattern is safe here, list it and say what makes it so').toEqual(reviewed);
  });

  it('HtmlPattern_InEachFormItIsWritten_IsReportedAndLookalikesAreNot', () => {
    const sample = [
      'declare const html: string;',
      'declare const key: string;',
      'export const a = html.replace(/<b>([^<]+)<\\/b>/g, "$1"); // read',
      'export const b = /<\\/details>/.test(html); // read',
      'export const c = html.match(/<(em|strong)>/); // read',
      'export const d = new RegExp(`<i>${key}</i>`, "g"); // read',
      'export const e = html.replaceAll(`href="${key}"`, "x"); // read',
      'export const f = html.replace(\'<span id="sha"></span>\', key); // read',
      'export const g = html.split("</td>"); // read',
      'export const h = /href="([^"]*)"/.exec(html); // read',
      'export const i = /[^>]*>/.exec(html); // read',
      'export const page = `<p class="lead">${key}</p>`;',
      'export const written = html.replace("SHA", `<code>${key}</code>`);',
      'export const escaped = html.replace(/</g, "&lt;");',
      'export const named = /(?<year>\\d{4})(?<!0)/.exec(html);',
      'export const less = /a < b/.test(html);',
      'export const compared = html.length < 3;',
    ];
    const expected = sample.flatMap((line, i) => (line.endsWith('// read') ? [i + 1] : []));
    expect(htmlPatternSites('sample.ts', sample.join('\n')).map(({ line }) => line)).toEqual(expected);
  });
});
