// @ts-check
// How a publication is NAMED to a reader: its title, and its date.
//
// A publication's title and its vintage are separate archive fields, so every
// surface that cites one has to join them. A plain `${title} (${date})` reads
// badly for the titles that already end in a bracket - and most of the FOI
// register titles do - giving "Amateur callsigns register (Ofcom FOI disclosure
// log, March 2025) (2025-03-13)". Every join on this surface goes through here,
// so a title with a bracket of its own carries the date INSIDE that bracket.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The ways a title may state the whole of `vintage`: as the archive writes it,
 * or with the month spelled out. A title giving only the month of a vintage
 * known to the day does not state it, so the day is still shown.
 * @param {string} vintage  YYYY-MM-DD or YYYY-MM
 * @returns {string[]}
 */
function statedForms(vintage) {
  const parts = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(vintage);
  const month = parts === null ? undefined : MONTHS[Number(parts[2]) - 1];
  if (parts === null || month === undefined) return [vintage];
  const monthYear = `${month} ${parts[1]}`;
  return [vintage, parts[3] === undefined ? monthYear : `${Number(parts[3])} ${monthYear}`];
}

/**
 * Whether the title already states this vintage in full. A form is not read out
 * of a longer run of digits ("1 March 2020" is not stated by "11 March 2020").
 * @param {string} title @param {string} vintage @returns {boolean}
 */
function statesVintage(title, vintage) {
  return statedForms(vintage).some((form) => new RegExp(`(?<![\\d-])${form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d-])`).test(title));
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
  if (vintage != null && statesVintage(title, vintage)) return title;
  const { before, after } = bracketedDate(title);
  return `${before}${vintage ?? 'undated'}${after}`;
}
