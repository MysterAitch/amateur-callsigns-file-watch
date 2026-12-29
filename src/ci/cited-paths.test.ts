import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The documents a reader is sent to for what a value means and where it came
// from. Each names other files in this repository as its evidence. Four of those
// mentions were of a folder that had been written on a branch and never merged.
const ROOT = process.cwd();
const REPORTS = fs.readdirSync(path.join(ROOT, 'reports')).filter((name) => name.endsWith('.md')).map((name) => `reports/${name}`);
const NAMED = ['reference-data/flags.md', 'reference-data/README.md', 'docs/source-register.md'];

// A path in backquotes under a folder that is always checked out. One holding a
// placeholder ({key}, <date>, *, ...) names many files, and is not looked for.
const CITED = /`((?:docs|reference-data|reports|site|src)\/[^`\s]+)`/g;
const PLACEHOLDER = /[{}<>*]|\.\.\./;

function citedPaths(text: string): string[] {
  return [...text.matchAll(CITED)].map((match) => match[1].replace(/#.*$/, '')).filter((cited) => !PLACEHOLDER.test(cited));
}

describe('the files a reference document cites', { tags: ['unit'] }, () => {
  it('ReferenceDocuments_WhereTheyCiteAFileInThisRepository_CiteOneThatExists', () => {
    const citations = (documents: string[]) => documents.flatMap((document) =>
      citedPaths(fs.readFileSync(path.join(ROOT, document), 'utf8')).map((cited) => ({ document, cited })));
    // Counted apart, so that finding none in the reports is not made up for by
    // the three documents named here.
    const missing = [
      ...assertNonEmpty(citations(NAMED), 'files cited by the named documents'),
      ...assertNonEmpty(citations(REPORTS), 'files cited by the reports'),
    ].filter(({ cited }) => !fs.existsSync(path.join(ROOT, cited)));
    expect(missing).toEqual([]);
  });

  it('CitedPaths_InText_AreFoundWithoutTheirAnchorAndWithoutPlaceholders', () => {
    expect(citedPaths('see `docs/a.md#part`, `reports/entries/{key}.md`, `src/ci/*.ts`, `npm test`, and `reference-data/b.csv`.'))
      .toEqual(['docs/a.md', 'reference-data/b.csv']);
  });
});
