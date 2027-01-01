import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { shardBucketOf, shardNameFor, partitionShards, MARKERS, SHARD_SPLIT_THRESHOLD, foiSources, listedOtherwise } from './build-callsign-shards.ts';
import { defaultFoiDir } from '../shared/foi-archive.ts';
import { resetFoiObservationsCache } from '../shared/foi-observations.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The sharding rules of the instant per-callsign projection (issue #594),
// pinned on fixtures: the two-character bucket, the hot-bucket subdivision,
// and the longest-prefix resolution the client mirrors. The full-corpus build
// (determinism, count parity, spot rows) lives in
// build-callsign-shards.corpus.test.ts, in the heavy pool.

describe('callsign shard partitioning', { tags: ['unit'] }, () => {
  it('ShardBucket_RegularCallsign_IsItsFirstTwoCharacters', () => {
    expect(shardBucketOf('M7TEE')).toBe('M7');
    expect(shardBucketOf('2E0ADR')).toBe('2E');
    expect(shardBucketOf('G0TQK')).toBe('G0');
  });

  it('ShardBucket_IrregularForm_FallsBackToTheIrregularBucket', () => {
    expect(shardBucketOf('M/F1ABC')).toBe('irregular'); // visitor rendering: '/' in position 2
    expect(shardBucketOf('C')).toBe('irregular'); // single character
    expect(shardBucketOf('')).toBe('irregular');
  });

  it('Partition_BucketWithinThreshold_StaysOneShard', () => {
    const keys = ['G0AAA', 'G0AAB', 'G0AAC'].sort();
    const shards = partitionShards(keys, 5);
    expect([...shards.keys()]).toEqual(['G0']);
    expect(shards.get('G0')).toEqual(keys);
  });

  it('Partition_HotBucket_SplitsByThirdCharacterWithResidueInTheParent', () => {
    const keys = ['M7', 'M7AAA', 'M7AAB', 'M7BAA', 'M7BAB', 'M7CAA'].sort();
    const shards = partitionShards(keys, 3);
    // The two-character residue keeps the parent name; children carry the
    // third character.
    expect(shards.get('M7')).toEqual(['M7']);
    expect(shards.get('M7A')).toEqual(['M7AAA', 'M7AAB']);
    expect(shards.get('M7B')).toEqual(['M7BAA', 'M7BAB']);
    expect(shards.get('M7C')).toEqual(['M7CAA']);
  });

  it('Partition_WhereTheThirdCharacterIsTheSameForAll_SplitsByTheFourth', () => {
    // 2E0 callsigns: a list that writes the E gives every one the same first
    // three characters, so splitting by the third leaves them together.
    const keys = ['2E0', '2E0AAA', '2E0AAB', '2E0BAA', '2E0BAB', '2E1AAA', '2EZ'].sort();
    const shards = partitionShards(keys, 3);
    expect(Object.fromEntries(shards)).toEqual({
      '2E0': ['2E0'],
      '2E0A': ['2E0AAA', '2E0AAB'],
      '2E0B': ['2E0BAA', '2E0BAB'],
      '2E1': ['2E1AAA'],
      '2EZ': ['2EZ'],
    });
    const names = new Set(shards.keys());
    for (const [shard, members] of shards) for (const key of members) expect(shardNameFor(key, names), key).toBe(shard);
  });

  it('Partition_IrregularBucket_IsNeverSubdivided', () => {
    const keys = Array.from({ length: 10 }, (_, i) => `M/HOME${i}`).sort();
    const shards = partitionShards(keys, 3);
    expect([...shards.keys()]).toEqual(['irregular']);
  });

  it('ShardResolution_EveryPartitionedKey_ResolvesBackToItsOwnShard', () => {
    const keys = ['M7', 'M7AAA', 'M7AAB', 'M7BAA', 'G0TQK', 'M/F1ABC', 'C'].sort();
    const shards = partitionShards(keys, 2);
    const names = new Set(shards.keys());
    for (const [shard, members] of shards) {
      for (const key of members) {
        expect(shardNameFor(key, names), `${key} should resolve to ${shard}`).toBe(shard);
      }
    }
  });

  it('Markers_ReservedCharacters_StayDisjointFromAnyPlausibleStatusLetter', () => {
    // The history string's marker characters are outside [A-Z0-9], the space
    // status letters are assigned from, so a status can never collide with a
    // marker.
    for (const marker of Object.keys(MARKERS)) {
      expect(/[A-Z0-9]/.test(marker)).toBe(false);
    }
  });

  it('Markers_ForRowsThatDoNotGiveTheSameStatus_DoNotCallABlankOneADisagreement', () => {
    // The mark covers two cases: rows with different statuses, and a row with a
    // status beside one with none (20MVL, Reserved and blank, in the register
    // of 11 November 2025). Its key has to be true of both.
    expect(MARKERS['!']).toBe('listed more than once, and the rows do not give the same status (one may be blank)');
  });

  it('SplitThreshold_IsSizedForInstantFetches', () => {
    // A guard against accidental order-of-magnitude regressions: the whole
    // point of the sharding is that one fetch stays small.
    expect(SHARD_SPLIT_THRESHOLD).toBeLessThanOrEqual(5000);
  });
});

describe('files that list a callsign only with or without its regional letter', { tags: ['unit'] }, () => {
  const otherwise = (histories: Record<string, string>) => Object.fromEntries(listedOtherwise(new Map(Object.entries(histories))));

  it('ListedOtherwise_WhereAFileHasOnlyTheOtherForm_NamesTheFormAndTheFile', () => {
    // The second file has only the Scottish form, and the third only the plain one.
    expect(otherwise({ M7TQQQ: 'O.O.', MM7TQQQ: '.O..' })).toEqual({ M7TQQQ: { MM7TQQQ: [1] }, MM7TQQQ: { M7TQQQ: [0, 2] } });
  });

  it('ListedOtherwise_WhereAFileHasBothForms_SaysNothingOfThatFile', () => {
    expect(otherwise({ M7TQQQ: 'OO', MM7TQQQ: 'OO' })).toEqual({});
  });

  it('ListedOtherwise_WithSeveralRegionalLetters_ComparesEachWithAllTheOthers', () => {
    expect(otherwise({ '20TQQQ': '-..', '2E0TQQQ': '.R.', '2M0TQQQ': '..R' })).toEqual({
      '20TQQQ': { '2E0TQQQ': [1], '2M0TQQQ': [2] },
      '2E0TQQQ': { '20TQQQ': [0], '2M0TQQQ': [2] },
      '2M0TQQQ': { '20TQQQ': [0], '2E0TQQQ': [1] },
    });
  });

  it('ListedOtherwise_ForCallsignsThatOnlyLookAlike_JoinsNone', () => {
    // Another series, another suffix, a visitor's callsign, and a GB one.
    expect(otherwise({ M7TQQQ: 'O.', M6TQQQ: '.O', M7TQQ: '.O', 'M/M7TQQQ': '.O', GB7TQQQ: '.O', G7TQQQ: '.O' })).not.toHaveProperty('M7TQQQ');
  });
});

describe('FOI dataset titles over the real archive (issue #954)', { tags: ['unit'] }, () => {
  // A disagreement narrative or an event's assertion-time provenance fold
  // names the publication a reader recognises, never the raw archive entry
  // key it is filed under (canonical-at-rest / presentation-at-the-edge). The
  // key itself stays the traceable `entry`/`href` identifier.
  const sources = foiSources(defaultFoiDir());

  it('FoiSources_KnownEntry_TitleIsTheFriendlyPublicationNameNotTheRawEntryKey', () => {
    const wdtk1180568 = sources.filter(s => s.dataset.entry === 'wdtk-1180568--licence-breakdown-duration-age');
    expect(wdtk1180568.length).toBeGreaterThan(0);
    for (const source of wdtk1180568) {
      expect(source.dataset.title).toBe('Radio amateur licence breakdown by duration held and age');
    }
  });

  it('FoiSources_EveryEntry_TitleNeverEqualsTheRawEntryKey', () => {
    for (const source of assertNonEmpty(sources, 'FOI sources')) {
      expect(source.dataset.title, `entry "${source.dataset.entry}" should carry a friendly title, not its raw key`).not.toBe(source.dataset.entry);
    }
  });
});

describe('FOI dataset titles: malformed meta.json (issue #954)', { tags: ['unit'] }, () => {
  let tmpRoot: string | undefined;

  afterEach(() => {
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
    tmpRoot = undefined;
    resetFoiObservationsCache();
  });

  // A minimal, real callsign-bearing FOI entry (one normalised file, one
  // dated row), so foiSources reaches the title-check path exactly as it
  // would over the real archive - only the meta.json's `title` field varies.
  function makeEntry(metaOverrides: Record<string, unknown>): string {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-foi-title-'));
    const entryDir = path.join(tmpRoot, 'wdtk-9999999-test-entry');
    fs.mkdirSync(entryDir, { recursive: true });
    const meta = {
      schemaVersion: 1,
      sourceKey: 'wdtk-foi',
      requestId: 9999999,
      ofcomReference: null,
      requestUrl: 'https://www.whatdotheyknow.com/request/example',
      requester: 'A. Requester',
      requestedAt: '2024-01-01',
      respondedAt: '2024-02-01',
      outcome: 'successful',
      dataVintage: '2024-01',
      datasetClasses: ['register-snapshot'],
      converter: null,
      files: { 'data.csv': { bytes: 20, sha256: 'x', role: 'normalised' } },
      ...metaOverrides,
    };
    fs.writeFileSync(path.join(entryDir, 'meta.json'), JSON.stringify(meta), 'utf8');
    fs.writeFileSync(path.join(entryDir, 'data.csv'), 'callsign,status\nM7TEE,Allocated\n', 'utf8');
    resetFoiObservationsCache();
    return tmpRoot;
  }

  it('FoiSources_EntryWithNoTitleField_FailsLoudNamingTheEntry', () => {
    // A meta.json missing `title` entirely (the readFoiEntryMeta cast trusts
    // the shape; a real defect must not render as an empty label).
    const foiDir = makeEntry({});
    expect(() => foiSources(foiDir)).toThrowError(/wdtk-9999999-test-entry.*meta\.json.*title is missing or blank/s);
  });

  it('FoiSources_EntryWithBlankStringTitle_FailsLoudNamingTheEntry', () => {
    const foiDir = makeEntry({ title: '' });
    expect(() => foiSources(foiDir)).toThrowError(/wdtk-9999999-test-entry.*meta\.json.*title is missing or blank/s);
  });

  it('FoiSources_EntryWithAGenuineTitle_ResolvesItRatherThanFailing', () => {
    // Sanity check on the fixture itself: a well-formed title over the same
    // shape does not throw and resolves to the declared title.
    const foiDir = makeEntry({ title: 'A test entry' });
    const sources = foiSources(foiDir);
    expect(sources).toHaveLength(1);
    expect(sources[0].dataset.title).toBe('A test entry');
  });

  it('FoiSources_EntryRecordedAsPartOfTheRegister_CarriesWhichPart', () => {
    const [{ dataset }] = foiSources(makeEntry({ title: 'A test entry', intendedCoverage: { complete: false, scopeNotes: 'Allocated callsigns only' } }));
    expect(dataset).toMatchObject({ intendedComplete: false, scopeNotes: 'Allocated callsigns only', coverageNote: '' });
  });

  it('FoiSources_EntryRecordedAsLeavingCallsignsOut_CarriesWhatIsLeftOut', () => {
    const [{ dataset }] = foiSources(makeEntry({
      title: 'A test entry',
      qualityObservations: [
        { observedAt: '2026-12-30', statement: 'A column is misnamed.', evidence: 'Read.' },
        { observedAt: '2026-12-30', statement: 'Some are missing.', evidence: 'Counted.', coverageAffecting: true, leavesOut: { what: 'callsigns with no licence type recorded' } },
      ],
    }));
    expect(dataset).toMatchObject({ intendedComplete: null, coverageNote: 'Some are missing.', leavesOut: { what: 'callsigns with no licence type recorded' } });
  });

  it('FoiSources_EntryWithNothingRecorded_SaysNothingOfItsCoverage', () => {
    const [{ dataset }] = foiSources(makeEntry({ title: 'A test entry' }));
    expect(dataset).toMatchObject({ intendedComplete: null, scopeNotes: '', coverageNote: '' });
    expect(dataset).not.toHaveProperty('leavesOut');
  });
});
