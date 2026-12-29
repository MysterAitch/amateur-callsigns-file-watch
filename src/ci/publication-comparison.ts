import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { buildDiffSummary } from '../shared/archive.ts';
import { isPlainObject } from '../shared/json-shape.ts';
import { readSourceText } from '../shared/source-text.ts';
import { resolveCallsignColumn } from '../sources/ofcom-amateur/callsign-column.ts';

// Which comparison with the previous publication a publication's page shows.
//
// A summary is written into meta.json once, at intake, and is never rewritten
// (ADR 0010). Summaries stored before column changes were counted apart have
// two faults where the two publications' headers differ (DiffSummary, in
// src/shared/utils.ts, says which), and the page for 22 September 2026 showed
// the result: 158,054 records changed and none unchanged, where 6,259 had a
// value altered and 151,795 had only gained the column published that day.
//
// So the page does not show such a summary. Where a stored summary is of that
// earlier generation AND its entry's recorded header is not its predecessor's,
// the comparison is recomputed from the two raw files when the page is built,
// and the page says so. The archive is not touched. Where the headers are the
// same the earlier count is right, and is shown as stored.

// The stored summary as the page reads it; what each count means is on
// DiffSummary. The column fields are absent from every summary of the earlier
// generation.
export interface PublicationComparison {
  previousArchiveKey: string;
  previousRecordCount: number;
  unchanged: number;
  fieldChanged: number;
  added: number;
  removed: number;
  columnSetChangedOnly?: number;
  columnsAdded?: string[];
  columnsRemoved?: string[];
}

export interface ShownComparison {
  diff: PublicationComparison;
  recomputed: boolean;
  // Where recomputed: the "changed" figure the stored summary gives, so the
  // page can say what it replaced.
  storedChanged?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value);
}

function isComparison(stored: unknown): stored is PublicationComparison {
  return isRecord(stored)
    && typeof stored.previousArchiveKey === 'string'
    && [stored.previousRecordCount, stored.unchanged, stored.fieldChanged, stored.added, stored.removed].every(n => typeof n === 'number');
}

// The header recorded for an entry's raw.csv, or undefined where none is (an
// entry kept as a workbook, or one with no meta.json).
function recordedHeader(archiveDir: string, key: string): string[] | undefined {
  const metaPath = path.join(archiveDir, key, 'meta.json');
  if (!fs.existsSync(metaPath)) return undefined;
  const meta: unknown = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const files = isRecord(meta) ? meta.files : undefined;
  const raw = isRecord(files) ? files['raw.csv'] : undefined;
  const names: unknown = isRecord(raw) ? raw.columnNames : undefined;
  return Array.isArray(names) && names.every((name): name is string => typeof name === 'string') ? names : undefined;
}

// Parsed as intake parses it, byte-order mark kept, so that the recomputed
// figures are the ones intake would store today. Not held in the build's parse
// cache: each file is read for this one page.
function rawRecords(archiveDir: string, key: string): Record<string, string>[] {
  const rawPath = path.join(archiveDir, key, 'raw.csv');
  if (!fs.existsSync(rawPath)) {
    throw new Error(`The comparison for ${key} has to be recomputed, and ${rawPath} is missing.`);
  }
  return parse(readSourceText(rawPath), { columns: true, skip_empty_lines: true }) as Record<string, string>[];
}

// Undefined where there is no comparison to show: no summary, or one that only
// counts records, which is what intake stores for a first publication.
//
// The headers are compared exactly as recorded, byte-order mark included: a
// mark on one side alone is one of the two things the earlier comparison
// misread. Where either header is not recorded, whether the columns changed
// is not known here and the summary is shown as stored; no archived entry is
// in that position (searched 2026-12-24: of the eleven open-data entries,
// three store a comparison, and all three and their predecessors record a
// header).
export function comparisonToShow(archiveDir: string, key: string, stored: unknown): ShownComparison | undefined {
  if (!isComparison(stored)) return undefined;
  const asStored: ShownComparison = { diff: stored, recomputed: false };
  if (stored.columnSetChangedOnly !== undefined || stored.previousArchiveKey === key) return asStored;
  const header = recordedHeader(archiveDir, key);
  const previousHeader = recordedHeader(archiveDir, stored.previousArchiveKey);
  if (header === undefined || previousHeader === undefined) return asStored;
  if (header.length === previousHeader.length && header.every((name, i) => name === previousHeader[i])) return asStored;

  const summary = buildDiffSummary(
    rawRecords(archiveDir, key),
    rawRecords(archiveDir, stored.previousArchiveKey),
    stored.previousArchiveKey,
    { callsignColumnFor: (headers, records) => resolveCallsignColumn(headers, records).column },
  );
  return {
    diff: {
      previousArchiveKey: stored.previousArchiveKey,
      previousRecordCount: summary.previousRecordCount ?? stored.previousRecordCount,
      unchanged: summary.unchanged ?? 0,
      columnSetChangedOnly: summary.columnSetChangedOnly ?? 0,
      fieldChanged: summary.fieldChanged ?? 0,
      added: summary.added ?? 0,
      removed: summary.removed ?? 0,
      columnsAdded: summary.columnsAdded ?? [],
      columnsRemoved: summary.columnsRemoved ?? [],
    },
    recomputed: true,
    storedChanged: stored.fieldChanged,
  };
}
