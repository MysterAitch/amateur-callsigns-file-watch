import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { buildPublishedTiers } from './build-sqlite.ts';
import { OBSERVATION_VALUE_COLUMNS } from '../shared/foi-observations.ts';
import { parseJsonObject } from '../shared/json-shape.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// The published data tiers (issue #149 item 4): the flat union CSV, one SQLite
// per archive entry, and the combined database. Built here from the real archive
// with compress:false - the deploy adds the gzipped download twins on top (a
// publish responsibility), but every assertion here is about DATA, so it reads
// the raw databases and CSV directly. Deliberately a separate, heavy test file.

let dataDir: string;
let summary: Record<string, number>;

// The tier build is heavy and grows with each ingested dataset, but its inputs -
// the committed archive, reference-data and the builder closure - change on few
// PRs. CI therefore caches the built directory under a key hashing exactly that
// closure (see the build-sqlite-tiers job in cicd.yaml) and hands the restored
// directory to this test via TIERS_CACHE_DIR. On a cache HIT we VERIFY the
// restored build instead of rebuilding it - equivalent, because the build is
// deterministic in the hashed inputs, so anything that could change the output
// also changes the key and forces a fresh build. On a MISS we build with
// compress:false: the raw build skips the publish-only gzip work (the combined
// download twin and the 45 per-dataset gzips are ~61% of the build and no data
// assertion depends on them - #478). With no TIERS_CACHE_DIR (local runs) it
// builds into throwaway scratch. The summary (row counts asserted below) is
// persisted beside the build so a cache hit still has it.
const SUMMARY_FILE = 'tiers-summary.json';
let ownsScratch = false;
beforeAll(async () => {
  // Empty/whitespace reads as unset: ?? below would otherwise pass '' straight
  // into path building. A real path is used as-is; absent falls back to scratch.
  const cacheDir = process.env.TIERS_CACHE_DIR?.trim() || undefined;
  const summaryPath = cacheDir ? path.join(cacheDir, SUMMARY_FILE) : '';
  if (cacheDir && fs.existsSync(summaryPath)) {
    dataDir = cacheDir;
    summary = parseJsonObject(fs.readFileSync(summaryPath, 'utf8'), summaryPath) as Record<string, number>;
    return;
  }
  dataDir = cacheDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'sqlite-tiers-'));
  ownsScratch = cacheDir === undefined;
  fs.mkdirSync(dataDir, { recursive: true });
  summary = await buildPublishedTiers(dataDir, { compress: false });
  if (cacheDir) fs.writeFileSync(summaryPath, JSON.stringify(summary));
}, 900_000);

afterAll(() => {
  // Only delete scratch we created; a cache directory is owned by the runner
  // and is saved by actions/cache after the job.
  if (ownsScratch) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('Published data tiers', { tags: ['unit', 'data-validity'] }, () => {
  it('Tiers_UnionCsv_HasFullHeaderAndDeclaredRowCount', { timeout: 120_000 }, () => {
    // The full-archive union exceeds V8's maximum single-string length, so it
    // is inspected as bytes: the header is the first newline-delimited line and
    // every line (header included) is newline-terminated, so the data-row count
    // is the newline total minus the header.
    const buf = fs.readFileSync(path.join(dataDir, 'foi-observations.csv'));
    const firstNewline = buf.indexOf(0x0a);
    expect(buf.subarray(0, firstNewline).toString('utf8')).toBe(['callsign', 'entry', 'source_file', 'dataset_classes', 'vintage', ...OBSERVATION_VALUE_COLUMNS].join(','));
    let newlines = 0;
    for (let pos = buf.indexOf(0x0a); pos !== -1; pos = buf.indexOf(0x0a, pos + 1)) newlines += 1;
    expect(newlines - 1).toBe(summary['foi-observations.csv.gz rows']);
  });

  it('Tiers_CombinedObservations_KeepNullVsAssertedBlankDistinct', { timeout: 120_000 }, () => {
    const db = new DatabaseSync(path.join(dataDir, 'combined.sqlite.png'), { readOnly: true });
    try {
      // The 2019-08 register asserts blank statuses (''); the re-issue
      // events file has no status column at all (NULL). SQL can tell them
      // apart - that is the whole point of the combined form.
      const blank = db.prepare("SELECT COUNT(*) AS c FROM observations WHERE entry = 'wdtk-596532--allocated-reserved-forbidden' AND status = ''").get() as { c: number | bigint };
      expect(Number(blank.c)).toBe(6);
      const notAsserted = db.prepare("SELECT COUNT(*) AS c FROM observations WHERE entry = 'ofcom-498903--reissued-callsigns-since-2010' AND status IS NULL").get() as { c: number | bigint };
      expect(Number(notAsserted.c)).toBe(113);
      // register_history spans every open-data publication.
      const publications = db.prepare('SELECT COUNT(DISTINCT dataset) AS c FROM register_history').get() as { c: number | bigint };
      expect(Number(publications.c)).toBeGreaterThanOrEqual(7);
      // Scope facts ride alongside so consumers interpret ABSENCE
      // honestly: the 2025-06-08 truncation is declared partial in its
      // meta, and the timeline must not read absence from it as removal.
      const partial = db.prepare("SELECT record_count, intended_complete FROM history_datasets WHERE dataset = '2025-06-08'").get() as { record_count: string; intended_complete: string };
      expect(partial.intended_complete).toBe('false');
      expect(Number(partial.record_count)).toBeLessThan(2000);
      // The 2025-06-04 blank-product filter: declared complete, but a
      // coverage-affecting quality observation demotes it so the timeline
      // stops reading its absences as evidence.
      const filtered = db.prepare("SELECT intended_complete, coverage_affecting FROM history_datasets WHERE dataset = '2025-06-04'").get() as { intended_complete: string; coverage_affecting: string };
      expect(filtered.intended_complete).toBe('true');
      expect(filtered.coverage_affecting).toContain('blank product');
      // The table of issued dates is here, and holds nothing: this build has
      // only the lists whose converted files are committed, and all of them
      // are from before Ofcom gave the date. The table is filled from the
      // lists that do give it in licence-version-issued-dates.test.ts, and
      // joined to a full register_history in projection-invariants.test.ts.
      const issued = db.prepare(`SELECT COUNT(*) AS c FROM licence_version_issued_dates i
        JOIN register_history h ON h.callsign = i.callsign AND h.dataset = i.dataset`).get() as { c: number | bigint };
      expect(Number(issued.c)).toBe(0);
      expect(summary['combined licence_version_issued_dates']).toBe(0);
      // Longitudinal join keys: cleaned unifies publisher artefacts, suffix
      // enables cohort joins against the withheld list, which rides into
      // the combined so those queries run in one database. Every one of the
      // lists here that holds 2E1HON has a no-break space after it, whichever
      // way the file stores that character, so it has one spelling and is
      // found by its cleaned key.
      const spellings = db.prepare("SELECT DISTINCT callsign FROM register_history WHERE cleaned = '2E1HON'").all();
      expect(spellings.map(row => row.callsign)).toEqual([`2E1HON${String.fromCharCode(0xa0)}`]);
      // The ever-forbidden union (1,465 shared 2016/2019 set plus JIZ) rides
      // into the combined from reference-data/forbidden-suffixes.csv.
      const forbidden = db.prepare('SELECT COUNT(*) AS c FROM ref_forbidden_suffixes').get() as { c: number | bigint };
      expect(Number(forbidden.c)).toBe(1466);
      // 2,826 on the shared set plus 4 JIZ-suffix rows the union now joins.
      const cohort = db.prepare(`SELECT COUNT(*) AS c FROM register_history rh JOIN ref_forbidden_suffixes f ON f.suffix = rh.suffix WHERE rh.dataset = '2026-06-23'`).get() as { c: number | bigint };
      expect(Number(cohort.c)).toBe(2830);
      // G0TQK's twin lives in the register lane (the 2022 publication carries
      // G0TQK + G0TQK followed by a no-break space) - cleaned unifies
      // them for longitudinal joins.
      const rhTwins = db.prepare("SELECT COUNT(DISTINCT callsign) AS c FROM register_history WHERE cleaned = 'G0TQK'").get() as { c: number | bigint };
      expect(Number(rhTwins.c)).toBe(2);
    } finally {
      db.close();
    }
  });

  it('Tiers_PerDatasetDatabases_CarryOneTablePerCsvUnderHonestNames', { timeout: 120_000 }, () => {
    expect(summary['per-dataset databases']).toBeGreaterThanOrEqual(25);
    // Each archive entry becomes one database with a table per CSV. The deploy
    // gzips these for download (.sqlite.gz); the verification build keeps them
    // raw and reads the tables directly.
    const db = new DatabaseSync(path.join(dataDir, 'datasets', 'foi--ofcom-498906--reciprocal-licences-since-2010.sqlite'), { readOnly: true });
    try {
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(t => t.name);
      expect(tables).toContain('normalised_sheet_1_sheet1');
      expect(tables).toContain('raw_extract_sheet_1_sheet1');
      const rows = db.prepare('SELECT COUNT(*) AS c FROM normalised_sheet_1_sheet1').get() as { c: number | bigint };
      expect(Number(rows.c)).toBe(319);
    } finally {
      db.close();
    }
  });

  // The combined download twin (combined.sqlite.gz) and its byte-identity to the
  // range-request .png variant are a PUBLISH concern, not a data one: the twin is
  // gzip of the .png, so it can only ever gunzip back to it (tautological here).
  // The deploy builds it (compress:true) and is where that packaging is
  // exercised; this verification build stays raw and does not assert it.
});
