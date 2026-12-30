import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { humaniseSize, LATEST_LIST_TOKEN, latestListNote, stampLatestList, stampSizes } from './build-db-sizes.ts';

// Deploy-time size stamping (issue #499): the site's database-size labels are
// substituted from the real built files so they never drift as the databases
// grow. These pin the humanisation and the placeholder substitution.

describe('humaniseSize', { tags: ['unit'] }, () => {
  it('DatabaseSize_UnderAGibibyte_ReadsAsWholeMegabytes', () => {
    expect(humaniseSize(28 * 1024 * 1024)).toBe('28 MB');
    expect(humaniseSize(257 * 1024 * 1024)).toBe('257 MB');
  });

  it('DatabaseSize_JustUnderAGibibyte_StillReadsAsMegabytes', () => {
    // The combined database at ~1.06 GB (decimal) is 1011 MiB - under 1 GiB.
    expect(humaniseSize(1_060_401_152)).toBe('1011 MB');
  });

  it('DatabaseSize_AtOrAboveAGibibyte_ReadsAsTwoDecimalGigabytes', () => {
    expect(humaniseSize(1024 * 1024 * 1024)).toBe('1.00 GB');
    expect(humaniseSize(2 * 1024 * 1024 * 1024)).toBe('2.00 GB');
  });
});

describe('what the look-up database holds', { tags: ['unit'] }, () => {
  const observation = { observedAt: '2026-12-29', statement: 'Leaves out some.', evidence: 'Counted.' };

  it('ExplorePage_WhenTheNewestListIsWhole_SaysOnlyWhichListItIs', () => {
    const holds = '“latest” holds only Ofcom’s list of 22 September 2026.';
    expect(latestListNote('2026-09-22', { intendedCoverage: { complete: true } })).toBe(holds);
    expect(latestListNote('2026-09-22', { intendedCoverage: { complete: true }, qualityObservations: [observation] })).toBe(holds);
  });

  it('ExplorePage_WhenTheNewestListLeavesCallsignsOut_SaysCountsAreTooLow', () => {
    const omits = { ...observation, coverageAffecting: true };
    expect(latestListNote('2026-12-24', { intendedCoverage: { complete: true }, qualityObservations: [observation, { ...omits, leavesOut: { what: 'callsigns with a Z in them' } }] }))
      .toBe('“latest” holds only Ofcom’s list of 24 December 2026. It leaves out callsigns with a Z in them, so some counts from it are too low.');
    expect(latestListNote('2026-12-24', { intendedCoverage: { complete: true }, qualityObservations: [omits] }))
      .toBe('“latest” holds only Ofcom’s list of 24 December 2026. It leaves out some callsigns, so some counts from it are too low.');
  });

  it('ExplorePage_WhenTheNewestListIsAPartialOne_SaysSo', () => {
    expect(latestListNote('2025-06-08', { intendedCoverage: { complete: false } }))
      .toBe('“latest” holds only Ofcom’s list of 8 June 2025. Ofcom published it as a partial list, so counts from it are not of every callsign.');
  });

  it('ExplorePage_WhenTheSiteIsBuilt_NamesTheListTheDatabaseWasMadeFrom', () => {
    // The archive has a later list than the one in the database: the page
    // speaks of what its queries read.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'latest-list-'));
    try {
      for (const [entry, what] of [['2026-09-22', 'callsigns with a <Q> in them'], ['2026-12-24', 'another']]) {
        fs.mkdirSync(path.join(dir, 'archive', entry), { recursive: true });
        fs.writeFileSync(path.join(dir, 'archive', entry, 'meta.json'), JSON.stringify({ intendedCoverage: { complete: true }, qualityObservations: [{ ...observation, coverageAffecting: true, leavesOut: { what } }] }));
      }
      const file = path.join(dir, 'lookup.sqlite');
      const db = new DatabaseSync(file);
      db.exec("CREATE TABLE build_info (key TEXT, value TEXT); INSERT INTO build_info VALUES ('dataset', '2026-09-22')");
      db.close();
      expect(stampLatestList(`<p>${LATEST_LIST_TOKEN}</p>`, file, path.join(dir, 'archive')))
        .toBe('<p>“latest” holds only Ofcom’s list of 22 September 2026. It leaves out callsigns with a &lt;Q&gt; in them, so some counts from it are too low.</p>');
      expect(() => stampLatestList('<p></p>', file, path.join(dir, 'archive'))).toThrow('has no place for');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ExplorePage_AsWritten_HasOnePlaceForTheNote', () => {
    expect(fs.readFileSync(path.join('site', 'explore.html'), 'utf8').split(LATEST_LIST_TOKEN)).toHaveLength(2);
  });
});

describe('stampSizes', { tags: ['unit'] }, () => {
  it('SizeLabel_WithAPlaceholder_IsReplacedByTheHumanisedSize', () => {
    const { html, count } = stampSizes('combined — every publication ([[db-size:history]])', { history: '1.03 GB' });
    expect(html).toBe('combined — every publication (1.03 GB)');
    expect(count).toBe(1);
  });

  it('SizeLabel_WithNoPlaceholder_IsLeftUnchanged', () => {
    const { html, count } = stampSizes('no tokens here', { history: '1.03 GB' });
    expect(html).toBe('no tokens here');
    expect(count).toBe(0);
  });

  it('SizeLabel_WithMultipleDatabases_ReplacesEach', () => {
    const { html, count } = stampSizes('([[db-size:lookup]]) and ([[db-size:history]])', { lookup: '28 MB', history: '1.03 GB' });
    expect(html).toBe('(28 MB) and (1.03 GB)');
    expect(count).toBe(2);
  });
});
