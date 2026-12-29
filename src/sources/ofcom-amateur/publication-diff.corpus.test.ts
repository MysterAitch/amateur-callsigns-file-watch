import { describe, it, expect, beforeAll } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { comparisonToShow } from '../../ci/publication-comparison.ts';
import { buildDiffSummary, listArchiveKeys } from '../../shared/archive.ts';
import { readSourceText } from '../../shared/source-text.ts';
import { loadJsonFile, type ArchiveMeta } from '../../shared/utils.ts';
import { assertNonEmpty } from '../../testing/non-vacuity.ts';
import { CallsignColumnUndetermined, holdsSomethingLikeACallsign, resolveCallsignColumn } from './callsign-column.ts';
import { loadReferenceData } from './components.ts';
import { callsignColumnFor, callsignColumnsByTitle } from './normalise.ts';

// The comparison between publications, held to known answers on the archived
// files themselves. Each entry is read by its own key: a raw file is immutable
// once archived, so a later publication cannot move these figures.
//
// The figures were measured on 2026-12-24 by a separate count that shares no
// code with buildDiffSummary (group each file by its callsign column, compare
// the columns both files have), before they were asserted here. Both counts read
// September's no-break spaces in the wrong encoding, and so took three callsigns
// that June also has for new ones. On 2026-12-29 those three moved from added and
// removed to records that only gained the column.

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

type Row = Record<string, string>;

// Parsed as intake parses it, byte-order mark kept.
function rawRecords(key: string): Row[] {
  const content = readSourceText(path.join(REPO_ROOT, 'archive', key, 'raw.csv'));
  return parse(content, { columns: true, skip_empty_lines: true }) as Row[];
}

async function storedSummary(key: string): Promise<ArchiveMeta['diffSummary']> {
  return (await loadJsonFile<ArchiveMeta>(path.join(REPO_ROOT, 'archive', key, 'meta.json')))?.diffSummary;
}

describe('publication comparison - archived publications', { tags: ['data-validity'] }, () => {
  let june: Row[];
  let september: Row[];
  let december: Row[];

  beforeAll(() => {
    june = rawRecords('2026-06-23');
    september = rawRecords('2026-09-22');
    december = rawRecords('2026-12-24');
  });

  it('PublicationComparison_WhenSeptember2026AddedAColumn_SeparatesTheRecordsThatOnlyGainedItFromThoseWhoseValuesChanged', () => {
    // September added the licence issued date. Its first header also lost the
    // byte-order mark June's carried, which is not a column change.
    const diff = buildDiffSummary(september, june, '2026-06-23', { callsignColumnFor });
    expect(diff).toMatchObject({
      currentRecordCount: 163_342,
      previousRecordCount: 158_318,
      unchanged: 0,
      columnSetChangedOnly: 151_798,
      fieldChanged: 6_259,
      added: 5_285,
      removed: 261,
      columnsAdded: ['Licence_Version.Licence_Issued_Date__c'],
      columnsRemoved: [],
    });
    // Neither file lists a callsign twice, so the counts account for every row.
    expect((diff.unchanged ?? 0) + (diff.columnSetChangedOnly ?? 0) + (diff.fieldChanged ?? 0) + (diff.added ?? 0)).toBe(163_342);
    expect((diff.unchanged ?? 0) + (diff.columnSetChangedOnly ?? 0) + (diff.fieldChanged ?? 0) + (diff.removed ?? 0)).toBe(158_318);
  });

  it('PublicationComparison_WhenDecember2026KeptTheSameColumns_AgreesWithTheSummaryStoredAtIntake', async () => {
    const diff = buildDiffSummary(december, september, '2026-09-22', { callsignColumnFor });
    expect(diff).toMatchObject({
      unchanged: 149_174,
      columnSetChangedOnly: 0,
      fieldChanged: 9_431,
      added: 1_049,
      removed: 4_737,
      columnsAdded: [],
      columnsRemoved: [],
    });
    // The stored summary predates the separate column count: with the columns
    // the same, its figures and these mean the same thing.
    expect(await storedSummary('2026-12-24')).toMatchObject({ unchanged: diff.unchanged, fieldChanged: diff.fieldChanged, added: diff.added, removed: diff.removed });
  });

  it('PublicationComparison_WhenARealPublicationHasItsFirstTwoColumnsSwapped_EveryRecordIsUnchanged', () => {
    // Matching on the first column reported 0 unchanged, 6 added, and 158,318
    // removed for this input, and nothing stopped the run: the row count was
    // the same.
    const swapped = june.map((record) => {
      const [first, second, ...rest] = Object.entries(record);
      return Object.fromEntries([second, first, ...rest]);
    });
    const diff = buildDiffSummary(swapped, june, '2026-06-23', { callsignColumnFor });
    expect(diff).toMatchObject({ unchanged: 158_318, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 0, columnsAdded: [], columnsRemoved: [] });
  });

  // What the two pages show. September's stored summary predates the column
  // counts and its header is not June's, so its page shows figures recomputed
  // at build time; December's header is September's, so its stored summary is
  // right and is shown as it is.
  it('PublicationPage_ForSeptember2026_ShowsTheRecomputedComparisonInPlaceOfTheStoredOne', async () => {
    const stored = await storedSummary('2026-09-22');
    expect(stored).toMatchObject({ unchanged: 0, fieldChanged: 158_054 });
    expect(comparisonToShow(path.join(REPO_ROOT, 'archive'), '2026-09-22', stored)).toEqual({
      diff: {
        previousArchiveKey: '2026-06-23', previousRecordCount: 158_318,
        unchanged: 0, columnSetChangedOnly: 151_798, fieldChanged: 6_259, added: 5_285, removed: 261,
        columnsAdded: ['Licence_Version.Licence_Issued_Date__c'], columnsRemoved: [],
      },
      recomputed: true,
      storedChanged: 158_054,
    });
  });

  it('PublicationPage_ForDecember2026_ShowsTheStoredComparison', async () => {
    const stored = await storedSummary('2026-12-24');
    expect(comparisonToShow(path.join(REPO_ROOT, 'archive'), '2026-12-24', stored)).toEqual({ diff: stored, recomputed: false });
  });

  // The value check is only ever the judge of a file whose title is unknown,
  // and no archived file is one. So each real file is also given to it with
  // its title hidden: the rule must find the column a person would.
  const hidden = (records: Row[], column: string): Row[] =>
    records.map(record => Object.fromEntries(Object.entries(record).map(([name, value]) => [name === column ? 'Hidden' : name, value])));

  it.each([
    ['2026-06-23', '\uFEFFCallsign'],
    ['2026-09-22', 'Callsign'],
    ['2026-12-24', 'Callsign'],
  ])('CallsignColumn_OfThe%sPublication_IsFoundByItsTitleAndByItsValuesAlone', (key, column) => {
    const records = { '2026-06-23': june, '2026-09-22': september, '2026-12-24': december }[key] ?? [];
    expect(resolveCallsignColumn(Object.keys(records[0]), records)).toEqual({ column, identifiedBy: 'title' });
    const untitled = hidden(records, column);
    expect(resolveCallsignColumn(Object.keys(untitled[0]), untitled)).toEqual({ column: 'Hidden', identifiedBy: 'values' });
  });

  it.each([
    ['1 record in 100', 100],
    ['every second record', 2],
    ['every record', 1],
  ])('CallsignColumn_OfDecember2026WithAPreviousCallsignColumnFilledFor %s_IsRefused', (_share, every) => {
    // The real file, with the column the owner named as the case to stop on.
    const withPrevious = december.map((record, i) => ({ ...record, 'Previous callsign': i % every === 0 ? december[(i + 1) % december.length].Callsign : '' }));
    const outcome = ((): unknown => {
      try {
        return resolveCallsignColumn(Object.keys(withPrevious[0]), withPrevious);
      } catch (err) {
        return err;
      }
    })();
    expect(outcome).toBeInstanceOf(CallsignColumnUndetermined);
    expect(outcome).toMatchObject({ reason: 'several' });
  });

  it('CallsignColumn_OfEveryArchivedRawFile_IsTheOnlyColumnHoldingAnyCallsignShapedValue', () => {
    // The margin the refusal rests on, held on the files themselves: a second
    // column with ONE callsign-shaped value refuses a publication, and no
    // archived file has one. Each must therefore resolve, and by its title.
    //
    // The question asked of the other columns is the looser one, "does this
    // hold anything like a callsign", and what that looseness costs is counted
    // here, column by column: every column but the callsign column must stand
    // at zero. A count above zero names the file and the column.
    const keys = assertNonEmpty(listArchiveKeys().filter(key => fs.existsSync(path.join(REPO_ROOT, 'archive', key, 'raw.csv'))), 'archived raw files');
    expect(keys.length).toBeGreaterThanOrEqual(10);
    const reference = loadReferenceData();
    const counted: string[] = [];
    for (const key of keys) {
      const records = rawRecords(key);
      const headers = Object.keys(records[0]);
      const resolved = resolveCallsignColumn(headers, records);
      expect(resolved.identifiedBy, key).toBe('title');
      const elsewhere = Object.fromEntries(headers
        .filter(column => column !== resolved.column)
        .map(column => [column, records.filter(record => holdsSomethingLikeACallsign(record[column] ?? '', reference)).length]));
      expect(Object.values(elsewhere).length, key).toBeGreaterThan(0);
      expect(Object.entries(elsewhere).filter(([, n]) => n > 0), key).toEqual([]);
      const inIt = records.filter(record => holdsSomethingLikeACallsign(record[resolved.column] ?? '', reference)).length;
      counted.push(`${key}: ${records.length} records; ${inIt} in the callsign column; 0 in each of ${Object.keys(elsewhere).length} other columns`);
    }
    console.info(`Values holding anything like a callsign, per archived file:\n${counted.join('\n')}`);
  }, 300_000);

  it('CallsignColumn_OfEveryArchivedPublication_IsKnownByExactlyOneTitle', async () => {
    // From each entry's recorded header, so no file is parsed. An entry kept
    // as a workbook records its columns under its extract, not under raw.csv.
    const keys = assertNonEmpty(listArchiveKeys(), 'archive keys');
    const withRawCsv: string[] = [];
    for (const key of keys) {
      const meta = await loadJsonFile<ArchiveMeta>(path.join(REPO_ROOT, 'archive', key, 'meta.json'));
      const names = meta?.files['raw.csv']?.columnNames;
      if (names === undefined) continue;
      withRawCsv.push(key);
      expect(callsignColumnsByTitle(names), key).toHaveLength(1);
    }
    expect(withRawCsv.length).toBeGreaterThanOrEqual(10);
  });
});
