import * as fs from 'node:fs';
import * as path from 'node:path';
import { DIRS } from './constants.ts';
import { parseJsonObject } from './json-shape.ts';
import { type ArchiveMeta } from './utils.ts';

/**
 * Whether an open-data publication is recorded as only part of the register.
 * A record that says nothing of its coverage counts as whole.
 *
 * A missing or damaged meta.json is an error naming the file, never an answer.
 * Three reports each used to supply their own: two took the list as whole, which
 * lets a truncated list stand as a baseline, and one left the list out, which
 * moves the end of every survival curve.
 */
export function isDeclaredIncomplete(key: string): boolean {
  const metaPath = path.join(DIRS.archive, key, 'meta.json');
  const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta;
  return meta.intendedCoverage?.complete === false;
}
