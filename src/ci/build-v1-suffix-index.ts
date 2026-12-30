/**
 * Which callsigns we hold a record of with each suffix, for a look-up that is
 * given a suffix and nothing else (TEE).
 *
 * One small file for each first letter, so that a look-up reads one of them and
 * opens no database. Built from the files the callsign pages read, so every
 * callsign offered has a page with a record on it, and none depends on what the
 * newest list happens to leave out.
 *
 * Every letter has a file, with nothing in it where no suffix begins so: the
 * look-up can then tell "none held" from "could not be read".
 *
 *   reads    <site-root>/callsign/data/datasets.json and the files it names
 *   writes   <site-root>/callsign/data/suffixes/<letter>.json
 *
 * Usage: node src/ci/build-v1-suffix-index.ts [site-root]
 */

import * as fs from 'fs';
import * as path from 'path';
import { callsignParts, canonicalCallsign } from '../../site/browser-query.js';
import { parseJsonObject } from '../shared/json-shape.ts';
import { codepointCompare } from '../shared/normalise.ts';

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

/** What follows the last number, at the lengths a look-up reads as a suffix. */
const WITH_SUFFIX = /\d([A-Z]{2,4})$/;

export function buildV1SuffixIndex(siteRoot: string): { suffixes: number; callsigns: number } {
  const data = path.join(siteRoot, 'callsign', 'data');
  const read = (name: string): unknown => {
    const file = path.join(data, name);
    return parseJsonObject(fs.readFileSync(file, 'utf8'), file);
  };
  const { shards } = read('datasets.json') as { shards?: string[] };
  if (shards === undefined || shards.length === 0) throw new Error(`build-v1-suffix-index: ${data} names no files of callsigns`);
  const held = new Set(shards.flatMap((shard) => Object.keys((read(`${shard}.json`) as { callsigns: Record<string, unknown> }).callsigns)));

  const bySuffix = new Map<string, string[]>();
  let callsigns = 0;
  for (const callsign of [...held].sort(codepointCompare)) {
    const suffix = WITH_SUFFIX.exec(callsign)?.[1];
    if (suffix === undefined) continue;
    // One callsign, held both with a regional letter and without.
    const core = canonicalCallsign(callsign);
    if (callsignParts(callsign)?.rsl !== '' && core !== null && core !== callsign && held.has(core)) continue;
    bySuffix.set(suffix, [...(bySuffix.get(suffix) ?? []), callsign]);
    callsigns += 1;
  }
  if (callsigns === 0) throw new Error(`build-v1-suffix-index: ${data} has no callsign with a suffix`);

  const folder = path.join(data, 'suffixes');
  fs.mkdirSync(folder, { recursive: true });
  const ordered = [...bySuffix].sort(([a], [b]) => codepointCompare(a, b));
  for (const letter of LETTERS) {
    fs.writeFileSync(path.join(folder, `${letter}.json`), JSON.stringify({ suffixes: Object.fromEntries(ordered.filter(([suffix]) => suffix.startsWith(letter))) }));
  }
  return { suffixes: bySuffix.size, callsigns };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { suffixes, callsigns } = buildV1SuffixIndex(siteRoot);
  console.log(`indexed ${callsigns} callsigns by ${suffixes} suffixes`);
}
