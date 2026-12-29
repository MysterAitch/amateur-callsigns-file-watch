import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { filesHeldTwice } from './one-publication-one-entry.ts';
import { DIRS } from '../shared/constants.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// A publication archived under two keys counts as two sightings of everything
// in it, so a callsign page would say more lists agree than do.
// Test names follow Subject_Scenario_Outcome.

let archive: string;

beforeEach(() => { archive = fs.mkdtempSync(path.join(os.tmpdir(), 'one-entry-')); });
afterEach(() => { fs.rmSync(archive, { recursive: true, force: true }); });

function hold(entry: string, files: Record<string, string>, related: string[] = []): void {
  fs.mkdirSync(path.join(archive, entry), { recursive: true });
  const meta = { files: {}, relatedEntries: related.map(name => ({ entry: name, relation: 'made up' })) };
  for (const [name, text] of Object.entries({ ...files, 'meta.json': JSON.stringify(meta) })) {
    fs.writeFileSync(path.join(archive, entry, name), text);
  }
}

describe('one publication is one archive entry', { tags: ['unit'] }, () => {
  it('SameFile_WhenHeldInTwoEntriesThatDoNotNameEachOther_IsReported', () => {
    hold('2026-01-01', { 'raw.csv': 'M7TEE' });
    hold('foi/made-up--list', { 'another name.csv': 'M7TEE' });
    hold('foi/made-up--other', { 'raw.csv': 'something else' });

    expect(filesHeldTwice(archive)).toEqual([['2026-01-01/raw.csv', 'foi/made-up--list/another name.csv']]);
  });

  it('SameFile_WhenOnlyOneEntryNamesTheOther_IsStillReported', () => {
    hold('foi/made-up--first', { 'list.xlsx': 'M7TEE' }, ['made-up--second']);
    hold('foi/made-up--second', { 'list.xlsx': 'M7TEE' });

    expect(filesHeldTwice(archive)).toHaveLength(1);
  });

  it('SameFile_WhenEachEntryNamesTheOther_IsAllowed', () => {
    hold('foi/made-up--first', { 'list.xlsx': 'M7TEE' }, ['made-up--second']);
    hold('foi/made-up--second', { 'list.xlsx': 'M7TEE' }, ['made-up--first']);

    expect(filesHeldTwice(archive)).toEqual([]);
  });

  it('OurOwnFiles_WhenTwoEntriesHaveTheSameOnes_AreNotReported', () => {
    // Two different publications can carry the same withheld suffixes, and so
    // the same normalised file.
    hold('foi/made-up--first', { 'raw.csv': 'one', 'normalised--sheet.csv': 'QSO' });
    hold('foi/made-up--second', { 'raw.csv': 'two', 'normalised--sheet.csv': 'QSO' });

    expect(filesHeldTwice(archive)).toEqual([]);
  });
});

describe('the archive', { tags: ['data-validity'] }, () => {
  it('Archive_WhenEveryFileIsCompared_HoldsNoPublicationTwiceWithoutSayingSo', () => {
    assertNonEmpty(fs.readdirSync(path.join(DIRS.archive, 'foi')), 'FOI entries');

    expect(filesHeldTwice(DIRS.archive)).toEqual([]);
  });
});
