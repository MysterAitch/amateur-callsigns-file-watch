#!/usr/bin/env node

/**
 * The v1 FILES page: every file held, listed by the route it came by.
 *
 * The front page counts the files and no page listed them: the only list was
 * a fold inside a dial that has since left the front page. This step writes
 * the list into the served files.html from the published dataset list, at
 * deploy, through one render function (site/v1/files-sections.js). There is
 * no script-side render and no committed copy of the list, so there is
 * nothing to hold in step with it and nothing to go stale between
 * publications.
 *
 * WHAT A ROW IS. One of Ofcom's published lists is one file and one row. A
 * release made on request can hold several files (the three sheets of one
 * workbook are three files), and is one row that says how many. The page's
 * total counts FILES, as the page header and the front page do, and states the
 * number of releases beside it.
 *
 * WHAT IT REFUSES. A dataset list of the wrong shape; a missing holdings
 * manifest; and a total that disagrees with the holdings manifest's count,
 * because the header of this same page states that count and a list of 66
 * under a header saying 67 is a page that contradicts itself.
 *
 * WHERE A ROW LEADS. To the release's own page on this site, which
 * build-v1-file-pages.ts writes. The dataset list's own links lead to the
 * previous site and are not followed.
 *
 * Usage: node src/ci/build-v1-files.ts <site-root>
 *   reads    <site-root>/callsign/data/datasets.json and <site-root>/holdings.json
 *   rewrites the marked region of <site-root>/files.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { parseJsonObject } from '../shared/json-shape.ts';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { incompleteNote } from '../../site/v1/file-ref.js';
import { renderStatic } from '../../site/v1/files-sections.js';
import { newestWholeRegister, recordsInFile, yearOf, type ManifestDataset } from './build-home-holdings.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const FILES_REGION_START = '<!-- v1-files-static -->';
export const FILES_REGION_END = '<!-- /v1-files-static -->';

// The manifest fields the list reads. `entry` names the release a file belongs
// to: for a release on request, every file of one request shares it.
export type FilesDataset = ManifestDataset & { entry: string };

type FilesModel = Parameters<typeof renderStatic>[0];

const isDated = (d: FilesDataset): d is FilesDataset & { vintage: string } => typeof d.vintage === 'string' && d.vintage !== '';

// Newest first; a release with no date after every dated one; then by title,
// so two releases of one date keep a fixed order between builds.
function byDateNewestFirst<T extends { date: string | null; title?: string }>(a: T, b: T): number {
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

  const releases = new Map<string, { entry: string; date: string | null; title: string; files: number; note: string | null }>();
  for (const d of datasets.filter(x => x.lane === 'foi')) {
    const date = isDated(d) ? d.vintage : null;
    const note = incompleteNote(d);
    const seen = releases.get(d.entry);
    if (seen === undefined) {
      releases.set(d.entry, { entry: d.entry, date, title: d.title, files: 1, note });
    } else {
      // A release is one row under one name. Files of one release named
      // differently would have one sheet's name stand for the whole release.
      if (seen.title !== d.title) {
        throw new Error(`build-v1-files: the files of release ${d.entry} carry different titles ("${seen.title}" and "${d.title}") - the list names a release once, so it cannot say which`);
      }
      if (seen.note !== note) {
        throw new Error(`build-v1-files: the files of release ${d.entry} are not all incomplete in the same way ("${seen.note ?? 'not known to be'}" and "${note ?? 'not known to be'}") - the list says it once for a release, so it cannot say of which`);
      }
      seen.files += 1;
      // A release is dated by the newest date any of its files carries.
      if (date !== null && (seen.date === null || date > seen.date)) seen.date = date;
    }
  }
  const onRequest = [...releases.values()].sort(byDateNewestFirst);

  const years = datasets.map(d => yearOf(d.vintage)).filter((y): y is number => y !== null);
  const dated = datasets.filter(isDated).length;
  return {
    files: dated,
    // Releases holding a dated file, to agree with `files`: an undated file
    // and its release are both counted apart, in `undated`.
    releases: published.filter(p => p.date !== null).length + onRequest.filter(r => r.date !== null).length,
    undated: datasets.length - dated,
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

function readHoldingsCount(siteRoot: string): number {
  const holdingsPath = path.join(siteRoot, 'holdings.json');
  if (!fs.existsSync(holdingsPath)) {
    throw new Error(`build-v1-files: ${holdingsPath} not found - the page header's count comes from it, and the list must be checked against that count`);
  }
  const holdings = parseJsonObject(fs.readFileSync(holdingsPath, 'utf8'), holdingsPath) as { count?: unknown };
  if (typeof holdings.count !== 'number') {
    throw new Error(`build-v1-files: ${holdingsPath} states no count to check the list against`);
  }
  return holdings.count;
}

export function buildV1Files(siteRoot: string): { files: number; releases: number } {
  const model = filesModel(readDatasets(siteRoot));
  const headerCount = readHoldingsCount(siteRoot);
  if (model.files !== headerCount) {
    throw new Error(`build-v1-files: the list holds ${model.files} dated files and the page header's count (holdings.json) is ${headerCount} - refusing to stamp a page that contradicts itself`);
  }

  const target = path.join(siteRoot, 'files.html');
  if (!fs.existsSync(target)) {
    throw new Error(`build-v1-files: ${target} not found - the v1 shell must be deployed before the files page is stamped`);
  }
  const page = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(page, new Map([['files', FILES_REGION_START]]), FILES_REGION_END, `build-v1-files: ${target}`);

  const rendered = renderStatic(model);
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, 'build-v1-files: the files list');
  const stamped = stampMarkedRegion(page, FILES_REGION_START, FILES_REGION_END, html);
  if (stamped.replaced !== 1) {
    throw new Error(`build-v1-files: expected exactly one files region in ${target}, rewrote ${stamped.replaced} - the page's markers are the contract between the page and this stamp`);
  }
  fs.writeFileSync(target, stamped.html);
  return { files: model.files, releases: model.releases };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { files, releases } = buildV1Files(siteRoot);
  console.log(`stamped the files page: ${files} files in ${releases} releases`);
}
