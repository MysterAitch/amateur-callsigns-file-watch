// @ts-check
// v1 CLUB CALLSIGNS PAGE: how many callsigns the newest list marks as clubs',
// what the lists leave out about clubs, and what each list says. Rendered once,
// at deploy, by src/ci/build-v1-club-callsigns.ts, which also writes the CSV
// file; nothing here runs in the browser.

import { V1_COPY } from './copy.js';
import { dayInWords } from './day-in-words.js';
import { el } from './el.js';
import { sizeInWords } from './file-sections.js';
import { table } from './files-sections.js';
import { fill, inFigures, link, pageHead, sideSection, withLink } from './page-parts.js';

/** @typedef {{ status: string, count: number }} StatusCount */
/** @typedef {{ date: string, page: string }} Release */
/**
 * @typedef {object} ClubModel
 * @property {Release & { note: string | null, byStatus: StatusCount[], untyped: number, untypedAllocated: number }} newest  the newest whole list that marks clubs
 * @property {Release} clubsOnly
 * @property {Release | null} callbook
 * @property {{ letter: string, region: string }[]} letters  the regional letters that are for clubs
 * @property {(Release & { count: number })[]} lettered      the lists that have any, newest first
 * @property {(Release & { note: string | null, clubsOnly: boolean, count: number, byStatus: StatusCount[] })[]} marking  newest first
 * @property {(Release & { why: 'names-left-out' | 'no-type' | 'never-club' })[]} unmarked  newest first
 * @property {{ href: string, bytes: number, count: number }} file
 */

// How many lists show before the rest fold away.
const SHOWN = 6;

/** @param {StatusCount[]} counts @param {string} status */
const countOf = (counts, status) => counts.find((c) => c.status === status)?.count ?? 0;

/** @param {string} id @param {string} heading @param {(string | HTMLElement)[][]} paragraphs */
function gap(id, heading, ...paragraphs) {
  return el('section', { class: 'suffix-kind', id }, el('h3', null, heading), ...paragraphs.map((p) => el('p', null, ...p)));
}

/** @param {string} id @param {string} heading @param {string} lead @param {string[]} labels @param {(string | HTMLElement)[][]} rows */
function lists(id, heading, lead, labels, rows) {
  const section = el('section', { class: 'files-list club-lists', id }, el('h2', null, heading), el('p', null, lead), table(labels, rows.slice(0, SHOWN)));
  const rest = rows.slice(SHOWN);
  if (rest.length > 0) section.appendChild(el('details', { class: 'files-more' }, el('summary', null, fill(V1_COPY.clubPage.more, { count: inFigures(rest.length) })), table(labels, rest)));
  return section;
}

/** @param {ClubModel} model */
function gaps({ newest, clubsOnly, callbook, letters, lettered }) {
  const copy = V1_COPY.clubPage.gaps;
  const section = el('section', { class: 'files-list' }, el('h2', null, copy.label));
  const [only, ...others] = lettered;
  if (others.length > 0) throw new Error('club-callsigns: the page has words for one list with clubs’ letters, and there are more');
  const named = letters.map(({ letter, region }) => fill(copy.letter, { letter, region })).join(', ');
  section.appendChild(gap('no-letters', copy.lettersLabel,
    [`${copy.letters} `, ...(only === undefined ? [copy.lettersNone] : withLink(fill(copy.lettersOne, { date: dayInWords(only.date), count: inFigures(only.count) }), dayInWords(only.date), only.page))],
    [fill(copy.lettersAre, { letters: named })]));
  section.appendChild(gap('no-recent', copy.recentLabel, withLink(fill(copy.recent, { date: dayInWords(clubsOnly.date) }), dayInWords(clubsOnly.date), clubsOnly.page)));
  section.appendChild(gap('no-names', copy.namesLabel,
    callbook === null ? [copy.names] : [`${copy.names} `, ...withLink(fill(copy.namesCallbook, { date: dayInWords(callbook.date) }), dayInWords(callbook.date), callbook.page)],
    withLink(copy.namesContest, copy.namesContestLink, 'contest-callsigns.html')));
  if (newest.untyped > 0) {
    const date = dayInWords(newest.date);
    section.appendChild(gap('no-type', copy.typeLabel,
      [...withLink(fill(newest.untypedAllocated === 1 ? copy.typeOne : copy.type, { count: inFigures(newest.untyped), date, allocated: inFigures(newest.untypedAllocated) }), date, newest.page), ` ${copy.typeEffect}`]));
  }
  return section;
}

/**
 * The page's content below the site header.
 * @param {ClubModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.clubPage;
  const { newest, marking, unmarked, file } = model;
  const page = el('div', { class: 'file-page' });
  page.appendChild(pageHead([
    { label: V1_COPY.journeys.home, href: 'index.html' },
    { label: V1_COPY.filesPage.title, href: 'files.html' },
    { label: copy.title },
  ], copy.title));

  const body = el('div', { class: 'files-page' });
  const main = el('div', { class: 'files-lists' });
  const [allocated, reserved, available] = ['Allocated', 'Reserved', 'Available'].map((s) => countOf(newest.byStatus, s));
  const listNamed = fill(copy.listNamed, { date: dayInWords(newest.date) });
  main.appendChild(el('p', { class: 'files-count' },
    ...withLink(fill(allocated === 1 ? copy.countOne : copy.count, { count: inFigures(allocated), list: listNamed }), listNamed, newest.page),
    ` ${fill(copy.alsoMarked, { reserved: inFigures(reserved), reservedAre: reserved === 1 ? copy.is : copy.are, available: inFigures(available), availableAre: available === 1 ? copy.is : copy.are })}`));
  if (newest.note !== null) main.appendChild(el('p', { id: 'newest-lacks' }, `${newest.note} ${copy.tooLow}`));
  main.appendChild(el('ul', { class: 'file-get' }, el('li', null, link(file.href, fill(copy.all, { count: inFigures(file.count), size: sizeInWords(file.bytes) })))));
  main.appendChild(gaps(model));

  main.appendChild(lists('marked', copy.markedLabel, copy.marked, [copy.dated, copy.marks, copy.statuses], marking.map((l) => {
    const note = l.clubsOnly ? copy.clubsOnly : l.note;
    const dated = link(l.page, dayInWords(l.date));
    return [
      note === null ? dated : el('span', null, dated, ' ', el('span', { class: 'files-note' }, note)),
      inFigures(l.count),
      // Each in one piece, so a number is never parted from its status.
      el('span', null, ...l.byStatus.flatMap(({ status, count }, i) => [
        i === 0 ? '' : ' ',
        el('span', { class: 'of-status' }, `${fill(copy.ofStatus, { count: inFigures(count), status: status === '' ? copy.noStatus : status })}${i < l.byStatus.length - 1 ? ',' : ''}`),
      ])),
    ];
  })));
  main.appendChild(lists('unmarked', copy.unmarkedLabel, copy.unmarked, [copy.dated, copy.says], unmarked.map((l) => [link(l.page, dayInWords(l.date)), copy.why[l.why]])));
  body.appendChild(main);

  const side = el('aside', { class: 'files-side' });
  side.appendChild(sideSection(copy.readingLabel, copy.reading));
  side.appendChild(sideSection(copy.trendLabel, copy.trend));
  side.appendChild(sideSection(copy.lookUpLabel, copy.lookUp));
  body.appendChild(side);
  page.appendChild(body);
  return page;
}
