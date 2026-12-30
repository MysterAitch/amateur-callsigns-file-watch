/**
 * How many callsigns of each series were allocated in each list held, oldest
 * list first: those Ofcom published and those it released on request.
 *
 * A list counts only where nothing is recorded as missing from its Allocated
 * callsigns. Counting one that lacks some would show a fall that never happened.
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

export interface AllocatedList {
  date: string;
  lane: string;
  entry: string;
  /** Entries whose status is Allocated, by series as our table of prefixes has it. */
  counts: Map<string, number>;
}

const STATUSES = new Set(['Allocated', 'Reserved', 'Available', 'Forbidden', 'Quarantine', '']);

/** Whether nothing says that the list lacks callsigns that were allocated. */
function hasEveryAllocated({ intendedCoverage, qualityObservations }: Pick<ArchiveMeta, 'intendedCoverage' | 'qualityObservations'>): boolean {
  if (intendedCoverage?.complete === false && intendedCoverage.everyAllocated !== true) return false;
  const gap = recordedGap(qualityObservations);
  return gap.coverageNote === '' || gap.leavesOut?.everyAllocated === true;
}

/**
 * The entries whose status is Allocated, by series. A visitor's callsign, and an
 * entry that we cannot read as a callsign, are in none.
 *
 * `known` keeps the series of each callsign read, for a caller with many lists:
 * most callsigns are in most of them, and reading one is the slow part.
 */
export function countAllocated(rows: readonly { callsign: string; status: string }[], entry: string, known = new Map<string, string>()): Map<string, number> {
  const ref = loadReferenceData();
  const counts = new Map<string, number>();
  for (const { callsign, status } of rows) {
    if (!STATUSES.has(status)) throw new Error(`allocated-over-time: ${entry} gives ${callsign} the status "${status}", which nobody has described`);
    if (status !== 'Allocated') continue;
    let series = known.get(callsign);
    if (series === undefined) {
      const parts = parseCallsign(callsign, '', ref);
      series = parts.parseStatus === 'parsed' ? parts.prefixSeries : '';
      known.set(callsign, series);
    }
    if (series !== '') counts.set(series, (counts.get(series) ?? 0) + 1);
  }
  return counts;
}

export function allocatedOverTime(files: readonly ListedFile[], archive = 'archive'): AllocatedList[] {
  const known = new Map<string, string>();
  const lists: AllocatedList[] = [];
  for (const { lane, entry, file, vintage, classes } of files) {
    if (vintage === null || classes?.includes('register-snapshot') !== true) continue;
    const dir = lane === 'foi' ? path.join(archive, 'foi', entry) : path.join(archive, entry);
    const metaPath = path.join(dir, 'meta.json');
    if (!hasEveryAllocated(parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta)) continue;

    const rows = lane === 'foi'
      ? parse(readSourceText(path.join(dir, file ?? 'normalised.csv')), { columns: true, skip_empty_lines: true, bom: true }) as { callsign: string; status: string }[]
      : readOpenDataStatuses(entry, archive);
    // A list of licences, or of what is reserved, says nothing of what is allocated.
    if (!rows.some((row) => row.status === 'Allocated')) continue;
    if (lists.some((list) => list.lane === lane && list.entry === entry)) throw new Error(`allocated-over-time: two files of ${entry} list allocated callsigns, so its counts would be given twice`);
    lists.push({ date: vintage, lane, entry, counts: countAllocated(rows, entry, known) });
  }
  return lists.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
