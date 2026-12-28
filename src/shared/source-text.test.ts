import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { decodeSource, decodeSourceText, readSourceText, SourceTextUnreadable } from './source-text.ts';

// Test names follow Subject_Scenario_Outcome per project convention.

const NBSP = String.fromCharCode(0xa0);
const REGISTER = `Value,Status\r\nG0TQK${NBSP},Reserved\r\nM7TEE,Allocated\r\n`;

function refusalOf(read: () => unknown): SourceTextUnreadable {
  try {
    read();
  } catch (err) {
    if (err instanceof SourceTextUnreadable) return err;
    throw err;
  }
  throw new Error('the file was read, and should have been refused');
}

describe('source file text', { tags: ['unit'] }, () => {
  it('PublishedFile_WhenItsNoBreakSpaceIsOneByte_ReadsTheSameAsItsUtf8Copy', () => {
    const oneByte = Buffer.from(REGISTER, 'latin1');
    const twoBytes = Buffer.from(REGISTER, 'utf8');
    expect(oneByte.length).toBe(twoBytes.length - 1);
    expect(decodeSourceText(oneByte, 'one.csv')).toBe(REGISTER);
    expect(decodeSourceText(twoBytes, 'two.csv')).toBe(REGISTER);
  });

  it('PublishedFile_WhenItOpensWithAByteOrderMark_KeepsTheMarkForTheParser', () => {
    expect(decodeSourceText(Buffer.from([0xef, 0xbb, 0xbf, 0x41]), 'marked.csv')).toBe('\uFEFFA');
  });

  it('PublishedFile_WhenItHoldsAnUnreviewedByte_IsRefusedNamingFileByteAndPosition', () => {
    // 0x92 is a closing quotation mark in Windows-1252 and an unseen control
    // character in ISO-8859-1. Nothing here can say which was meant.
    const bytes = Buffer.concat([Buffer.from('Value\r\nG0TQK', 'latin1'), Buffer.from([0x92, 0x0a])]);
    const refusal = refusalOf(() => decodeSourceText(bytes, 'archive/x/raw.csv'));
    expect(refusal.message).toContain('archive/x/raw.csv');
    expect(refusal.message).toContain('0x92');
    expect(refusal.message).toContain('line 2, byte 6 of the line');
    // The text of the file stays out of the message: it reaches a phone and a log.
    expect(refusal.message).not.toContain('G0TQK');
  });

  it('PublishedFile_WhenItMixesOneByteAndUtf8Characters_IsRefused', () => {
    expect(refusalOf(() => decodeSourceText(Buffer.from([0x47, 0xa0, 0x0a, 0xc2, 0xa0]), 'mixed.csv')).message).toContain('0xC2');
  });

  it('PublishedFile_WhenAUtf8CharacterIsCutShort_IsRefused', () => {
    expect(refusalOf(() => decodeSourceText(Buffer.from([0x47, 0xe2, 0x80]), 'cut.csv')).message).toContain('0xE2');
  });

  it('DeclaredEncoding_WhenTheBytesDisagree_IsRefusedInBothDirections', () => {
    const oneByte = Buffer.from(REGISTER, 'latin1');
    const twoBytes = Buffer.from(REGISTER, 'utf8');
    expect(refusalOf(() => decodeSourceText(oneByte, 'a.csv', 'utf8')).message).toContain('declared as utf8');
    expect(refusalOf(() => decodeSourceText(twoBytes, 'b.csv', 'latin1')).message).toContain('declared as latin1');
    expect(decodeSourceText(oneByte, 'a.csv', 'latin1')).toBe(REGISTER);
    expect(decodeSourceText(twoBytes, 'b.csv', 'utf8')).toBe(REGISTER);
  });

  it('DeclaredEncoding_WhenTheFileIsPlainAscii_AcceptsEither', () => {
    const ascii = Buffer.from('NAME\r\nBOG\r\n', 'latin1');
    expect(decodeSourceText(ascii, 'c.csv', 'latin1')).toBe(decodeSourceText(ascii, 'c.csv', 'utf8'));
  });

  it('PublishedFile_WhenDecoded_ReportsTheEncodingItUsed', () => {
    const encodingOf = (bytes: Buffer): string => decodeSource(bytes, 'd.csv').encoding;
    expect(encodingOf(Buffer.from(REGISTER, 'latin1'))).toBe('latin1');
    expect(encodingOf(Buffer.from(REGISTER, 'utf8'))).toBe('utf8');
    expect(encodingOf(Buffer.from('M7TEE', 'latin1'))).toBe('utf8');
    expect(encodingOf(Buffer.alloc(0))).toBe('utf8');
  });

  it('FileOnDisk_WhenItsNoBreakSpaceIsOneByte_IsReadWithoutDamage', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'source-text-'));
    try {
      const file = path.join(dir, 'raw.csv');
      fs.writeFileSync(file, Buffer.from(REGISTER, 'latin1'));
      expect(readSourceText(file)).toBe(REGISTER);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
