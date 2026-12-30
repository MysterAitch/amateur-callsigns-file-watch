// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import { regionalLetterTable, temporaryLetterRows, temporarySuffixRows } from './build-callsign-shards.ts';

// The Anatomy page's table of temporary RSLs is written into the page, so it
// is read without script. It was once written by hand from two documents
// while the callsign page read reference-data/temporary-letters.csv, and the
// two came to disagree: the page had no R, gave Q one occasion where the
// file had two others, and listed A where the file did not. This binds the
// page's rows to the file's, so a row added to one without the other fails.

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const page = (): Document => new DOMParser().parseFromString(fs.readFileSync('site/v1/anatomy.html', 'utf8'), 'text/html');
const table = (): HTMLTableElement | null => page().querySelector('table#temporary-rsl-table');
const hrefs = (cell: Element | undefined, selector: string): string[] => [...(cell?.querySelectorAll(selector) ?? [])].map((a) => a.getAttribute('href') ?? '');
const pageRows = () => [...(table()?.querySelectorAll('tbody tr') ?? [])].map((tr) => {
  const cells = [...tr.querySelectorAll('th, td')];
  return {
    letter: norm(cells[0]?.textContent),
    occasion: norm(cells[1]?.textContent),
    when: norm(cells[2]?.textContent),
    notice: norm(cells[3]?.textContent),
    example: norm(cells[4]?.textContent),
    sources: hrefs(cells[5], 'a:not(.further a)'),
    further: hrefs(cells[5], '.further a'),
    linkTexts: [...(cells[5]?.querySelectorAll('a') ?? [])].map((a) => norm(a.textContent)),
    furtherTexts: [...(cells[5]?.querySelectorAll('.further a') ?? [])].map((a) => norm(a.textContent)),
  };
});
const suffixTable = (): HTMLTableElement | null => page().querySelector('table#temporary-suffix-table');
const suffixPageRows = () => [...(suffixTable()?.querySelectorAll('tbody tr') ?? [])].map((tr) => {
  const cells = [...tr.querySelectorAll('th, td')];
  return {
    suffix: norm(cells[0]?.textContent),
    why: norm(cells[1]?.textContent),
    when: norm(cells[2]?.textContent),
    notice: norm(cells[3]?.textContent),
    sources: hrefs(cells[4], 'a'),
    linkTexts: [...(cells[4]?.querySelectorAll('a') ?? [])].map((a) => norm(a.textContent)),
  };
});
// What a row says of a Notice of Variation, as the table's column says it.
const NOTICE: Record<string, string> = { required: 'Required', 'not-required': 'Not required', 'not-stated': 'Not stated' };
// A sentence part as a table cell: its first letter in capitals.
const cell = (s: string): string => (s === '' ? '' : s[0].toUpperCase() + s.slice(1));

describe('v1 anatomy page - the table of regional letters is the reference data', { tags: ['unit'] }, () => {
  it('AnatomyPage_RegionalLetterTable_GivesEachLetterTheAreaAndLicencesTheCallsignPageDoes', () => {
    // Found by what its columns are, so a reworded caption does not lose it.
    const found = [...page().querySelectorAll('table')].filter((t) => /All licences.*Club/.test(norm(t.querySelector('thead')?.textContent)));
    expect(found).toHaveLength(1);
    const onPage = [...found[0].querySelectorAll('tbody tr')].flatMap((tr) => {
      const [region, ...columns] = [...tr.querySelectorAll('th, td')];
      return ['all', 'full-club-only'].flatMap((scope, column) => [...(columns[column]?.querySelectorAll('code') ?? [])]
        .map((letter) => `${norm(letter.textContent)}: ${norm(region?.textContent)}, ${scope}`));
    });
    const inData = Object.entries(regionalLetterTable()).map(([letter, { region, scope }]) => `${letter}: ${region}, ${scope}`);
    expect(inData.length).toBeGreaterThan(0);
    expect(onPage).toHaveLength(inData.length);
    expect(new Set(onPage)).toEqual(new Set(inData));
  });
});

describe('v1 anatomy page - the table of temporary RSLs is the reference data', { tags: ['unit'] }, () => {
  it('AnatomyPage_TemporaryRslTable_HasOneRowForEachRowOfTheReferenceDataInItsOrder', () => {
    const expected = temporaryLetterRows().map((r) => ({
      letter: r.letter,
      occasion: cell(r.occasion),
      when: cell(r.scope === '' ? r.period : `${r.period}; ${r.scope}`),
      notice: NOTICE[r.notice],
      // A dash where no source gives one.
      example: r.example === '' ? '—' : r.example,
      sources: r.sources,
      further: r.further,
    }));
    expect(expected.length).toBeGreaterThan(0);
    expect(pageRows().map((row) => ({ letter: row.letter, occasion: row.occasion, when: row.when, notice: row.notice, example: row.example, sources: row.sources, further: row.further }))).toEqual(expected);
  });

  it('AnatomyPage_TemporaryRslTable_ForALinkThatAddsSomethingMore_SaysWhatItAdds', () => {
    const texts = pageRows().flatMap((r) => r.furtherTexts);
    expect(texts.length).toBeGreaterThan(0);
    // Each gives the figure it is there for, so it can be judged unopened.
    for (const text of texts) expect(text).toMatch(/^[^:]+: .*\d/);
  });

  it('AnatomyPage_TemporarySuffixTable_HasOneRowForEachRowOfTheReferenceDataInItsOrder', () => {
    const expected = temporarySuffixRows().map((r) => ({ suffix: `/${r.suffix}`, why: cell(r.reason), when: cell(r.period), notice: NOTICE[r.notice], sources: r.sources }));
    expect(expected.length).toBeGreaterThan(0);
    expect(suffixPageRows().map((row) => ({ suffix: row.suffix, why: row.why, when: row.when, notice: row.notice, sources: row.sources }))).toEqual(expected);
    for (const row of suffixPageRows()) {
      for (const text of row.linkTexts) {
        expect(text.length, row.suffix).toBeGreaterThan(12);
        expect(text, row.suffix).not.toMatch(/^https?:|^source$/i);
      }
    }
  });

  it('AnatomyPage_TemporarySuffixTable_HasTheAnchorTheCallsignPageLinksToAndSaysItIsPartial', () => {
    const heading = page().querySelector('#temporary-suffixes');
    expect(heading).not.toBeNull();
    expect(suffixTable()?.querySelector('caption')).toBeTruthy();
    expect(norm(suffixTable()?.closest('section')?.textContent)).toContain('It is partial');
    // Where sources disagree on when /NHS first ended, the page says so.
    expect(norm(suffixTable()?.closest('section')?.textContent)).toContain('9 July 2020');
  });

  it('AnatomyPage_TemporaryRslTable_EveryRow_LinksToEachOfItsSourcesByADocumentsName', () => {
    const rows = pageRows();
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.sources.length, `${row.letter}: ${row.occasion}`).toBeGreaterThan(0);
      for (const text of row.linkTexts) {
        // Named for the body and the document, never a bare address or "source".
        expect(text.length, `${row.letter}: ${row.occasion}`).toBeGreaterThan(12);
        expect(text, `${row.letter}: ${row.occasion}`).not.toMatch(/^https?:|^source$/i);
      }
    }
  });

  it('AnatomyPage_BothTables_TheSourcesOfEachRow_AreAListWithOneLinkToAnItem', () => {
    // Run together with semicolons, four long titles were hard to tell apart.
    for (const t of [table(), suffixTable()]) {
      const cells = [...(t?.querySelectorAll('tbody tr > td:last-child') ?? [])];
      expect(cells.length).toBeGreaterThan(0);
      for (const c of cells) {
        const links = [...c.querySelectorAll('a')];
        const items = [...c.querySelectorAll('ul > li')];
        expect(items.map((li) => li.querySelectorAll('a').length), norm(c.textContent)).toEqual(links.map(() => 1));
        // Nothing but the links in the items: no separator left behind.
        expect(items.map((li) => norm(li.textContent))).toEqual(links.map((a) => norm(a.textContent)));
        // Outside the items, only the words that introduce the second list.
        const outside = c.cloneNode(true) as Element;
        for (const ul of [...outside.querySelectorAll('ul')]) ul.remove();
        expect(['', 'More:']).toContain(norm(outside.textContent));
      }
    }
  });

  it('AnatomyPage_TemporaryRslTable_ForALetterWithSeveralOccasions_KeepsEachAsItsOwnRow', () => {
    // Q was used on two occasions in 2022, in June and in September.
    const q = pageRows().filter((r) => r.letter === 'Q');
    expect(q.map((r) => r.occasion)).toEqual(['The Golden Jubilee', 'The Diamond Jubilee', 'The Platinum Jubilee', 'The period of national mourning']);
    expect(pageRows().filter((r) => r.letter === 'R')).toHaveLength(3);
    // The same occasion in two years is two rows.
    expect(pageRows().filter((r) => r.letter === 'A').map((r) => r.when)).toEqual([
      'A period ending on 30 November 2009; by licensees resident in Scotland',
      'The period from 25 January to 30 November 2014; by licensees with a main station address in Scotland',
    ]);
  });

  it('AnatomyPage_TemporaryRslSection_WhereSourcesDisagreeOnDates_SaysWhoSaysWhat', () => {
    // A date is shown for O that one linked source contradicts, and a start
    // is missing for A in 2009: a reader who opens the sources meets both.
    const text = norm(table()?.closest('section')?.textContent);
    expect(text).toContain('Ofcom’s 2018 policy says O was available “throughout 2012”');
    expect(text).toContain('10 August');
    expect(text).toContain('25 January for both years');
    expect(text).toContain('30 October for GA and MA');
  });

  it('AnatomyPage_TemporaryRslSection_KeepsTheAnchorTheCallsignPageLinksTo', () => {
    expect(page().querySelector('#special')).not.toBeNull();
    expect(table()?.querySelector('caption')).toBeTruthy();
  });
});
