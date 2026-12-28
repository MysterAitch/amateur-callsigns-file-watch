// @ts-check
// Dates as a reader sees them. A module of its own so that a page written at
// deploy can say a date without loading the callsign page's sections.

// A yyyy-mm introduction month rendered for readers ('2018-10' -> 'October
// 2018'). Falls back to the raw value on any unexpected shape, so a marker is
// never blank.
const SERIES_INTRO_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** @param {string} ym @returns {string} */
export function formatSeriesIntroMonth(ym) {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (m === null) return ym;
  const month = SERIES_INTRO_MONTHS[Number(m[2]) - 1];
  return month === undefined ? ym : `${month} ${m[1]}`;
}

// A yyyy-mm-dd day rendered for readers ('2018-10-18' -> '18 October 2018'),
// and a yyyy-mm month as its month and year. Anything else - a bare year, a
// month or day out of range, text - is shown exactly as given, never guessed at.
/** @param {string} day @returns {string} */
export function dayInWords(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (m === null) return formatSeriesIntroMonth(day);
  const month = SERIES_INTRO_MONTHS[Number(m[2]) - 1];
  const date = Number(m[3]);
  return month === undefined || date < 1 || date > 31 ? day : `${date} ${month} ${m[1]}`;
}
