import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { readOpenDataRows } from './published-list.ts';

// A list as Ofcom publishes it, read for the pages that count what is in it.
// The files are made up, and what must come of them is written out here.
//
// Test names follow Subject_Scenario_Outcome.

const HEADER = 'Callsign,Product__c,Status,Type__c,Licence_Version.LastModifiedDate,Licence_Version.Licence_Issued_Date__c,Licence_Version.Original_start_date__c';

function read(lines: string[], header = HEADER) {
  const archive = fs.mkdtempSync(path.join(os.tmpdir(), 'published-list-'));
  fs.mkdirSync(path.join(archive, '2026-11-02'));
  fs.writeFileSync(path.join(archive, '2026-11-02', 'meta.json'), '{"files":{"raw.csv":{}}}');
  fs.writeFileSync(path.join(archive, '2026-11-02', 'raw.csv'), [header, ...lines, ''].join('\n'));
  return readOpenDataRows('2026-11-02', archive);
}

describe('published-list - reading one of Ofcom’s lists', { tags: ['unit'] }, () => {
  it('PublishedList_WithAndWithoutAStartDate_GivesTheDayOrNothing', () => {
    // Day first: 3 February, and not 2 March.
    expect(read([
      'M7TEE,Amateur Foundation Licence,Allocated,Call Sign - Amateur,11/10/2025,21/04/2024,03/02/2020',
      'M7AAA,,Reserved,Call Sign - Amateur,11/10/2025,,',
    ])).toEqual([
      { callsign: 'M7TEE', status: 'Allocated', start: '2020-02-03' },
      { callsign: 'M7AAA', status: 'Reserved', start: '' },
    ]);
  });

  it('PublishedList_WithAStartDateThatIsNoDate_IsRefusedByName', () => {
    for (const wrong of ['31/02/2020', '02/13/2020', 'Feb-20']) {
      expect(() => read([`M7TEE,,Allocated,Call Sign - Amateur,11/10/2025,,${wrong}`]), wrong).toThrow(/2026-11-02: the start date of M7TEE/);
    }
  });

  it('PublishedList_WithColumnsWeDoNotKnow_IsRefused', () => {
    expect(() => read(['M7TEE,Allocated'], 'Callsign,State of it')).toThrow(/columns that we do not know/);
  });
});
