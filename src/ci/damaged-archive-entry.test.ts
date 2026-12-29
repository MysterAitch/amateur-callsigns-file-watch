import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildOverlapMatrix } from './cross-dataset-invariants.ts';
import { computeDatasetAnomalyFlags } from './dataset-anomaly-flags.ts';
import { windowFor } from './report-sweep.ts';
import { declaredCompleteOpenDataVintages } from './survival-cohort.ts';

// One damaged file in the archive used to give several published readings at
// once: a list whose meta.json could not be read counted as complete in two
// places and was left out in a third, and nothing said so.
// Test names follow Subject_Scenario_Outcome.

const KEYS = ['2026-01-01', '2026-02-01', '2026-03-01'];
const DAMAGED = '2026-02-01';

let root: string;
let originalCwd: string;

const fileOf = (key: string, name: string): string => path.join('archive', key, name);

beforeEach(() => {
  originalCwd = process.cwd();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'damaged-entry-'));
  process.chdir(root);
  fs.mkdirSync(path.join('archive', 'foi'), { recursive: true });
  for (const key of KEYS) {
    fs.mkdirSync(path.join('archive', key));
    fs.writeFileSync(fileOf(key, 'meta.json'), JSON.stringify({ intendedCoverage: { complete: key !== DAMAGED } }));
    fs.writeFileSync(fileOf(key, 'stats.json'), JSON.stringify({ recordCount: 1, callsignPatterns: {} }));
  }
});

afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(root, { recursive: true, force: true });
});

// Each reader of whether a list was published as partial.
const COVERAGE_READERS: [string, () => unknown][] = [
  ['the survival report', () => declaredCompleteOpenDataVintages()],
  ['the neighbours an entry is judged against', () => windowFor('2026-01-01', KEYS)],
  ['the pools-against-registers table', () => buildOverlapMatrix()],
];

const DAMAGE: [string, (file: string) => void][] = [
  ['cut short', (file) => { fs.writeFileSync(file, '{"intendedCoverage": {"comp'); }],
  ['not an object', (file) => { fs.writeFileSync(file, '[]'); }],
  ['missing', (file) => { fs.rmSync(file); }],
];

describe('an archive entry whose files cannot be read', { tags: ['unit'] }, () => {
  it('SurvivalReport_WhenEveryFileCanBeRead_LeavesOutOnlyTheListPublishedAsPartial', () => {
    expect(declaredCompleteOpenDataVintages()).toEqual(['2026-01-01', '2026-03-01']);
  });

  for (const [reader, read] of COVERAGE_READERS) {
    it.each(DAMAGE)(`MetaFile_WhenItIs_%s_Stops_${reader}_AndNamesTheFile`, (_how, damage) => {
      damage(fileOf(DAMAGED, 'meta.json'));

      expect(read).toThrow(/2026-02-01.*meta\.json/);
    });
  }

  it('DataStatusPage_WhenAPublicationsStatisticsAreDamaged_StopsRatherThanLeavingThePublicationOut', () => {
    fs.writeFileSync(fileOf(DAMAGED, 'stats.json'), '{"recordCount": 1');

    expect(() => computeDatasetAnomalyFlags()).toThrow(/2026-02-01.*stats\.json/);
  });
});
