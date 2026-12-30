// @ts-check
// A REFERENCE TO A FILE HELD, as every page shows one: a tag that links to
// the file's page, with a "?" beside it that opens the rest.
//
//   [ kind | title | date ] (!) (?)
//
// The kind is which of the two lists the file belongs to. The title is shown
// for a release on request only: a published list is named by its date alone.
// The date is the file's own. The tag is shaded like a button, with the kind
// a little darker, because a boxed word with no fill did not read as something
// to tap. A file the list of files marks as incomplete carries a warning, and
// the reason is in the detail.
//
// Titles of releases on request are long and alike (of 39, 15 share their
// first 30 characters with another), so the tag cuts the title short and the
// whole of it is in the detail, where it can be read in full.

import { V1_COPY } from './copy.js';
import { el } from './el.js';
import { releasePage } from './file-page-name.js';
import { fill, withoutHyphens } from './page-parts.js';
import { neutraliseDisallowedScheme } from './safe-url.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A file's date as the tag shows it: "12 Aug 2019", or "Sep 2016" for a file
 * dated to a month. Null for no date, or one written any other way.
 * @param {unknown} date
 * @returns {string | null}
 */
export function shortDate(date) {
  if (typeof date !== 'string') return null;
  const parts = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(date);
  if (parts === null) return null;
  const month = MONTHS[Number(parts[2]) - 1];
  if (month === undefined) return null;
  return parts[3] === undefined ? `${month} ${parts[1]}` : `${Number(parts[3])} ${month} ${parts[1]}`;
}

/**
 * How a file is known to be incomplete, in words, or null where it is not
 * known to be: published or released as a part of the list, or leaving out
 * records it should hold, and which ones where that is recorded. One answer a
 * file: a part is not then also faulted for what a part leaves out. Every
 * page's note and warning asks here, so they cannot disagree.
 *
 * Which part is said only of a release on request, whose scopeNotes the
 * archive holds to a phrase; a published list's may run to sentences.
 * @param {{ lane?: unknown, intendedComplete?: unknown, scopeNotes?: unknown, coverageNote?: unknown, leavesOut?: unknown }} file  as the list of files held gives it
 * @returns {string | null}
 */
export function incompleteNote(file) {
  const c = V1_COPY.filesPage;
  if (file.intendedComplete === false) {
    if (file.lane !== 'foi') return c.notePartial;
    const part = words(file.scopeNotes);
    return part === '' ? c.noteReleasedPartial : fill(c.noteReleasedPart, { what: part });
  }
  if (typeof file.coverageNote !== 'string' || file.coverageNote === '') return null;
  const { leavesOut } = file;
  const what = typeof leavesOut === 'object' && leavesOut !== null && 'what' in leavesOut ? leavesOut.what : null;
  return typeof what === 'string' && what !== '' ? c.noteLeavesOut.replace('{what}', () => what) : c.noteOmits;
}

/**
 * @typedef {object} FileRef
 * @property {string} page                       the file's page on this site
 * @property {'published' | 'onRequest'} kind    which list the file belongs to
 * @property {string | null} title               a release on request's title, without a trailing reference in brackets
 * @property {string} fullTitle                  the title as the list of files gives it
 * @property {string | null} date                the file's date as the tag shows it
 * @property {string | null} doubt               how the file is known to be incomplete, where it is (see incompleteNote)
 */

/** @param {unknown} value @returns {string} */
const words = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * What a reference to one release shows, from the release as the list of
 * files held gives it. Null where the release has no page here.
 * @param {{ lane?: unknown, entry?: unknown, title?: unknown, vintage?: unknown, intendedComplete?: unknown, scopeNotes?: unknown, coverageNote?: unknown, leavesOut?: unknown }} release
 * @returns {FileRef | null}
 */
export function fileRefOf(release) {
  const page = releasePage(release);
  if (page === null) return null;
  const kind = release.lane === 'open-data' ? 'published' : 'onRequest';
  const fullTitle = words(release.title);
  // A trailing bracket holds a reference number or where the file was found:
  // the first thing a short tag has no room for.
  const short = fullTitle.replace(/\s*\([^()]*\)$/, '');
  return {
    page,
    kind,
    title: kind === 'published' || short === '' ? null : short,
    fullTitle,
    date: shortDate(release.vintage),
    doubt: incompleteNote(release),
  };
}

/**
 * Finds the release a file is, as the event data names the file. The event
 * data's lane word is not the list's (see releasePageFinder, whose rule this
 * follows): the release is looked up in the list of files held. A file the
 * list does not hold, or one matching releases with different pages, is null.
 * @param {readonly { lane?: unknown, entry?: unknown }[]} held  the list of files held
 * @returns {(file: { lane?: unknown, key?: unknown }) => FileRef | null}
 */
export function fileRefFinder(held) {
  return (file) => {
    const { lane, key } = file;
    if (typeof lane !== 'string' || typeof key !== 'string') return null;
    /** @type {FileRef | null} */
    let found = null;
    for (const release of held) {
      if (release.entry !== key || typeof release.lane !== 'string' || withoutHyphens(release.lane) !== withoutHyphens(lane)) continue;
      const ref = fileRefOf(release);
      if (ref === null) return null;
      if (found !== null && found.page !== ref.page) return null;
      found ??= ref;
    }
    return found;
  };
}

/**
 * A reference to a file: the tag, a warning where the file is known to be
 * incomplete, and the "?" that opens its detail. A file with no page here is
 * its name in plain words.
 * @param {string} name                       what to call the file where it has no page
 * @param {FileRef | null | undefined} ref
 * @returns {string | HTMLElement}
 */
export function fileRefNode(name, ref) {
  if (ref == null) return name;
  const c = V1_COPY.fileRef;
  const wrap = el('span', { class: 'fileref-wrap' });

  const tag = el('a', { class: 'fileref', href: ref.page });
  // The spaces between the parts take no room in the tag, and keep the parts
  // apart wherever the tag is read as text: "FOI Call sign list 18 Aug 2023".
  tag.append(el('span', { class: 'fileref-kind' }, c[ref.kind]), ' ');
  if (ref.title !== null) tag.append(el('span', { class: 'fileref-title' }, ref.title), ' ');
  tag.appendChild(el('span', { class: 'fileref-date' }, ref.date ?? c.noDate));
  wrap.appendChild(tag);

  if (ref.doubt !== null) {
    const warn = el('span', { class: 'fileref-warn', role: 'img', 'aria-label': c.incomplete }, '!');
    wrap.appendChild(warn);
  }

  // The site's own popover (see glossary.js: any details.term is kept to one
  // open at a time, closed from outside, and held inside the viewport).
  const about = el('details', { class: 'term cue fileref-about' });
  const cue = el('summary', null, '?');
  cue.setAttribute('aria-label', c.about);
  about.appendChild(cue);
  const pop = el('div', { class: 'pop' });
  pop.setAttribute('role', 'tooltip');
  pop.appendChild(el('span', { class: 'fileref-name' }, ref.fullTitle === '' ? name : ref.fullTitle));
  const kindInWords = ref.kind === 'published' ? V1_COPY.filesPage.publishedLabel : V1_COPY.filesPage.onRequestLabel;
  pop.append((ref.date === null ? c.undated : c.dated).replace('{kind}', kindInWords).replace('{date}', ref.date ?? ''));
  // In the files page's own words for the same note. The archive's notes on
  // a file are written for whoever keeps it, and are not shown.
  if (ref.doubt !== null) pop.appendChild(el('span', { class: 'fileref-doubt' }, ref.doubt));
  pop.appendChild(el('a', { class: 'pop-more fileref-open', href: ref.page }, c.open));
  about.appendChild(pop);
  wrap.appendChild(about);
  return wrap;
}

/**
 * Makes every reference to a file under `root` lead to the file's page for
 * one callsign, where the page says what the file records for it (see
 * file-entry.js). Done once over a callsign's finished page, so a reference
 * drawn anywhere on it is covered without each place passing the callsign
 * along. A place that draws references again later, after that pass, must
 * call this on what it drew. A reference whose address already has a query
 * or points within a page is left as it is.
 *
 * A release's own page uses it too, for its links to the releases either
 * side, which are not drawn as references: it names them by `links`.
 * @param {ParentNode} root
 * @param {string} callsign  the key the callsign's record is held under
 * @param {string} [links]   which links lead to a file's page; every reference, unless given
 */
export function carryCallsign(root, callsign, links = 'a.fileref, a.fileref-open') {
  for (const a of root.querySelectorAll(links)) {
    const href = a.getAttribute('href');
    if (href === null || href === '' || href.includes('?') || href.includes('#')) continue;
    a.setAttribute('href', neutraliseDisallowedScheme(`${href}?c=${encodeURIComponent(callsign)}`));
  }
}
