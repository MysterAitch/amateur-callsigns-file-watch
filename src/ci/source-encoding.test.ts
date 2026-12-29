import { describe, it, expect } from 'vitest';
import { isUtf8 } from 'buffer';
import * as fs from 'fs';
import * as path from 'path';
import { DIRS } from '../shared/constants.ts';
import { defaultFoiDir, listFoiEntryKeys, readFoiEntryMeta } from '../shared/foi-archive.ts';
import { FOI_ENTRY_CONVERSIONS } from '../shared/foi-normalise.ts';
import { decodeSourceText } from '../shared/source-text.ts';
import { errorMessage } from '../shared/utils.ts';
import { collectLedgerSources } from '../v2/collectors/index.ts';
import type { SourceObservationSet } from '../v2/claim.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// Whether every held file is read without losing a byte. The reconstruction
// oracle cannot say: it reads the original with the loader's own encoding, so a
// wrong encoding damages both sides alike and they agree. Ten files were read
// wrongly while it passed.
//
// The first test loads the files that are not valid UTF-8, the only ones that
// reading as UTF-8 can damage. The second covers the opposite mistake, UTF-8
// read as latin1, which loses no byte and so cannot show in the first.
//
// Both see the ledger's loaders and the disclosure conversions, and nothing
// else. Any other code that reads a published file needs its own test.

// Files still read with the wrong encoding, by exact name. The comparison is
// exact in both directions: a new one fails, and so does fixing one without
// taking it off this list.
const KNOWN_MISREAD: readonly string[] = [
  'opendata/2022-05-30/raw.csv',
  'opendata/2023-02-20/raw.csv',
  'opendata/2025-04-08/raw.csv',
  'opendata/2025-06-04/raw.csv',
  'opendata/2026-09-22/raw.csv',
  'opendata/2026-12-24/raw.csv',
];

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const archiveDir = path.join(REPO_ROOT, DIRS.archive);
const REPLACEMENT_CHARACTER = '\uFFFD';

// The bytes a source's text came from, by the lane its key names.
function bytesOf(sourceFile: string): Buffer {
  const relative = sourceFile.startsWith('opendata/') ? sourceFile.slice('opendata/'.length) : sourceFile;
  return fs.readFileSync(path.join(archiveDir, relative));
}

// Two questions, because a loader can attest one encoding and read another:
// whether the attested encoding gives the bytes back, and whether the rows it
// returned hold a replacement character that the file does not.
export function isMisread(bytes: Buffer, source: Pick<SourceObservationSet, 'encoding' | 'rows' | 'columns'>): boolean {
  const encoding = source.encoding ?? 'utf8';
  if (!Buffer.from(bytes.toString(encoding), encoding).equals(bytes)) return true;
  if (bytes.includes(Buffer.from(REPLACEMENT_CHARACTER, 'utf8'))) return false;
  return source.rows.some(row => Object.values(row).some(value => value.includes(REPLACEMENT_CHARACTER)));
}

describe('the encoding every held file is read with', { tags: ['data-validity'] }, () => {
  it('HeldFiles_WhenLoadedForTheLedger_LoseNoByteExceptTheKnownOnes', { timeout: 300_000 }, () => {
    const notUtf8 = collectLedgerSources({ archiveDir, foiDir: defaultFoiDir() })
      .filter(source => !isUtf8(bytesOf(source.sourceFile)));
    const misread = assertNonEmpty(notUtf8, 'held files that are not valid UTF-8')
      .filter(source => isMisread(bytesOf(source.sourceFile), source.load()))
      .map(source => source.sourceFile);
    expect(misread.sort()).toEqual([...KNOWN_MISREAD].sort());
  });

  it('DisclosedFiles_WhenAConversionDeclaresTheirEncoding_HoldBytesThatAgree', () => {
    const foiDir = defaultFoiDir();
    const declared = listFoiEntryKeys(foiDir).flatMap((entry) => {
      const variant = readFoiEntryMeta(foiDir, entry).converter?.variant;
      const conversions = typeof variant === 'string' ? FOI_ENTRY_CONVERSIONS[variant] : [];
      return conversions.map(({ sourceFile, encoding }) => ({ name: `${entry}/${sourceFile}`, encoding }));
    });
    const refused = assertNonEmpty(declared, 'disclosed files with a declared encoding').flatMap(({ name, encoding }) => {
      try {
        decodeSourceText(fs.readFileSync(path.join(foiDir, name)), name, encoding);
        return [];
      } catch (err) {
        return [errorMessage(err)];
      }
    });
    expect(refused).toEqual([]);
  });
});

describe('the comparison itself', { tags: ['unit'] }, () => {
  const bytes = Buffer.from(`G0TQK${String.fromCharCode(0xa0)}`, 'latin1');
  const read = (encoding: 'utf8' | 'latin1', attested: 'utf8' | 'latin1' = encoding): boolean =>
    isMisread(bytes, { encoding: attested, columns: ['Value'], rows: [{ Value: bytes.toString(encoding) }] });

  it('MisreadCheck_WhenTheRightEncodingIsUsed_Passes', () => {
    expect(read('latin1')).toBe(false);
  });

  it('MisreadCheck_WhenAOneByteFileIsReadAsUtf8_Fails', () => {
    expect(read('utf8')).toBe(true);
  });

  it('MisreadCheck_WhenTheRightEncodingIsAttestedButNotUsed_Fails', () => {
    expect(read('utf8', 'latin1')).toBe(true);
  });
});
