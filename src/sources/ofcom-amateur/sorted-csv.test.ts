import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { parse } from 'csv-parse/sync';
import { renderSortedCsv } from './process.ts';
import { toCsv, type SccRow } from '../rsgb-scc/parse-scc.ts';

// The CSV writers' line-break handling is a property of the csv-stringify
// version, and a new default there once changed what a field holding a bare CR
// is written as. Every expectation below was decided by hand before the first
// run, and each constructed input carries its known answer beside it.

describe('Sorted derivative CSV', { tags: ['unit'] }, () => {
  const rows = (v: string) => [{ callsign: 'M0AAA', note: v }];

  it('SortedCsv_WhenFieldsAreOrdinary_AreWrittenUnquotedWithLfLineEndings', () => {
    expect(renderSortedCsv([{ callsign: 'M0AAA', note: 'plain' }, { callsign: 'M0BBB', note: '' }]))
      .toBe('callsign,note\nM0AAA,plain\nM0BBB,\n');
  });

  it('SortedCsv_WhenFieldHoldsLf_IsQuoted', () => {
    expect(renderSortedCsv(rows('a\nb'))).toBe('callsign,note\nM0AAA,"a\nb"\n');
  });

  it('SortedCsv_WhenFieldHoldsCrLf_IsQuoted', () => {
    expect(renderSortedCsv(rows('a\r\nb'))).toBe('callsign,note\nM0AAA,"a\r\nb"\n');
  });

  it('SortedCsv_WhenFieldHoldsBareCr_IsQuotedSoARecordCannotSplitThere', () => {
    expect(renderSortedCsv(rows('a\rb'))).toBe('callsign,note\nM0AAA,"a\rb"\n');
  });

  it('SortedCsv_WhenWrittenThenParsed_ReturnsTheSameRecordsIncludingLineBreaks', () => {
    const input = [
      { callsign: 'M0AAA', note: 'a\rb' },
      { callsign: 'M0BBB', note: 'a\nb' },
      { callsign: 'M0CCC', note: 'a\r\nb' },
      { callsign: 'M0DDD', note: 'say "hi", then go' },
    ];
    expect(parse(renderSortedCsv(input), { columns: true, skip_empty_lines: true })).toEqual(input);
  });

  it('SortedCsv_WhenFieldLooksLikeAFormula_IsWrittenAsHeld', () => {
    expect(renderSortedCsv([{ callsign: 'M0AAA', note: '=1+1' }, { callsign: 'M0BBB', note: '-5' }]))
      .toBe('callsign,note\nM0AAA,=1+1\nM0BBB,-5\n');
  });
});

describe('Committed sorted derivative', { tags: ['data-validity'] }, () => {
  it('SortedCsv_WhenTheCommittedFileIsParsedAndRewritten_IsByteIdentical', () => {
    // Git stores LF; a Windows checkout may hold CRLF, so line endings are
    // normalised to what the repository stores before comparing.
    const committed = readFileSync('latest-raw-sorted.csv', 'utf8').replace(/\r\n/g, '\n');
    const records = parse(committed, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
    expect(renderSortedCsv(records) === committed).toBe(true);
  });
});

describe('SCC derived CSV', { tags: ['unit'] }, () => {
  const row = (notes: string): SccRow => ({ scc_code: 'X1', base_callsign: 'M0AAA', status: 'Allocated', notes });

  it('SccCsv_WhenNotesHoldLf_AreQuoted', () => {
    expect(toCsv([row('a\nb')])).toBe('scc_code,base_callsign,status,notes\nX1,M0AAA,Allocated,"a\nb"\n');
  });

  it('SccCsv_WhenNotesHoldBareCr_AreWrittenAsTheyWereBeforeTheLibraryUpgrade', () => {
    // record_delimiter is set explicitly here, so the library does not quote a
    // bare CR; the page's notes carry none, and this pins that the bytes stay put.
    expect(toCsv([row('a\rb')])).toBe('scc_code,base_callsign,status,notes\nX1,M0AAA,Allocated,a\rb\n');
  });
});
