#!/usr/bin/env node

/**
 * The v1 RELEASE PAGES: one page at the site root for each release held.
 *
 * The files page lists every release and could link to none of them: the only
 * page for one release was on the previous site, which this site never links
 * to. This step writes a page for each release from the published dataset
 * list and the archive's own records, through one render function
 * (site/v1/file-sections.js), into copies of the served file.html, and then
 * removes file.html, which is a template and names no release.
 *
 * WHAT A PAGE IS. One release, as one row of the files page is: one of Ofcom's
 * published lists, or one release made on request, however many files of it
 * are listed here.
 *
 * WHICH FILE IT OFFERS. The file as its publisher made it. A listed file is
 * often one this archive made (a sheet extracted from a workbook, then put in
 * a common shape); the archive's record of each file names what it was made
 * from, and the page follows that back to a file made from nothing else. Two
 * sheets of one workbook lead to one workbook, offered once.
 *
 * WHAT IT REFUSES. A release with no archive record; a listed file the record
 * does not hold; a file said to be made from one that is not there, or from
 * itself by any route, or from two different files; an original whose name is
 * not a plain file name with an extension; a published list with no single raw
 * file; a release whose name would not make a plain file name; two releases
 * that would share a page; a template that has lost its markers or its title.
 * Each of these is found before the first page is written, so none is: a set
 * of pages with one missing is a dead link on the files page. A write that
 * fails part-way is not among them, and can leave some pages beside the
 * template; the discovery step refuses a root in that state.
 *
 * Usage: node src/ci/build-v1-file-pages.ts <site-root> [archive-dir]
 *   reads    <site-root>/callsign/data/datasets.json, <site-root>/file.html,
 *            and <archive-dir>/**\/meta.json (default: archive)
 *   writes   <site-root>/file-<lane>-<release>.html, one for each release
 *   removes  <site-root>/file.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { ofcomLetterOf } from '../shared/foi-archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { sheetName } from '../../site/v1/file-entry.js';
import { filePageName, pageDescription, pageTitle, renderStatic } from '../../site/v1/file-sections.js';
import { OFCOM_RESPONSES, V1_COPY } from '../../site/v1/copy.js';
import { filesModel, readDatasets, type FilesDataset } from './build-v1-files.ts';
import { escapeHtml } from './render/html.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const FILE_REGION_START = '<!-- v1-file-static -->';
export const FILE_REGION_END = '<!-- /v1-file-static -->';

// Where the held bytes of a file can be fetched. The archive is in the
// repository, and GitHub serves any file of it at this address; a request for
// a held file was answered with the byte length the archive records.
const HELD_FILES = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/raw/main/archive';

// What the archive records of one file: its size, and the file it was made
// from where it was made from another.
export interface ArchiveFile { bytes: number; extractOf?: string; normalisedFrom?: string; witnesses?: { url?: string }[] }
export type ArchiveFiles = Record<string, ArchiveFile>;
/** What the archive records of a release: its files, and the web addresses it was found at. */
export interface ArchiveRecord {
  files: ArchiveFiles;
  /** Files of the release that were seen and are not in the archive, and why. */
  filesNotKept?: Record<string, { bytes: number; reason: string }>;
  requestUrl?: string | null;
  letterUrl?: string;
  letterNote?: string;
  publicationUrl?: string | null;
  sourceUrl?: string | null;
  witnesses?: { url?: string }[];
}
export type ReadArchive = (lane: 'open-data' | 'foi', entry: string) => ArchiveRecord;

// The dataset list's `file` names the listed file of a release on request; a
// published list has none, and is one raw file.
export type FilePagesDataset = FilesDataset & { file?: string | null };

type FilePageModel = Parameters<typeof renderStatic>[0];
type Original = FilePageModel['originals'][number];

const releaseKey = (d: FilePagesDataset): string => `${d.lane}|${d.entry}`;

/** The page of every release in the dataset list, in name order. */
export function expectedFilePages(datasets: readonly FilePagesDataset[]): string[] {
  return [...new Set(datasets.map(d => filePageName(d.lane, d.entry)))].sort();
}

type NotKept = NonNullable<ArchiveRecord['filesNotKept']>;

// The file a held one was taken from, where that is one we do not keep.
function notKeptBehind(name: string, files: ArchiveFiles, notKept: NotKept): [string, NotKept[string]] | undefined {
  const from = files[name].extractOf;
  return from !== undefined && Object.hasOwn(notKept, from) ? [from, notKept[from]] : undefined;
}

// Follow a file back to the one it was made from, until one made from nothing,
// or from a file we do not keep.
export function originalOf(name: string, files: ArchiveFiles, where: string, notKept: NotKept = {}): string {
  const seen: string[] = [];
  let current = name;
  for (;;) {
    if (seen.includes(current)) {
      throw new Error(`build-v1-file-pages: ${where}: ${seen.join(' <- ')} <- ${current} never reaches a file made from nothing else`);
    }
    seen.push(current);
    // Asked of the record itself: a plain lookup also finds what every record
    // inherits, and would take a file named "constructor" for one that is held.
    if (!Object.hasOwn(files, current)) {
      throw new Error(`build-v1-file-pages: ${where}: the archive record holds no file named "${current}"${seen.length > 1 ? ` (which "${seen[seen.length - 2]}" says it was made from)` : ''}`);
    }
    const record = files[current];
    if (record.normalisedFrom !== undefined && record.extractOf !== undefined && record.normalisedFrom !== record.extractOf) {
      throw new Error(`build-v1-file-pages: ${where}: "${current}" says it was made from both "${record.extractOf}" and "${record.normalisedFrom}" - there is one way back to an original, and this names two`);
    }
    const from = record.normalisedFrom ?? record.extractOf;
    if (from === undefined || notKeptBehind(current, files, notKept) !== undefined) return current;
    current = from;
  }
}

const formatOf = (name: string): string => path.extname(name).slice(1).toUpperCase();

/** A held file as a page offers it. */
export function original(lane: string, entry: string, name: string, files: ArchiveFiles, notKept: NotKept = {}): Original {
  const where = `${lane}/${entry}`;
  // The link is the release's folder plus this name, encoded whole. A name with
  // a path in it, or one that means a folder, would lead somewhere else.
  if (name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
    throw new Error(`build-v1-file-pages: ${where}: "${name}" is not a plain file name - a link built from it would leave the release's own folder`);
  }
  const dot = name.lastIndexOf('.');
  const format = dot === -1 ? '' : name.slice(dot + 1).toUpperCase();
  if (format === '') {
    throw new Error(`build-v1-file-pages: ${where}: "${name}" has no extension - the page says what kind of file it offers, and this one does not say`);
  }
  const dir = lane === 'foi' ? `foi/${entry}` : entry;
  const behind = notKeptBehind(name, files, notKept);
  return {
    name,
    format,
    bytes: files[name].bytes,
    href: `${HELD_FILES}/${dir}/${encodeURIComponent(name)}`,
    ...(behind === undefined ? {} : { from: { format: formatOf(behind[0]), bytes: behind[1].bytes, reason: behind[1].reason } }),
  };
}

// The sheet each dataset of a release was, from the name of its file.
const sheetsOf = (release: readonly FilePagesDataset[]): (string | null)[] => release.map(({ file }) => (typeof file === 'string' ? sheetName(file) : null));

function originalsOf(release: readonly FilePagesDataset[], { files, filesNotKept }: ArchiveRecord): Original[] {
  const { lane, entry } = release[0];
  const where = `${lane}/${entry}`;
  if (lane === 'open-data') {
    // A published list is one raw file. Anything else beside it is ours.
    const raw = Object.keys(files).filter(name => name.startsWith('raw.') && files[name].extractOf === undefined && files[name].normalisedFrom === undefined);
    if (raw.length !== 1) {
      throw new Error(`build-v1-file-pages: ${where}: a published list is one raw file, and the archive record holds ${raw.length === 0 ? 'none' : raw.join(' and ')}`);
    }
    return raw.map(name => original(lane, entry, name, files));
  }
  const names: string[] = [];
  for (const d of release) {
    if (typeof d.file !== 'string' || d.file === '') {
      throw new Error(`build-v1-file-pages: ${where}: the dataset list names no file for "${d.title}"`);
    }
    const name = originalOf(d.file, files, where, filesNotKept);
    if (!names.includes(name)) names.push(name);
  }
  return names.sort().map(name => original(lane, entry, name, files, filesNotKept));
}

type Elsewhere = FilePageModel['elsewhere'][number];

// Which place an address leads to, or undefined where it is not to be linked.
function placeOf(address: string, lane: string, where: string): Exclude<Elsewhere['place'], 'request' | 'letter' | 'responses' | 'nationalArchivesPage'> | undefined {
  if (!URL.canParse(address) || new URL(address).protocol !== 'https:') throw new Error(`build-v1-file-pages: ${where}: an address recorded for a copy is not a secure web address`);
  const { host, pathname } = new URL(address);
  if (host === 'webarchive.nationalarchives.gov.uk') return 'nationalArchives';
  if (host === 'web.archive.org') return 'internetArchive';
  // Ofcom replaces its published list, and its address for an older one can give
  // a newer. Its old addresses, all under /__data/, no longer answer. An
  // attachment on WhatDoTheyKnow can have the name of the person who asked in
  // its own name, so the request's page is linked instead.
  if (host === 'www.ofcom.org.uk' && lane === 'foi' && pathname.startsWith('/siteassets/')) return 'ofcom';
  return undefined;
}

/** Where else a reader can find a release, from the addresses its record holds. */
export function elsewhereOf(lane: 'open-data' | 'foi', entry: string, record: ArchiveRecord, originals: readonly string[]): Elsewhere[] {
  const where = `${lane}/${entry}`;
  const found: Elsewhere[] = [];
  if (typeof record.requestUrl === 'string') {
    if (!/^https:\/\/www\.whatdotheyknow\.com\/request\/[a-z0-9_]+$/.test(record.requestUrl)) throw new Error(`build-v1-file-pages: ${where}: its requestUrl is not the page of a request on WhatDoTheyKnow`);
    found.push({ place: 'request', href: record.requestUrl, file: null });
  }
  const letter = ofcomLetterOf(record, `build-v1-file-pages: ${where}`);
  if (letter !== null) found.push({ place: 'letter', href: letter, file: null });
  // A file taken out of a zip is recorded as found at the zip's address, which
  // gives another kind of file and so no copy of this one.
  const kindOf = (name: string): string => path.extname(name).toLowerCase();
  const isKindOf = (url: string, files: readonly string[]): boolean => files.some(file => kindOf(file) === kindOf(new URL(url).pathname));
  const recorded = [
    ...originals.flatMap(file => (record.files[file].witnesses ?? []).map(({ url }) => ({ url, file: originals.length > 1 ? file : null }))),
    // These are of the release, so they are not said to be of one of its files.
    ...(record.witnesses ?? []).map(({ url }) => ({ url, file: null })),
    ...[record.publicationUrl, record.sourceUrl].map(url => ({ url, file: null })),
  ];
  // Where a file is not kept, the page it was released on is linked and the file
  // is not: what is in it is why we do not keep it, and a reader should meet
  // Ofcom's page for it first.
  if (originals.some(name => notKeptBehind(name, record.files, record.filesNotKept ?? {}) !== undefined)) {
    const { publicationUrl } = record;
    if (typeof publicationUrl !== 'string' || placeOf(publicationUrl, lane, where) !== 'nationalArchives' || !publicationUrl.endsWith('/')) {
      throw new Error(`build-v1-file-pages: ${where}: it has a file we do not keep, so its publicationUrl must be the page that file was released on, in the UK Government Web Archive`);
    }
    return [...found, { place: 'nationalArchivesPage', href: publicationUrl, file: null }];
  }
  for (const place of ['nationalArchives', 'internetArchive', 'ofcom'] as const) {
    for (const { url, file } of recorded) {
      if (typeof url !== 'string' || placeOf(url, lane, where) !== place || !isKindOf(url, file === null ? originals : [file])) continue;
      // One link for each file at each place. An address of the whole release adds
      // nothing where one of its files is linked there already.
      // The web archives open a page around a capture unless its time ends in id_.
      const href = place === 'ofcom' ? url : url.replace(/^(https:\/\/[^/]+\/(?:ukgwa|web)\/\d+)\//, '$1id_/');
      if (!found.some(other => other.place === place && (file === null || other.file === file))) found.push({ place, href, file });
    }
  }
  // Ofcom's list has an entry for a response whose letter it published.
  if (letter !== null) found.push({ place: 'responses', href: OFCOM_RESPONSES, file: null });
  return found;
}

/**
 * The page of every release, with what it says. Pure: the archive is read
 * through `read`, so a test states the archive it means.
 */
export function filePageModels(datasets: readonly FilePagesDataset[], read: ReadArchive): { page: string; model: FilePageModel }[] {
  const byRelease = new Map<string, FilePagesDataset[]>();
  for (const d of datasets) {
    const key = releaseKey(d);
    byRelease.set(key, [...(byRelease.get(key) ?? []), d]);
  }
  // The files page's own lists, so a page and its row agree on the count, the
  // date, the notes, and which release comes before which.
  const lists = filesModel(datasets);
  const out: { page: string; model: FilePageModel }[] = [];

  const neighbour = <T extends { entry: string }>(rows: readonly T[], i: number, lane: string, label: (row: T) => string) =>
    (i < 0 || i >= rows.length ? null : { page: filePageName(lane, rows[i].entry), label: label(rows[i]) });

  const filesAt = (lane: 'open-data' | 'foi', entry: string, release: readonly FilePagesDataset[]) => {
    const record = read(lane, entry);
    const originals = originalsOf(release, record);
    return { originals, elsewhere: elsewhereOf(lane, entry, record, originals.map(({ name }) => name)), letterNote: record.letterNote ?? null };
  };

  // Both lists are newest first, so the row after a release is the one before it in time.
  lists.published.forEach((row, i) => {
    const release = byRelease.get(`open-data|${row.entry}`) ?? [];
    out.push({
      page: filePageName('open-data', row.entry),
      model: {
        kind: 'published', heading: row.date ?? V1_COPY.filesPage.noDate, date: row.date, records: row.records, latest: row.latest, note: row.note, datasets: sheetsOf(release),
        ...filesAt('open-data', row.entry, release),
        previous: neighbour(lists.published, i + 1, 'open-data', r => r.date ?? V1_COPY.filesPage.noDate),
        next: neighbour(lists.published, i - 1, 'open-data', r => r.date ?? V1_COPY.filesPage.noDate),
      },
    });
  });
  lists.onRequest.forEach((row, i) => {
    const release = byRelease.get(`foi|${row.entry}`) ?? [];
    out.push({
      page: filePageName('foi', row.entry),
      model: {
        kind: 'onRequest', heading: row.title, date: row.date, records: null, latest: false, note: row.note, datasets: sheetsOf(release),
        ...filesAt('foi', row.entry, release),
        previous: neighbour(lists.onRequest, i + 1, 'foi', r => r.title),
        next: neighbour(lists.onRequest, i - 1, 'foi', r => r.title),
      },
    });
  });
  // One page each. Two rows of a list that lead to one page would be written
  // one over the other, and the count of pages would still look right.
  const shared = out.map(p => p.page).filter((page, i, all) => all.indexOf(page) !== i);
  if (shared.length > 0) {
    throw new Error(`build-v1-file-pages: more than one release would be written to ${[...new Set(shared)].join(', ')} - each release has a page of its own`);
  }
  return out.sort((a, b) => (a.page < b.page ? -1 : a.page > b.page ? 1 : 0));
}

function isArchiveFiles(v: unknown): v is ArchiveFiles {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  return Object.values(v as Record<string, unknown>).every(f => {
    if (f === null || typeof f !== 'object') return false;
    const o = f as Record<string, unknown>;
    return typeof o.bytes === 'number' && Number.isInteger(o.bytes) && o.bytes >= 0
      && (o.extractOf === undefined || typeof o.extractOf === 'string')
      && (o.normalisedFrom === undefined || typeof o.normalisedFrom === 'string');
  });
}

export function archiveReader(archiveDir: string): ReadArchive {
  return (lane, entry) => {
    const metaPath = lane === 'foi' ? path.join(archiveDir, 'foi', entry, 'meta.json') : path.join(archiveDir, entry, 'meta.json');
    if (!fs.existsSync(metaPath)) {
      throw new Error(`build-v1-file-pages: ${lane}/${entry}: no archive record at ${metaPath} - a page cannot offer a file the archive does not record`);
    }
    const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as Omit<ArchiveRecord, 'files'> & { files?: unknown };
    const { files } = meta;
    if (!isArchiveFiles(files)) {
      throw new Error(`build-v1-file-pages: ${metaPath} does not list its files with their sizes - refusing to build a page from it`);
    }
    return { ...meta, files };
  };
}

export function buildV1FilePages(siteRoot: string, archiveDir: string = 'archive'): number {
  const template = path.join(siteRoot, 'file.html');
  if (!fs.existsSync(template)) {
    throw new Error(`build-v1-file-pages: ${template} not found - the v1 shell must be deployed before the release pages are written`);
  }
  const shell = fs.readFileSync(template, 'utf8');
  assertBalancedRegions(shell, new Map([['file', FILE_REGION_START]]), FILE_REGION_END, `build-v1-file-pages: ${template}`);
  const templateTitle = `<title>${V1_COPY.filePage.templateTitle}</title>`;
  if (shell.split(templateTitle).length !== 2) {
    throw new Error(`build-v1-file-pages: ${template} must carry the title ${templateTitle} exactly once - each page's own title replaces it`);
  }
  const descriptionStart = '<meta name="description" content="';
  const [, afterStart = '', ...others] = shell.split(descriptionStart);
  const descriptionEnd = afterStart.indexOf('">');
  if (descriptionEnd === -1 || others.length > 0) {
    throw new Error(`build-v1-file-pages: ${template} must carry exactly one ${descriptionStart}...> - each page's own description replaces it`);
  }
  const templateDescription = `${descriptionStart}${afterStart.slice(0, descriptionEnd)}">`;

  // Every page is rendered before any is written, so a release that cannot be
  // stood behind leaves no pages rather than all but one.
  const models = filePageModels(readDatasets(siteRoot), archiveReader(archiveDir));
  const pages = models.map(({ page, model }) => {
    const rendered = renderStatic(model);
    const html = serialise(rendered);
    assertReparsesIdentically(rendered, html, `build-v1-file-pages: ${page}`);
    const stamped = stampMarkedRegion(shell, FILE_REGION_START, FILE_REGION_END, html);
    if (stamped.replaced !== 1) {
      throw new Error(`build-v1-file-pages: expected exactly one region in ${template}, rewrote ${stamped.replaced}`);
    }
    // A function, not a string: a replacement string is read for patterns, so a
    // title holding a dollar sign and an ampersand would pull the template's
    // own title, or the rest of the page, into the new one.
    const shared = models.filter(other => other.model.kind === 'onRequest' && other.model.heading.toLowerCase() === model.heading.toLowerCase()).length > 1;
    const title = `<title>${escapeHtml(pageTitle(model, shared))}</title>`;
    const description = `<meta name="description" content="${escapeHtml(pageDescription(model))}">`;
    return { page, html: stamped.html.replace(templateTitle, () => title).replace(templateDescription, () => description) };
  });

  for (const { page, html } of pages) fs.writeFileSync(path.join(siteRoot, page), html);
  fs.rmSync(template);
  return pages.length;
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter(a => a.trim().length > 0);
  const count = buildV1FilePages(args[0] ?? '_site', args[1] ?? 'archive');
  console.log(`wrote ${count} release pages`);
}
