import { describe, it, expect } from 'vitest';
import { filePageName, releasePage, releasePageFinder } from './file-page-name.js';
import { filePageName as fromFileSections } from './file-sections.js';

// The list of files held names each release by a lane and an entry. The
// event data names the same releases with its own lane word ('opendata' for
// the list's 'open-data'), so a page named from the event data's words would
// be a page that does not exist.
const held = [
  { lane: 'open-data', entry: '2026-09-22' },
  { lane: 'open-data', entry: '2026-12-24' },
  { lane: 'foi', entry: 'wdtk-1--a-release' },
  // Two files of one release share its page.
  { lane: 'foi', entry: 'wdtk-2--two-files' },
  { lane: 'foi', entry: 'wdtk-2--two-files' },
];

describe('where a file reference leads', { tags: ['unit'] }, () => {
  it('FilePage_ForAReleaseInTheListOfFilesHeld_IsNamedFromItsLaneAndEntry', () => {
    expect(releasePage({ lane: 'open-data', entry: '2026-12-24' })).toBe('file-open-data-2026-12-24.html');
    expect(releasePage({ lane: 'foi', entry: 'wdtk-1--a-release' })).toBe('file-foi-wdtk-1--a-release.html');
    // One naming function, wherever it is imported from.
    expect(fromFileSections).toBe(filePageName);
  });

  it('FilePage_ForAReleaseWhoseNameWouldNotMakeAPlainFileName_IsNoPageAndDoesNotThrow', () => {
    expect(releasePage({ lane: 'open-data', entry: '../elsewhere' })).toBeNull();
    expect(releasePage({ lane: 'open data', entry: '2026-12-24' })).toBeNull();
    expect(releasePage({ lane: 'open-data' })).toBeNull();
    expect(() => filePageName('open-data', '../elsewhere')).toThrow();
  });

  it('FilePage_ForAFileTheEventDataNamesInItsOwnLaneWord_IsThePageTheListOfFilesGivesThatRelease', () => {
    const find = releasePageFinder(held);
    expect(find({ lane: 'opendata', key: '2026-12-24' })).toBe('file-open-data-2026-12-24.html');
    expect(find({ lane: 'foi', key: 'wdtk-1--a-release' })).toBe('file-foi-wdtk-1--a-release.html');
    expect(find({ lane: 'foi', key: 'wdtk-2--two-files' })).toBe('file-foi-wdtk-2--two-files.html');
    // Never the page its own lane word would spell.
    expect(find({ lane: 'opendata', key: '2026-12-24' })).not.toBe('file-opendata-2026-12-24.html');
  });

  it('FilePage_ForAFileTheListOfFilesDoesNotHold_IsNoPage', () => {
    const find = releasePageFinder(held);
    expect(find({ lane: 'opendata', key: '2001-01-01' })).toBeNull();
    // The right entry in the wrong lane is a different release.
    expect(find({ lane: 'foi', key: '2026-12-24' })).toBeNull();
    expect(find({ lane: 'opendata' })).toBeNull();
    expect(releasePageFinder([])({ lane: 'opendata', key: '2026-12-24' })).toBeNull();
  });

  it('FilePage_ForEveryFileFound_IsOneOfThePagesOfTheReleasesHeld', () => {
    const find = releasePageFinder(held);
    const pages = new Set(held.map((d) => filePageName(d.lane, d.entry)));
    const asked = [{ lane: 'opendata', key: '2026-09-22' }, { lane: 'opendata', key: '2026-12-24' }, { lane: 'foi', key: 'wdtk-1--a-release' }, { lane: 'foi', key: 'wdtk-2--two-files' }, { lane: 'foi', key: 'not-held' }];
    const found = asked.map(find).filter((p) => p !== null);
    expect(found).toHaveLength(4);
    for (const p of found) expect(pages.has(p)).toBe(true);
  });
});
