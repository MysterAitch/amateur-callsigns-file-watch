import { describe, it, expect } from 'vitest';
import { newestWhole } from './newest-whole-register.ts';
import { wholeOpenDataRegisterAmong } from '../ci/cross-dataset-invariants.ts';
import { withWholeArchive } from '../testing/frozen-baseline-archive.ts';

// Which list is "the newest whole register" (issue #1113). Every surface that
// asks takes its answer from newestWhole, so the cases are stated here once.

const list = (date: string, records: number, omitsRecords = false) => ({ date, records, omitsRecords });

describe('the newest whole register', { tags: ['unit'] }, () => {
  it('NewestWhole_WhenTheNewestListIsATruncatedOne_TheListBeforeItIsNamed', () => {
    expect(newestWhole([list('2030-01-01', 160000), list('2030-02-01', 1074)])?.date).toBe('2030-01-01');
  });

  it('NewestWhole_WhenTheNewestListIsSlightlySmaller_ItIsNamed', () => {
    expect(newestWhole([list('2030-01-01', 160000), list('2030-02-01', 150000)])?.date).toBe('2030-02-01');
  });

  it('NewestWhole_WhenTheNewestListIsRecordedAsLeavingRowsOut_HowManyAreGoneDecides', () => {
    expect(newestWhole([list('2030-01-01', 100000), list('2030-02-01', 95000, true)])?.date).toBe('2030-02-01');
    expect(newestWhole([list('2030-01-01', 100000), list('2030-02-01', 94999, true)])?.date).toBe('2030-01-01');
    // The same size with nothing recorded against it is taken as whole.
    expect(newestWhole([list('2030-01-01', 100000), list('2030-02-01', 94999)])?.date).toBe('2030-02-01');
  });

  it('NewestWhole_WhenListsComeOutOfOrder_DatesAreFollowedAndNotPosition', () => {
    expect(newestWhole([list('2030-02-01', 1074), list('2030-01-01', 160000)])?.date).toBe('2030-01-01');
  });

  it('NewestWhole_WhenNothingCanBeMeasured_NothingIsNamed', () => {
    expect(newestWhole([])).toBeNull();
    // A first list recorded as leaving rows out has nothing to be measured by.
    expect(newestWhole([list('2030-01-01', 100000, true)])).toBeNull();
  });
});

describe('the newest whole register among the open-data lists held', { tags: ['data-validity'] }, () => {
  it('OpenDataLists_AsEachOneArrived_ATruncatedOrShortListIsNeverNamed', () => {
    withWholeArchive(() => {
      const upTo = (last: string): string | null => wholeOpenDataRegisterAmong([
        '2022-05-30', '2023-02-20', '2025-04-08', '2025-05-27', '2025-06-04', '2025-06-08',
        '2025-11-11', '2026-01-14', '2026-06-23', '2026-09-22', '2026-12-24',
      ].filter((key) => key <= last));
      expect(['2025-04-08', '2025-05-27', '2025-06-04', '2025-06-08'].map(upTo), 'two truncated lists, and one with 72% of the rows').toEqual(['2025-04-08', '2025-04-08', '2025-04-08', '2025-04-08']);
      expect(['2025-11-11', '2026-01-14'].map(upTo), 'a list with 91.6% of the rows').toEqual(['2025-11-11', '2025-11-11']);
      expect(['2026-06-23', '2026-09-22', '2026-12-24'].map(upTo), 'lists short of a few percent').toEqual(['2026-06-23', '2026-09-22', '2026-12-24']);
    });
  });
});
