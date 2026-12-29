import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { compareWithLastWholeList, renderListChanges, vanishedCallsignsProblem, type ListChanges } from './list-changes.ts';
import { deepValidateEntryCsv } from './validate-data.ts';
import { listArchiveKeys } from '../shared/archive.ts';

const HEADER = 'Callsign,Product__c,Status,Type__c,Licence_Version.LastModifiedDate,Licence_Version.Licence_Issued_Date__c,Licence_Version.Original_start_date__c';
const FULL = 'Amateur Full Radio Licence';

const row = (callsign: string, status = 'Allocated', product = FULL): string => `${callsign},${product},${status},Call Sign - Amateur,,,`;
// M7AAA, M7AAB, ... : as many different callsigns as asked for.
const callsigns = (n: number): string[] => Array.from({ length: n }, (_, i) =>
  `M7${[Math.floor(i / 676), Math.floor(i / 26) % 26, i % 26].map(l => String.fromCharCode(65 + l)).join('')}`);

let root: string;
let cwd: string;

function writeList(key: string, rows: string[], meta: Record<string, unknown> = {}): void {
  const dir = path.join(root, 'archive', key);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'raw.csv'), `${[HEADER, ...rows].join('\n')}\n`);
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({
    fetchedAt: `${key}T09:00:00.000Z`, intendedCoverage: { complete: true }, files: { 'raw.csv': { format: 'csv' } }, ...meta,
  }));
}

function changesOf(key: string): ListChanges {
  const changes = compareWithLastWholeList(key);
  if (changes === undefined) throw new Error(`nothing to compare ${key} with`);
  return changes;
}

const GAP = { qualityObservations: [{ observedAt: '2026-12-29', statement: 'Leaves some out.', evidence: 'Counted.', coverageAffecting: true }] };

describe('what changed in a new list', { tags: ['unit'] }, () => {
  beforeEach(() => {
    cwd = process.cwd();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'list-changes-'));
    process.chdir(root);
  });
  afterEach(() => {
    process.chdir(cwd);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('NewList_WithKnownChanges_CountsEachByStatus', () => {
    writeList('2026-09-22', [row('M7AAA'), row('M7AAB'), row('M7AAC', 'Reserved', ''), row('M7AAD', 'Available')]);
    writeList('2026-12-24', [row('M7AAA'), row('M7AAB', 'Reserved'), row('M7AAD', ''), row('M7AAE', 'Withdrawn', 'Amateur New Licence')]);
    const changes = changesOf('2026-12-24');
    expect(changes.before.key).toBe('2026-09-22');
    expect(changes.added).toEqual(new Map([['Withdrawn', 1]]));
    expect(changes.gone).toEqual(new Map([['Reserved', 1]]));
    expect(changes.moved).toEqual(new Map([['Allocated to Reserved', 1], ['Available to (blank)', 1]]));
    expect(changes.columns.find(c => c.column === 'status')).toMatchObject({ blank: { before: 0, after: 1 }, arrived: [['Withdrawn', 1]], left: [['Available', 1]] });
    expect(changes.columns.find(c => c.column === 'product')).toMatchObject({ blank: { before: 1, after: 0 }, arrived: [['Amateur New Licence', 1]], left: [] });
  });

  it('NewList_WhenTheListBeforeLeftSomeOut_IsComparedWithTheOneBeforeThat', () => {
    writeList('2026-06-01', [row('M7AAA'), row('M7AAB')]);
    writeList('2026-07-01', [row('M7AAA')], GAP);
    writeList('2026-08-01', [row('M7AAA')], { intendedCoverage: { complete: false } });
    writeList('2026-09-01', [row('M7AAA'), row('M7AAB')]);
    expect(changesOf('2026-09-01').before.key).toBe('2026-06-01');
    expect(changesOf('2026-09-01').added.size).toBe(0);
  });

  it('NewList_WhenThereIsNothingToCompareItWith_SaysNothing', () => {
    writeList('2026-06-01', [row('M7AAA')]);
    writeList('2026-07-01', [row('M7AAA')], { intendedCoverage: { complete: false } });
    expect(compareWithLastWholeList('2026-06-01')).toBeUndefined();
    // A list declared partial is not measured against a whole one.
    expect(compareWithLastWholeList('2026-07-01')).toBeUndefined();
  });

  it('NewList_WhenACallsignIsRepeatedOrBlank_CountsEachCallsignOnce', () => {
    writeList('2026-06-01', [row('M7AAA'), row('M7AAA', 'Reserved'), row(''), row(' M7AAB ')]);
    writeList('2026-07-01', [row('M7AAB')]);
    expect(changesOf('2026-07-01').before.callsigns).toBe(2);
    expect(changesOf('2026-07-01').gone).toEqual(new Map([['Allocated', 1]]));
  });

  it('NewList_WhenMoreThanOneInAHundredCallsignsAreGone_FailsUntilTheGapIsRecorded', () => {
    const all = callsigns(1000);
    writeList('2026-09-22', all.map(c => row(c)));
    writeList('2026-12-24', all.slice(11).map(c => row(c)));
    const problems = (): string[] => deepValidateEntryCsv('2026-12-24').map(p => p.problem);
    expect(problems()).toEqual([expect.stringMatching(/^11 of the 1,000 callsigns \(1\.1%\) in the list of 2026-09-22 are not in this one: 11 Allocated\./)]);
    expect(problems()[0]).toContain('coverageAffecting');

    writeList('2026-12-24', all.slice(11).map(c => row(c)), GAP);
    expect(problems()).toEqual([]);
  });

  it('NewList_WhenExactlyOneInAHundredCallsignsAreGone_Passes', () => {
    const all = callsigns(1000);
    writeList('2026-09-22', all.map(c => row(c)));
    writeList('2026-12-24', all.slice(10).map(c => row(c)));
    expect(deepValidateEntryCsv('2026-12-24')).toEqual([]);
  });

  it('Summary_ForAPerson_GivesTheCountsAndWhatIsNewInAColumn', () => {
    writeList('2026-09-22', [row('M7AAA'), row('M7AAB'), row('M7AAC', 'Reserved', '')]);
    writeList('2026-12-24', [row('M7AAA'), row('M7AAB', 'Withdrawn'), row('M7AAD', '')]);
    const summary = renderListChanges('2026-12-24', changesOf('2026-12-24'));
    expect(summary).toContain('## What changed in the list of 2026-12-24');
    expect(summary).toContain('| Added | 1 | (blank) 1 |');
    expect(summary).toContain('| Gone | 1 | Reserved 1 |');
    expect(summary).toContain('| Changed status | 1 | Allocated to Withdrawn 1 |');
    expect(summary).toContain('- **status** has a value not seen in that list: `Withdrawn` (1).');
    expect(summary).toContain('- **status** no longer has: `Reserved` (1).');
    expect(summary).toContain('- **status** is blank in 1 row, and was in 0.');
  });

  it('Summary_WhenNothingInAColumnChanged_SaysSo', () => {
    writeList('2026-09-22', [row('M7AAA')]);
    writeList('2026-12-24', [row('M7AAA')]);
    expect(renderListChanges('2026-12-24', changesOf('2026-12-24'))).toContain('No column gained or lost a value, and none is blank more or less often.');
  });

  it('Summary_WhenAValueHoldsMarkup_ShowsItAsText', () => {
    writeList('2026-09-22', [row('M7AAA')]);
    writeList('2026-12-24', [row('M7AAA', '`](x)|<b>')]);
    const summary = renderListChanges('2026-12-24', changesOf('2026-12-24'));
    expect(summary).not.toContain('`](x)');
    for (const line of summary.split('\n').filter(l => l.startsWith('|'))) expect(line.split('|')).toHaveLength(5);
  });

  it('Summary_WhenAColumnIsNotInBothLists_SaysWhichHasIt', () => {
    writeList('2026-09-22', [row('M7AAA')]);
    const dir = path.join(root, 'archive', '2026-12-24');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'raw.csv'), 'Value,Status,Type\nM7AAA,Allocated,Call Sign - Amateur\n');
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ intendedCoverage: { complete: true }, files: { 'raw.csv': { format: 'csv' } } }));
    expect(renderListChanges('2026-12-24', changesOf('2026-12-24'))).toContain('- There is no **product** column in this list, and there was in that one.');
  });
});

describe('what changed in each list held', { tags: ['data-validity'] }, () => {
  // Every list to December 2026 that was found to leave callsigns out, and none
  // that was not. The nearest on either side are 0.53% and 2.9%.
  it('ListsHeld_WhereOverOneInAHundredCallsignsWent_AreThoseKnownToLeaveSomeOut', () => {
    const measured = listArchiveKeys().sort().filter(key => key <= '2026-12-24').flatMap(key => {
      const changes = compareWithLastWholeList(key);
      return changes === undefined ? [] : [{ key, share: Number((changes.goneShare * 100).toFixed(1)), over: vanishedCallsignsProblem(changes) !== undefined }];
    });
    expect(measured).toEqual([
      { key: '2023-02-20', share: 0, over: false },
      { key: '2025-04-08', share: 0, over: false },
      { key: '2025-06-04', share: 28.7, over: true },
      { key: '2025-11-11', share: 0.5, over: false },
      { key: '2026-01-14', share: 8.9, over: true },
      { key: '2026-06-23', share: 2.9, over: true },
      { key: '2026-09-22', share: 0.2, over: false },
      { key: '2026-12-24', share: 2.9, over: true },
    ]);
  }, 180_000);
});
