/**
 * Reader for copies of the RSGB Special Contest Calls page saved by the
 * Internet Archive.
 *
 * Kept apart from the live reader (parse-scc.ts), whose strictness is what
 * tells the monthly sweep that the page has changed. The saved pages use two
 * layouts the live one no longer does or must not accept: until 2017 the last
 * column gave the word "Individual" or a name where a callsign was held, and a
 * status only where it was not.
 *
 * Only the code, callsign, and status are read. A name is neither returned nor
 * repeated in an error.
 */

import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { classifyStatus } from './parse-scc.ts';
import type { TableCopy, TableRow } from './history.ts';

const CODE = /^[GM]\d[A-Z]$/;
const HEADER = ['special contest call', 'licensee or club call'];
const STATUS_COLUMN = 'status';
const NAME_OR_STATUS_COLUMN = 'individual or club name / status';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** A digest as the archive's index writes it: SHA-1, in base 32. */
export function sha1Base32(bytes: Buffer): string {
  let bits = '';
  for (const byte of createHash('sha1').update(bytes).digest()) bits += byte.toString(2).padStart(8, '0');
  return (bits.match(/.{5}/g) ?? []).map((five) => BASE32[parseInt(five, 2)]).join('');
}

// Every spelling met in the saved copies: the live table's own, a stray letter
// after "Available", and "Withdrawn until" a day.
const isStatus = (text: string): boolean => !classifyStatus(text).unrecognised || text === 'Availablel' || /^Withdrawn until \d{2}\.\d{2}\.\d{4}l?$/.test(text);

const textOf = (cell: Element): string => (cell.textContent ?? '').replace(/\s+/g, ' ').trim();
const cellsOf = (row: Element | null): string[] => (row === null ? [] : [...row.children].filter((c) => c.tagName === 'TD').map(textOf));

function updatedDay(text: string, name: string): string {
  const found = [...text.matchAll(/updated\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/gi)];
  if (found.length !== 1) throw new Error(`${name}: expected one date of update, found ${found.length}`);
  const [, day, month, year] = found[0];
  const at = new Date(`${day} ${month} ${year} 00:00:00 UTC`);
  // A day past the month's end rolls over into the next instead of failing.
  if (Number.isNaN(at.getTime()) || at.getUTCDate() !== Number(day)) throw new Error(`${name}: ${day} ${month} ${year} is not a date`);
  return at.toISOString().slice(0, 10);
}

export function parseArchivedPage(html: string, name: string): { updated: string; rows: TableRow[] } {
  const { document } = new JSDOM(html).window;
  const tables = [...document.querySelectorAll('table')].flatMap((table) => {
    const head = cellsOf(table.querySelector('tr')).map((label) => label.toLowerCase());
    const last = head.at(-1);
    const known = head.length === 3 && HEADER.every((label, i) => head[i] === label) && (last === STATUS_COLUMN || last === NAME_OR_STATUS_COLUMN);
    return known ? [{ table, named: last === NAME_OR_STATUS_COLUMN }] : [];
  });
  if (tables.length !== 1) throw new Error(`${name}: expected one table of special contest calls, found ${tables.length}`);
  const [{ table, named }] = tables;

  const rows = new Map<string, TableRow>();
  for (const tr of [...table.querySelectorAll('tr')].slice(1)) {
    const cells = cellsOf(tr);
    if (cells.every((cell) => cell === '')) continue;
    const [code, callsign, last] = cells;
    if (cells.length !== 3) throw new Error(`${name}: a row has ${cells.length} cells, not 3`);
    if (!CODE.test(code)) throw new Error(`${name}: ${JSON.stringify(code)} is not a special contest call`);
    if (rows.has(code)) throw new Error(`${name}: ${code} is listed twice`);
    if (!/^[A-Z0-9]*$/.test(callsign)) throw new Error(`${name}: ${code} is against something other than a callsign`);
    const held = callsign !== '';
    const isKnown = isStatus(last);
    if (!isKnown && !(named && held && last !== '')) throw new Error(`${name}: ${code} has no status this reader knows`);
    if (isKnown && held !== (classifyStatus(last).canonical === 'Issued')) throw new Error(`${name}: the callsign and status given for ${code} disagree`);
    rows.set(code, { scc_code: code, base_callsign: callsign, status: isKnown ? last : '' });
  }
  return { updated: updatedDay((document.body.textContent ?? '').replace(/\s+/g, ' '), name), rows: [...rows.values()] };
}

export interface ArchiveEntry {
  // As the archive's index gives them: when it saved the page, the address it
  // saved, and the digest of what it was sent.
  timestamp: string;
  original: string;
  digest: string;
}

/** One saved page as a copy of the table, once its bytes are shown to be the ones the archive lists. */
export function archivedCopy(bytes: Buffer, { timestamp, original, digest }: ArchiveEntry): TableCopy {
  const got = sha1Base32(bytes);
  if (got !== digest) throw new Error(`the page saved ${timestamp} has the digest ${got}, and the archive lists ${digest}`);
  const fetched = `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;
  return { fetched, url: `https://web.archive.org/web/${timestamp}/${original}`, digest, ...parseArchivedPage(bytes.toString('utf8'), timestamp) };
}
