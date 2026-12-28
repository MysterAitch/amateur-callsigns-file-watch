/**
 * The text of a published file, or a refusal. Never a guess.
 *
 * Ofcom's exports use UTF-8 in some files and one byte per character in others,
 * and have changed between the two in both directions. A one-byte file read as
 * UTF-8 does not fail: each byte that is not valid becomes U+FFFD, and the
 * character is lost from everything made from that text. The register was read
 * that way for years, and showed three callsigns as holding a character that
 * could not be read.
 *
 * Reading everything that is not UTF-8 as `latin1` would be no safer. Node's
 * latin1 accepts every byte, so other damage, or an encoding nobody has looked
 * at, would pass as text. So a byte is accepted only once it has been reviewed.
 */

import { isAscii, isUtf8 } from 'buffer';
import * as fs from 'fs';

export type SourceEncoding = 'utf8' | 'latin1';

export interface SourceText {
  text: string;
  // What the bytes are, so that a caller can record it. Plain ASCII reads the
  // same either way and is called utf8.
  encoding: SourceEncoding;
}

// The bytes above 0x7F accepted as one-byte characters. 0xA0 is a no-break
// space in ISO-8859-1 and in Windows-1252 alike. The proof that Ofcom means one
// by it is the disclosure of 24 November 2023, held twice: one copy has A0 where
// the other has the UTF-8 no-break space, and no other byte differs.
//
// Bytes 0x80 to 0x9F differ between those two encodings, so adding one of them
// means deciding which it is, and `latin1` below would then be wrong for it.
const REVIEWED_ONE_BYTE_CHARACTERS: ReadonlySet<number> = new Set([0xa0]);

const LINE_FEED = 0x0a;
const HIGHEST_ASCII = 0x7f;

// The message names the file, the byte, and where it is, and carries none of
// the file's own text: it can reach a phone and a log.
export class SourceTextUnreadable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceTextUnreadable';
  }
}

function whereIs(bytes: Buffer, offset: number): string {
  let line = 1;
  let lineStart = 0;
  for (let next = bytes.indexOf(LINE_FEED); next !== -1 && next < offset; next = bytes.indexOf(LINE_FEED, next + 1)) {
    line += 1;
    lineStart = next + 1;
  }
  const value = bytes[offset].toString(16).toUpperCase().padStart(2, '0');
  return `byte 0x${value} at line ${line}, byte ${offset - lineStart + 1} of the line`;
}

/**
 * Decodes a published file. `name` is what a refusal calls it. `declared` is the
 * encoding somebody recorded for the file, where one did: bytes that disagree
 * with it are refused.
 */
export function decodeSource(bytes: Buffer, name: string, declared?: SourceEncoding): SourceText {
  if (isAscii(bytes)) return { text: bytes.toString('latin1'), encoding: 'utf8' };

  const encoding: SourceEncoding = isUtf8(bytes) ? 'utf8' : 'latin1';
  if (encoding === 'latin1') {
    const unreviewed = bytes.findIndex(byte => byte > HIGHEST_ASCII && !REVIEWED_ONE_BYTE_CHARACTERS.has(byte));
    if (unreviewed !== -1) {
      throw new SourceTextUnreadable(`${name} is not valid UTF-8, and holds ${whereIs(bytes, unreviewed)}, which nobody has reviewed as a one-byte character`);
    }
  }
  if (declared !== undefined && declared !== encoding) {
    const firstHighByte = bytes.findIndex(byte => byte > HIGHEST_ASCII);
    throw new SourceTextUnreadable(`${name} is declared as ${declared} and its bytes are ${encoding}: ${whereIs(bytes, firstHighByte)}`);
  }
  return { text: bytes.toString(encoding), encoding };
}

export function decodeSourceText(bytes: Buffer, name: string, declared?: SourceEncoding): string {
  return decodeSource(bytes, name, declared).text;
}

export function readSourceText(filePath: string, declared?: SourceEncoding): string {
  return decodeSourceText(fs.readFileSync(filePath), filePath, declared);
}
