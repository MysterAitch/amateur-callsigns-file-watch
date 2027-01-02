import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { filesModel, readDatasets, type FilesDataset } from './build-v1-files.ts';

// What the published dataset list says of the releases the look-up uses. The
// fixtures are invented (a 2027 vintage, 4,323 records) and appear nowhere in the
// source; the expected values are written beside each before any run. The pages
// that show them are in build-v1-file-lists.test.ts.
//
// Test names follow Subject_Scenario_Outcome.

const base = { classes: ['register-snapshot'], unkeyable: 0, intendedComplete: true, coverageNote: '' };

// Six files in five releases, 2011 to 2027.
// Published lists, newest first:
//   2027-03-16  4,323 records (4,321 keyable and 2 not)  the newest whole list
//   2027-01-10    900 records  published as a partial list
//   2026-11-02  4,000 records  leaves out records it should hold
// Released on request, newest first:
//   2019-05     "Register"             1 file
//   2011-09-06  "Available callsigns"  2 files (two sheets of one release)
const SIX_FILES: FilesDataset[] = [
  { ...base, lane: 'foi', entry: 'r-one', vintage: '2011-09-06', title: 'Available callsigns', classes: ['available-pool'], rows: 100 },
  { ...base, lane: 'foi', entry: 'r-one', vintage: '2011-09-06', title: 'Available callsigns', classes: ['available-pool'], rows: 120 },
  { ...base, lane: 'foi', entry: 'r-two', vintage: '2019-05', title: 'Register', rows: 5000 },
  { ...base, lane: 'open-data', entry: '2026-11-02', vintage: '2026-11-02', title: 'Ofcom open data, 2026-11-02', rows: 4000, coverageNote: 'omits a block', leavesOut: { what: 'a block' } },
  { ...base, lane: 'open-data', entry: '2027-01-10', vintage: '2027-01-10', title: 'Ofcom open data, 2027-01-10', rows: 900, intendedComplete: false },
  { ...base, lane: 'open-data', entry: '2027-03-16', vintage: '2027-03-16', title: 'Ofcom open data, 2027-03-16', rows: 4321, unkeyable: 2 },
];

describe('build-v1-files - what the dataset list says of the files held', { tags: ['unit'] }, () => {
  it('FilesModel_FromPublicationsByBothRoutes_CountsEachOnceAndTheYearsTheySpan', () => {
    const model = filesModel(SIX_FILES);
    expect({ publications: model.publications, firstYear: model.firstYear, lastYear: model.lastYear })
      .toEqual({ publications: 5, firstYear: 2011, lastYear: 2027 });
  });

  it('FilesModel_PublishedLists_AreNewestFirstWithEveryRecordCountedAndTheNewestWholeOneMarked', () => {
    expect(filesModel(SIX_FILES).published).toEqual([
      { entry: '2027-03-16', date: '2027-03-16', records: 4323, latest: true, note: null },
      { entry: '2027-01-10', date: '2027-01-10', records: 900, latest: false, note: 'Incomplete: published as a partial list.' },
      { entry: '2026-11-02', date: '2026-11-02', records: 4000, latest: false, note: 'Incomplete: leaves out a block.' },
    ]);
  });

  it('FilesModel_ReleasesOnRequest_AreOnePerReleaseHoweverManyFilesEachHolds', () => {
    expect(filesModel(SIX_FILES).onRequest).toEqual([
      { entry: 'r-two', date: '2019-05', title: 'Register', datasets: 1, note: null },
      { entry: 'r-one', date: '2011-09-06', title: 'Available callsigns', datasets: 2, note: null },
    ]);
  });

  it('FilesModel_WhenAReleaseOnRequestIsAPartOfTheRegister_SaysWhichPart', () => {
    const part = SIX_FILES.map(d => (d.entry === 'r-one' ? { ...d, intendedComplete: false, scopeNotes: 'Allocated callsigns only' } : d));
    expect(filesModel(part).onRequest[1].note).toBe('Incomplete: Allocated callsigns only.');
  });

  it('FilesModel_WhenOnlyOneFileOfAReleaseIsIncomplete_RefusesToSayItOfTheWholeRelease', () => {
    const split = SIX_FILES.map((d, i) => (i === 1 ? { ...d, coverageNote: 'omits a block', leavesOut: { what: 'a block' } } : d));
    expect(() => filesModel(split)).toThrow(/r-one.*incomplete/is);
  });

  it('FilesModel_WhenAFileIsBothPartialAndLeavesRecordsOut_SaysPartial', () => {
    // One note per row: a list published as partial is not then also faulted
    // for what a partial list leaves out.
    const both = SIX_FILES.map(d => (d.vintage === '2027-01-10' ? { ...d, coverageNote: 'also omits' } : d));
    expect(filesModel(both).published[1].note).toBe('Incomplete: published as a partial list.');
  });

  it('FilesModel_WhenAFileHasNoDate_ListsItLastAndCountsItApart', () => {
    // Known answers: 5 dated publications as before, and 1 more with no date,
    // in two datasets, listed after every dated release on request.
    const undated = { ...base, lane: 'foi' as const, entry: 'r-undated', vintage: null, title: 'Undated letter', rows: 3 };
    const model = filesModel([...SIX_FILES, undated, undated]);
    expect(model.publications).toBe(5);
    expect(model.undated).toBe(1);
    expect(model.onRequest.at(-1)).toEqual({ entry: 'r-undated', date: null, title: 'Undated letter', datasets: 2, note: null });
  });

  it('FilesModel_WhenOneReleasesFilesAreNamedDifferently_RefusesToNameTheReleaseAfterOneOfThem', () => {
    // A release is one row under one name. Were its files to carry different
    // names, the row would pass one sheet's name off as the whole release's.
    const split = SIX_FILES.map((d, i) => (i === 1 ? { ...d, title: 'Reserved callsigns' } : d));
    expect(() => filesModel(split)).toThrow(/r-one.*Available callsigns.*Reserved callsigns/s);
  });

  it('FilesModel_WhenNothingIsHeld_IsEmptyAndGuessesNoYears', () => {
    expect(filesModel([])).toEqual({ publications: 0, undated: 0, firstYear: null, lastYear: null, published: [], onRequest: [] });
  });

  it('ReadDatasets_WhenTheDatasetListIsTheWrongShape_FailsTheBuild', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-files-'));
    fs.mkdirSync(path.join(dir, 'callsign', 'data'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'callsign', 'data', 'datasets.json'), JSON.stringify({ datasets: [{ lane: 'post', rows: 'many' }] }));
    expect(() => readDatasets(dir)).toThrow(/not the shape/);
  });
});
