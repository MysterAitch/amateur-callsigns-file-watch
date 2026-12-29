import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';
import { convertRawCsv } from './normalise.ts';
import { renderStatsJson } from '../../shared/stats.ts';
import { rederiveEntry } from './rederive-misread-entries.ts';

// Test names follow Subject_Scenario_Outcome per project convention.

const KEY = '2022-05-30';
const NBSP = String.fromCharCode(0xa0);
const LOST = String.fromCharCode(0xfffd);
const RAW = Buffer.from(['Value,Status,Type', `G0TQK${NBSP},Allocated,Call Sign - Amateur`, 'M7TEE,Allocated,Call Sign - Amateur', ''].join('\r\n'), 'latin1');
const DERIVED = ['normalised.csv', 'components.csv', 'stats.json'];

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('deriving a misread entry again', { tags: ['unit'] }, () => {
  let archive: string;
  let entry: string;
  const read = (name: string): string => fs.readFileSync(path.join(entry, name), 'utf8');

  // An entry as the derivation lane left it: made from the bytes read as UTF-8.
  beforeEach(() => {
    archive = fs.mkdtempSync(path.join(os.tmpdir(), 'rederive-'));
    entry = path.join(archive, KEY);
    fs.mkdirSync(entry);
    fs.writeFileSync(path.join(entry, 'raw.csv'), RAW);
    const misread = convertRawCsv(RAW.toString('utf8'), { referenceDateIso: KEY });
    const files: Record<string, string> = {
      'normalised.csv': misread.csv,
      'components.csv': misread.componentsCsv,
      'stats.json': renderStatsJson(misread.stats),
    };
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(entry, name), text);
    fs.writeFileSync(path.join(entry, 'meta.json'), JSON.stringify({
      ofcomReportedUpdateIso: KEY,
      note: 'kept as it is',
      files: Object.fromEntries(Object.entries(files).map(([name, text]) => [name, { bytes: Buffer.byteLength(text), sha256: sha256(text), recordCount: 2 }])),
    }));
  });

  afterEach(() => {
    fs.rmSync(archive, { recursive: true, force: true });
  });

  it('MisreadEntry_WhenDerivedAgain_ShowsTheSpaceAndRecordsTheNewFiles', () => {
    expect(read('normalised.csv')).toContain(`G0TQK${LOST}`);

    expect(rederiveEntry(archive, KEY)).toBe('derived again');

    expect(read('normalised.csv')).toContain(`G0TQK${NBSP}`);
    for (const name of DERIVED) expect(read(name), name).not.toContain(LOST);
    const meta: unknown = JSON.parse(read('meta.json'));
    expect(meta).toEqual({
      ofcomReportedUpdateIso: KEY,
      note: 'kept as it is',
      files: Object.fromEntries(DERIVED.map(name => [name, { bytes: Buffer.byteLength(read(name)), sha256: sha256(read(name)), recordCount: 2 }])),
    });
    expect(fs.readFileSync(path.join(entry, 'raw.csv')).equals(RAW)).toBe(true);
  });

  it('MisreadEntry_WhenAlreadyDerivedAgain_IsLeftAlone', () => {
    rederiveEntry(archive, KEY);
    const before = [...DERIVED, 'meta.json'].map(read);
    expect(rederiveEntry(archive, KEY)).toBe('already right');
    expect([...DERIVED, 'meta.json'].map(read)).toEqual(before);
  });

  it('MisreadEntry_WhenItsFilesDifferForSomeOtherReason_IsRefusedAndNothingIsWritten', () => {
    // Rewriting it would carry the unexplained difference away unseen.
    fs.appendFileSync(path.join(entry, 'components.csv'), 'a line nobody derived\n');
    const before = [...DERIVED, 'meta.json'].map(read);
    expect(() => rederiveEntry(archive, KEY)).toThrow(/components\.csv/);
    expect([...DERIVED, 'meta.json'].map(read)).toEqual(before);
  });

  it('Entry_WhenItIsNotOneOfTheFour_IsRefused', () => {
    expect(() => rederiveEntry(archive, '2025-11-11')).toThrow(/2025-11-11/);
  });
});
