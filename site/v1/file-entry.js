// @ts-check
// WHAT A RELEASE RECORDS FOR ONE CALLSIGN, on the release's own page. A page
// reached from a callsign's page carries that callsign in its address, and
// says here what each file of the release records for it.
//
// This is the site's reading of the files, taken from the same per-callsign
// data the callsign page reads: one mark for each file held. It is not a line
// of a file, and the page says so. No lines of any file are published here.

import { el } from './el.js';
import { V1_COPY } from './copy.js';
import { dayInWords } from './day-in-words.js';
import { releasePage } from './file-page-name.js';
import { incompleteNote } from './file-ref.js';
import { callsignHref, fill } from './page-parts.js';

// The longest cleaned callsign looked up from a page's address. Longer than
// any callsign held, so nothing real is refused, and short enough that a
// crafted address cannot put a sentence of its own choosing in the heading.
// The same figure as the callsign page's QUERY_DISPLAY_MAX; a test holds the
// two together.
export const ENTRY_CALLSIGN_MAX = 24;

/**
 * A file's mark for a callsign, in words: one of the marks every file can
 * give (not listed, listed with no status column, and so on), else the
 * publisher's status the mark stands for, else the mark itself, named as one
 * this site has no words for.
 * @param {string} marker
 * @param {Record<string, string>} statuses  the publisher's statuses, by mark
 * @returns {string}
 */
export function markInWords(marker, statuses) {
  const c = V1_COPY.callsign.files;
  const markers = /** @type {Record<string, string>} */ (c.markers);
  if (Object.hasOwn(markers, marker)) return markers[marker];
  if (Object.hasOwn(statuses, marker)) return `${statuses[marker]}.`;
  return fill(c.unnamedStatus, { marker });
}

/**
 * What one file of a release records for a callsign.
 * @typedef {object} FileEntry
 * @property {string} title
 * @property {string} marker                    the file's mark for the callsign
 * @property {string | null} note               how the file is known to be incomplete, where it is
 * @property {string} [inferred]                the date the file gives in the callsign's place, where it does
 * @property {string} [form]                    the form the mark is for, where the file has the callsign only with or only without a regional letter
 */

/**
 * The files of the release a page is for, each with its mark for a callsign.
 *
 * A callsign's history has one character for each file held, in the order of
 * the list of files. Null when that cannot be relied on: the history is not
 * the list's length, so which file a character belongs to is not known; or
 * the page is of no release in the list. A callsign in no file at all has no
 * history, and every file's mark is then "not listed".
 * @param {string} pageName  the page's own file name
 * @param {ReadonlyArray<{ lane?: unknown, entry?: unknown, file?: unknown, title?: unknown, intendedComplete?: unknown, coverageNote?: unknown, leavesOut?: unknown }>} datasets  the list of files held
 * @param {string | null} history  the callsign's history; null when it is in no file
 * @param {ReadonlyArray<readonly [number, string]>} [inferred]  the files that give a date in the callsign's place, by position, and that date
 * @param {ReadonlyMap<number, { form: string, marker: string }>} [otherForms]  the files that have the callsign only in another form, by position, with that form and its mark
 * @returns {FileEntry[] | null}
 */
export function entriesFor(pageName, datasets, history, inferred = [], otherForms = new Map()) {
  const dates = new Map(inferred);
  if (history !== null && history.length !== datasets.length) return null;
  /** @type {(FileEntry & { fileName: string | null })[]} */
  const entries = [];
  datasets.forEach((file, at) => {
    // A release whose name makes no page is passed over, not failed on: it
    // is some other release's fault, and this page's own files are sound.
    if (releasePage(file) !== pageName) return;
    entries.push({
      title: typeof file.title === 'string' ? file.title : '',
      fileName: typeof file.file === 'string' ? file.file : null,
      marker: history === null ? '.' : history.charAt(at),
      note: incompleteNote(file),
      inferred: dates.get(at),
      ...otherForms.get(at),
    });
  });
  if (entries.length === 0) return null;
  // The sheets of one release mostly share the release's title. Where the
  // titles do not tell the files apart, each is called by its sheet; and
  // where that does not either, by its file name.
  /** @param {(string | null)[]} names */
  const tellApart = (names) => !names.includes(null) && new Set(names).size === names.length;
  const titles = entries.map((entry) => entry.title);
  const sheets = entries.map(({ fileName }) => (fileName === null ? null : sheetName(fileName)));
  const chosen = tellApart(titles) ? titles : tellApart(sheets) ? sheets : null;
  return entries.map(({ fileName, ...entry }, i) => ({ ...entry, title: chosen?.[i] ?? (fileName === null ? entry.title : fileNameInWords(fileName)) }));
}

/**
 * The sheet a file was made from, where its name ends in one:
 * "normalised--sheet-1-foundation.csv" is "Sheet 1 (Foundation)".
 * @param {string} fileName
 * @returns {string | null}
 */
export function sheetName(fileName) {
  const [, number, name] = /\bsheet (\d+)(?: (.+))?$/.exec(fileNameInWords(fileName)) ?? [];
  if (number === undefined) return null;
  const { sheet, namedSheet } = V1_COPY.filePage;
  return name === undefined ? fill(sheet, { number }) : fill(namedSheet, { number, name: name.charAt(0).toUpperCase() + name.slice(1) });
}

/**
 * A held file's name as words: without the mark of a file this site
 * normalised, without its extension, and with spaces for its hyphens.
 * "normalised--sheet-1-foundation.csv" is "sheet 1 foundation".
 * @param {string} fileName
 * @returns {string}
 */
export function fileNameInWords(fileName) {
  return fileName.replace(/^normalised--/, '').replace(/\.[A-Za-z0-9]+$/, '').replace(/-+/g, ' ').trim();
}

/**
 * @param {FileEntry} entry
 * @param {Record<string, string>} statuses
 * @returns {string}
 */
function says(entry, statuses) {
  const said = markInWords(entry.marker, statuses);
  if (entry.form !== undefined) return fill(V1_COPY.filePage.entryOtherForm, { form: entry.form, says: said });
  if (entry.inferred !== undefined) return `${said} ${fill(V1_COPY.filePage.entryInferred, { form: entry.inferred })}`;
  // Not being listed in a file known to be incomplete says little, so the
  // reader is told. A file that does list the callsign is not faulted for it.
  if (entry.marker !== '.' || entry.note === null) return said;
  return `${said} ${entry.note}`;
}

/**
 * A date a release gives for a callsign, in words.
 * @typedef {{ label: string, day: string }} EntryDate
 */

/**
 * The dates a release gives for a callsign, from the callsign's dates as
 * every file held gives them: licensing dates, then any Ofcom has not
 * explained, then the record's own, as the callsign's page has them. Dates
 * are kept by release, so for one of several files which gave a date is not
 * known. Throws on a kind of date this site has no name for.
 * @param {string} pageName  the page's own file name
 * @param {Pick<import('../callsign-events.js').StripModel, 'licensing' | 'stated' | 'bookkeeping'>} strip
 * @param {(file: import('../callsign-events.js').EventDataset) => string | null} pageOf  the page of the release a file is
 * @returns {EntryDate[]}
 */
export function datesFor(pageName, strip, pageOf) {
  /** @type {Record<string, string>} */
  const names = {
    ...V1_COPY.callsign.dates.kinds,
    'licence-original-start': V1_COPY.filePage.entryStartDate,
    'licence-version-original-start': V1_COPY.filePage.entryStartDate,
  };
  return [...strip.licensing, ...strip.stated, ...strip.bookkeeping]
    .filter((line) => line.assertedBy.some(({ dataset }) => pageOf(dataset) === pageName))
    .map((line) => {
      if (!Object.hasOwn(names, line.kindId)) throw new Error(`no name for the date "${line.kindId}"`);
      return { label: names[line.kindId], day: dayInWords(line.day) };
    });
}

/**
 * @param {string} callsign  cleaned
 * @param {FileEntry[] | null} entries  null when it could not be read (see entriesFor)
 * @param {Record<string, string>} statuses
 * @param {EntryDate[] | null} [dates]  null when they could not be read; none found is not said, because a row whose callsign a spreadsheet changed may have some
 * @returns {HTMLElement}
 */
export function renderEntry(callsign, entries, statuses, dates = []) {
  const copy = V1_COPY.filePage;
  const section = el('section', { class: 'file-entry' });
  if (entries === null) {
    section.appendChild(el('p', { class: 'note' }, fill(copy.entryUnchecked, { callsign })));
    return section;
  }
  section.appendChild(el('h2', null, fill(copy.entryHeading, { callsign })));
  if (entries.length === 1) {
    section.appendChild(el('p', { class: 'file-entry-says' }, says(entries[0], statuses)));
  } else {
    const list = el('ul', { class: 'file-entry-files' });
    for (const entry of entries) list.appendChild(el('li', null, fill(copy.entryLine, { title: entry.title, says: says(entry, statuses) })));
    section.appendChild(list);
  }
  if (dates === null) {
    section.appendChild(el('p', { class: 'file-entry-dates-label' }, copy.entryDatesUnchecked));
  } else if (dates.length > 0) {
    section.appendChild(el('p', { class: 'file-entry-dates-label' }, copy.entryDates));
    const list = el('ul', { class: 'file-entry-dates' });
    for (const { label, day } of dates) list.appendChild(el('li', null, fill(copy.entryDate, { label, day })));
    section.appendChild(list);
  }
  section.appendChild(el('p', { class: 'note file-entry-reading' }, copy.entryReading));
  const back = el('p', { class: 'file-entry-back' });
  const [before, after] = copy.entryBack.split('{callsign}');
  back.appendChild(el('a', { href: callsignHref(callsign) }, before, el('span', { class: 'cs' }, callsign), after));
  section.appendChild(back);
  return section;
}
