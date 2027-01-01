// @ts-check
// WHAT EACH PUBLICATION SAYS OF ONE CALLSIGN, AS PARTS OF A LINE.
//
//   solid   they give it a status
//   dotted  they say less than that: one known to have missing rows lacks it,
//           one lists it and gives no status, or its own rows disagree
//   boxed   it is missing, and nothing held says why. The line is broken there
//
// A solid part means that neighbouring publications agree. It is not proof for
// every day between them.

/** @typedef {import('./callsign-sections.js').WhyNotListed} WhyNotListed */

/**
 * @typedef {object} LinePoint
 * @property {string} marker  the marks of a publication's datasets for the callsign: '.' where none lists it
 * @property {WhyNotListed | null} why  why it does not list the callsign, where it does not
 * @property {string | null} vintage
 * @property {string} title
 * @property {number} rows
 * @property {import('./file-ref.js').FileRef | null} ref
 * @property {string} [inferred]  the date it gives in the callsign's place
 */

/**
 * Neighbouring publications that say the same thing of a callsign.
 * @typedef {object} LinePart
 * @property {'solid' | 'dotted' | 'boxed'} drawn
 * @property {string} marker  what they say: a status, one of the other marks, or '.'
 * @property {LinePoint[]} points  oldest first
 */

// What a publication says, where its datasets say more than one thing. One
// release has a list of callsigns and a list of licences. An allocated callsign
// whose licence is live is what anybody would expect, so the two agree. So do a
// dataset with a status and one that gives none. Anything else is left as both.
/** @param {string} marker @returns {string} */
function settled(marker) {
  const given = [...marker].filter((mark) => mark !== '?' && mark !== '-').sort().join('');
  if (given === 'LO') return 'O';
  return given.length === 1 ? given : marker;
}

/** @param {string} marker @param {WhyNotListed | null} why @param {Record<string, string>} statuses @returns {LinePart['drawn']} */
function drawnAs(marker, why, statuses) {
  if (marker !== '.') return Object.hasOwn(statuses, marker) ? 'solid' : 'dotted';
  return why?.kind === 'gap' || why?.kind === 'otherForm' ? 'dotted' : 'boxed';
}

/**
 * @param {LinePoint[]} points  oldest first
 * @param {Record<string, string>} statuses  the manifest's name for each status mark
 * @returns {LinePart[]}
 */
export function publicationLine(points, statuses) {
  /** @type {LinePart[]} */
  const parts = [];
  for (const point of points) {
    const marker = settled(point.marker);
    const drawn = drawnAs(marker, point.why, statuses);
    const last = parts[parts.length - 1];
    // Being listed in another form is not the same as not being listed.
    if (last !== undefined && last.drawn === drawn && last.marker === marker && last.points[0].why?.form === point.why?.form) last.points.push(point);
    else parts.push({ drawn, marker, points: [point] });
  }
  return parts;
}

/**
 * The line as stretches of one status each, so that a status is named once for
 * as long as it goes on. A dotted part belongs to a stretch only where the same
 * status is on both sides of it: before the first status, after the last, or
 * between two that differ, nothing shows what the callsign had, and it is in a
 * stretch with no status. So is a box, which ends the stretch before it.
 * @param {LinePart[]} parts
 * @returns {{ status: string | null, parts: LinePart[] }[]}  each with its status mark
 */
export function stretchesOf(parts) {
  /** @type {{ status: string | null, parts: LinePart[] }[]} */
  const stretches = [];
  /** @type {LinePart[]} */
  let waiting = [];
  const settle = () => {
    if (waiting.length > 0) stretches.push({ status: null, parts: waiting });
    waiting = [];
  };
  for (const part of parts) {
    if (part.drawn === 'dotted') {
      waiting.push(part);
      continue;
    }
    const last = stretches[stretches.length - 1];
    if (part.drawn === 'solid' && last?.status === part.marker) {
      last.parts.push(...waiting, part);
      waiting = [];
      continue;
    }
    settle();
    stretches.push({ status: part.drawn === 'solid' ? part.marker : null, parts: [part] });
  }
  settle();
  return stretches;
}

/**
 * The reasons that more than one publication on the line lacks the callsign
 * for, each with those publications. Said once, under the line; a reason only
 * one of them has is said beside it.
 * @param {LinePart[]} parts
 * @returns {Map<string, LinePoint[]>}
 */
export function sharedReasons(parts) {
  /** @type {Map<string, LinePoint[]>} */
  const byReason = new Map();
  for (const point of parts.filter(({ drawn }) => drawn === 'dotted').flatMap(({ points }) => points)) {
    const note = point.why?.note;
    if (typeof note === 'string') byReason.set(note, [...(byReason.get(note) ?? []), point]);
  }
  return new Map([...byReason].filter(([, points]) => points.length > 1));
}
