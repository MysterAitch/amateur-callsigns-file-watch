import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  csvFileList,
  sqlPathLiteral,
  sqlStringLiteral,
  cleanedKeyExpr,
  describeSpawnFailure,
  foldQuery,
  duckDbAvailable,
  claimsRelation,
  claimsSourcePresent,
  toClaimsSource,
  deployClaimsSource,
  LEDGER_COLUMNS,
  CLAIMS_PARQUET_ENV,
  REPORT_FOLD_THREADS_ENV,
  REPORT_FOLD_MEMORY_LIMIT_ENV,
} from './report-fold.ts';
import { ARCHIVE_SCOPE_ENV, FROZEN_BASELINE_KEYS } from '../shared/derived-entries.ts';

// The reusable "fold a report from the claim data via DuckDB" scaffold (issue
// #361). The pure SQL-fragment builders always run; the query runner is gated on
// the pinned CLI being present.

describe('report-fold — SQL fragment builders', { tags: ['unit'] }, () => {
  it('CsvFileList_MixedSlashes_EmitsForwardSlashedDuckDbListLiteral', () => {
    expect(csvFileList(['archive\\a\\normalised.csv', 'archive/b/normalised.csv']))
      .toBe("['archive/a/normalised.csv', 'archive/b/normalised.csv']");
  });

  // A disclosure's worksheet names become file names (normalised--<sheet>.csv),
  // and a worksheet may be named anything a person types, an apostrophe included.
  it('CsvFileList_WhenAFileNameHoldsAnApostrophe_KeepsItInsideTheStringLiteral', () => {
    expect(csvFileList(["archive/foi/x/normalised--Bob's sheet.csv"]))
      .toBe("['archive/foi/x/normalised--Bob''s sheet.csv']");
  });

  it('SqlPathLiteral_WhenThePathHoldsQuotesAndBackslashes_EmitsOneLiteralWithForwardSlashes', () => {
    expect(sqlPathLiteral("a\\b'c''d")).toBe("'a/b''c''''d'");
  });

  // DuckDB reads these as patterns, so sheet-[1].csv is a request for the file
  // sheet-1.csv beside it: a wrong answer, and nothing to show for it.
  it.each(['sheet-[1].csv', 'sheet-*.csv', 'sheet-?.csv'])('SqlPathLiteral_WhenANameIsAlsoAPattern_IsRefusedByName: %s', (name) => {
    expect(() => sqlPathLiteral(`archive/foi/x/normalised--${name}`)).toThrow(`archive/foi/x/normalised--${name}`);
    expect(() => csvFileList(['archive/foi/x/normalised--sheet-1.csv', `archive/foi/x/normalised--${name}`])).toThrow(/wildcard/);
  });

  it('SqlPathLiteral_WhenANameHoldsOtherPunctuation_IsTakenAsItIs', () => {
    expect(sqlPathLiteral('a/b (1) {2} ~3 ]4.csv')).toBe("'a/b (1) {2} ~3 ]4.csv'");
  });

  it('ClaimsRelation_WhenTheLedgerDirectoryIsAlsoAPattern_IsRefusedByName', () => {
    // The relation adds a pattern of its own, *.jsonl, and only that one.
    expect(() => claimsRelation({ kind: 'ledger', dir: 'out/run-[1]' })).toThrow('out/run-[1]');
  });

  // A disclosure's dataVintage is free text in its meta.json.
  it('SqlStringLiteral_WhenAMetadataValueHoldsAQuote_KeepsItInsideTheLiteralAndLeavesBackslashesAlone', () => {
    expect(sqlStringLiteral("2024'), (9, 'x\\y")).toBe("'2024''), (9, ''x\\y'");
  });

  it('CleanedKeyExpr_DefaultColumn_ReproducesUppercaseAndStripRule', () => {
    // The identical rule cleanedCallsign() applies: uppercase, strip outside
    // A-Z/0-9/`/`. Keeping it here means every callsign-keyed fold shares one
    // expression rather than re-deriving the join key by hand.
    expect(cleanedKeyExpr()).toBe("regexp_replace(upper(callsign), '[^A-Z0-9/]', '', 'g')");
    expect(cleanedKeyExpr('raw_subject')).toBe("regexp_replace(upper(raw_subject), '[^A-Z0-9/]', '', 'g')");
  });
});

describe('report-fold — claims source resolution (issue #403)', { tags: ['unit'] }, () => {
  it('ClaimsRelation_LedgerDirectory_EmitsForwardSlashedReadJsonGlobWithDeclaredColumns', () => {
    // A ledger directory reads its per-source JSONL through read_json with the
    // columns DECLARED (not sniffed), forward-slashed on every platform.
    expect(claimsRelation({ kind: 'ledger', dir: 'a\\b\\ledger' }))
      .toBe(`read_json('a/b/ledger/*.jsonl', format='newline_delimited', columns=${LEDGER_COLUMNS})`);
  });

  it('ClaimsRelation_Parquet_EmitsForwardSlashedReadParquet', () => {
    // The shared deploy-time Parquet reads through read_parquet, which needs no
    // column declaration (Parquet is self-describing) yet exposes the SAME columns
    // — the property the byte-identity guarantee rests on.
    expect(claimsRelation({ kind: 'parquet', path: 'C:\\tmp\\claims.parquet' }))
      .toBe("read_parquet('C:/tmp/claims.parquet')");
  });

  it('ToClaimsSource_BareString_TreatedAsLedgerDirectory', () => {
    expect(toClaimsSource('some/dir')).toEqual({ kind: 'ledger', dir: 'some/dir' });
    expect(toClaimsSource({ kind: 'parquet', path: 'p.parquet' })).toEqual({ kind: 'parquet', path: 'p.parquet' });
  });

  it('ClaimsSourcePresent_ReflectsFilesystemForBothKinds', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claims-present-'));
    try {
      // An empty ledger directory is not present (read_json would error on a glob
      // matching nothing); one holding a .jsonl is.
      expect(claimsSourcePresent({ kind: 'ledger', dir })).toBe(false);
      fs.writeFileSync(path.join(dir, 'x.jsonl'), '');
      expect(claimsSourcePresent({ kind: 'ledger', dir })).toBe(true);
      // A Parquet source is present iff its file exists.
      const parquet = path.join(dir, 'claims.parquet');
      expect(claimsSourcePresent({ kind: 'parquet', path: parquet })).toBe(false);
      fs.writeFileSync(parquet, '');
      expect(claimsSourcePresent({ kind: 'parquet', path: parquet })).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('DeployClaimsSource_EnvUnsetOrMissingFile_YieldsNullSoFoldsFallBackToOnDemand', () => {
    const original = process.env[CLAIMS_PARQUET_ENV];
    try {
      delete process.env[CLAIMS_PARQUET_ENV];
      expect(deployClaimsSource()).toBeNull();
      // A configured-but-absent path is null too: the fold materialises on demand
      // rather than pointing DuckDB at a file that is not there.
      process.env[CLAIMS_PARQUET_ENV] = path.join(os.tmpdir(), 'definitely-absent-claims.parquet');
      expect(deployClaimsSource()).toBeNull();
    } finally {
      if (original === undefined) delete process.env[CLAIMS_PARQUET_ENV];
      else process.env[CLAIMS_PARQUET_ENV] = original;
    }
  });

  it('DeployClaimsSource_EnvNamesExistingFile_YieldsParquetSource', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claims-env-'));
    const parquet = path.join(dir, 'claims.parquet');
    fs.writeFileSync(parquet, '');
    const original = process.env[CLAIMS_PARQUET_ENV];
    try {
      process.env[CLAIMS_PARQUET_ENV] = parquet;
      expect(deployClaimsSource()).toEqual({ kind: 'parquet', path: parquet });
    } finally {
      if (original === undefined) delete process.env[CLAIMS_PARQUET_ENV];
      else process.env[CLAIMS_PARQUET_ENV] = original;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('report-fold — a failed fold names its reason', { tags: ['unit'] }, () => {
  // A fold that dies leaves the operator holding a CI log. What that log has to
  // answer is WHY, and the two answers that matter read very differently: DuckDB
  // rejecting the query (a diagnostic on stderr) and DuckDB being killed
  // outright (no output at all, only a signal). The thrown error carries the
  // command, which names neither.

  it('FailedFold_WhenDuckDbWroteADiagnostic_TheErrorCarriesThatDiagnostic', () => {
    const described = describeSpawnFailure({ status: 1, stderr: 'Parser Error: syntax error at or near "SELCT"' });
    expect(described).toContain('Parser Error');
    expect(described).toContain('exit status 1');
  });

  it('FailedFold_WhenDuckDbWasKilledWithNoOutput_TheErrorNamesTheSignalAndSaysSoExplicitly', () => {
    // The out-of-memory case: no stderr at all, so an error that reports only
    // the command is indistinguishable from a bad query. The signal is the whole
    // signal, and it is named rather than left for the reader to infer.
    const described = describeSpawnFailure({ signal: 'SIGKILL', status: null, stderr: '' });
    expect(described).toContain('SIGKILL');
    expect(described).toContain('out-of-memory');
    expect(described).toContain('no stderr output');
  });

  it('FailedFold_WhenStderrArrivesAsABuffer_ItIsStillReadable', () => {
    // execFileSync hands back Buffers unless an encoding is set, so a Buffer must
    // not degrade to "[object Object]" in the one place the reason is recorded.
    expect(describeSpawnFailure({ status: 1, stderr: Buffer.from('Out of Memory Error: could not allocate') }))
      .toContain('Out of Memory Error');
  });

  it('FailedFold_WhenTheErrorIsNotAnObject_DescribingItAddsNothingRatherThanThrowing', () => {
    // The describer runs inside a catch; it must never be the thing that fails.
    expect(describeSpawnFailure('a string')).toBe('');
    expect(describeSpawnFailure(null)).toBe('');
    expect(describeSpawnFailure(undefined)).toBe('');
  });
});

describe.skipIf(!duckDbAvailable())('report-fold — DuckDB query runner', { tags: ['unit'] }, () => {
  it('FoldQuery_JsonResult_ParsesRowsAndAppliesCleanedRule', () => {
    // A leading SET statement returns no rows and must not pollute the JSON, and
    // the cleaned-key expression must strip a non-break space exactly as the
    // callsign join key does.
    const rows = foldQuery<{ ck: string; n: number }>(
      `SET threads TO 1; SELECT ${cleanedKeyExpr('c')} AS ck, 1 AS n FROM (VALUES ('2e1hon'), ('G6 FMU')) t(c) ORDER BY ck`,
    );
    expect(rows).toEqual([{ ck: '2E1HON', n: 1 }, { ck: 'G6FMU', n: 1 }]);
  });

  // Why sqlPathLiteral refuses a wildcard. The file asked for holds two
  // callsigns and the one beside it holds one, so an answer of 1 came from the
  // wrong file. If this ever answers 2, the refusal is no longer needed.
  it('DuckDb_WhenANameIsAlsoAPattern_AnswersFromTheFileBesideIt', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fold-pattern-name-'));
    try {
      const asked = path.join(dir, 'sheet-[1].csv');
      fs.writeFileSync(asked, 'callsign\nG1AAA\nG1AAB\n');
      fs.writeFileSync(path.join(dir, 'sheet-1.csv'), 'callsign\nG9ZZZ\n');

      const rows = foldQuery<{ n: number }>(
        `SELECT count(*) AS n FROM read_csv(${sqlStringLiteral(asked.replace(/\\/g, '/'))}, header=true, all_varchar=true)`,
      );

      expect(rows).toEqual([{ n: 1 }]);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  // The file name is written to end the string literal early and carry a
  // query of its own. Known answer: the named file holds two callsigns, so
  // the count is 2 and there is one row. Were the name read as SQL, the list
  // would stop at the decoy file beside it (one callsign) and the name's own
  // query would add a second row: 1, then 42. That is asked for first, with the
  // name put between quotes as it stands: a name that broke out of nothing would
  // pass the rest of this test whatever the quoting did.
  it('FoldQuery_WhenAFileNameIsWrittenToBreakOutOfItsLiteral_ReadsTheFileAndRunsNothingElse', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fold-hostile-name-'));
    try {
      const file = path.join(dir, "normalised--x'], header=true) UNION ALL SELECT 42 AS n -- .csv");
      fs.writeFileSync(file, 'callsign\nG1AAA\nG1AAB\n');
      fs.writeFileSync(path.join(dir, 'normalised--x'), 'callsign\nG9ZZZ\n');

      const countOf = (list: string) => foldQuery<{ n: number }>(
        `SELECT count(*) AS n FROM read_csv(${list}, header=true, all_varchar=true)`,
      );

      expect(countOf(`['${file.replace(/\\/g, '/')}']`)).toEqual([{ n: 1 }, { n: 42 }]);
      expect(countOf(csvFileList([file]))).toEqual([{ n: 2 }]);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });
});

describe('report-fold — archive scope on the claims relation', { tags: ['unit'] }, () => {
  function withScope<T>(value: string | undefined, run: () => T): T {
    const original = process.env[ARCHIVE_SCOPE_ENV];
    if (value === undefined) delete process.env[ARCHIVE_SCOPE_ENV];
    else process.env[ARCHIVE_SCOPE_ENV] = value;
    try {
      return run();
    } finally {
      if (original === undefined) delete process.env[ARCHIVE_SCOPE_ENV];
      else process.env[ARCHIVE_SCOPE_ENV] = original;
    }
  }

  // One claim per source. The answer is decided here, before any query runs:
  // unscoped sees all five; the frozen baseline drops exactly the one
  // open-data publication that is not a baseline entry, and keeps both FOI
  // sources whatever their dates, because the baseline pins open-data entries only.
  const SOURCES = [
    `opendata/${FROZEN_BASELINE_KEYS[0]}/raw.csv`,
    `opendata/${FROZEN_BASELINE_KEYS[FROZEN_BASELINE_KEYS.length - 1]}/raw.csv`,
    'opendata/2099-01-01/raw.csv',
    'foi/ofcom-2099-01-01--after-the-freeze/normalised--sheet-1.csv',
    'foi/ofcom-2019-01-01--before-the-freeze/normalised--sheet-1.csv',
  ];

  function ledgerOfOneClaimPerSource(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-ledger-'));
    const lines = SOURCES.map((sourceFile, i) => JSON.stringify({
      layer: 'raw', rawSubject: `M0AA${i}`, predicate: 'Status', object: 'Allocated', sourceFile, ordinal: 1, vintage: '2020-01-01',
    }));
    fs.writeFileSync(path.join(dir, 'claims.jsonl'), `${lines.join('\n')}\n`);
    return dir;
  }

  it('ClaimsRelation_WhenScopeUnset_IsTheBareReaderWithNoFilter', () => {
    withScope(undefined, () => {
      expect(claimsRelation({ kind: 'parquet', path: 'p.parquet' })).toBe("read_parquet('p.parquet')");
    });
  });

  it('ClaimsRelation_WhenScopeUnrecognised_FailsLoud', () => {
    withScope('everything-please', () => {
      expect(() => claimsRelation({ kind: 'parquet', path: 'p.parquet' })).toThrow(/not a recognised scope/);
    });
  });

  it.skipIf(!duckDbAvailable())('ClaimsRelation_WhenScopeUnset_ReadsEverySource', () => {
    const dir = ledgerOfOneClaimPerSource();
    try {
      const rows = withScope(undefined, () =>
        foldQuery<{ sourceFile: string }>(`SELECT sourceFile FROM ${claimsRelation({ kind: 'ledger', dir })} ORDER BY sourceFile`));
      expect(rows.map(r => r.sourceFile)).toEqual([...SOURCES].sort());
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!duckDbAvailable())('ClaimsRelation_WhenFrozenBaseline_DropsOnlyTheOpenDataPublicationOutsideTheBaseline', () => {
    const dir = ledgerOfOneClaimPerSource();
    try {
      const rows = withScope('frozen-baseline', () =>
        foldQuery<{ sourceFile: string }>(`SELECT sourceFile FROM ${claimsRelation({ kind: 'ledger', dir })} ORDER BY sourceFile`));
      expect(rows.map(r => r.sourceFile)).toEqual(SOURCES.filter(s => s !== 'opendata/2099-01-01/raw.csv').sort());
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!duckDbAvailable())('report-fold — REPORT_FOLD_THREADS pinning (issue #929)', { tags: ['unit'] }, () => {
  // Observe the thread count DuckDB actually ran the fold with. DuckDB reports the
  // effective setting through current_setting('threads'), so a fold reading it
  // proves whether the preamble reached the engine — no core-count assumption, so
  // the expectations hold on a runner of any width.
  function effectiveThreads(): number {
    return foldQuery<{ threads: number }>("SELECT current_setting('threads')::BIGINT AS threads")[0].threads;
  }

  function withFoldThreads<T>(value: string | undefined, run: () => T): T {
    const original = process.env[REPORT_FOLD_THREADS_ENV];
    if (value === undefined) delete process.env[REPORT_FOLD_THREADS_ENV];
    else process.env[REPORT_FOLD_THREADS_ENV] = value;
    try {
      return run();
    } finally {
      if (original === undefined) delete process.env[REPORT_FOLD_THREADS_ENV];
      else process.env[REPORT_FOLD_THREADS_ENV] = original;
    }
  }

  it('FoldQuery_ReportFoldThreadsSetToOne_RunsTheFoldWithASingleThread', () => {
    // The sweep's concurrent region sets '1' so N single-threaded folds match the
    // N cores instead of each spawning ~cores threads and oversubscribing.
    expect(withFoldThreads('1', effectiveThreads)).toBe(1);
  });

  it('FoldQuery_ReportFoldThreadsSetToAValue_HonoursThatCountNotAHardcodedOne', () => {
    // The preamble carries the requested integer through, not a fixed 1 — a
    // deliberately over-subscribed value is honoured so the cap stays a knob.
    expect(withFoldThreads('3', effectiveThreads)).toBe(3);
  });

  it('FoldQuery_ReportFoldThreadsUnset_LeavesDuckDbsDefaultThreadCount', () => {
    // Off the concurrent path — the ~30 sequential unit-suite folds and any solo
    // fold — no preamble is injected, so DuckDB keeps its default (threads=cores,
    // at least one), the fast path for a fold running alone.
    expect(withFoldThreads(undefined, effectiveThreads)).toBeGreaterThanOrEqual(1);
  });

  it('FoldQuery_ReportFoldThreadsBlankOrInvalid_InjectsNoPreambleAndNeverErrors', () => {
    // A blank, zero, or non-numeric value is ignored rather than emitted as a
    // bogus `SET threads TO 0`, which DuckDB would reject: the fold still runs and
    // its own explicit pin governs.
    for (const bogus of ['', '   ', '0', '-2', 'abc']) {
      expect(withFoldThreads(bogus, () =>
        foldQuery<{ threads: number }>("SET threads TO 2; SELECT current_setting('threads')::BIGINT AS threads")[0].threads,
      )).toBe(2);
    }
  });

  it('FoldQuery_FoldPinsItsOwnThreadCount_IsNeverOverriddenByThePreamble', () => {
    // Last-writer-wins: a fold that pins `SET threads TO N` for last-writer-wins
    // ordering issues that AFTER the preamble, so a correctness-pinned fold is
    // never loosened OR tightened by the concurrent-region cap.
    expect(withFoldThreads('1', () =>
      foldQuery<{ threads: number }>("SET threads TO 4; SELECT current_setting('threads')::BIGINT AS threads")[0].threads,
    )).toBe(4);
  });
});

describe.skipIf(!duckDbAvailable())('report-fold — REPORT_FOLD_MEMORY_LIMIT pinning (issue #929)', { tags: ['unit'] }, () => {
  // Observe DuckDB's own rendering of the effective budget. current_setting
  // returns a human string ("4.0 GiB"), so the tests configure GiB-suffixed
  // values, which DuckDB echoes back exactly — width- and RAM-independent, no
  // reliance on the runner's actual memory.
  function effectiveMemoryLimit(): string {
    return foldQuery<{ memoryLimit: string }>("SELECT current_setting('memory_limit') AS memoryLimit")[0].memoryLimit;
  }

  function withFoldMemoryLimit<T>(value: string | undefined, run: () => T): T {
    const original = process.env[REPORT_FOLD_MEMORY_LIMIT_ENV];
    if (value === undefined) delete process.env[REPORT_FOLD_MEMORY_LIMIT_ENV];
    else process.env[REPORT_FOLD_MEMORY_LIMIT_ENV] = value;
    try {
      return run();
    } finally {
      if (original === undefined) delete process.env[REPORT_FOLD_MEMORY_LIMIT_ENV];
      else process.env[REPORT_FOLD_MEMORY_LIMIT_ENV] = original;
    }
  }

  it('FoldQuery_ReportFoldMemoryLimitSet_PinsTheConfiguredBudget', () => {
    // The sweep's concurrent region sets a per-fold budget so N folds sharing a
    // runner each bound their spill instead of grabbing memory unchecked.
    expect(withFoldMemoryLimit('4GiB', effectiveMemoryLimit)).toBe('4.0 GiB');
  });

  it('FoldQuery_ReportFoldMemoryLimitSetToADifferentValue_HonoursThatValueNotAHardcodedOne', () => {
    // The preamble carries the requested size through, not a fixed figure — the
    // per-fold budget stays a knob (mirrors the threads test's same intent).
    expect(withFoldMemoryLimit('500MiB', effectiveMemoryLimit)).toBe('500.0 MiB');
  });

  it('FoldQuery_ReportFoldMemoryLimitUnset_LeavesDuckDbsDefaultBudget', () => {
    // Off the concurrent path, no preamble is injected, so DuckDB keeps
    // whatever default budget it derives from the host - never the empty
    // string, and never one of the fixed test values above.
    const result = withFoldMemoryLimit(undefined, effectiveMemoryLimit);
    expect(result).not.toBe('');
    expect(result).toMatch(/^[\d.]+ ?[KMGT]?iB$/);
  });

  it('FoldQuery_ReportFoldMemoryLimitBlankOrInvalid_InjectsNoPreambleAndNeverErrors', () => {
    // A blank string, an out-of-memory `0GB`, a sign DuckDB would silently
    // reinterpret as a huge limit, or an unrecognised unit are all ignored
    // rather than spliced into the script unvalidated: the fold still runs
    // and its own explicit pin governs.
    for (const bogus of ['', '   ', '0GB', '-5GB', '3XB', 'abc']) {
      expect(withFoldMemoryLimit(bogus, () =>
        foldQuery<{ memoryLimit: string }>("SET memory_limit='2GiB'; SELECT current_setting('memory_limit') AS memoryLimit")[0].memoryLimit,
      )).toBe('2.0 GiB');
    }
  });

  it('FoldQuery_FoldPinsItsOwnMemoryLimit_IsNeverOverriddenByThePreamble', () => {
    // Last-writer-wins: a fold that pins `SET memory_limit=...` issues that
    // AFTER the preamble, so a correctness-pinned fold's budget is never
    // overridden by the concurrent-region cap.
    expect(withFoldMemoryLimit('4GiB', () =>
      foldQuery<{ memoryLimit: string }>("SET memory_limit='1GiB'; SELECT current_setting('memory_limit') AS memoryLimit")[0].memoryLimit,
    )).toBe('1.0 GiB');
  });
});

describe('fold queries do not materialise the claims relation (#991)', { tags: ['unit'] }, () => {
  // Every fold opens a CTE over the claim relation and then references it three
  // to seven times. Without NOT MATERIALIZED, DuckDB materialises it: EXPLAIN
  // ANALYZE on the real corpus showed each reference becoming a scan of all
  // 55,426,648 rows with the filter applied afterwards, so no predicate reached
  // the Parquet scan. Inlining pushes the filters into the scan — measured
  // 20,649,907 rows read for the same predicate, and a 19% faster sweep.
  //
  // A new fold that opens a plain `WITH claims AS (` silently gives that back,
  // and nothing about the report it produces would look wrong. Hence a guard
  // rather than a convention.
  const FOLD_SOURCES = [
    'src/ci/forbidden-suffix-history.ts',
    'src/ci/quality-report-fold.ts',
    'src/ci/survival-cohort.ts',
    'src/ci/data-quality-fold.ts',
    'src/ci/value-catalogue-fold.ts',
  ];

  // Every source file, not only the five known folds: the one to catch is new.
  const MATERIALISED = /WITH\s+claims\s+AS\s+(?:MATERIALIZED\s*)?\(/gi;

  it('ClaimsCte_InAnySourceFile_IsDeclaredNotMaterialised', () => {
    const sources = fs.readdirSync('src', { recursive: true, encoding: 'utf8' })
      .map((name) => `src/${name.replaceAll('\\', '/')}`)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'));
    expect(sources).toEqual(expect.arrayContaining(FOLD_SOURCES));
    const offenders = sources.flatMap((rel) => {
      const text = fs.readFileSync(rel, 'utf8');
      return [...text.matchAll(MATERIALISED)].map((m) => `${rel}:${text.slice(0, m.index).split('\n').length}`);
    });
    expect(offenders, 'these open a MATERIALISED claims CTE; add NOT MATERIALIZED').toEqual([]);
    for (const opening of ['WITH claims AS (', 'WITH claims AS MATERIALIZED (', 'WITH claims\n  AS (']) expect(opening).toMatch(MATERIALISED);
    expect('WITH claims AS NOT MATERIALIZED (').not.toMatch(MATERIALISED);
  });

  it('ClaimsCte_AtLeastOneSitePerSource_IsActuallyPresent', () => {
    // Guards the guard: if the CTE were renamed or restructured away, the check
    // above would pass vacuously while measuring nothing.
    for (const rel of FOLD_SOURCES) {
      const text = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(/WITH\s+claims\s+AS\s+NOT\s+MATERIALIZED\s*\(/.test(text), `${rel} has no claims CTE at all`).toBe(true);
    }
  });
});
