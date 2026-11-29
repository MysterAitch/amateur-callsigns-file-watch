// @ts-check
// How a publication is NAMED to a reader: its title, and its date.
//
// A publication's title and its vintage are separate archive fields, so every
// surface that cites one has to join them. A plain `${title} (${date})` reads
// badly for the titles that already end in a bracket - and most of the FOI
// register titles do - giving "Amateur callsigns register (Ofcom FOI disclosure
// log, March 2025) (2025-03-13)". Every BRACKETED join on this surface goes through
// here, so a title with a bracket of its own carries the date INSIDE that bracket.
// The copy templates that set a title and its vintage apart with a mark instead
// (the home page's publication marks, the dial's sighting tooltip) do not need it.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Whether the title already states this vintage in full: as the archive writes
 * it, or with the month spelled out ("26 March 2020"). Only a date is looked
 * for, so a bare year, which a title may hold for other reasons, is never taken
 * as stated; nor is a month where the title names one day of it, nor a date
 * inside a longer number ("11 March 2020" does not state 1 March). Other ways of
 * writing a date ("13 Jul 17", a quoted file name) are not recognised, and the
 * date is then added. No lookbehind: a browser without it would lose the page.
 * @param {string} title @param {string} vintage @returns {boolean}
 */
function statesVintage(title, vintage) {
  const parts = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(vintage);
  const month = parts === null ? undefined : MONTHS[Number(parts[2]) - 1];
  if (parts === null || month === undefined) return false;
  const [, year, , day] = parts;
  const words = day === undefined ? `${month} ${year}` : `${Number(day)} ${month} ${year}`;
  const before = day === undefined ? '(?:^|[^\\d\\s-]|[^\\d]\\s)' : '(?:^|[^\\d-])';
  return new RegExp(`${before}(?:${vintage}|${words})(?![\\d-])`).test(title);
}

/**
 * The text to write before and after a date that follows `title`, for a caller
 * whose date is an element of its own (a glossary popover). `before` + date +
 * `after` is one balanced bracket: the title's own where it ends in one, or a
 * new one.
 * @param {string} title
 * @returns {{ before: string, after: string }}
 */
export function bracketedDate(title) {
  const closed = title.trimEnd();
  return closed.endsWith(')')
    ? { before: `${closed.slice(0, -1)}; `, after: ')' }
    : { before: `${closed} (`, after: ')' };
}

/**
 * A publication with its vintage labelled as one, for a citation that names it
 * beside a claim; the bare title when it carries none.
 * @param {{ title: string, vintage: string | null }} dataset @returns {string}
 */
export function citedPublication({ title, vintage }) {
  if (vintage == null) return title;
  const { before, after } = bracketedDate(title);
  return `${before}vintage ${vintage}${after}`;
}

/**
 * A publication named in a sentence: its date is added only where the title
 * does not already state it in full, and a publication with none says so.
 * @param {{ title: string, vintage: string | null }} dataset @returns {string}
 */
export function publicationName({ title, vintage }) {
  if (vintage != null) return statesVintage(title, vintage) ? title : citedPublication({ title, vintage });
  const { before, after } = bracketedDate(title);
  return `${before}undated${after}`;
}
