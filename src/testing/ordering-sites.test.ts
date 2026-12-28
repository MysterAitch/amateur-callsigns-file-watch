import { describe, it, expect } from 'vitest';
import { findOrderingSites, programOf, repositoryProgram } from './ordering-sites.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// Two ratchets over the source itself (issue #1065, ADR 0010). What counts as
// a site is defined in ordering-sites.ts; the lists below are the sites that
// exist. Both fail on a removal as well as an addition: a list that still
// allows a site that has gone would let a new one take its place unseen.

// Every read of a row or header by fixed position, and what makes it safe.
// "Not guarded" marks the ones where a reordered source would be misread.
const REVIEWED_POSITIONAL_READS: Record<string, { reads: string[]; because: string }> = {
  'site/v1/timeline-sections.js': {
    reads: ['cells[0]'],
    because: 'not a source row: the page reads back the table of figures this same module rendered under the chart, whose first cell it wrote as the year',
  },
  'src/ci/build-forbidden-section.ts': {
    reads: ["(lines[0] ?? '').split(',', 1)[0]", "line.split(',', 1)[0]"],
    because: 'the first is the check that the first column is `suffix`, and the second runs only after it',
  },
  'src/ci/build-home-aggregates.ts': {
    reads: ["k.split('|')[0]", "k.split('|')[1]"],
    because: 'splits a key the same function joined, not a source row',
  },
  'src/ci/forbidden-suffix-rationale.ts': {
    reads: [
      "(lines[0] ?? '').split(',', 1)[0]",
      "line.split(',', 1)[0]",
      "[suffix, category, epistemics, source] = line.split(',')",
    ],
    because: 'each reader compares the header with the expected one before it reads a row',
  },
  'src/ci/register-crosscheck.ts': {
    reads: ['parts[0]'],
    because: 'tests for the empty text before the leading pipe; cells are then found by header name',
  },
  'src/ci/value-catalogue.ts': {
    reads: ['r[0]'],
    because: 'Not guarded: takes the first column of a publication\'s raw file to be the callsign without reading the header',
  },
  'src/sources/rsgb-scc/archived-page.ts': {
    reads: ['head.at(-1)', '[first, callsign, last] = cells'],
    because: 'the table is chosen by a header of exactly three known labels in a known order, and a row without three cells is refused',
  },
  'src/host-status-report.ts': {
    reads: ['fields[0]', 'fields[0]', 'fields[2]', 'fields[2]'],
    because: 'the operating system\'s passwd format, which has no header and a fixed order',
  },
  'src/scheduled-run.ts': {
    reads: ["readGit('ls-remote', 'origin', `refs/heads/${branch}`).split('\\t')[0]"],
    because: 'git\'s own ls-remote output, which has no header and a fixed order',
  },
  'src/shared/foi-normalise.ts': {
    reads: ['a[0]', 'b[0]', 'cells[0]'],
    because: 'the sort runs over rows this module wrote in its own column order; the other names a row in an error message',
  },
  'src/shared/xlsx-extract.ts': {
    reads: ['row[0]'],
    because: 'tests whether a one-cell row is empty, whatever the column',
  },
  'src/sources/ofcom-amateur/callsign-column.ts': {
    reads: ['holding.at(0)'],
    because: 'not a column position: the list is the columns found to hold callsign-shaped values, and two or more has already thrown',
  },
  'src/sources/ofcom-amateur/normalise.ts': {
    reads: ['Object.keys(mapping)[0]', 'Object.keys(mapping)[0]', 'a[0]', 'b[0]', 'r[0]', 'r[1]'],
    because: 'the rows are in CANONICAL_COLUMNS order, written just above; the mapping names a row in an error message',
  },
  'src/sources/ofcom-amateur/scrape.ts': {
    reads: ['cells[1]'],
    because: 'Not guarded: takes the second cell beside the download link to be the date without reading the table\'s header',
  },
  'src/sources/rsgb-scc/fetch-scc.ts': {
    reads: ['cells[0]', 'cells[1]', 'cells[2]', 'cells[3]'],
    because: 'the whole header line and each row\'s field count are checked first',
  },
  'src/sources/rsgb-scc/parse-scc.ts': {
    reads: ['cells[0]', 'cells[1]', 'cells[2]'],
    because: 'only a table whose header matches EXPECTED_HEADER_LABELS in order is read',
  },
  'src/v2/build-projection-db.ts': {
    reads: ['a[0]', 'b[0]'],
    because: 'sorts rows this module wrote in CANONICAL_COLUMNS order; the comment there says why it stays positional',
  },
  'src/v2/collectors/foi-verbatim-csv.ts': {
    reads: ['columns[0]'],
    because: 'the affirmed default for a conversion that names no subject column',
  },
};

// How many comparisons in each file sort by the host's own collation. A count,
// because the sites are alike and none has been individually reviewed.
const HOST_COLLATED_COMPARISONS: Record<string, number> = {
  'src/ci/build-class-pages.ts': 2,
  'src/ci/build-data-status.ts': 3,
  'src/ci/build-dataset-pages.ts': 8,
  'src/ci/build-forbidden-section.ts': 2,
  'src/ci/build-front-door.ts': 3,
  'src/ci/build-home-aggregates.ts': 7,
  'src/ci/build-interdataset-stats.ts': 7,
  'src/ci/build-on-this-day.ts': 4,
  'src/ci/build-publisher-pages.ts': 9,
  'src/ci/build-timeline.ts': 1,
  'src/ci/chronology-tables.ts': 2,
  'src/ci/column-drift.ts': 6,
  'src/ci/cross-dataset-invariants.ts': 4,
  'src/ci/event-time-coherency.ts': 13,
  'src/ci/event-time-projection.ts': 12,
  'src/ci/forbidden-suffix-callsigns.ts': 5,
  'src/ci/forbidden-suffix-history.ts': 7,
  'src/ci/forbidden-suffix-rationale.ts': 1,
  'src/ci/perf-matrix-report.ts': 1,
  'src/ci/policy-invariants.ts': 8,
  'src/ci/reprocessing-stratification.ts': 5,
  'src/ci/sequence-analytics.ts': 1,
  'src/ci/state-at-t.ts': 10,
  'src/ci/timezone-rendering.ts': 8,
  'src/ci/value-catalogue-fold.ts': 5,
  'src/ci/value-catalogue.ts': 4,
  'src/scheduled-run.ts': 1,
  'src/shared/zip.ts': 1,
  'src/sources/ofcom-amateur/migrate-archive.ts': 1,
  'src/sources/ofcom-amateur/process.ts': 1,
  'src/sources/rsgb-scc/fetch-scc.ts': 4,
  'src/sources/rsgb-scc/parse-scc.ts': 2,
  'src/tools/collect-witness.ts': 1,
};

// The numbers of the sample's lines that end in the given marker comment.
function linesMarked(sample: string, marker: string): number[] {
  const marked = sample.split('\n').flatMap((line, i) => line.endsWith(`// ${marker}`) ? [i + 1] : []);
  if (marked.length === 0) throw new Error(`the sample marks no line "${marker}"`);
  return marked;
}

describe('Ordering sites in the source', { tags: ['unit'] }, () => {
  const repository = findOrderingSites(repositoryProgram());

  it('PositionalReads_AcrossTheSource_AreExactlyTheReviewedOnes', () => {
    const found: Record<string, string[]> = {};
    for (const { file, text } of repository.positional) (found[file] ??= []).push(text);
    for (const reads of Object.values(found)) reads.sort();
    const reviewed = Object.fromEntries(
      Object.entries(REVIEWED_POSITIONAL_READS).map(([file, { reads }]) => [file, [...reads].sort()]),
    );
    expect(found, 'a row or header is read by fixed position somewhere not listed in REVIEWED_POSITIONAL_READS (or a listed read has gone). Read the column by name instead; if the position is safe, list the read and say what makes it so').toEqual(reviewed);
  });

  it('HostCollatedComparisons_AcrossTheSource_AreExactlyTheKnownCounts', () => {
    const found: Record<string, number> = {};
    for (const { file } of repository.hostCollated) found[file] = (found[file] ?? 0) + 1;
    expect(found, 'the number of localeCompare calls with no locale has changed. For a new comparison use codepointCompare (src/shared/normalise.ts) or name the locale; if one was removed, lower its count in HOST_COLLATED_COMPARISONS').toEqual(HOST_COLLATED_COMPARISONS);
  });

  it('PositionalRead_InEachFormARowIsRead_IsReportedAndLookalikesAreNot', () => {
    const sample = [
      "import { parse } from 'csv-parse/sync';",
      'declare const line: string;',
      'declare const table: string[][];',
      'declare const cells: string[];',
      'declare const record: Record<string, string>;',
      'declare const counts: [string, number][];',
      'declare const words: string[];',
      'declare const tr: Element;',
      'const PRODUCT = 1;',
      "export const direct = line.split(',')[0]; // read",
      "const parts = line.split('\\t').map(p => p.trim());",
      'export const throughAVariable = parts[2]; // read',
      'export const byConstant = cells[PRODUCT]; // read',
      'export const fromTheEnd = cells.at(-1); // read',
      "export const [first, second] = line.split('|'); // read",
      'export const inACallback = table.map(r => r[0]); // read',
      'export const destructured = table.map(([callsign]) => callsign); // read',
      'for (const each of table) console.log(each[3]); // read',
      'for (const [callsign] of table) console.log(callsign); // read',
      'export const headerName = Object.keys(record)[0]; // read',
      "export const htmlCell = tr.querySelectorAll('td')[1]; // read",
      "const parsed = parse(line, {}) as string[][];",
      'export const parsedRow = parsed.slice(1).map(p => p[0]); // read',
      '',
      "export const byName = record['Callsign'];",
      'export const byFoundIndex = cells[cells.indexOf(line)];',
      'export const pairs = counts.map(c => c[0]);',
      "export const writtenOut = [['a', 'b'], ['c', 'd']].map(([left]) => left);",
      'export const firstWord = words[0];',
      "export const firstLine = line.split('\\n')[0];",
      'export const captured = /(a)/.exec(line)?.[1];',
      '// a comment naming cells[0] is not a read',
    ].join('\n');
    const found = findOrderingSites(programOf(sample)).positional;
    expect(found.map(site => site.line)).toEqual(linesMarked(sample, 'read'));
  });

  it('HostCollatedComparison_WithAndWithoutALocale_OnlyTheOneWithoutIsReported', () => {
    const sample = [
      'declare const a: string, b: string;',
      'export const host = a.localeCompare(b); // host',
      "export const named = a.localeCompare(b, 'en');",
      'export const codeUnit = a < b ? -1 : 1;',
      '// a comment naming a.localeCompare(b) is not a comparison',
    ].join('\n');
    const found = findOrderingSites(programOf(sample)).hostCollated;
    expect(found.map(site => site.line)).toEqual(linesMarked(sample, 'host'));
  });
});
