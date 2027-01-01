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
 * For a suffix of three letters, each file also has what Ofcom's files say of
 * it in every series, from the newest whole list where that has the callsign,
 * and its history: one mark for each dataset, as on its own page. Most
 * histories are shared by many callsigns, so each is written once.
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

interface Dataset { vintage: string | null; classes: string[]; intendedComplete: boolean | null }
interface Held { h: string; l?: { d: number; s?: string[] }; o?: Record<string, number[]> }

/**
 * What the files say of one callsign: its status in the newest whole list, or,
 * where that list does not have it, its status in the last file that does and
 * which file that is. A third part is the callsign, where it is held only with
 * a regional letter.
 */
type Said = string | [string, number] | [string, number, string];

/** The newest list meant to have every callsign: the one each series' status is from. */
function newestWholeList(datasets: Dataset[], source: string): number {
  let newest = -1;
  datasets.forEach(({ vintage, classes, intendedComplete }, i) => {
    if (intendedComplete === true && classes.includes('register-snapshot') && (newest === -1 || (vintage ?? '') > (datasets[newest]?.vintage ?? ''))) newest = i;
  });
  if (newest === -1) throw new Error(`build-v1-suffix-index: ${source} has no whole list to take a status from`);
  return newest;
}

function saidOf({ h, l }: Held, list: number): [string, number] {
  // The record's own latest status is used where it is of that file: where two
  // rows of one file disagree, it has both, and the history only a mark.
  const at = h[list] !== undefined && h[list] !== '.' ? list : l?.d ?? h.replace(/\.+$/, '').length - 1;
  const both = l !== undefined && l.d === at ? (l.s ?? []).join('') : '';
  return [both !== '' ? both : h[at] ?? '-', at];
}

/** A callsign's history, with the mark of its other form in a file that lists only that. */
function historyOf({ h, o = {} }: Held, held: ReadonlyMap<string, Held>): string {
  const marks = [...h];
  for (const [form, positions] of Object.entries(o)) {
    for (const i of positions) if (marks[i] === '.') marks[i] = held.get(form)?.h[i] ?? '.';
  }
  return marks.join('');
}

export function buildV1SuffixIndex(siteRoot: string): { suffixes: number; callsigns: number } {
  const data = path.join(siteRoot, 'callsign', 'data');
  const read = (name: string): unknown => {
    const file = path.join(data, name);
    return parseJsonObject(fs.readFileSync(file, 'utf8'), file);
  };
  const { shards, datasets, prefixSeries } = read('datasets.json') as { shards?: string[]; datasets?: Dataset[]; prefixSeries?: Record<string, unknown> };
  if (shards === undefined || shards.length === 0) throw new Error(`build-v1-suffix-index: ${data} names no files of callsigns`);
  const held = new Map(shards.flatMap((shard) => Object.entries((read(`${shard}.json`) as { callsigns: Record<string, Held> }).callsigns)));
  const list = newestWholeList(datasets ?? [], data);

  const bySuffix = new Map<string, string[]>();
  const inSeries = new Map<string, Record<string, Said>>();
  const history = new Map<string, Record<string, string>>();
  let callsigns = 0;
  for (const [callsign, record] of [...held].sort(([a], [b]) => codepointCompare(a, b))) {
    const suffix = WITH_SUFFIX.exec(callsign)?.[1];
    if (suffix === undefined) continue;
    // One callsign, held both with a regional letter and without.
    const core = canonicalCallsign(callsign);
    if (callsignParts(callsign)?.rsl !== '' && core !== null && core !== callsign && held.has(core)) continue;
    bySuffix.set(suffix, [...(bySuffix.get(suffix) ?? []), callsign]);
    callsigns += 1;
    const parts = callsignParts(callsign);
    if (parts === null || suffix.length !== 3 || !Object.hasOwn(prefixSeries ?? {}, parts.pre)) continue;
    const [status, at] = saidOf(record, list);
    const said: Said = parts.rsl !== '' ? [status, at, callsign] : at === list ? status : [status, at];
    inSeries.set(suffix, { ...inSeries.get(suffix), [parts.pre]: said });
    history.set(suffix, { ...history.get(suffix), [parts.pre]: historyOf(record, held) });
  }
  if (callsigns === 0) throw new Error(`build-v1-suffix-index: ${data} has no callsign with a suffix`);

  const folder = path.join(data, 'suffixes');
  fs.mkdirSync(folder, { recursive: true });
  const ordered = [...bySuffix].sort(([a], [b]) => codepointCompare(a, b));
  for (const letter of LETTERS) {
    const own = <T>(entries: Iterable<[string, T]>) => Object.fromEntries([...entries].filter(([suffix]) => suffix.startsWith(letter)));
    const ownHistory = Object.entries(own(history));
    const histories = [...new Set(ownHistory.flatMap(([, bySeries]) => Object.values(bySeries)))].sort(codepointCompare);
    const position = new Map(histories.map((h, i) => [h, i]));
    const byPosition = Object.fromEntries(ownHistory.map(([suffix, bySeries]) => [suffix, Object.fromEntries(Object.entries(bySeries).map(([series, h]) => [series, position.get(h)]))]));
    fs.writeFileSync(path.join(folder, `${letter}.json`), JSON.stringify({ suffixes: own(ordered), inSeries: { list, said: own(inSeries), histories, history: byPosition } }));
  }
  return { suffixes: bySuffix.size, callsigns };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { suffixes, callsigns } = buildV1SuffixIndex(siteRoot);
  console.log(`indexed ${callsigns} callsigns by ${suffixes} suffixes`);
}
