#!/usr/bin/env node

/**
 * The two pages that list what Ofcom published: its open data
 * (ofcom-open-data.html), and its responses to Freedom of Information requests
 * (ofcom-foi-responses.html). Both are written at deploy through
 * site/v1/files-sections.js, and no list is committed in either.
 *
 * WHICH RESPONSES ARE LISTED. Every one in the archive, whether or not the
 * look-up uses it: the page is named for all of them. Those it uses are the
 * ones in the dataset list, and have a page of their own. foiResponses says how
 * one comes to be under a heading.
 *
 * WHAT A ROW LINKS. The release's page, where it has one, and its file, as that
 * page offers it. Then the request, where one is on record: that is where a
 * reader finds the letter and anything else that came with the file. Then
 * Ofcom's letter, where Ofcom has published it, which says what was asked.
 *
 * A response with no page links a file only where Ofcom put it on its own
 * website. One that was sent to a person on WhatDoTheyKnow can have that
 * person's name in the name of the file, so its file is not linked.
 *
 * LISTS WITH NO COPY. The ones in lists-with-no-copy.ts are shown among the
 * rest, and no count or range of years takes them in.
 *
 * WHAT IT REFUSES. A missing holdings manifest, and a total that disagrees with
 * its count, which is the one in the footer of these pages; a response with
 * nothing to link; a page that has lost its markers. Neither page is written
 * unless both can be.
 *
 * Usage: node src/ci/build-v1-file-lists.ts <site-root> [archive-dir]
 *   reads    <site-root>/callsign/data/datasets.json, <site-root>/holdings.json,
 *            and the archive (default: archive)
 *   rewrites the marked region of both pages in <site-root>
 */

import * as fs from 'fs';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { listFoiEntryKeys, ofcomLetterOf, readFoiEntryMeta, type FoiEntryMeta } from '../shared/foi-archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { V1_COPY } from '../../site/v1/copy.js';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { filePageName } from '../../site/v1/file-page-name.js';
import { renderFoiResponses, renderStatic } from '../../site/v1/files-sections.js';
import { yearOf } from './build-home-holdings.ts';
import { archiveReader, filePageModels, original, type FilePagesDataset } from './build-v1-file-pages.ts';
import { byDateNewestFirst, filesModel, readDatasets } from './build-v1-files.ts';
import { LISTS_WITH_NO_COPY, type ListWithNoCopy } from './lists-with-no-copy.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const OPEN_DATA_REGION_START = '<!-- v1-files-static -->';
export const OPEN_DATA_REGION_END = '<!-- /v1-files-static -->';
export const FOI_REGION_START = '<!-- v1-foi-responses-static -->';
export const FOI_REGION_END = '<!-- /v1-foi-responses-static -->';

type FoiModel = Parameters<typeof renderFoiResponses>[0];
type FoiGroup = FoiModel['groups'][number];
type FoiResponse = FoiGroup['responses'][number];

// The headings, in the order they are shown.
const GROUPS: readonly FoiGroup['id'][] = ['with-status', 'without-status', 'forbidden-suffixes', 'counts', 'other-replies'];

// What a response gives, by the columns of the tables made from it. One with no
// table of callsigns is placed by what the archive records it as: a register
// that nobody has read into a table is still a register.
function groupOf(meta: FoiEntryMeta, headings: readonly string[][]): FoiGroup['id'] {
  const ofCallsigns = headings.filter(columns => columns.includes('callsign'));
  if (ofCallsigns.length > 0) return ofCallsigns.some(columns => columns.includes('status')) ? 'with-status' : 'without-status';
  const is = (kind: string): boolean => meta.datasetClasses.includes(kind);
  if (is('register-snapshot') || is('available-pool')) return 'with-status';
  if (is('statistics-aggregate')) return 'counts';
  return is('forbidden-list') ? 'forbidden-suffixes' : 'other-replies';
}

function headingsOf(dir: string, meta: FoiEntryMeta): string[][] {
  return Object.entries(meta.files)
    .filter(([, { role }]) => role === 'normalised')
    .map(([name]) => fs.readFileSync(path.join(dir, name), 'utf8').split(/\r?\n/, 1)[0].split(','));
}

// The files to link for a response with no page of its own.
function filesOf(key: string, meta: FoiEntryMeta): FoiResponse['files'] {
  if (key.startsWith('wdtk-')) {
    if (meta.requestUrl === null) throw new Error(`build-v1-file-lists: foi/${key}: it came through WhatDoTheyKnow and records no request - its file is not linked, as the name can be a person's`);
    return [];
  }
  const named = (role: string): string[] => Object.entries(meta.files).filter(([, file]) => file.role === role).map(([name]) => name);
  const names = named('data').length > 0 ? named('data') : named('response-letter');
  if (names.length === 0) throw new Error(`build-v1-file-lists: foi/${key}: no file or letter of Ofcom's to link`);
  return names.map(name => ({ kind: 'file', ...original('foi', key, name, meta.files) }));
}

/** Every FOI response in the archive, under what it gives. */
export function foiResponses(datasets: readonly FilePagesDataset[], archiveDir: string): FoiGroup[] {
  const foiDir = path.join(archiveDir, 'foi');
  const rows = new Map(filesModel(datasets).onRequest.map(row => [row.entry, row]));
  const pages = new Map(filePageModels(datasets, archiveReader(archiveDir)).map(({ page, model }) => [page, model.originals]));
  const groups = new Map<FoiGroup['id'], FoiResponse[]>(GROUPS.map(id => [id, []]));
  for (const key of listFoiEntryKeys(foiDir)) {
    const meta = readFoiEntryMeta(foiDir, key);
    const row = rows.get(key);
    const page = row === undefined ? null : filePageName('foi', key);
    const originals = page === null ? undefined : pages.get(page);
    const notes = [
      row?.note,
      meta.outcome === 'not held' ? V1_COPY.foiPage.notHeld : undefined,
      meta.listingNote,
      meta.letterNote,
    ].filter((note): note is string => typeof note === 'string');
    const letter = ofcomLetterOf(meta, `build-v1-file-lists: foi/${key}`);
    groups.get(groupOf(meta, headingsOf(path.join(foiDir, key), meta)))?.push({
      entry: key,
      page,
      date: row === undefined ? meta.dataVintage ?? meta.respondedAt : row.date,
      title: row?.title ?? meta.title,
      note: notes.length === 0 ? null : notes.join(' '),
      files: [
        ...(originals === undefined ? filesOf(key, meta) : originals.map(file => ({ kind: 'file' as const, ...file }))),
        ...(typeof meta.requestUrl === 'string' ? [{ kind: 'request' as const, href: meta.requestUrl }] : []),
        ...(letter === null ? [] : [{ kind: 'letter' as const, href: letter }]),
      ],
    });
  }
  const missing = [...rows.keys()].filter(key => ![...groups.values()].some(listed => listed.some(r => r.entry === key)));
  if (missing.length > 0) throw new Error(`build-v1-file-lists: the archive has no FOI response named ${missing.join(', ')}, which the dataset list does`);
  return GROUPS.map(id => ({ id, responses: (groups.get(id) ?? []).sort(byDateNewestFirst) })).filter(({ responses }) => responses.length > 0);
}

function assertNotHeld(noCopy: readonly ListWithNoCopy[], held: readonly (string | null)[]): void {
  const found = noCopy.filter(({ date }) => held.includes(date));
  if (found.length > 0) throw new Error(`build-v1-file-lists: a list dated ${found.map(({ date }) => date).join(', ')} is held, and lists-with-no-copy.ts says there is no copy of it - take it out there, or say there how the two differ`);
}

// Each of these gives callsigns and their status; lists-with-no-copy.ts has how
// that is known.
function foiRowOf({ date, title, evidence }: ListWithNoCopy): FoiResponse {
  if (title === undefined) throw new Error(`build-v1-file-lists: the list dated ${date} in lists-with-no-copy.ts has no title, and a row of the FOI responses is named by it`);
  return { entry: `no-copy-${date}`, page: null, date, title, note: V1_COPY.filesPage.noCopy, files: [evidence] };
}

function foiModel(datasets: readonly FilePagesDataset[], archiveDir: string, noCopy: readonly ListWithNoCopy[]): FoiModel {
  const held = foiResponses(datasets, archiveDir);
  const all = held.flatMap(({ responses }) => responses);
  const years = all.map(({ date }) => yearOf(date)).filter((y): y is number => y !== null);
  assertNotHeld(noCopy, all.map(({ date }) => date));
  const groups = held.map(group => (group.id === 'with-status' ? { ...group, responses: [...group.responses, ...noCopy.map(foiRowOf)].sort(byDateNewestFirst) } : group));
  if (noCopy.length > 0 && !groups.some(({ id }) => id === 'with-status')) throw new Error('build-v1-file-lists: no heading to put the FOI lists with no copy under');
  return {
    noCopy: noCopy.length > 0,
    responses: all.length,
    lookedUp: all.filter(({ page }) => page !== null).length,
    firstYear: years.length > 0 ? Math.min(...years) : null,
    lastYear: years.length > 0 ? Math.max(...years) : null,
    groups,
  };
}

function readHoldingsCount(siteRoot: string): number {
  const holdingsPath = path.join(siteRoot, 'holdings.json');
  if (!fs.existsSync(holdingsPath)) {
    throw new Error(`build-v1-file-lists: ${holdingsPath} not found - the footer's count comes from it, and the lists must be checked against that count`);
  }
  const holdings = parseJsonObject(fs.readFileSync(holdingsPath, 'utf8'), holdingsPath) as { count?: unknown };
  if (typeof holdings.count !== 'number') throw new Error(`build-v1-file-lists: ${holdingsPath} states no count to check the lists against`);
  return holdings.count;
}

function stamp(target: string, rendered: HTMLElement, start: string, end: string): string {
  if (!fs.existsSync(target)) throw new Error(`build-v1-file-lists: ${target} not found - the v1 shell must be deployed before this page is stamped`);
  const page = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(page, new Map([['list', start]]), end, `build-v1-file-lists: ${target}`);
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, `build-v1-file-lists: ${target}`);
  const stamped = stampMarkedRegion(page, start, end, html);
  if (stamped.replaced !== 1) throw new Error(`build-v1-file-lists: expected exactly one region in ${target}, rewrote ${stamped.replaced}`);
  return stamped.html;
}

export function buildV1FileLists(siteRoot: string, archiveDir: string = 'archive', listsWithNoCopy: readonly ListWithNoCopy[] = LISTS_WITH_NO_COPY): { openData: number; foi: number } {
  const datasets: FilePagesDataset[] = readDatasets(siteRoot);
  const model = filesModel(datasets);
  const count = readHoldingsCount(siteRoot);
  if (model.publications !== count) {
    throw new Error(`build-v1-file-lists: the lists hold ${model.publications} dated publications the look-up uses, and the footer's count (holdings.json) is ${count} - refusing to stamp pages that contradict themselves`);
  }
  const originals = new Map(filePageModels(datasets, archiveReader(archiveDir)).map(({ page, model: { originals: files } }) => [page, files]));
  const published = model.published.map(row => ({ ...row, files: originals.get(filePageName('open-data', row.entry)) ?? [] }));
  const years = published.map(({ date }) => yearOf(date)).filter((y): y is number => y !== null);
  const openData = { firstYear: years.length > 0 ? Math.min(...years) : null, lastYear: years.length > 0 ? Math.max(...years) : null, published, noCopy: listsWithNoCopy.filter(({ lane }) => lane === 'open-data') };
  assertNotHeld(openData.noCopy, published.map(({ date }) => date));
  const foi = foiModel(datasets, archiveDir, listsWithNoCopy.filter(({ lane }) => lane === 'foi'));

  const files = path.join(siteRoot, 'ofcom-open-data.html');
  const responses = path.join(siteRoot, 'ofcom-foi-responses.html');
  const pages: [string, string][] = [
    [files, stamp(files, renderStatic(openData), OPEN_DATA_REGION_START, OPEN_DATA_REGION_END)],
    [responses, stamp(responses, renderFoiResponses(foi), FOI_REGION_START, FOI_REGION_END)],
  ];
  for (const [target, html] of pages) fs.writeFileSync(target, html);
  return { openData: published.length, foi: foi.responses };
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter(a => a.trim().length > 0);
  const { openData, foi } = buildV1FileLists(args[0] ?? '_site', args[1] ?? 'archive');
  console.log(`stamped the lists of files: ${openData} of open data, ${foi} FOI responses`);
}
