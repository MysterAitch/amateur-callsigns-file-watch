/**
 * What the published dataset list says of the releases the look-up uses, in the
 * order the pages show them: build-v1-file-lists.ts writes the lists of them, and
 * build-v1-file-pages.ts a page for each.
 *
 * WHAT A ROW IS. One publication: one of Ofcom's published lists, or one release
 * made on request, which may be several datasets. The total counts publications,
 * as the footer and the front page do (publicationsOf says what counts as one).
 *
 * The dataset list's own links lead to the previous site and are not read.
 */

import * as fs from 'fs';
import * as path from 'path';
import { parseJsonObject } from '../shared/json-shape.ts';
import { incompleteNote } from '../../site/v1/file-ref.js';
import { publicationsOf } from '../../site/v1/publications.js';
import { newestWholeRegister, recordsInFile, yearOf, type ManifestDataset } from './build-home-holdings.ts';

// The manifest fields the list reads. `entry` names the release a file belongs
// to: for a release on request, every file of one request shares it.
export type FilesDataset = ManifestDataset & { entry: string };

interface PublishedRow { entry: string; date: string | null; records: number; latest: boolean; note: string | null }
interface RequestedRow { entry: string; date: string | null; title: string; datasets: number; note: string | null }
interface FilesModel {
  /** Dated publications: the count the footer also states. Those with no date are counted apart. */
  publications: number;
  undated: number;
  firstYear: number | null;
  lastYear: number | null;
  published: PublishedRow[];
  onRequest: RequestedRow[];
}

const isDated = (d: FilesDataset): d is FilesDataset & { vintage: string } => typeof d.vintage === 'string' && d.vintage !== '';

// Newest first; a release with no date after every dated one; then by title,
// so two releases of one date keep a fixed order between builds.
export function byDateNewestFirst<T extends { date: string | null; title?: string }>(a: T, b: T): number {
  if (a.date !== b.date) {
    if (a.date === null) return 1;
    if (b.date === null) return -1;
    return a.date < b.date ? 1 : -1;
  }
  return (a.title ?? '') < (b.title ?? '') ? -1 : (a.title ?? '') > (b.title ?? '') ? 1 : 0;
}

export function filesModel(datasets: readonly FilesDataset[]): FilesModel {
  const newestWhole = newestWholeRegister(datasets);
  const published = datasets
    .filter(d => d.lane === 'open-data')
    .map(d => ({
      entry: d.entry,
      date: isDated(d) ? d.vintage : null,
      records: recordsInFile(d),
      latest: d === newestWhole,
      note: incompleteNote(d),
    }))
    .sort(byDateNewestFirst);

  const releases = new Map<string, { entry: string; date: string | null; title: string; datasets: number; note: string | null }>();
  for (const d of datasets.filter(x => x.lane === 'foi')) {
    const date = isDated(d) ? d.vintage : null;
    const note = incompleteNote(d);
    const seen = releases.get(d.entry);
    if (seen === undefined) {
      releases.set(d.entry, { entry: d.entry, date, title: d.title, datasets: 1, note });
    } else {
      // A release is one row under one name. Files of one release named
      // differently would have one sheet's name stand for the whole release.
      if (seen.title !== d.title) {
        throw new Error(`build-v1-files: the files of release ${d.entry} carry different titles ("${seen.title}" and "${d.title}") - the list names a release once, so it cannot say which`);
      }
      if (seen.note !== note) {
        throw new Error(`build-v1-files: the files of release ${d.entry} are not all incomplete in the same way ("${seen.note ?? 'not known to be'}" and "${note ?? 'not known to be'}") - the list says it once for a release, so it cannot say of which`);
      }
      seen.datasets += 1;
      // A release is dated by the newest date any of its files carries.
      if (date !== null && (seen.date === null || date > seen.date)) seen.date = date;
    }
  }
  const onRequest = [...releases.values()].sort(byDateNewestFirst);

  const years = datasets.map(d => yearOf(d.vintage)).filter((y): y is number => y !== null);
  const dated = publicationsOf(datasets.filter(isDated)).length;
  return {
    publications: dated,
    undated: publicationsOf(datasets).length - dated,
    firstYear: years.length > 0 ? Math.min(...years) : null,
    lastYear: years.length > 0 ? Math.max(...years) : null,
    published,
    onRequest,
  };
}

function isFilesDataset(v: unknown): v is FilesDataset {
  if (v === null || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (o.lane === 'open-data' || o.lane === 'foi')
    && typeof o.entry === 'string'
    && (o.vintage === null || typeof o.vintage === 'string')
    && typeof o.title === 'string'
    && Array.isArray(o.classes) && o.classes.every(c => typeof c === 'string')
    && typeof o.rows === 'number' && Number.isInteger(o.rows) && o.rows >= 0
    && (o.unkeyable === undefined || (typeof o.unkeyable === 'number' && Number.isInteger(o.unkeyable) && o.unkeyable >= 0))
    && (o.intendedComplete === undefined || o.intendedComplete === null || typeof o.intendedComplete === 'boolean')
    && (o.scopeNotes === undefined || typeof o.scopeNotes === 'string')
    && (o.coverageNote === undefined || typeof o.coverageNote === 'string');
}

export function readDatasets(siteRoot: string): FilesDataset[] {
  const manifestPath = path.join(siteRoot, 'callsign', 'data', 'datasets.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`build-v1-files: ${manifestPath} not found - the callsign data must be at the site root before the files page is stamped`);
  }
  const manifest = parseJsonObject(fs.readFileSync(manifestPath, 'utf8'), manifestPath) as { datasets?: unknown };
  if (!Array.isArray(manifest.datasets) || !manifest.datasets.every(isFilesDataset)) {
    throw new Error(`build-v1-files: ${manifestPath} is not the shape the files page reads - refusing to stamp the page from it`);
  }
  return manifest.datasets;
}
