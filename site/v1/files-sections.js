// @ts-check
// v1 FILES PAGE: every file held, listed by the route it came by. The page is
// rendered once, at deploy, by src/ci/build-v1-files.ts, which stamps what
// renderStatic returns into files.html. Nothing here runs in the browser: the
// list is the same for every reader, so there is no second render to keep in
// step with the first.
//
// Each row leads to its release's own page (file-sections.js says where that
// is). The dataset list's own links lead to the previous site.

import { V1_COPY } from './copy.js';
import { el } from './el.js';
import { filePageName } from './file-sections.js';
import { neutraliseDisallowedScheme } from './safe-url.js';

/**
 * One of Ofcom's published lists.
 * @typedef {object} PublishedFile
 * @property {string} entry           the release's name in the archive
 * @property {string | null} date     the release's date as it carries it; null where it has none
 * @property {number} records         every record in the file
 * @property {boolean} latest         the newest whole list held
 * @property {'partial' | 'omits' | null} note   published as a partial list; or leaves out records it should hold
 */
/**
 * One release made on request, however many files it holds.
 * @typedef {object} RequestedRelease
 * @property {string} entry
 * @property {string | null} date
 * @property {string} title           the title the dataset list gives the release
 * @property {number} files
 */
/**
 * @typedef {object} FilesModel
 * @property {number} files           dated files held: the count the page header also states
 * @property {number} releases        published lists, plus releases on request, that hold a dated file
 * @property {number} undated         files with no date, listed and counted apart
 * @property {number | null} firstYear
 * @property {number | null} lastYear
 * @property {PublishedFile[]} published    newest first
 * @property {RequestedRelease[]} onRequest newest first, undated last
 */

// How many releases on request show before the rest fold away. The newest are
// the ones a reader is likeliest to want; the fold keeps the page's two lists
// within sight of each other.
export const RELEASES_SHOWN = 6;

/** @param {string} template @param {Record<string, string | number>} values */
function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (/** @type {string} */ whole, /** @type {string} */ key) => {
    const value = values[key];
    return value === undefined ? whole : String(value);
  });
}

const number = (/** @type {number} */ n) => n.toLocaleString('en-GB');

/** @param {string[]} labels @param {(string | HTMLElement)[][]} rows */
export function table(labels, rows) {
  const t = el('table', { class: 'files-table' });
  const head = el('tr');
  for (const label of labels) {
    const th = el('th', null, label);
    th.setAttribute('scope', 'col');
    head.appendChild(th);
  }
  t.appendChild(el('thead', null, head));
  const body = el('tbody');
  for (const cells of rows) {
    const tr = el('tr');
    for (const cell of cells) tr.appendChild(el('td', null, cell));
    body.appendChild(tr);
  }
  t.appendChild(body);
  return t;
}

/** @param {FilesModel} model */
function countLine(model) {
  const copy = V1_COPY.filesPage;
  const values = { files: number(model.files), releases: number(model.releases), first: model.firstYear ?? '', last: model.lastYear ?? '' };
  let line = model.firstYear === null || model.lastYear === null ? fill(copy.countNoYears, values) : fill(copy.count, values);
  if (model.undated === 1) line += ` ${copy.undatedOne}`;
  if (model.undated > 1) line += ` ${fill(copy.undatedMany, { undated: number(model.undated) })}`;
  return line;
}

/** @param {PublishedFile} file */
function publishedRow(file) {
  const copy = V1_COPY.filesPage;
  const note = file.note === 'partial' ? copy.notePartial : file.note === 'omits' ? copy.noteOmits : '';
  return [releaseLink('open-data', file.entry, `${file.date ?? copy.noDate}${file.latest ? copy.latest : ''}`), number(file.records), note];
}

/** @param {string} lane @param {string} entry @param {string} label */
function releaseLink(lane, entry, label) {
  const a = el('a', null, label);
  a.setAttribute('href', neutraliseDisallowedScheme(filePageName(lane, entry)));
  return a;
}

/** @param {RequestedRelease} release */
function requestedRow(release) {
  const copy = V1_COPY.filesPage;
  return [releaseLink('foi', release.entry, `${copy.foiPrefix}${release.date ?? copy.noDate}`), release.title, number(release.files)];
}

/**
 * The page's content below its heading: the count, the two lists, and the
 * side column.
 * @param {FilesModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.filesPage;
  const page = el('div', { class: 'files-page' });

  const lists = el('div', { class: 'files-lists' });
  lists.appendChild(el('p', { class: 'files-count' }, countLine(model)));

  const published = el('section', { class: 'files-list' });
  published.setAttribute('id', 'published');
  published.appendChild(el('h2', null, copy.publishedLabel));
  published.appendChild(model.published.length === 0
    ? el('p', null, copy.none)
    : table([copy.release, copy.callsigns, copy.notes], model.published.map(publishedRow)));
  lists.appendChild(published);

  const onRequest = el('section', { class: 'files-list' });
  onRequest.setAttribute('id', 'on-request');
  onRequest.appendChild(el('h2', null, copy.onRequestLabel));
  const labels = [copy.release, copy.released, copy.fileCount];
  if (model.onRequest.length === 0) {
    onRequest.appendChild(el('p', null, copy.none));
  } else {
    onRequest.appendChild(table(labels, model.onRequest.slice(0, RELEASES_SHOWN).map(requestedRow)));
    const rest = model.onRequest.slice(RELEASES_SHOWN);
    if (rest.length > 0) {
      const fold = el('details', { class: 'files-more' });
      fold.appendChild(el('summary', null, fill(copy.more, { count: number(rest.length) })));
      fold.appendChild(table(labels, rest.map(requestedRow)));
      onRequest.appendChild(fold);
    }
  }
  lists.appendChild(onRequest);

  // Not Ofcom's, and not counted among its files.
  const contest = el('section', { class: 'files-list', id: 'contest' });
  contest.appendChild(el('h2', null, copy.contestLabel));
  contest.appendChild(el('p', null, copy.contest, el('a', { href: 'contest-callsigns.html' }, copy.contestLink), '.'));
  lists.appendChild(contest);

  // Suffixes, not callsigns, so not in the count above either.
  const withheld = el('section', { class: 'files-list', id: 'withheld' });
  withheld.appendChild(el('h2', null, copy.withheldLabel));
  withheld.appendChild(el('p', null, copy.withheld, el('a', { href: 'withheld-suffixes.html' }, copy.withheldLink), '.'));
  lists.appendChild(withheld);
  page.appendChild(lists);

  const side = el('aside', { class: 'files-side' });
  const source = el('section');
  source.appendChild(el('h2', null, copy.sourceLabel));
  source.appendChild(el('p', null, copy.source));
  side.appendChild(source);
  const using = el('section');
  using.appendChild(el('h2', null, copy.usingLabel));
  const how = el('p');
  const link = el('a', null, copy.howToGet);
  link.setAttribute('href', 'how-to-get-the-raw-data.html');
  how.appendChild(link);
  using.appendChild(how);
  using.appendChild(el('p', { class: 'hero-note' }, copy.independent));
  side.appendChild(using);
  page.appendChild(side);

  return page;
}
