import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runProcess } from './process.ts';
import { FILES } from './constants.ts';
import { loadJsonFile, type ArchiveMeta } from '../../shared/utils.ts';

// Intake from the staged download through to the committed meta.json, in a
// temporary checkout: what an unattended run stores about a publication whose
// columns are not the previous one's. Each staged file carries its known answer
// beside it.

const PREVIOUS_KEY = '2026-06-23';
const PREVIOUS_CSV = [
  'Callsign,Product__c,Status',
  'G0AAA,Full,Allocated',
  'G0BBB,Full,Allocated',
  'G0CCC,Full,Allocated',
  'G0DDD,Full,Allocated',
  '',
].join('\r\n');

describe('intake of a publication whose columns differ from the previous one', { tags: ['unit'] }, () => {
  let tmpRoot: string;
  const originalCwd = process.cwd();

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-intake-'));
    process.chdir(tmpRoot);
    fs.mkdirSync(path.join('archive', PREVIOUS_KEY), { recursive: true });
    fs.writeFileSync(path.join('archive', PREVIOUS_KEY, 'raw.csv'), PREVIOUS_CSV);
    fs.writeFileSync(FILES.downloadMetadataFile, JSON.stringify({
      url: 'https://example.com/amateur-callsign-list.csv?v=1',
      ofcomReportedLastUpdate: '22 September 2026',
      linkText: 'Amateur radio call signs',
    }));
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  const stage = (lines: string[]): void => fs.writeFileSync(FILES.originalRawCsvFile, [...lines, ''].join('\r\n'));
  const storedSummary = async (key: string): Promise<ArchiveMeta['diffSummary']> =>
    (await loadJsonFile<ArchiveMeta>(path.join('archive', key, 'meta.json')))?.diffSummary;

  it('Intake_WhenThePublicationAddsAColumn_StoresRecordsThatOnlyGainedItApartFromThoseWhoseValuesChanged', async () => {
    // Known answer: G0AAA and G0BBB only gain the column, G0CCC changes
    // status, G0DDD is gone, and G0EEE is new.
    stage([
      'Callsign,Product__c,Status,Issued',
      'G0AAA,Full,Allocated,01/02/2020',
      'G0BBB,Full,Allocated,',
      'G0CCC,Full,Revoked,03/04/2021',
      'G0EEE,Full,Allocated,05/06/2022',
    ]);
    const result = await runProcess();
    expect(result).toMatchObject({ archiveKey: '2026-09-22', wasNewArchiveEntry: true, recordCount: 4 });
    const expected = {
      previousArchiveKey: PREVIOUS_KEY, previousRecordCount: 4, currentRecordCount: 4,
      unchanged: 0, columnSetChangedOnly: 2, fieldChanged: 1, added: 1, removed: 1,
      columnsAdded: ['Issued'], columnsRemoved: [],
      sampleAdded: ['G0EEE'], sampleRemoved: ['G0DDD'],
    };
    expect(await storedSummary('2026-09-22')).toEqual(expected);
    expect(result.diffSummary).toEqual(expected);
  });

  it('Intake_WhenThePublicationReordersItsColumns_StoresEveryRecordAsUnchanged', async () => {
    // Known answer: the same four records, so nothing added and nothing
    // removed - where matching on the first column would take the licence
    // class for the callsign.
    stage([
      'Product__c,Callsign,Status',
      'Full,G0AAA,Allocated',
      'Full,G0BBB,Allocated',
      'Full,G0CCC,Allocated',
      'Full,G0DDD,Allocated',
    ]);
    await runProcess();
    expect(await storedSummary('2026-09-22')).toEqual({
      previousArchiveKey: PREVIOUS_KEY, previousRecordCount: 4, currentRecordCount: 4,
      unchanged: 4, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 0,
      columnsAdded: [], columnsRemoved: [],
    });
  });

  it('Intake_WhenThePublicationHasNoRecognisedCallsignColumn_RefusesBeforeAnythingIsWritten', async () => {
    stage([
      'SomethingNew,Product__c,Status',
      'G0AAA,Full,Allocated',
      'G0BBB,Full,Allocated',
      'G0CCC,Full,Allocated',
      'G0DDD,Full,Allocated',
    ]);
    await expect(runProcess()).rejects.toThrow(/no recognised callsign column in the current publication/);
    // No entry, whole or partial, and no pointer to one.
    expect(fs.readdirSync('archive')).toEqual([PREVIOUS_KEY]);
    expect(fs.readdirSync(path.join('archive', PREVIOUS_KEY))).toEqual(['raw.csv']);
    for (const pointer of [FILES.latestRawCsv, FILES.latestMeta, FILES.latestRawSortedCsv, FILES.latestJson, FILES.latestRawSortedJson]) {
      expect(fs.existsSync(pointer), pointer).toBe(false);
    }
  });

  it('Intake_WhenItIsTheFirstPublicationAndHasNoRecognisedCallsignColumn_IsStillArchived', async () => {
    // With nothing to compare against there is nothing to mismatch, and raw
    // acceptance does not wait on being able to process a file.
    fs.rmSync('archive', { recursive: true, force: true });
    stage(['SomethingNew,Product__c', 'G0AAA,Full']);
    const result = await runProcess();
    expect(result.wasNewArchiveEntry).toBe(true);
    expect(await storedSummary('2026-09-22')).toEqual({ currentRecordCount: 1 });
  });
});
