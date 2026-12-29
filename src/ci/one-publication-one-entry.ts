/**
 * Whether one publication has been archived as two (issue #943). Every entry is
 * a sighting of what is in it, so a second copy under another key makes a claim
 * look better supported than it is.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDerivedEntryFile } from '../shared/derived-entries.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { calculateFileHash } from '../shared/utils.ts';

// What this project writes beside a published file. Two publications can agree
// on these and still be two: the same withheld suffixes normalise to one file.
const isOurs = (name: string): boolean =>
  name === 'meta.json' || name === 'correspondence.md' || isDerivedEntryFile(name) || name.startsWith('normalised--');

// The FOI entries an entry's record names, whatever it says of them.
function namedBy(archiveDir: string, entry: string): Set<string> {
  const metaPath = path.join(archiveDir, entry, 'meta.json');
  const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as { relatedEntries?: { entry: string }[] };
  return new Set((meta.relatedEntries ?? []).map(related => `foi/${related.entry}`));
}

/**
 * Each file held byte for byte in two entries, as the pair of its paths, unless
 * both entries name the other: a second copy kept on purpose is written down.
 */
export function filesHeldTwice(archiveDir: string): [string, string][] {
  const entries = ['', 'foi'].flatMap(lane => fs.readdirSync(path.join(archiveDir, lane))
    .map(name => (lane === '' ? name : `${lane}/${name}`))
    .filter(entry => fs.existsSync(path.join(archiveDir, entry, 'meta.json'))));

  const heldAt = new Map<string, { entry: string; name: string }[]>();
  const pairs: [string, string][] = [];
  for (const entry of entries) {
    for (const name of fs.readdirSync(path.join(archiveDir, entry)).filter(file => !isOurs(file))) {
      const hash = calculateFileHash(path.join(archiveDir, entry, name));
      const earlier = heldAt.get(hash) ?? [];
      for (const other of earlier) {
        if (other.entry === entry) continue;
        if (namedBy(archiveDir, entry).has(other.entry) && namedBy(archiveDir, other.entry).has(entry)) continue;
        pairs.push([`${other.entry}/${other.name}`, `${entry}/${name}`]);
      }
      heldAt.set(hash, [...earlier, { entry, name }]);
    }
  }
  return pairs;
}
