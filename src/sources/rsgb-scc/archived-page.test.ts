import { describe, it, expect } from 'vitest';
import { archivedCopy, parseArchivedPage, sha1Base32 } from './archived-page.ts';

const NAMED = 'INDIVIDUAL OR CLUB NAME / STATUS';

// A page in the shape of the saved ones: an outer layout table, a sentence of
// prose, the dated banner, and the table of calls.
function page(rows: string[][], options: { third?: string; banner?: string } = {}): string {
  const tr = (cells: string[]): string => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  return `<html><body><p>${options.banner ?? 'SPECIAL CONTEST CALLS updated 18 February 2021'}</p>
    <table>${tr(['SPECIAL CONTEST CALL', 'LICENSEE OR CLUB CALL', options.third ?? 'STATUS'])}${rows.map(tr).join('')}</table></body></html>`;
}

describe('reading a page saved by the Internet Archive', { tags: ['unit'] }, () => {
  it('ArchivedPage_WithTheStatusColumn_KeepsEachStatusAsSpelt', () => {
    expect(parseArchivedPage(page([['G0A', 'M7TEE', 'Issued'], ['G0B', '', 'Availablel'], ['', '', ''], ['G0C', '', 'Withdrawb']]), 'x')).toEqual({
      updated: '2021-02-18',
      rows: [
        { scc_code: 'G0A', base_callsign: 'M7TEE', status: 'Issued' },
        { scc_code: 'G0B', base_callsign: '', status: 'Availablel' },
        { scc_code: 'G0C', base_callsign: '', status: 'Withdrawb' },
      ],
    });
  });

  it('ArchivedPage_WithAHolderInPlaceOfAStatus_KeepsWhatItSaysOfTheHolder', () => {
    const read = parseArchivedPage(page([
      ['G0A', 'M7TEE', 'An Example Club'],
      ['G0B', '', 'Withdrawn until 01.01.2016l'],
      ['G0C', '', 'Available'],
      ['G0D', 'M7TEF', 'Individual'],
    ], { third: NAMED, banner: 'SPECIAL CONTEST CALLS updated 01 January 2016' }), 'x');
    expect(read).toMatchObject({ updated: '2016-01-01' });
    expect(read.rows).toEqual([
      { scc_code: 'G0A', base_callsign: 'M7TEE', status: '', held_by: 'An Example Club' },
      { scc_code: 'G0B', base_callsign: '', status: 'Withdrawn until 01.01.2016l' },
      { scc_code: 'G0C', base_callsign: '', status: 'Available' },
      { scc_code: 'G0D', base_callsign: 'M7TEF', status: '', held_by: 'Individual' },
    ]);
  });

  it('ArchivedPage_ListingOnlyTheHeldCallsigns_IsReadWithoutADate', () => {
    // The page of 2013: no banner, other headings, and the regional letter a
    // callsign is used with in brackets, once for each where there are two.
    const list = (rows: string[][]): string => page(rows, { banner: 'SPECIAL CONTEST CALLSIGNS currently allocated' })
      .replace('SPECIAL CONTEST CALL</td>', 'SCC</td>').replace('LICENSEE OR CLUB CALL', 'Licensee').replace('STATUS', 'Name of Club (if applicable)');
    expect(parseArchivedPage(list([['G0B (M)', 'M7TEE', 'An Example Club'], ['G0D', 'M7TEF', 'INDIVIDUAL'], ['G0E (M)', 'M7TEG', 'Another Club'], ['G0E (Z)', 'M7TEG', 'Another Club']]), 'x')).toEqual({
      heldOnly: true,
      rows: [
        { scc_code: 'G0B', base_callsign: 'M7TEE', status: '', held_by: 'An Example Club' },
        { scc_code: 'G0D', base_callsign: 'M7TEF', status: '', held_by: 'INDIVIDUAL' },
        { scc_code: 'G0E', base_callsign: 'M7TEG', status: '', held_by: 'Another Club' },
      ],
    });
    // Two rows for a callsign that say different things of it, and a row that
    // does not say who holds it.
    expect(() => parseArchivedPage(list([['G0E (M)', 'M7TEG', 'Another Club'], ['G0E (Z)', 'M7TEE', 'Another Club']]), 'x')).toThrow(/G0E/);
    expect(() => parseArchivedPage(list([['G0E', 'M7TEG', '']]), 'x')).toThrow(/G0E/);
    expect(() => parseArchivedPage(list([['G0E', '', 'INDIVIDUAL']]), 'x')).toThrow(/G0E/);
    const html = list([['G0D', 'M7TEF', 'INDIVIDUAL']]);
    const entry = { timestamp: '20130116061912', original: 'http://example.test/scc.shtml', digest: sha1Base32(Buffer.from(html)) };
    // Dated by the day it was saved, and marked as saying no day itself.
    expect(archivedCopy(Buffer.from(html), entry)).toMatchObject({ fetched: '2013-01-16', updated: '2013-01-16', heldOnly: true });
  });

  it('ArchivedPage_WithARowItCannotRead_IsRefusedByCode', () => {
    const refused = (rows: string[][], options?: Parameters<typeof page>[1]): string => {
      try { parseArchivedPage(page(rows, options), 'saved.html'); } catch (e) { return (e as Error).message; }
      return 'read';
    };
    // Words that are no known status, where the column is only for statuses.
    expect(refused([['G0A', 'M7TEE', 'An Example Club']])).toMatch(/saved\.html.*G0A/);
    // A holder with no callsign, which the named layout never has.
    expect(refused([['G0A', '', 'An Example Club']], { third: NAMED })).toMatch(/G0A/);
    // Issued to nobody, available but held, and nothing said at all.
    expect(refused([['G0A', '', 'Issued']])).toMatch(/G0A/);
    expect(refused([['G0A', 'M7TEE', 'Available']])).toMatch(/G0A/);
    expect(refused([['G0A', 'M7TEE', '']], { third: NAMED })).toMatch(/G0A/);
    // Not a callsign, a code of another shape, a code twice, a missing cell.
    expect(refused([['G0A', 'M7TEE (club)', 'Issued']])).toMatch(/G0A/);
    expect(refused([['G00A', 'M7TEE', 'Issued']])).toMatch(/G00A/);
    expect(refused([['G0A', 'M7TEE', 'Issued'], ['G0A', 'M7TEE', 'Issued']])).toMatch(/G0A/);
    expect(refused([['G0A', 'M7TEE']])).toMatch(/2 cells/);
  });

  it('ArchivedPage_WithNoTableOrNoSingleDate_IsRefused', () => {
    const rows = [['G0A', 'M7TEE', 'Issued']];
    expect(() => parseArchivedPage(page(rows, { third: 'NOTES' }), 'x')).toThrow(/table/);
    expect(() => parseArchivedPage(page(rows, { banner: 'SPECIAL CONTEST CALLS' }), 'x')).toThrow(/date/);
    expect(() => parseArchivedPage(page(rows, { banner: 'updated 1 May 2021, updated 2 May 2021' }), 'x')).toThrow(/date/);
    expect(() => parseArchivedPage(page(rows, { banner: 'updated 31 June 2021' }), 'x')).toThrow(/date/);
  });

  it('ArchivedCopy_WhoseBytesAreNotTheOnesTheArchiveLists_IsRefused', () => {
    const html = page([['G0A', 'M7TEE', 'Issued']]);
    const digest = sha1Base32(Buffer.from(html));
    const entry = { timestamp: '20210227053159', original: 'http://example.test/scc.shtml', digest };
    expect(archivedCopy(Buffer.from(html), entry)).toEqual({
      fetched: '2021-02-27',
      updated: '2021-02-18',
      url: 'https://web.archive.org/web/20210227053159/http://example.test/scc.shtml',
      digest,
      rows: [{ scc_code: 'G0A', base_callsign: 'M7TEE', status: 'Issued' }],
    });
    expect(() => archivedCopy(Buffer.from(`${html} `), entry)).toThrow(/20210227053159/);
    // The SHA-1 of nothing, as the archive writes digests.
    expect(sha1Base32(Buffer.alloc(0))).toBe('3I42H3S6NNFQ2MSVX7XZKYAYSCX5QBYJ');
  });
});
