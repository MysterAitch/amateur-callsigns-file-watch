import { describe, it, expect, beforeAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  foldDataQuality,
  buildDataQualityFold,
  assembleDataQualityFold,
  DETECTOR_SOURCES,
  type DataQualityFold,
  type DetectorKey,
} from './data-quality-fold.ts';
import { renderDataQualityRollup, DATA_QUALITY_DETECTOR_LABELS } from './report-sweep.ts';
import { buildFoiUnkeyableSummary } from './foi-unkeyable-fold.ts';
import { emitLedger, type SourceObservationSet } from '../v2/claim.ts';
import { serialiseClaimsJsonl } from '../v2/serialise.ts';
import { duckDbAvailable } from '../v2/report-fold.ts';
import { loadReferenceData } from '../sources/ofcom-amateur/components.ts';

// Issue #361 (migration-map: the LAST Phase-B report to gain a ledger fold): the
// data-quality rollup (reports/data-quality.md) folds from the raw-keyed claim
// ledger's T1 flag/parse-status claims (data-quality-fold.ts) via DuckDB
// (report-fold.ts). The legacy stats.json callsignQuality/callsignFlags/
// parseStatuses generator it replaced was retired in #444; the durable retirement
// gate below folds the real archive and asserts the committed golden byte-for-byte.
// Test names follow Subject_Scenario_Outcome.

const REF = loadReferenceData();
const DATA_QUALITY_PATH = 'reports/data-quality.md';

// --- The detector lists, without the engine ----------------------------------
//
// Neither suite below this one runs without DuckDB, so these cover what can be
// known without it: which detectors the fold and the report carry, in which
// order, and that leaving one out or misspelling it is refused by the type check.

describe('data-quality rollup - detector lists', { tags: ['unit'] }, () => {
  // Two publications' worth of the four query results, as DuckDB returns them
  // (ascending by date, then object, then token). The newer one trips every
  // detector, with eight whitespace offenders against the example cap of five;
  // the older one trips only lower-case, with a repeated token, and has no
  // blank callsign.
  function assembledFold(): DataQualityFold {
    return assembleDataQualityFold(
      [
        { date: '2025-01-01', records: 90, empties: 0 },
        { date: '2025-02-01', records: 100, empties: 2 },
      ],
      [
        { date: '2025-01-01', object: 'lowercase', records: 3 },
        { date: '2025-02-01', object: 'encoding-failure', records: 1 },
        { date: '2025-02-01', object: 'excel-date-shape', records: 1 },
        { date: '2025-02-01', object: 'forbidden-suffix', records: 7 },
        { date: '2025-02-01', object: 'lowercase', records: 2 },
        { date: '2025-02-01', object: 'stripped-collision', records: 1 },
        { date: '2025-02-01', object: 'whitespace', records: 8 },
      ],
      [
        { date: '2025-01-01', object: 'parsed', records: 90 },
        { date: '2025-02-01', object: 'parsed', records: 97 },
        { date: '2025-02-01', object: 'unparseable', records: 1 },
      ],
      [
        { date: '2025-01-01', flag: 'lowercase', rawSubject: 'g0jrk' },
        { date: '2025-01-01', flag: 'lowercase', rawSubject: 'g0jrk' },
        { date: '2025-01-01', flag: 'lowercase', rawSubject: 'm7abc' },
        { date: '2025-02-01', flag: 'encoding-failure', rawSubject: 'G0ABC\uFFFD' },
        { date: '2025-02-01', flag: 'excel-date-shape', rawSubject: '20-Jan' },
        { date: '2025-02-01', flag: 'lowercase', rawSubject: '20-Jan' },
        { date: '2025-02-01', flag: 'lowercase', rawSubject: 'g0jrk' },
        { date: '2025-02-01', flag: 'stripped-collision', rawSubject: 'G6 FMU' },
        ...['G1 A', 'G2 A', 'G3 A', 'G4 A', 'G5 A', 'G6 A', 'G6 FMU', 'G7 A']
          .map(rawSubject => ({ date: '2025-02-01', flag: 'whitespace', rawSubject })),
      ],
    );
  }

  it('DetectorMatrix_AssembledFromQueryRows_CarriesEveryDetectorForEveryPublication', () => {
    const fold = assembledFold();
    expect(fold.dates).toEqual(['2025-02-01', '2025-01-01']);
    const figures = [...fold.detectors].map(([detector, byDate]) => [detector, Object.fromEntries(byDate)]);
    expect(figures).toEqual([
      ['excelDateShaped', {
        '2025-02-01': { count: 1, examples: ['20-Jan'] },
        '2025-01-01': { count: 0, examples: [] },
      }],
      ['encodingFailure', {
        '2025-02-01': { count: 1, examples: ['G0ABC{U+FFFD}'] },
        '2025-01-01': { count: 0, examples: [] },
      }],
      ['whitespaceBearing', {
        '2025-02-01': { count: 8, examples: ['G1{U+0020}A', 'G2{U+0020}A', 'G3{U+0020}A', 'G4{U+0020}A', 'G5{U+0020}A'] },
        '2025-01-01': { count: 0, examples: [] },
      }],
      ['postNormalisationDuplicates', {
        '2025-02-01': { count: 1, examples: ['G6{U+0020}FMU'] },
        '2025-01-01': { count: 0, examples: [] },
      }],
      ['emptyCallsign', {
        '2025-02-01': { count: 2, examples: [''] },
        '2025-01-01': { count: 0, examples: [] },
      }],
      ['lowercaseBearing', {
        '2025-02-01': { count: 2, examples: ['20-Jan', 'g0jrk'] },
        '2025-01-01': { count: 3, examples: ['g0jrk', 'm7abc'] },
      }],
    ]);
    // A flag no detector folds from stays in the flag registry and out of the matrix.
    expect(fold.flags.get('forbidden-suffix')?.get('2025-02-01')).toBe(7);
    // The recovered empty bucket appears only for the publication that had one.
    expect(Object.fromEntries(fold.parseStatuses.get('empty') ?? [])).toEqual({ '2025-02-01': 2 });
  });

  it('DataQualityReport_RenderedFromAFold_ListsEveryDetectorOnceInTheReportsOwnOrder', () => {
    // The compiler requires every detector to have a label but says nothing
    // about their order, which is the order a reader sees. This report puts
    // the empty-callsign row before the lower-case one.
    const lines = renderDataQualityRollup(assembledFold()).split('\n');
    const matrixStart = lines.indexOf('| _records_ | 100 | 90 |');
    expect(matrixStart).toBeGreaterThan(-1);
    expect(lines.slice(matrixStart + 1, lines.indexOf('', matrixStart))).toEqual([
      '| Excel-date-shaped callsigns | 1 | 0 |',
      '| encoding-failure characters | 1 | 0 |',
      '| whitespace/invisible-bearing | 8 | 0 |',
      '| post-normalisation duplicates | 1 | 0 |',
      '| empty callsigns | 2 | 0 |',
      '| lowercase-bearing | 2 | 3 |',
    ]);
    expect(lines.filter(line => line.startsWith('<summary>Examples: '))).toEqual([
      '<summary>Examples: Excel-date-shaped callsigns</summary>',
      '<summary>Examples: encoding-failure characters</summary>',
      '<summary>Examples: whitespace/invisible-bearing</summary>',
      '<summary>Examples: post-normalisation duplicates</summary>',
      '<summary>Examples: empty callsigns</summary>',
      '<summary>Examples: lowercase-bearing</summary>',
    ]);
  });

  it('DataQualityReport_WhenTheFoldCarriesNoPublications_StillListsEveryDetectorRow', () => {
    const empty: DataQualityFold = { dates: [], recordCounts: new Map(), detectors: new Map(), flags: new Map(), parseStatuses: new Map() };
    const lines = renderDataQualityRollup(empty).split('\n');
    const matrixStart = lines.indexOf('| _records_ |  |');
    expect(matrixStart).toBeGreaterThan(-1);
    expect(lines.slice(matrixStart + 1, lines.indexOf('', matrixStart))).toEqual([
      '| Excel-date-shaped callsigns |  |',
      '| encoding-failure characters |  |',
      '| whitespace/invisible-bearing |  |',
      '| post-normalisation duplicates |  |',
      '| empty callsigns |  |',
      '| lowercase-bearing |  |',
    ]);
    expect(lines.some(line => line.startsWith('<summary>Examples: '))).toBe(false);
  });

  it('DetectorLists_WhenADetectorIsLeftOutOrMisspelt_AreRefusedByTheTypeCheck', () => {
    // The assertions that matter here are made by `npm run typecheck`, which
    // covers this file: each directive below fails the type check if the line
    // under it starts to compile, which is what loosening either list's type
    // back to plain strings would cause. `typeof` ties each probe to the list's
    // declared type, not to a copy of it.
    const { emptyCallsign: droppedSource, ...sourcesWithoutEmpty } = DETECTOR_SOURCES;
    const { emptyCallsign: droppedLabel, ...labelsWithoutEmpty } = DATA_QUALITY_DETECTOR_LABELS;

    // @ts-expect-error - a detector with no source named must not compile.
    const sourceMissing: typeof DETECTOR_SOURCES = sourcesWithoutEmpty;
    // @ts-expect-error - a misspelt detector key must not compile.
    const sourceMisspelt: typeof DETECTOR_SOURCES = { ...DETECTOR_SOURCES, emptyCallsine: droppedSource };
    // @ts-expect-error - a detector with no label must not compile.
    const labelMissing: typeof DATA_QUALITY_DETECTOR_LABELS = labelsWithoutEmpty;
    // @ts-expect-error - a misspelt detector key must not compile.
    const labelMisspelt: typeof DATA_QUALITY_DETECTOR_LABELS = { ...DATA_QUALITY_DETECTOR_LABELS, emptyCallsine: droppedLabel };

    // At run time the two lists name the same detectors in the same order.
    expect(Object.keys(DETECTOR_SOURCES)).toEqual(Object.keys(DATA_QUALITY_DETECTOR_LABELS));
    expect(Object.keys(sourceMissing)).toEqual(Object.keys(labelMissing));
    expect(Object.keys(sourceMisspelt)).toEqual(Object.keys(labelMisspelt));
  });
});

// --- Fold logic on a controlled ledger --------------------------------------
//
// A hand-built one-source open-data ledger, emitted through the REAL emit path
// (emitLedger over a SourceObservationSet), then folded — exercising the four
// parts the real rollup depends on without the whole corpus: the defect-detector
// matrix relabelling the flag/status claims, the flag and parse-status
// registries, the recovered `empty` bucket for a blank token the T1 tier emits no
// parse_status for, and the per-detector example tokens with their unprintables
// exploded to {U+XXXX} markers.

function openDataSource(date: string, rows: Record<string, string>[]): SourceObservationSet {
  return {
    sourceFile: `opendata/${date}/raw.csv`,
    vintage: date,
    columns: ['Call Sign', 'Product'],
    subjectColumn: 'Call Sign',
    categoryColumn: 'Product',
    rows,
  };
}

// One publication exercising every detector: a clean Foundation core (no flags);
// an Excel-date-shaped token (which is ALSO lowercase-bearing, as the real 20-Apr
// tokens are); an encoding-failure token; a whitespace-bearing token whose
// junk-stripped twin coexists as its own row (a stripped collision); that twin;
// a lowercase core; and a blank callsign (the recovered empty bucket).
function fixtureLedgerDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-quality-fold-fixture-'));
  const source = openDataSource('2025-01-01', [
    { 'Call Sign': 'M7ABC', Product: 'Amateur Foundation Radio Licence' },
    { 'Call Sign': '20-Jan', Product: '' },
    { 'Call Sign': 'G0ABC\uFFFD', Product: '' },
    { 'Call Sign': 'G6 FMU', Product: '' },
    { 'Call Sign': 'G6FMU', Product: '' },
    { 'Call Sign': 'g0jrk', Product: '' },
    { 'Call Sign': '', Product: '' },
  ]);
  fs.writeFileSync(path.join(dir, 'source.jsonl'), serialiseClaimsJsonl(emitLedger(source, REF)));
  return dir;
}

describe.skipIf(!duckDbAvailable())('data-quality rollup fold — fixture ledger', { tags: ['unit'] }, () => {
  it('DetectorMatrix_FoldedFromLedger_RelabelsTheFlagAndStatusClaimCounts', () => {
    // Each detector row is the count of its backing flag/status claim: the
    // Excel-date token, the encoding-failure token, the whitespace token and the
    // stripped-collision twin are one each; lowercase catches BOTH the lowercase
    // core and the Excel-date token (which carries lowercase month letters).
    const dir = fixtureLedgerDir();
    try {
      const fold = foldDataQuality(dir);
      expect(fold.dates).toEqual(['2025-01-01']);
      expect(fold.recordCounts.get('2025-01-01')).toBe(7);
      const count = (detector: DetectorKey): number | undefined => fold.detectors.get(detector)?.get('2025-01-01')?.count;
      expect(count('excelDateShaped')).toBe(1);
      expect(count('encodingFailure')).toBe(1);
      expect(count('whitespaceBearing')).toBe(1);
      expect(count('postNormalisationDuplicates')).toBe(1);
      expect(count('lowercaseBearing')).toBe(2);
      // The flag registry carries the same figures the matrix relabels.
      expect(fold.flags.get('excel-date-shape')?.get('2025-01-01')).toBe(1);
      expect(fold.flags.get('encoding-failure')?.get('2025-01-01')).toBe(1);
      expect(fold.flags.get('whitespace')?.get('2025-01-01')).toBe(1);
      expect(fold.flags.get('stripped-collision')?.get('2025-01-01')).toBe(1);
      expect(fold.flags.get('lowercase')?.get('2025-01-01')).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('EmptyBucket_FoldedFromLedger_RecoveredFromAnchorsCarryingNoParseStatus', () => {
    // The blank callsign carries an @listed anchor but no parse_status claim, so
    // its `empty` count is recovered from the anchor — surfacing in the empty
    // detector row (count 1, sole token the blank), the parse-status table, and
    // never inflating the parsed/unparseable counts.
    const dir = fixtureLedgerDir();
    try {
      const fold = foldDataQuality(dir);
      const empty = fold.detectors.get('emptyCallsign')?.get('2025-01-01');
      expect(empty?.count).toBe(1);
      expect(empty?.examples).toEqual(['']);
      expect(fold.parseStatuses.get('empty')?.get('2025-01-01')).toBe(1);
      expect(fold.parseStatuses.get('parsed')?.get('2025-01-01')).toBe(5);
      expect(fold.parseStatuses.get('unparseable')?.get('2025-01-01')).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('DetectorExamples_FoldedFromLedger_ExplodeUnprintablesToMarkersFromTheRawToken', () => {
    // The example tokens fold from the flagged observations' RAW subjects, with
    // the replacement character and the space rendered as verbatim {U+XXXX}
    // markers — the phenomenon the example tables exist to make visible.
    const dir = fixtureLedgerDir();
    try {
      const fold = foldDataQuality(dir);
      expect(fold.detectors.get('encodingFailure')?.get('2025-01-01')?.examples).toEqual(['G0ABC{U+FFFD}']);
      expect(fold.detectors.get('whitespaceBearing')?.get('2025-01-01')?.examples).toEqual(['G6{U+0020}FMU']);
      // lowercase lists both offenders, distinct and lexicographically sorted.
      expect(fold.detectors.get('lowercaseBearing')?.get('2025-01-01')?.examples).toEqual(['20-Jan', 'g0jrk']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('EmptyLedger_FoldedFromLedger_YieldsAnEmptyRollupWithoutReachingDuckDb', () => {
    // A ledger directory with no per-source JSONL folds to an empty rollup rather
    // than erroring on a glob that matches nothing.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-quality-fold-empty-'));
    try {
      const fold = foldDataQuality(dir);
      expect(fold.dates).toEqual([]);
      expect(fold.flags.size).toBe(0);
      expect(fold.parseStatuses.size).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// The real-archive fold retirement gate: with the pinned DuckDB CLI present (CI
// always; a bare local checkout skips), materialising the ledger and folding it
// must reproduce the committed golden byte-for-byte — the proof the FOLD produces
// the numbers, which is what let the report retire the legacy stats path (#444).
//
// The one classified subtlety (data-quality-fold.ts header): the `lowercase-bearing`
// detector tested ASCII `/[a-z]/` while the backing `lowercase` flag fires on any
// case-difference, so the flag is a strict superset. They coincide on the whole
// current corpus, so the fold reproduces the golden byte-for-byte; a future
// non-ASCII case-bearing token would trip this gate rather than drift silently.
describe.skipIf(!duckDbAvailable())('data-quality rollup — real-archive fold retirement gate', { tags: ['data-validity'] }, () => {
  let fold: DataQualityFold;
  beforeAll(() => {
    fold = buildDataQualityFold();
  }, 600_000);

  it('DataQualityReport_WhenFoldedFromLedger_ReproducesTheCommittedGoldenByteForByte', () => {
    // The FOI-lane addendum (issue #632) folds independently of the ledger
    // (foi-unkeyable-fold.ts), over the real archive/foi, alongside the
    // open-data ledger fold above.
    const foiUnkeyable = buildFoiUnkeyableSummary();
    expect(renderDataQualityRollup(fold, foiUnkeyable))
      .toBe(fs.readFileSync(path.resolve(process.cwd(), DATA_QUALITY_PATH), 'utf8'));
  });
});
