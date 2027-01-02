/**
 * How many callsigns of each series were allocated in each list held, oldest
 * list first: those Ofcom published and those it released on request.
 *
 * A list is left out where Allocated callsigns are recorded as missing from it:
 * counting it would show a fall that never happened. The five left out for that
 * by the end of 2026 lack 2,200 to 9,700. One with a gap is
 * kept only if its record says everyAllocated. The list of 30 April 2024 does:
 * it is without 2 that the lists either side of it have, and 53 visitors'
 * callsigns, which are in no series.
 *
 * WHAT IT REFUSES. A status nobody has described, which may be allocated under
 * another name, and two lists in one release, which a reader could not tell
 * apart.
 */

import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { parseJsonObject } from '../shared/json-shape.ts';
import { recordedGap } from '../shared/quality-observations.ts';
import { readSourceText } from '../shared/source-text.ts';
import type { ArchiveMeta } from '../shared/utils.ts';
import { loadReferenceData, parseCallsign } from '../sources/ofcom-amateur/components.ts';
import { readOpenDataStatuses } from './published-list.ts';

/** A file, as the site's list of files (datasets.json) has it. */
export interface ListedFile {
  lane: string;
  entry: string;
  /** The file's own name, for one released on request. */
  file?: string | null;
  /** yyyy-mm-dd, or yyyy-mm where no day is known. */
  vintage: string | null;
  classes?: readonly string[];
}

export interface AllocatedCount {
  /** Callsigns whose status is Allocated, by series as our table of prefixes has it. */
  counts: Map<string, number>;
  /** Allocated entries in no series: a visitor's or special event callsign, or one that we cannot read. */
  inNoSeries: number;
}

export interface AllocatedList extends AllocatedCount {
  date: string;
  lane: string;
  entry: string;
}

// Live is of a licence, in the one file held that lists those.
const STATUSES = new Set(['Allocated', 'Reserved', 'Available', 'Forbidden', 'Quarantine', 'Live', '']);

/** Whether nothing says that the list lacks callsigns that were allocated. */
function hasEveryAllocated({ intendedCoverage, qualityObservations }: Pick<ArchiveMeta, 'intendedCoverage' | 'qualityObservations'>): boolean {
  if (intendedCoverage?.complete === false && intendedCoverage.everyAllocated !== true) return false;
  const gap = recordedGap(qualityObservations);
  return gap.coverageNote === '' || gap.leavesOut?.everyAllocated === true;
}

/**
 * The callsigns whose status is Allocated, by series. Each is counted once, with
 * or without a regional letter: the list of 11 November 2025 repeats 217, which
 * would show as a rise that never happened.
 *
 * `known` keeps what each callsign was read as, for a caller with many lists:
 * most callsigns are in most of them, and reading one is the slow part.
 */
export function countAllocated(rows: readonly { callsign: string; status: string }[], entry: string, known = new Map<string, readonly [series: string, ending: string]>()): AllocatedCount {
  const ref = loadReferenceData();
  const endings = new Map<string, Set<string>>();
  let inNoSeries = 0;
  for (const { callsign, status } of rows) {
    if (!STATUSES.has(status)) throw new Error(`allocated-over-time: ${entry} gives ${callsign} the status "${status}", which nobody has described`);
    if (status !== 'Allocated') continue;
    let read = known.get(callsign);
    if (read === undefined) {
      const parts = parseCallsign(callsign, '', ref);
      read = [parts.parseStatus === 'parsed' ? parts.prefixSeries : '', parts.suffix];
      known.set(callsign, read);
    }
    const [series, ending] = read;
    if (series === '') {
      inNoSeries += 1;
      continue;
    }
    const held = endings.get(series) ?? new Set();
    endings.set(series, held.add(ending));
  }
  return { counts: new Map([...endings].map(([series, held]) => [series, held.size])), inNoSeries };
}

export function allocatedOverTime(files: readonly ListedFile[], archive = 'archive'): AllocatedList[] {
  const known = new Map<string, readonly [string, string]>();
  const lists: AllocatedList[] = [];
  for (const { lane, entry, file, vintage, classes } of files) {
    if (vintage === null || classes?.includes('register-snapshot') !== true) continue;
    const dir = lane === 'foi' ? path.join(archive, 'foi', entry) : path.join(archive, entry);
    const metaPath = path.join(dir, 'meta.json');
    if (!hasEveryAllocated(parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta)) continue;

    const rows = lane === 'foi'
      ? parse(readSourceText(path.join(dir, file ?? 'normalised.csv')), { columns: true, skip_empty_lines: true, bom: true }) as { callsign: string; status: string }[]
      : readOpenDataStatuses(entry, archive);
    const count = countAllocated(rows, entry, known);
    // A list of licences, or of what is reserved, says nothing of what is allocated.
    if (!rows.some((row) => row.status === 'Allocated')) continue;
    if (lists.some((list) => list.lane === lane && list.entry === entry)) throw new Error(`allocated-over-time: two files of ${entry} list allocated callsigns, so its counts would be given twice`);
    lists.push({ date: vintage, lane, entry, ...count });
  }
  return lists.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
