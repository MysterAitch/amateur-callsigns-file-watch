import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  renderCallsignQualityHtml,
  renderCallsignTaxonomyHtml,
  renderColumnProfilesHtml,
  renderFlagsTableHtml,
  renderLatestProfileHtml,
  renderRslMatrixHtml,
} from './build-home-aggregates.ts';
import { parseJsonObject } from '../shared/json-shape.ts';

// Two of Ofcom's lists held 1,074 records of about 150,000. Had either been the
// newest when the site was built, every table on the statistics page would have
// described it as the register.
// Test names follow Subject_Scenario_Outcome.

const WHOLE = '2026-01-01';
const LATER = '2026-02-01';

let root: string;
let originalCwd: string;

const fileOf = (key: string, name: string): string => path.join('archive', key, name);

// A list whose every figure is its record count, so a table built from the
// wrong list shows the wrong number.
function archiveList(key: string, records: number, complete: boolean): void {
  fs.mkdirSync(path.join('archive', key), { recursive: true });
  fs.writeFileSync(fileOf(key, 'meta.json'), JSON.stringify({
    intendedCoverage: { complete },
    files: { 'raw.csv': { recordCount: records } },
  }));
  const hits = { count: records, examples: [] };
  fs.writeFileSync(fileOf(key, 'stats.json'), JSON.stringify({
    recordCount: records,
    nonEmptyRecords: records,
    emptyRecords: 0,
    parseStatuses: { parsed: records },
    columns: { callsign: { distinct: records, empty: 0, minLength: 5, maxLength: 5 } },
    callsignPatterns: { ANAAA: records },
    callsignQuality: {
      excelDateShaped: hits, encodingFailure: hits, whitespaceBearing: hits,
      postNormalisationDuplicates: hits, lowercaseBearing: hits, emptyCallsign: hits,
    },
    callsignFlags: { 'made-up-flag': records },
  }));
  const rows = Array.from({ length: records }, () => 'M7TEE,M7,,parsed');
  fs.writeFileSync(fileOf(key, 'components.csv'), ['callsign,prefix_series,rsl,parse_status', ...rows].join('\n'));
}

function setFlagCounts(key: string, callsignFlags: Record<string, number> | undefined): void {
  const statsPath = fileOf(key, 'stats.json');
  const stats = parseJsonObject(fs.readFileSync(statsPath, 'utf8'), statsPath) as Record<string, unknown>;
  fs.writeFileSync(statsPath, JSON.stringify({ ...stats, callsignFlags }));
}

beforeEach(() => {
  originalCwd = process.cwd();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'statistics-lists-'));
  process.chdir(root);
  archiveList(WHOLE, 900, true);
});

afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(root, { recursive: true, force: true });
});

const BLOCKS: [string, () => string][] = [
  ['AtAGlance', renderLatestProfileHtml],
  ['LocatorMatrix', renderRslMatrixHtml],
  ['ColumnProfiles', renderColumnProfilesHtml],
  ['CallsignShapes', renderCallsignTaxonomyHtml],
  ['QualityDetectors', renderCallsignQualityHtml],
];

describe('which list the statistics page describes', { tags: ['unit'] }, () => {
  it.each(BLOCKS)('%s_WhenTheNewestListWasPublishedAsPartial_DescribesTheWholeListBeforeItAndSaysSo', (_block, render) => {
    archiveList(LATER, 17, false);

    const html = render();

    expect(html).toContain('900');
    expect(html).not.toMatch(/\b17\b/);
    expect(html).toContain(`These figures are from the list of ${WHOLE}. A later one, ${LATER}, is left out`);
  });

  it.each(BLOCKS)('%s_WhenTheNewestListIsWhole_DescribesItWithoutANote', (_block, render) => {
    archiveList(LATER, 950, true);

    const html = render();

    expect(html).toContain('950');
    expect(html).not.toContain('is left out');
  });

  it('EveryBlock_WhenNoListIsWhole_StopsRatherThanDescribingAPart', () => {
    archiveList(WHOLE, 17, false);

    for (const [, render] of BLOCKS) expect(render).toThrow(/no whole open-data list/);
  });
});

describe('the flags table and a list that was never checked', { tags: ['unit'] }, () => {
  const row = (html: string, label: string): string =>
    new RegExp(`<tr><td>${label}</td>.*?</tr>`, 's').exec(html)?.[0] ?? '';

  it('FlagsTable_WhenAListHasNoStatistics_KeepsItsColumnAndSaysTheFiguresAreMissing', () => {
    archiveList(LATER, 950, true);
    fs.rmSync(fileOf(LATER, 'stats.json'));

    const html = renderFlagsTableHtml();

    expect(html).toContain(`datasets/open-data/${LATER}/index.html`);
    for (const label of ['records', 'made-up-flag']) {
      expect(row(html, label)).toContain('no statistics are held for this publication');
      expect(row(html, label)).toContain('900');
    }
  });

  it('FlagsTable_WhenAListsStatisticsHoldNoFlagCounts_ShowsNotAssessedAndNotZero', () => {
    archiveList(LATER, 950, true);
    setFlagCounts(LATER, undefined);

    const html = renderFlagsTableHtml();

    expect(html).toContain('whose flags have not been counted');
    expect(row(html, 'records')).toContain('950');
    expect(row(html, 'made-up-flag')).toContain('its statistics hold no flag counts');
    expect(row(html, 'made-up-flag')).not.toContain('class="zero"');
  });

  it('FlagsTable_WhenAListWasCheckedAndTheFlagNeverFired_StillShowsZero', () => {
    archiveList(LATER, 950, true);
    setFlagCounts(LATER, {});

    const html = renderFlagsTableHtml();

    expect(row(html, 'made-up-flag')).toContain('<span class="zero">0</span>');
    expect(html).not.toContain('whose flags have not been counted');
  });
});
