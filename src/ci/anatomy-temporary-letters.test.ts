// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import { temporaryLetterRows } from './build-callsign-shards.ts';

// The Anatomy page's table of temporary RSLs is written into the page, so it
// is read without script. It was once written by hand from two documents
// while the callsign page read reference-data/temporary-letters.csv, and the
// two came to disagree: the page had no R, gave Q one occasion where the
// file had two others, and listed A where the file did not. This binds the
// page's rows to the file's, so a row added to one without the other fails.

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const page = (): Document => new DOMParser().parseFromString(fs.readFileSync('site/v1/anatomy.html', 'utf8'), 'text/html');
const table = (): HTMLTableElement | null => page().querySelector('table#temporary-rsl-table');
const pageRows = () => [...(table()?.querySelectorAll('tbody tr') ?? [])].map((tr) => {
  const cells = [...tr.querySelectorAll('th, td')];
  return {
    letter: norm(cells[0]?.textContent),
    occasion: norm(cells[1]?.textContent),
    when: norm(cells[2]?.textContent),
    notice: norm(cells[3]?.textContent),
    example: norm(cells[4]?.textContent),
    sources: [...(cells[5]?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href') ?? ''),
    linkTexts: [...(cells[5]?.querySelectorAll('a') ?? [])].map((a) => norm(a.textContent)),
  };
});
// What a row says of a Notice of Variation, as the table's column says it.
const NOTICE: Record<string, string> = { required: 'Required', 'not-required': 'Not required', 'not-stated': 'Not stated' };
// A sentence part as a table cell: its first letter in capitals.
const cell = (s: string): string => (s === '' ? '' : s[0].toUpperCase() + s.slice(1));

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
    }));
    expect(expected.length).toBeGreaterThan(0);
    expect(pageRows().map((row) => ({ letter: row.letter, occasion: row.occasion, when: row.when, notice: row.notice, example: row.example, sources: row.sources }))).toEqual(expected);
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

  it('AnatomyPage_TemporaryRslTable_ForALetterWithSeveralOccasions_KeepsEachAsItsOwnRow', () => {
    // Q was used on two occasions in 2022, in June and in September.
    const q = pageRows().filter((r) => r.letter === 'Q');
    expect(q.map((r) => r.occasion)).toEqual(['The Diamond Jubilee', 'The Platinum Jubilee', 'The period of national mourning']);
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
    expect(table()?.querySelector('caption')).not.toBeNull();
  });
});
