import { describe, it, expect } from 'vitest';
import { publicationsOf } from './publications.js';
import { filesModel, type FilesDataset } from '../../src/ci/build-v1-files.ts';
import { homeHoldings } from '../../src/ci/build-home-holdings.ts';
import { expectedFilePages } from '../../src/ci/build-v1-file-pages.ts';

const sheet = (entry: string, rows: number, vintage = '2014-03-14'): FilesDataset & { file: string } => ({
  lane: 'foi', entry, file: `normalised--${entry}-${rows}.csv`, vintage, title: `List ${entry}`, classes: ['available-pool'], rows, unkeyable: 0, intendedComplete: true, coverageNote: '',
});

describe('What counts as one publication', { tags: ['unit'] }, () => {
  it('Publications_ForAWorkbookSplitIntoThreeDatasets_CountsOne', () => {
    expect(publicationsOf([sheet('a', 1), sheet('a', 2), sheet('a', 3), sheet('b', 4)])).toEqual([{ at: [0, 1, 2] }, { at: [3] }]);
  });

  it('Publications_ForDatasetsOfOnePublicationThatAreNotNeighbours_StillCountsOne', () => {
    expect(publicationsOf([sheet('a', 1), sheet('b', 2), sheet('a', 3)])).toEqual([{ at: [0, 2] }, { at: [1] }]);
  });

  it('Publications_OfOneNameByTwoRoutes_CountsTwo', () => {
    expect(publicationsOf([{ lane: 'foi', entry: '2026-01-01' }, { lane: 'open-data', entry: '2026-01-01' }])).toHaveLength(2);
  });

  it('Publications_ForDatasetsThatNameNoEntry_CountsEachAlone', () => {
    expect(publicationsOf([{ lane: 'foi' }, { lane: 'foi', entry: '' }, { lane: 'foi', entry: null }])).toHaveLength(3);
  });

  it('EveryStatedCount_HoweverTheSameFilesAreSplit_IsTheSame', () => {
    // The same two publications, with the first's workbook read as one dataset
    // and then as three.
    const whole = [sheet('a', 6), sheet('b', 4, '2015-01-01')];
    const split = [sheet('a', 1), sheet('a', 2), sheet('a', 3), sheet('b', 4, '2015-01-01')];
    for (const datasets of [whole, split]) {
      const home = homeHoldings(datasets, []);
      const files = filesModel(datasets);
      expect([home.count, home.lanes[1]?.count, home.publications.length, files.publications, files.onRequest.length, expectedFilePages(datasets).length]).toEqual([2, 2, 2, 2, 2, 2]);
      expect(home.publications.map((p) => p.rows)).toEqual([6, 4]);
    }
  });
});
