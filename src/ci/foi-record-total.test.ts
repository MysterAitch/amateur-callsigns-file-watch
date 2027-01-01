import { describe, expect, it } from 'vitest';
import { foiRecordTotal } from './build-dataset-pages.ts';

// The record count a dataset page gives for an FOI release.
//
// Test names follow Subject_Scenario_Outcome.

const sized = { bytes: 1, sha256: 'x' };

describe('the records an FOI release is said to have', { tags: ['unit'] }, () => {
  it('RecordTotal_WhenTheOriginalIsNotKept_CountsTheListTakenFromIt', () => {
    expect(foiRecordTotal({
      'raw-extract-sheet-1-people.csv': { ...sized, role: 'extract', extractOf: 'People.xlsx' },
      'normalised--sheet-1-people.csv': { ...sized, role: 'normalised', normalisedFrom: 'raw-extract-sheet-1-people.csv', recordCount: 83 },
      'letter.pdf': { ...sized, role: 'response-letter' },
      'raw-extract-letter.md': { ...sized, role: 'extract', extractOf: 'letter.pdf' },
    })).toEqual({ total: 83, exact: true });
  });

  it('RecordTotal_WhenTheOriginalIsKept_CountsItsListOnce', () => {
    expect(foiRecordTotal({
      'People.xlsx': { ...sized, role: 'data', sheetsIndicative: { sheets: [{ name: 'people', approxRows: 80 }] } },
      'raw-extract-sheet-1-people.csv': { ...sized, role: 'extract', extractOf: 'People.xlsx' },
      'normalised--sheet-1-people.csv': { ...sized, role: 'normalised', normalisedFrom: 'raw-extract-sheet-1-people.csv', recordCount: 83 },
    })).toEqual({ total: 83, exact: true });
  });
});
