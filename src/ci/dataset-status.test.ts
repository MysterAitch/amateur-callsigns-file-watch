import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { openDataRow, renderDatasetStatus, STATUS_FILE } from './dataset-status.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// docs/dataset-status.md is a generated overview (issue #149): the freshness
// check below is what makes "every PR keeps it up to date" enforceable
// rather than aspirational - archive changes without a regenerated table
// fail here.

describe('Dataset status overview', { tags: ['unit'] }, () => {
  it('DatasetStatus_CommittedFile_MatchesRegenerationExactly', () => {
    const committed = fs.readFileSync(STATUS_FILE, 'utf8');
    expect(
      committed,
      'docs/dataset-status.md is stale for this archive content - run `npm run dataset:status` and commit the regenerated file',
    ).toBe(renderDatasetStatus());
  });

  it('DatasetStatus_Rendering_ListsBothLanesWithOneRowPerEntry', () => {
    const rendered = renderDatasetStatus();
    expect(rendered).toContain('## Open-data lane');
    expect(rendered).toContain('## FOI lane');
    // Spot anchors, one per lane, that regressions in the walkers would drop.
    expect(rendered).toContain('| 2026-06-23 |');
    expect(rendered).toContain('| wdtk-1180568--licence-breakdown-duration-age |');
  });

  it('OpenDataLane_WhereAListWasPublishedAsAWorkbook_ItsRawFileIsListedAsHeld', () => {
    expect(renderDatasetStatus()).toContain('| 2026-01-14 | ✔ (raw.xlsx) | ✔ | ✔ | ✔ |');
  });

  it('OpenDataLane_WhereTheBuildMakesTheDerivedFiles_SaysSoRatherThanShowingThemMissing', () => {
    const rendered = renderDatasetStatus();
    expect(rendered).toContain('| 2026-09-22 | ✔ | ✔ | at build | at build |');
    expect(rendered).toContain('**files committed to this repository**');
  });

  it('OpenDataLane_WhereAnEntryFromBeforeTheFreezeHasLostAFile_ItIsShownMissing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dataset-status-'));
    try {
      for (const name of ['raw.csv', 'meta.json', 'normalised.csv']) fs.writeFileSync(path.join(dir, name), '');
      expect(openDataRow('2025-04-08', dir)).toBe('| 2025-04-08 | ✔ | ✔ | ✔ | — |');
      expect(openDataRow('2030-01-01', dir)).toBe('| 2030-01-01 | ✔ | ✔ | ✔ | at build |');
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });
});
