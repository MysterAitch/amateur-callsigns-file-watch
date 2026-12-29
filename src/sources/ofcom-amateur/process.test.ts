import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';
import { validateArchiveEntry } from '../../ci/validate-data.ts';
import { KEPT_LOCAL_DIR, PublicationKept, type KeptPublicationRecord, type KeptReason } from './kept-publication.ts';
import { SourceTextUnreadable } from '../../shared/source-text.ts';
import { sortAsOnAHostSetTo } from '../../testing/host-language.ts';
import { runProcess } from './process.ts';
import { FILES } from './constants.ts';
import { loadJsonFile, type ArchiveMeta } from '../../shared/utils.ts';

// Intake from the staged download through to the committed meta.json, in a
// temporary checkout: what an unattended run stores about a publication whose
// columns are not the previous one's. Each staged file carries its known answer
// beside it.

const NBSP = String.fromCharCode(0xa0);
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
    // The entry as intake wrote it, column fields and all, is one the
    // repository's own data check accepts.
    expect(validateArchiveEntry('2026-09-22')).toEqual([]);
  });

  it('Intake_WhenTheHostIsSetToAnotherLanguage_SortsTheListAsEveryOtherHostDoes', async () => {
    sortAsOnAHostSetTo('da');
    expect('m0aab'.localeCompare('m0zzz'), 'the stand-in for a Danish host does not sort as one').toBeGreaterThan(0);
    stage([
      'Callsign,Product__c,Status',
      'M0ZZZ,Full,Allocated',
      'M0ABC,Full,Allocated',
      'M0AAB,Full,Allocated',
      '2E0AAA,Intermediate,Allocated',
    ]);
    await runProcess();
    const sorted = fs.readFileSync(FILES.latestRawSortedCsv, 'utf8').trim().split(/\r?\n/).slice(1);
    expect(sorted.map((line) => line.split(',', 1)[0])).toEqual(['2E0AAA', 'M0AAB', 'M0ABC', 'M0ZZZ']);
  });

  it('Intake_WhenACallsignIsListedTwice_KeepsItsRowsInTheOrderTheyWerePublished', async () => {
    // The rows of M0ABC are in neither order of product or status.
    stage([
      'Callsign,Product__c,Status',
      'M0ABD,Full,Allocated',
      'M0ABC,Full,Reserved',
      'm0abc,Club,Surrendered',
      'M0ABC,Intermediate,Allocated',
    ]);
    await runProcess();
    const sorted = fs.readFileSync(FILES.latestRawSortedCsv, 'utf8').trim().split(/\r?\n/).slice(1);
    expect(sorted).toEqual([
      'M0ABC,Full,Reserved',
      'm0abc,Club,Surrendered',
      'M0ABC,Intermediate,Allocated',
      'M0ABD,Full,Allocated',
    ]);
  });

  it('Intake_WhenOfcomsDateCouldNotBeRead_NamesTheEntryForTodayAndClaimsNoDateFromOfcom', async () => {
    fs.writeFileSync(FILES.downloadMetadataFile, JSON.stringify({ url: 'https://example.com/amateur-callsign-list.csv?v=1', linkText: 'Amateur radio call signs' }));
    stage([...PREVIOUS_CSV.trimEnd().split('\r\n'), 'G0EEE,Full,Allocated']);
    vi.useFakeTimers({ now: new Date('2027-01-15T12:00:00Z'), toFake: ['Date'] });
    const result = await runProcess().finally(() => { vi.useRealTimers(); });
    expect(result.archiveKey).toBe('2027-01-15');
    expect(result.ofcomReportedUpdate).toBeUndefined();
    const meta = await loadJsonFile<ArchiveMeta>(path.join('archive', '2027-01-15', 'meta.json'));
    expect(meta?.linkText).toBe('Amateur radio call signs');
    expect(meta).not.toHaveProperty('ofcomReportedUpdate');
    expect(meta).not.toHaveProperty('ofcomReportedUpdateIso');
    expect(validateArchiveEntry('2027-01-15')).toEqual([]);
  });

  it('Intake_WhenTheSamePublicationIsFetchedAgain_KeepsWhatWasRecordedAboutItByHand', async () => {
    // The scheduled fetch stages the same bytes until Ofcom replaces them, and
    // a gap found in a list is recorded in its meta.json by hand.
    stage([...PREVIOUS_CSV.trimEnd().split('\r\n'), 'G0EEE,Full,Allocated']);
    await runProcess();
    const metaFile = path.join('archive', '2026-09-22', 'meta.json');
    const recorded = {
      ...await loadJsonFile<ArchiveMeta>(metaFile),
      qualityObservations: [{ observedAt: '2026-12-29', statement: 'Leaves some out.', evidence: 'Counted.', coverageAffecting: true }],
    };
    fs.writeFileSync(metaFile, JSON.stringify(recorded, null, 2));

    expect(await runProcess()).toMatchObject({ archiveKey: '2026-09-22', wasNewArchiveEntry: false });
    expect(await loadJsonFile<ArchiveMeta>(metaFile)).toEqual(recorded);
    expect(await loadJsonFile<ArchiveMeta>(FILES.latestMeta)).toEqual(recorded);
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

  const SAME_FOUR = { unchanged: 4, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 0 };

  // The download check passes any header that contains "callsign" in any
  // case, so each of these spellings reaches intake. Known answer for each:
  // the same four records.
  it.each([
    ['callsign', 'title'],
    ['Callsign ', 'title'],
    ['Callsign__c', 'values'],
  ] as const)('Intake_WhenTheCallsignColumnIsTitled "%s"_ReadsTheSameFourRecordsFindingItByIts %s', async (title, identifiedBy) => {
    stage([
      `Product__c,${title},Status`,
      'Full,G0AAA,Allocated',
      'Full,G0BBB,Allocated',
      'Full,G0CCC,Allocated',
      'Full,G0DDD,Allocated',
    ]);
    const result = await runProcess();
    expect(result).toMatchObject({ wasNewArchiveEntry: true, callsignColumnIdentifiedBy: identifiedBy });
    // The callsign column is the same column under another spelling, so the
    // column set is reported as having changed and no value as having.
    expect(await storedSummary('2026-09-22')).toMatchObject({ ...SAME_FOUR, unchanged: 0, columnSetChangedOnly: 4 });
    const meta = await loadJsonFile<ArchiveMeta>(path.join('archive', '2026-09-22', 'meta.json'));
    expect(meta?.callsignColumn).toEqual(identifiedBy === 'values' ? { name: title, identifiedBy: 'values' } : undefined);
    expect(validateArchiveEntry('2026-09-22')).toEqual([]);
  });

  // What a refusal must leave: the archive and every pointer as they were, and
  // the refused bytes whole in the kept directory with their hash.
  async function expectKeptAndNothingArchived(archiveBefore: string[], reason: KeptReason): Promise<void> {
    const staged = fs.readFileSync(FILES.originalRawCsvFile);
    const sha256 = createHash('sha256').update(staged).digest('hex');
    const outcome = await runProcess().then(() => null, (err: unknown) => err);
    expect(outcome).toBeInstanceOf(PublicationKept);
    if (!(outcome instanceof PublicationKept)) return;
    const directory = path.join(KEPT_LOCAL_DIR, sha256.slice(0, 12));
    expect(outcome.directory).toBe(directory);
    expect(outcome.record).toMatchObject({ sha256, sizeBytes: staged.length, reason });
    expect(fs.readFileSync(path.join(directory, 'raw.csv')).equals(staged)).toBe(true);
    expect(await loadJsonFile<KeptPublicationRecord>(path.join(directory, 'refusal.json'))).toEqual(outcome.record);

    expect(fs.existsSync('archive') ? fs.readdirSync('archive') : []).toEqual(archiveBefore);
    for (const pointer of [FILES.latestRawCsv, FILES.latestMeta, FILES.latestRawSortedCsv, FILES.latestJson, FILES.latestRawSortedJson]) {
      expect(fs.existsSync(pointer), pointer).toBe(false);
    }
  }

  it('Intake_WhenTwoColumnsHoldCallsignsAndNoTitleIsKnown_KeepsTheBytesAndArchivesNothing', async () => {
    stage([
      'Callsign__c,Previous_Callsign__c,Status',
      'G0AAA,G0BBB,Allocated',
      'G0BBB,,Allocated',
      'G0CCC,,Allocated',
      'G0DDD,,Allocated',
    ]);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'several');
  });

  it('Intake_WhenTwoColumnTitlesAreKnown_KeepsTheBytesAndArchivesNothing', async () => {
    stage([
      'Value,Callsign,Status',
      'G0BBB,G0AAA,Allocated',
      'G0AAA,G0BBB,Allocated',
    ]);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'several');
  });

  // Known answer for each of the next three: the same four records as the
  // previous publication, so nothing added and nothing removed - and each was
  // once archived with other figures, on a guess at the callsign column.
  it('Intake_WhenAKnownTitleSitsBesideASecondColumnPopulatedByCallsigns_KeepsTheBytesAndArchivesNothing', async () => {
    stage([
      'Callsign,Previous callsign,Product__c,Status',
      'G0AAA,G0BBB,Full,Allocated',
      'G0BBB,,Full,Allocated',
      'G0CCC,,Full,Allocated',
      'G0DDD,,Full,Allocated',
    ]);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'several');
  });

  it('Intake_WhenTheTitledColumnHoldsLicenceClassesAndAnotherHoldsTheCallsigns_KeepsTheBytesAndArchivesNothing', async () => {
    stage([
      'Callsign,Reference,Status',
      'Full,G0AAA,Allocated',
      'Full,G0BBB,Allocated',
      'Full,G0CCC,Allocated',
      'Full,G0DDD,Allocated',
    ]);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'none');
  });

  it('Intake_WhenTwoColumnsAreBothTitledCallsign_KeepsTheBytesAndArchivesNothing', async () => {
    stage([
      'Callsign,Callsign,Status',
      'G0AAA,G0DDD,Allocated',
      'G0BBB,G0CCC,Allocated',
      'G0CCC,G0BBB,Allocated',
      'G0DDD,G0AAA,Allocated',
    ]);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'several');
  });

  // Known answer for each: the same four records as before, and a second
  // column that holds a callsign in every record, not written plainly. Each
  // was once archived with one column added.
  it.each([
    ['a portable-style suffix', ['G0BBB/P', 'G0CCC/P', 'G0DDD/P', 'G0AAA/P']],
    ['brackets round each', ['(G0BBB)', '(G0CCC)', '(G0DDD)', '(G0AAA)']],
    ['literal quote characters', ['"""G0BBB"""', '"""G0CCC"""', '"""G0DDD"""', '"""G0AAA"""']],
    ['a list of several', ['"G0BBB, G0CCC"', '"G0CCC, G0DDD"', '"G0DDD, G0AAA"', '"G0AAA, G0BBB"']],
    ['a foreign prefix', ['DL1ABC', 'F4XYZ', 'W1AW', 'EA3BCD']],
  ])('Intake_WhenASecondColumnHoldsCallsignsWith %s_KeepsTheBytesAndArchivesNothing', async (_shape, previous) => {
    stage([
      'Callsign,Previous callsign,Product__c,Status',
      ...['G0AAA', 'G0BBB', 'G0CCC', 'G0DDD'].map((callsign, i) => `${callsign},${previous[i]},Full,Allocated`),
    ]);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'several');
  });

  it('Intake_WhenTwoColumnsAreBothTitledCallsign_RecordsTheHeaderAsPublishedWithBothOfThem', async () => {
    // The record is for whoever writes the rules for the file. Listing the
    // header as the records carry it showed one Callsign column, and so hid
    // the very duplicate the file was refused for.
    stage([
      'Callsign,Callsign,Status',
      'G0AAA,G0DDD,Allocated',
      'G0BBB,G0CCC,Allocated',
    ]);
    const outcome = await runProcess().then(() => null, (err: unknown) => err);
    expect(outcome).toBeInstanceOf(PublicationKept);
    if (!(outcome instanceof PublicationKept)) return;
    expect(outcome.record.columnNames).toEqual(['Callsign', 'Callsign', 'Status']);
    const written = await loadJsonFile<KeptPublicationRecord>(path.join(outcome.directory, 'refusal.json'));
    expect(written?.columnNames).toEqual(['Callsign', 'Callsign', 'Status']);
  });

  it('Intake_WhenTwoColumnsAreBothTitledCallsignBelowABlankFirstLine_KeepsTheBytesAndArchivesNothing', async () => {
    // The header is the first RECORD, not the first line: blank lines are
    // skipped when the records are read, so they must be when the header is.
    stage([
      '',
      'Callsign,Callsign,Status',
      'G0AAA,G0DDD,Allocated',
      'G0BBB,G0CCC,Allocated',
      'G0CCC,G0BBB,Allocated',
      'G0DDD,G0AAA,Allocated',
    ]);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'several');
  });

  it('Intake_WhenNoColumnHoldsCallsigns_KeepsTheBytesAndArchivesNothing', async () => {
    stage([
      'Callsign_Reference,Status',
      'not-one-1,Allocated',
      'not-one-2,Allocated',
    ]);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'none');
  });

  it('Intake_WhenItIsTheFirstPublicationAndItsCallsignColumnCannotBeDetermined_IsKeptAndNotArchived', async () => {
    // The sorted file is sorted on the callsign column whether or not there is
    // a previous publication, so a first one is held to the same rule.
    fs.rmSync('archive', { recursive: true, force: true });
    stage(['Callsign_Reference,Product__c', 'not-one-1,Full']);
    await expectKeptAndNothingArchived([], 'none');
  });

  it('Intake_WhenTheSameRefusedBytesArriveAgain_KeepsOneCopyUnderTheSameName', async () => {
    stage(['Callsign_Reference,Status', 'not-one-1,Allocated']);
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'none');
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'none');
    expect(fs.readdirSync(KEPT_LOCAL_DIR)).toHaveLength(1);
  });

  // The publisher has written a no-break space after some callsigns both ways:
  // as one byte in some files, and as UTF-8 in others.
  const WITH_A_SPACE = ['Callsign,Product__c,Status', `G0AAA${NBSP},Full,Allocated`, 'G0BBB,Full,Allocated', 'G0CCC,Full,Allocated', 'G0DDD,Full,Allocated', ''].join('\r\n');

  it('Intake_WhenTheNoBreakSpaceIsStoredAsOneByte_ArchivesTheBytesAndShowsTheSpace', async () => {
    const published = Buffer.from(WITH_A_SPACE, 'latin1');
    fs.writeFileSync(FILES.originalRawCsvFile, published);
    await runProcess();
    expect(fs.readFileSync(path.join('archive', '2026-09-22', 'raw.csv')).equals(published)).toBe(true);
    expect(fs.readFileSync(FILES.latestRawCsv).equals(published)).toBe(true);
    for (const pointer of [FILES.latestRawSortedCsv, FILES.latestJson, FILES.latestRawSortedJson]) {
      expect(fs.readFileSync(pointer, 'utf8'), pointer).toContain(`G0AAA${NBSP}`);
    }
  });

  it('Intake_WhenOnlyTheEncodingChangedSinceThePreviousPublication_StoresEveryRecordAsUnchanged', async () => {
    fs.writeFileSync(path.join('archive', PREVIOUS_KEY, 'raw.csv'), Buffer.from(WITH_A_SPACE, 'latin1'));
    fs.writeFileSync(FILES.originalRawCsvFile, Buffer.from(WITH_A_SPACE, 'utf8'));
    await runProcess();
    expect(await storedSummary('2026-09-22')).toMatchObject(SAME_FOUR);
  });

  it('Intake_WhenThePublicationHoldsAnUnreviewedByte_KeepsTheBytesAndArchivesNothing', async () => {
    const [before, after] = WITH_A_SPACE.split(NBSP);
    fs.writeFileSync(FILES.originalRawCsvFile, Buffer.concat([Buffer.from(before), Buffer.from([0x92]), Buffer.from(after)]));
    await expectKeptAndNothingArchived([PREVIOUS_KEY], 'unreadable');
    const [directory] = fs.readdirSync(KEPT_LOCAL_DIR);
    const record = await loadJsonFile<KeptPublicationRecord>(path.join(KEPT_LOCAL_DIR, directory, 'refusal.json'));
    expect(record?.detail).toContain('byte 0x92 at line 2, byte 6 of the line');
    expect(record?.detail).not.toContain('G0AAA');
    // What could not be read is not described.
    expect(record).not.toHaveProperty('recordCount');
    expect(record).not.toHaveProperty('columnNames');
    expect(record?.sourceVersionParam).toBe('1');
  });

  it('Intake_WhenItIsTheArchivedPublicationThatCannotBeRead_FailsAndKeepsNothing', async () => {
    // The fault is in the archive, not in what Ofcom published today.
    fs.appendFileSync(path.join('archive', PREVIOUS_KEY, 'raw.csv'), Buffer.from([0x92]));
    stage(PREVIOUS_CSV.trimEnd().split('\r\n'));
    await expect(runProcess()).rejects.toThrow(SourceTextUnreadable);
    expect(fs.existsSync(KEPT_LOCAL_DIR)).toBe(false);
  });
});
