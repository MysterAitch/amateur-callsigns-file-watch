import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { rawCallsigns } from '../ci/value-catalogue.ts';
import { listArchiveKeys, parseSourceFileName } from '../shared/archive.ts';
import { readSourceText } from '../shared/source-text.ts';
import type { ArchiveMeta } from '../shared/utils.ts';
import { listFoiEntryKeys, readFoiEntryMeta, defaultFoiDir, FOI_DATASET_RECOVERY } from '../shared/foi-archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';

// Independent acceptance criteria for coverage / completeness / absence
// semantics a rebuild MUST honour (v2 reference, section D). The load-bearing
// rule is that intent (intendedCoverage) and verified quality
// (qualityObservations) are SEPARATE axes, and that a coverage-affecting
// observation makes absence read as scope, not as a change of fact. These
// assertions read the real archive metadata rather than any derived view.

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRegisterMeta(key: string): ArchiveMeta {
  const metaPath = path.join(REPO_ROOT, 'archive', key, 'meta.json');
  return parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta;
}

describe('the 2025-06-04 coverage-affecting defect (acceptance criteria D1 / D3)', { tags: ['data-validity'] }, () => {
  const meta = readRegisterMeta('2025-06-04');

  it('Coverage_WhenBlankProductRecordsSilentlyDropped_IntentRemainsDeclaredComplete', () => {
    // Intent is never retro-edited: the publisher presented this as a complete
    // export, so intendedCoverage.complete stays true even after the defect
    // was found.
    expect(meta.intendedCoverage?.complete).toBe(true);
  });

  it('Coverage_WhenBlankProductRecordsSilentlyDropped_QualityObservationRecordsContradiction', () => {
    // The contradiction is captured on the separate quality axis, flagged as
    // coverage-affecting, with cited evidence.
    const observations = meta.qualityObservations ?? [];
    const coverageAffecting = observations.filter(o => o.coverageAffecting === true);
    expect(coverageAffecting.length).toBeGreaterThan(0);
    expect(coverageAffecting[0].statement.toLowerCase()).toContain('blank product');
    expect(coverageAffecting[0].evidence.length).toBeGreaterThan(0);
  });
});

describe('published lists that leave out every callsign with some letter', { tags: ['data-validity'] }, () => {
  // Each Reserved and Allocated callsign's letters, over a whole list, take in the
  // alphabet many times over: the rarest letter has hundreds. A letter with none
  // is a cohort left out. The list of 23 June 2026 lost its Reserved callsigns
  // with a Z this way. It was noted beside January's gap (issue #564) and never
  // recorded on June's own entry, and December's list then did the same (#1307).
  const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

  function lettersMissing(key: string, meta: ArchiveMeta): string[] {
    const source = path.join(REPO_ROOT, 'archive', key, parseSourceFileName(meta));
    const rows = parse(readSourceText(source), { bom: true, skip_empty_lines: true, relax_column_count: true }) as string[][];
    const statusAt = rows[0].findIndex(title => title.trim().toLowerCase().startsWith('status'));
    expect(statusAt, `${key} has a status column`).toBeGreaterThanOrEqual(0);
    const callsigns = rawCallsigns(rows, source);
    return ['Allocated', 'Reserved'].flatMap(status => {
      const held = new Set(callsigns.filter((_, i) => rows[i + 1][statusAt] === status).join('').toUpperCase());
      return LETTERS.filter(letter => !held.has(letter)).map(letter => `${status} with ${letter}`);
    });
  }

  it('PublishedList_WhenNoCallsignOfAStatusHasSomeLetter_IsRecordedAsLeavingThemOut', () => {
    const lists = listArchiveKeys().map(key => ({ key, meta: readRegisterMeta(key) })).filter(({ meta }) => meta.intendedCoverage?.complete === true);
    const missing = lists.map(({ key, meta }) => ({ key, letters: lettersMissing(key, meta), recorded: (meta.qualityObservations ?? []).some(o => o.coverageAffecting === true) }));
    // Known answers, so that a check which finds nothing cannot pass.
    expect(missing.filter(m => m.key <= '2026-12-24' && m.letters.length > 0).map(m => [m.key, m.letters])).toEqual([
      ['2026-01-14', ['Allocated with Z', 'Reserved with Z']],
      ['2026-06-23', ['Reserved with Z']],
      ['2026-12-24', ['Reserved with Z']],
    ]);
    expect(missing.filter(m => m.letters.length > 0 && !m.recorded).map(m => `archive/${m.key} lists no callsign that is ${m.letters.join(', or ')}: add a qualityObservation to its meta.json saying what it leaves out, with coverageAffecting true`)).toEqual([]);
  }, 120_000);

  it('PublishedList_WhenRecordedAsLeavingCallsignsOut_SaysWhichInWordsForAReader', () => {
    const said = listArchiveKeys().flatMap(key => (readRegisterMeta(key).qualityObservations ?? [])
      .filter(o => o.coverageAffecting === true).map(o => ({ key, letter: o.leavesOut?.letter, said: o.leavesOut !== undefined })));
    expect(said.filter(s => s.key <= '2026-12-24').map(s => [s.key, s.letter])).toEqual([
      ['2025-06-04', undefined], ['2026-01-14', 'Z'], ['2026-06-23', 'Z'], ['2026-12-24', 'Z'],
    ]);
    expect(said.filter(s => !s.said).map(s => `archive/${s.key} is recorded as leaving callsigns out: add leavesOut to that qualityObservation, so its pages can say which`)).toEqual([]);
  });
});

describe('declared-partial register publications (acceptance criteria D1 / D2)', { tags: ['data-validity'] }, () => {
  it('Coverage_WhenTruncatedPublication_DeclaredPartialWithScopeNotes', () => {
    // The two truncated 1,074-row publications are knowingly partial: their
    // missing rows are scope, not revocations, and scopeNotes says what the
    // partial view covers.
    for (const key of ['2025-05-27', '2025-06-08']) {
      const meta = readRegisterMeta(key);
      expect(meta.intendedCoverage?.complete).toBe(false);
      expect((meta.intendedCoverage?.scopeNotes ?? '').length).toBeGreaterThan(0);
    }
  });
});

describe('FOI dataset-recovery states (acceptance criterion C5 / D-appendix)', { tags: ['data-validity'] }, () => {
  const foiDir = path.join(REPO_ROOT, 'archive', 'foi');

  function foiMetaFor(prefix: string) {
    const key = listFoiEntryKeys(foiDir).find(k => k.startsWith(prefix));
    expect(key, `expected an FOI entry starting ${prefix}`).toBeDefined();
    return readFoiEntryMeta(foiDir, key ?? '');
  }

  it('DatasetRecovery_WhenListAttachmentNeverCaptured_MarkedUnrecovered', () => {
    // An attested-but-uncaptured list is put on the record machine-readably as
    // an open recovery target, not silently treated as recovered.
    expect(foiMetaFor('ofcom-285990').datasetRecovery).toBe('unrecovered');
  });

  it('DisclosureOfOneStatusOnly_WhenEveryByteIsHeld_IsPartialInCoverageAndNotInRecovery', () => {
    // Recorded as partly recovered until 30 December 2026, their pages said
    // that the data was not held, though it was.
    for (const [entry, only] of [['ofcom-2020-03-26', 'Allocated'], ['ofcom-2020-10-23', 'Reserved']]) {
      const meta = foiMetaFor(entry);
      expect(meta.datasetRecovery, entry).toBeUndefined();
      expect(meta.intendedCoverage?.complete, entry).toBe(false);
      expect(meta.intendedCoverage?.scopeNotes, entry).toContain(only);
    }
  });

  it('DatasetRecovery_WhenValuePresent_DrawnFromClosedVocabulary', () => {
    // Recovery states are a closed vocabulary; absence of the field means
    // fully recovered.
    const declared = listFoiEntryKeys(defaultFoiDir())
      .map(key => readFoiEntryMeta(defaultFoiDir(), key).datasetRecovery)
      .filter((recovery): recovery is string => recovery !== undefined);
    expect(declared.length, 'no FOI entry declared a datasetRecovery value to check').toBeGreaterThan(0);
    for (const recovery of declared) {
      expect(FOI_DATASET_RECOVERY).toContain(recovery);
    }
  });
});
