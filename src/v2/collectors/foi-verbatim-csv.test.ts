import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DatabaseSync } from 'node:sqlite';
import {
  emitFileManifestClaims,
  LISTED_PREDICATE,
  NORMALISES_TO_PREDICATE,
  SUBJECT_PREDICATE,
  columnPredicate,
} from '../claim.ts';
import { buildLedger, emitSourceLedgerClaims } from '../build-ledger.ts';
import { buildCompactLedgerSqlite } from '../build-ledger-db-compact.ts';
import { collectFoiVerbatimCsvSources, verbatimCsvSourcesFor, loadFoiVerbatimCsvSource, subjectKindFor } from './foi-verbatim-csv.ts';
import { attributeAddendumEntries } from './attribute-addendum.ts';
import { registerSourcesFor, qualifyingRegisterEntries, ATTRIBUTE_ADDENDUM_CLASS } from './foi-register.ts';
import { listFoiEntryKeys, readFoiEntryMeta, defaultFoiDir, type FoiEntryMeta } from '../../shared/foi-archive.ts';
import type { FoiSourceConversion } from '../../shared/foi-normalise.ts';
import { loadReferenceData } from '../../sources/ofcom-amateur/components.ts';

// Test names follow the project's Subject_Scenario_Outcome convention.
//
// The scenario is issue #813 Stage B: the foi-verbatim-csv family - the shared
// structure-preserving loader, scoped since Stage A to exactly the 2015 pre-war
// annex (wdtk-238892) - is now REGISTERED in the collector registry, so the two
// annex sheets ride the canonical persisted ledger through the one emit path.
// Which of the two sheets is read as callsigns is subjectKindFor's rule. The
// fragile complement that keeps the attribute-addendum family off these sheets
// (the preamble skip in registerSourcesFor) is asserted here BY SOURCEFILE, not
// by prose.

const REF = loadReferenceData();
const FOI_DIR = defaultFoiDir();

const ANNEX_ENTRY = 'wdtk-238892--out-of-sequence-callsigns';
const SHEET_1 = `foi/${ANNEX_ENTRY}/raw-extract-sheet-1-callsigns.csv`;
const SHEET_2 = `foi/${ANNEX_ENTRY}/raw-extract-sheet-2-database-fields.csv`;

// The committed recordCount for the normalised twin of one raw extract, read
// from the entry's meta.json (the converter's own cross-checked row count) so
// the ledger's row count is pinned against an INDEPENDENT committed figure,
// never against itself.
function committedRecordCount(rawExtractFile: string): number {
  const meta = readFoiEntryMeta(FOI_DIR, ANNEX_ENTRY);
  const declaration = Object.values(meta.files).find(file => file.role === 'normalised' && file.normalisedFrom === rawExtractFile);
  if (declaration?.recordCount === undefined) {
    throw new Error(`${ANNEX_ENTRY}: no committed recordCount for the normalised twin of ${rawExtractFile}`);
  }
  return declaration.recordCount;
}

describe('foi-verbatim-csv family registration (issue #813 Stage B)', { tags: ['data-validity'] }, () => {
  it('VerbatimCsvFamily_WhenCollected_ResolvesExactlyThePrewarAnnexSheetsEachWithItsOwnKind', () => {
    const sources = collectFoiVerbatimCsvSources();
    expect(sources).toHaveLength(2);
    for (const source of sources) {
      expect(source.family).toBe('foi-verbatim-csv');
      expect(source.entry).toBe(ANNEX_ENTRY);
    }
    expect(Object.fromEntries(sources.map(source => [source.sourceFile, source.subjectKind]))).toEqual({
      [SHEET_1]: 'callsign',
      [SHEET_2]: 'token',
    });

    const loaded = sources.map(source => source.load());
    expect(loaded.map(s => s.sourceFile).sort()).toEqual([SHEET_1, SHEET_2]);
    for (const observationSet of loaded) {
      // The lossless attestation the reconstruction oracle rebuilds from.
      expect(observationSet.repoPath).toBe(`archive/${observationSet.sourceFile}`);
      expect(observationSet.headerLine).toBeGreaterThan(0);
      expect(observationSet.lineNumbers?.length).toBe(observationSet.rows.length);
      expect(observationSet.vintage).toBe('2015-01');
    }

    // Sheet 1: the two-column callsign list behind a two-row preamble (the
    // annex title line and a blank spacer), carried as positioned furniture.
    const sheet1 = loaded.find(s => s.sourceFile === SHEET_1);
    expect(sheet1).toBeDefined();
    if (sheet1 === undefined) return;
    expect(sheet1.columns).toEqual(['Call Sign', 'Original Start Date']);
    expect(sheet1.subjectColumn).toBe('Call Sign');
    expect(sheet1.headerLine).toBe(3);
    expect((sheet1.ignoredLines ?? []).map(l => l.line)).toEqual([1, 2]);
    expect(sheet1.rows.length).toBe(committedRecordCount('raw-extract-sheet-1-callsigns.csv'));
    expect(sheet1.rows.length).toBe(419);

    // Sheet 2: the disclosed licensing-database column headings, whose FIRST
    // header is the EMPTY STRING - a verbatim source fact, kept as-is.
    const sheet2 = loaded.find(s => s.sourceFile === SHEET_2);
    expect(sheet2).toBeDefined();
    if (sheet2 === undefined) return;
    expect(sheet2.columns).toEqual(['', 'Field Name']);
    expect(sheet2.subjectColumn).toBe('');
    expect(sheet2.headerLine).toBe(1);
    expect(sheet2.ignoredLines ?? []).toEqual([]);
    expect(sheet2.rows.length).toBe(committedRecordCount('raw-extract-sheet-2-database-fields.csv'));
    expect(sheet2.rows.length).toBe(41);
  });

  it('AnnexEntry_DespiteItsAddendumClass_ResolvesIntoTheVerbatimFamilyAndNotTheAddendumFamily', () => {
    // The fragile complement, dissolved by assertion (issue #813 Stage B): the
    // annex's entry class IS attribute-addendum, and ONLY the preamble skip in
    // registerSourcesFor keeps the addendum family off its sheets. Assert the
    // disjointness BY SOURCEFILE - the key the sole-emitter invariant (and the
    // whole double-count class) actually turns on - so a loosened predicate on
    // either side fails here by name.
    const annexMeta = readFoiEntryMeta(FOI_DIR, ANNEX_ENTRY);
    expect(annexMeta.datasetClasses).toContain(ATTRIBUTE_ADDENDUM_CLASS);
    // The addendum machinery resolves NOTHING for this entry (both conversions
    // declare a preamble), while the verbatim family resolves both sheets.
    expect(registerSourcesFor(annexMeta)).toEqual([]);
    expect(verbatimCsvSourcesFor(annexMeta).map(c => c.sourceFile).sort()).toEqual([
      'raw-extract-sheet-1-callsigns.csv',
      'raw-extract-sheet-2-database-fields.csv',
    ]);

    // Corpus-wide, by sourceFile: the verbatim family's keys intersect neither
    // the attribute-addendum family's nor the FOI-register family's.
    const addendumKeys = new Set(attributeAddendumEntries().flatMap(({ entry, meta }) =>
      registerSourcesFor(meta).map(source => `foi/${entry}/${source.conversion.sourceFile}`)));
    const registerKeys = new Set(qualifyingRegisterEntries().flatMap(({ entry, meta }) =>
      registerSourcesFor(meta).map(source => `foi/${entry}/${source.conversion.sourceFile}`)));
    const verbatimKeys = listFoiEntryKeys(FOI_DIR).flatMap(entry =>
      verbatimCsvSourcesFor(readFoiEntryMeta(FOI_DIR, entry)).map(conversion => `foi/${entry}/${conversion.sourceFile}`));
    expect(verbatimKeys.sort()).toEqual([SHEET_1, SHEET_2]);
    for (const key of verbatimKeys) {
      expect(addendumKeys.has(key), `${key} also resolved by attribute-addendum`).toBe(false);
      expect(registerKeys.has(key), `${key} also resolved by foi-register`).toBe(false);
    }
  });

  // What the canonical emit path derives from one annex sheet: how many claims
  // each rule makes. Read through emitSourceLedgerClaims with the kind the
  // source declares - emitClaims alone never reads the kind, so a check made
  // through it passes whatever the kind is.
  function derivedByRule(sourceFile: string): Record<string, number> {
    const source = collectFoiVerbatimCsvSources().find(s => s.sourceFile === sourceFile);
    if (source === undefined) throw new Error(`${sourceFile} was not resolved`);
    const counts: Record<string, number> = {};
    for (const claim of emitSourceLedgerClaims(source.load(), source.subjectKind, REF)) {
      if (claim.layer !== 'derived') continue;
      const key = `${claim.predicate} (${claim.rule ?? 'no rule'})`;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }

  it('AnnexCallsignSheet_WhenEmitted_IsReadAsCallsignsOncePerRow', () => {
    // Issue #843. Every row is a letter, a digit, and two letters, so each one
    // parses. The sheet names no licence product, so no licence category may be
    // derived from it.
    expect(derivedByRule(SHEET_1)).toEqual({
      'normalises_to (cleaned-callsign)': 419,
      'normalises_to (placeholder-form)': 419,
      'parse_status (parse-callsign)': 419,
      'prefix_series (parse-callsign)': 419,
      'implied_class (parse-callsign)': 419,
      'callsign-pattern (callsign-pattern)': 419,
    });
  });

  it('AnnexDatabaseFieldSheet_WhenEmitted_IsNeverReadAsCallsigns', () => {
    // Sheet 2's subjects are database view names. Reading them as callsigns
    // would raise no error: the build only checks that every subject has an edge.
    expect(derivedByRule(SHEET_2)).toEqual({});
  });

  it('EmptyFirstHeader_WhenEmittedAsManifest_SurvivesAsAnEmptyColumnZeroAndSubjectObject', () => {
    // Sheet 2's empty-string first header is a round-trip hazard: it must ride
    // the manifest as a GENUINE empty @column/0 object (and the @subject object
    // must equal it), never dropped or coalesced.
    const sheet2 = collectFoiVerbatimCsvSources().map(s => s.load()).find(s => s.sourceFile === SHEET_2);
    expect(sheet2).toBeDefined();
    if (sheet2 === undefined) return;
    const manifest = emitFileManifestClaims(sheet2);
    expect(manifest.find(c => c.predicate === columnPredicate(0))?.object).toBe('');
    expect(manifest.find(c => c.predicate === columnPredicate(1))?.object).toBe('Field Name');
    expect(manifest.find(c => c.predicate === SUBJECT_PREDICATE)?.object).toBe('');
  });
});

describe('foi-verbatim-csv subject resolved by binding, not physical position (issue #847)', { tags: ['unit'] }, () => {
  // The subject is read from the authored binding's declared subjectColumn, not
  // from the first physical column - so a verbatim CSV whose subject is not
  // column 0 (a leading serial/index, a reordered export) fails loud rather than
  // silently storing a non-subject token as raw_subject, which no byte-parity or
  // reconstruction gate catches (the manifest places columns identically either
  // way). The loader ignores conversion.columns for PARSING - the raw header row
  // is authoritative - so these fixtures exercise the subject resolution alone.
  const META = { dataVintage: '2020-01' } as unknown as FoiEntryMeta;

  function conversionFor(sourceFile: string, subjectColumn: string | undefined): FoiSourceConversion {
    return {
      sourceFile,
      encoding: 'utf8',
      preamble: [],
      subjectColumn,
      columns: [{ source: 'Call Sign', output: 'callsign', kind: 'verbatim' }],
      ignoredColumns: [],
      rowOrder: 'source-order',
      orderRationale: 'test fixture',
    };
  }

  function loadFixture(header: string, subjectColumn: string | undefined) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verbatim-847-'));
    const entry = 'fixture-entry';
    const sourceFile = 'fixture.csv';
    fs.mkdirSync(path.join(dir, entry), { recursive: true });
    fs.writeFileSync(path.join(dir, entry, sourceFile), `${header}\n001,G2ABC\n`, 'utf8');
    try {
      return loadFoiVerbatimCsvSource(dir, entry, META, conversionFor(sourceFile, subjectColumn));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  it('VerbatimSubject_WhenBoundColumnIsNotFirst_ResolvesByNameNotPosition', () => {
    // A leading "Serial" column shifts the subject off column 0. Resolving by
    // the declared name pins the subject to "Call Sign", where a positional
    // read would have stored the serial ("Serial") as the subject.
    const loaded = loadFixture('Serial,Call Sign', 'Call Sign');
    expect(loaded.columns).toEqual(['Serial', 'Call Sign']);
    expect(loaded.subjectColumn).toBe('Call Sign');
  });

  it('VerbatimSubject_WhenBoundColumnAbsentFromRawHeader_ThrowsLoud', () => {
    // The raw header has been re-shaped (the subject column renamed) so the
    // binding's declared subject is gone: a changed shape must fail loud, not
    // fall back to some other column.
    expect(() => loadFixture('Serial,Callsign', 'Call Sign'))
      .toThrow(/authored subject column "Call Sign" absent from raw header/);
  });

  it('VerbatimSubject_WhenNoColumnBound_FallsBackToFirstPhysicalColumn', () => {
    // The shared-mirror path (available-pool / forbidden-list re-point the
    // subject after loading) declares no subjectColumn, so the first physical
    // column stands as the affirmed default.
    const loaded = loadFixture('Suffix,Note', undefined);
    expect(loaded.subjectColumn).toBe('Suffix');
  });
});

describe('which verbatim-CSV sheets are read as callsigns (issue #843)', { tags: ['unit'] }, () => {
  function sheet(subjectColumn: string | undefined, columns: FoiSourceConversion['columns']): FoiSourceConversion {
    return {
      sourceFile: 'fixture.csv',
      encoding: 'utf8',
      preamble: [],
      subjectColumn,
      columns,
      ignoredColumns: [],
      rowOrder: 'source-order',
      orderRationale: 'test fixture',
    };
  }

  it('Sheet_WhenItsSubjectColumnHoldsWholeCallsigns_IsReadAsCallsigns', () => {
    expect(subjectKindFor(sheet('Call Sign', [{ source: 'Call Sign', output: 'callsign', kind: 'verbatim' }]))).toBe('callsign');
  });

  it('Sheet_WhenItsSubjectColumnHoldsSomethingElse_IsNotReadAsCallsigns', () => {
    expect(subjectKindFor(sheet('', [
      { source: '', output: 'view', kind: 'verbatim' },
      { source: 'Field Name', output: 'field_name', kind: 'verbatim' },
    ]))).toBe('token');
  });

  it('Sheet_WhenTheCallsignsAreInAnotherColumn_IsNotReadAsCallsigns', () => {
    expect(subjectKindFor(sheet('Serial', [
      { source: 'Serial', output: 'serial', kind: 'verbatim' },
      { source: 'Call Sign', output: 'callsign', kind: 'verbatim' },
    ]))).toBe('token');
  });

  it('Sheet_WhenItsCellsHoldOnlyTheEndOfACallsign_IsNotReadAsCallsigns', () => {
    // A 'prefixed' column holds a suffix; the converter adds the front. The
    // stored subject is the suffix, which is not a callsign.
    expect(subjectKindFor(sheet('Suffix', [{ source: 'Suffix', output: 'callsign', kind: 'prefixed', prefix: 'M6' }]))).toBe('token');
  });

  it('Sheet_WhenNoSubjectColumnIsNamed_IsNotReadAsCallsigns', () => {
    expect(subjectKindFor(sheet(undefined, [{ source: 'Call Sign', output: 'callsign', kind: 'verbatim' }]))).toBe('token');
  });
});

describe('the annex family through the registered build pipeline (issue #813 Stage B)', { tags: ['data-validity'] }, () => {
  it('AnnexLedger_WhenBuiltAndCompacted_GivesOnlyTheCallsignSheetEdgesAndRoundTripsTheEmptyHeader', () => {
    // End to end through the REGISTERED path: buildLedger persists the annex
    // JSONL through the one canonical emit, and the compact database re-presents
    // it - with the #824 edge gate set for the callsign sheet alone, although
    // both sheets come from one family and one entry, the @listed count per
    // sheet equal to the committed record counts, and sheet 2's EMPTY-STRING
    // first header surviving the file_claim dictionary.
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'annex-stage-b-'));
    try {
      const summary = buildLedger(workDir, FOI_DIR, REF, entry => entry === ANNEX_ENTRY);
      expect(summary.sourcesProcessed).toBe(2);
      expect(summary.sourcesByFamily['foi-verbatim-csv']).toBe(2);
      expect(summary.perSource.map(s => ({ sourceFile: s.sourceFile, observations: s.observations, derivedClaims: s.derivedClaims }))).toEqual([
        { sourceFile: SHEET_1, observations: 419, derivedClaims: 419 * 6 },
        { sourceFile: SHEET_2, observations: 41, derivedClaims: 0 },
      ]);

      const dbPath = path.join(workDir, 'annex-compact.sqlite');
      buildCompactLedgerSqlite(path.join(workDir, 'ledger'), dbPath);
      const db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        const flags = db.prepare('SELECT source_file, emits_edges FROM source ORDER BY source_file').all() as { source_file: string; emits_edges: number }[];
        expect(flags).toEqual([
          { source_file: SHEET_1, emits_edges: 1 },
          { source_file: SHEET_2, emits_edges: 0 },
        ]);
        // Every derived row in the VIEW is the callsign sheet's: the field
        // names gain none, and each callsign keeps both of its edges.
        const derived = db.prepare("SELECT source_file, COUNT(*) c FROM claims WHERE layer = 'derived' GROUP BY source_file").all() as { source_file: string; c: number | bigint }[];
        expect(derived.map(row => ({ source_file: row.source_file, c: Number(row.c) }))).toEqual([{ source_file: SHEET_1, c: 419 * 6 }]);
        const edges = Number((db.prepare(`SELECT COUNT(*) c FROM claims WHERE predicate = '${NORMALISES_TO_PREDICATE}'`).get() as { c: number | bigint }).c);
        expect(edges).toBe(419 * 2);
        // @listed per sheet equals the committed record counts.
        const listed = db.prepare(`SELECT source_file, COUNT(*) c FROM claims WHERE predicate = '${LISTED_PREDICATE}' GROUP BY source_file ORDER BY source_file`).all() as { source_file: string; c: number | bigint }[];
        expect(listed.map(row => ({ source_file: row.source_file, c: Number(row.c) }))).toEqual([
          { source_file: SHEET_1, c: 419 },
          { source_file: SHEET_2, c: 41 },
        ]);
        // Sheet 2's empty first header round-trips the file_claim dictionary:
        // the VIEW re-presents @column/0 with a genuinely empty object.
        const columnZero = db.prepare(`SELECT object FROM claims WHERE source_file = ? AND predicate = '${columnPredicate(0)}'`).all(SHEET_2) as { object: string }[];
        expect(columnZero).toEqual([{ object: '' }]);
        const subject = db.prepare(`SELECT object FROM claims WHERE source_file = ? AND predicate = '${SUBJECT_PREDICATE}'`).all(SHEET_2) as { object: string }[];
        expect(subject).toEqual([{ object: '' }]);
      } finally {
        db.close();
      }
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }, 120_000);
});
