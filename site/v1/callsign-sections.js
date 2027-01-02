// @ts-check
// v1 CALLSIGN SECTION REGISTRY (issue #921): the per-callsign page as a config
// array of section ids resolved against a registry of
// { id, mount(host, model) }. renderCallsignSections
// appends one <section data-section="id"> per entry in CALLSIGN_SECTION_ORDER
// and mounts each section's live DOM, throwing on any id with no registered
// mount.
//
// This module is deliberately free of any shared-module import: it renders a
// resolved MODEL. The shared pure data functions (latestSummary / seenSummary /
// anatomyFigureParts / twinConflict / stripModel) are reused by INJECTION —
// buildCallsignModel takes them as arguments — so the orchestrator
// (site/v1/callsign-page.js) can supply the real shared modules it loads at
// runtime, while the tests inject the same real functions over a fixture shard.
// Every data-derived value is written with textContent, never innerHTML.
//
// THE DIAL is the signature element: a two-track bitemporal panel ported from
// the green-field mockup into B-light tokens. Event-time markers ride the upper
// scale (teal, primary); per-publication assertion sightings ride the lower
// scale (grey, calibration). Findings render VERBATIM from the event shard's
// f entries, never a bare rule badge. The series-introduction context marker
// renders when meta.json supplies a seriesIntro entry for this record's series,
// and is omitted otherwise. Each event carries its assertion-time provenance
// (asserted-by), the cross-vintage disagreements are surfaced with both camps
// (resolved nowhere, #467), and bookkeeping-only records keep the event/
// bookkeeping distinction rather than reading as no evidence at all.

import { CAVEAT_SOURCES, OFCOM_LETTERS, V1_COPY } from './copy.js';
import { dayInWords, formatSeriesIntroMonth } from './day-in-words.js';
import { el } from './el.js';
import { carryCallsign, fileRefFinder, fileRefNode, fileRefOf, incompleteNote } from './file-ref.js';
import { markInWords } from './file-entry.js';
import { inlineTerm, provenanceChip, termCue } from './glossary.js';
import { callsignHref, callsignLink, fill as fillTemplate, inFigures, link, seriesHref, seriesName, withLink } from './page-parts.js';
import { citedPublication, publicationName } from './publication-name.js';
import { publicationLine, sharedReasons, stretchesOf } from './publication-line.js';
import { publicationsOf } from './publications.js';
import { mountSuffixSeries } from './suffix-series.js';

// A section's title, a level-two heading beneath the callsign's level-one
// heading (the shell's section-label rule, in shell.css).
/** @param {string} text @returns {HTMLElement} */
const sectionLabel = (text) => el('h2', { class: 'lbl' }, text);

// ---------------------------------------------------------------------------
// Pure model shaping.

/**
 * @typedef {object} AssertedBy
 * @property {string} title    the asserting dataset's friendly, reader-recognisable name (issue #954: never the raw archive key)
 * @property {string} href     its dataset entry page (not linked by the v1 surface)
 * @property {string | null} vintage  its assertion-time vintage
 * @property {number} nrows    how many rows in that dataset assert the line
 * @property {string} [key]    the raw archive dataset key (issue #954): secondary detail carried in a tooltip, never the primary label
 * @property {import('./file-ref.js').FileRef | null} [ref]  the file as a reference shows it, where it has a page on this site (see file-ref.js); `href` is never linked
 * @property {string} [inferred]  the date this file gives in the callsign's place, where it does
 * @property {string} [form]  the other form this file lists the callsign in, where it has only that
 */

/**
 * @typedef {object} DialEvent
 * @property {string} day     event-time day (YYYY-MM-DD)
 * @property {string} label
 * @property {string} [kindId]  the authored event-kind id (e.g. 'licence-issued'),
 *                            carried so the rail can recognise the agreeing origin
 *                            shape by kind rather than by matching label prose.
 * @property {boolean} state  whether this event is itself a state marker. The
 *                            current-state terminus is derived from the record's
 *                            status as a dedicated node, so licensing events
 *                            carry false.
 * @property {boolean} [disputed]  set when a held vintage asserts a competing date
 *                            for this event's kind; the dial and rail then render
 *                            every distinct claim with the visibly-disputed
 *                            treatment (issue #921).
 * @property {AssertedBy[]} assertedBy  the assertion-time provenance for this event
 */

/**
 * @typedef {object} DialBookkeeping  a date that is not a licensing event: a record-keeping one, or the issued date of a licence version
 * @property {string} day     event-time day (YYYY-MM-DD)
 * @property {string} label
 * @property {string} [kindId]
 * @property {AssertedBy[]} assertedBy
 */

/**
 * @typedef {object} DialDisagreement
 * @property {string} kindLabel
 * @property {string} [kindId]  the disagreeing kind's authored id, resolved from the
 *                            matching event so a disputed marker carries the kind tint
 * @property {{ day: string, datasets: { title: string, href: string, vintage: string | null, ref?: import('./file-ref.js').FileRef | null }[] }[]} camps every camp kept, resolved nowhere (#467)
 */

/**
 * @typedef {object} DialSighting
 * @property {string} vintage  assertion-time vintage (YYYY-MM-DD or YYYY-MM)
 * @property {string} [title]  the publication that recorded the sighting, carried
 *                            so each pip's tooltip can name it (issue #921, A2)
 * @property {import('./file-ref.js').FileRef | null} [ref]  the file as a reference shows it, where it has a page on this site
 * @property {string} [inferred]  the date this file gives in the callsign's place, where it does
 * @property {string} [form]  the other form this file lists the callsign in, where it has only that
 */

/**
 * @typedef {object} DialFinding
 * @property {string} statement  the engine's own sentence, verbatim
 * @property {string[]} caveats  short caveat labels
 */

/**
 * @typedef {object} TwinView
 * @property {string} label   the classification of the twin-row conflict (never a verdict)
 * @property {string | null} snapshotVintage
 * @property {boolean} normalitySplit
 * @property {{ raw: string, normal: boolean, status: string, modified: string }[]} variants
 * @property {{ kind: 'ordered' | 'tied' | 'partial' | 'none', newestRaw: string | null, newestModified: string | null }} recency
 */

/**
 * @typedef {object} CallsignModel
 * @property {string} key
 * @property {string} cleaned  the cleaned form typed/looked up
 * @property {boolean} found
 * @property {boolean} viaRendering  true when a regional rendering resolved to the register's core record
 * @property {boolean} [ownHeld]  the form looked up has a record too, whichever one is shown
 * @property {{ statuses: string[], products: string[], types: string[], dataset: { title: string, vintage: string | null, href: string, lane?: string, entry?: string } } | null} latest
 * @property {{ first: { vintage: string | null } | null, last: { vintage: string | null } | null, present: number, registerPresent: number } | null} seen
 * @property {AnatomyPart[] | null} anatomy
 * @property {{ events: DialEvent[], sightings: DialSighting[], findings: DialFinding[], bookkeeping: DialBookkeeping[], disagreements: DialDisagreement[], hasEvents: boolean, hasBookkeeping: boolean }} dial
 * @property {TwinView | null} twin  the twin-row conflict annotation (issue #633), or null
 * @property {{ vintage: string | null, rows: { raw: string, status: string }[] } | null} [sameKeyRows]  rows of the latest register that clean to this key more than once without a status conflict
 * @property {'fresh' | 'carried' | 'coincident' | 'neutral'} carriedOrigin  how this record's licence-chain origin reads against its series introduction
 * @property {string | null} series  e.g. 'M7' (from parsed anatomy prefix)
 * @property {string | null} seriesIntro  the series' introduction month (yyyy-mm), from meta.json's seriesIntro, or null when not recorded
 * @property {AssertedBy | null} seriesIntroSource  the citation for the series-introduction reference data (issue #954), from meta.json's seriesIntroSource, or null when not carried
 * @property {StatusCurrency} currency  where the held status came from, against the newest register list held
 * @property {LookupInput | null} [input]  what was typed and looked up, when the orchestrator supplies it
 * @property {FileListing | null} [files]  which held files list the callsign
 * @property {string | null} [filesProblem]  why that listing could not be built, when it could not
 * @property {NotedThing[]} [noted]  what was noted about the record when its rows were read, in the order recorded, less what is said on the parts (notesOnParts)
 * @property {DamagedEntry | null} [damaged]  where the entry is no callsign
 * @property {string[]} [answerCaveats]  what was noted that changes how the answer reads, said beside it
 * @property {string | null} [seriesNote]  that the table of prefixes does not list this callsign's series, where that was noted
 * @property {FormNote[]} [formNotes]  what kind of thing this is, where the page can tell: on a miss, from the typed text; on a held record, for a visitor's callsign, a GB one, or one with the form of a contest callsign
 * @property {{ series: string, level: string, status: string } | null} [typedSeries]  on a miss, what the table of prefixes says of the typed callsign's series, when it lists it
 * @property {string | null} [listedSeries]  this callsign's series, where the table of prefixes lists it
 * @property {TypedPieces} [typedPieces]  on a miss, what the typed text is made of
 * @property {string[]} [amongWords]  on a miss, the callsigns entered among other words
 * @property {LookalikeCallsign[]} [lookalikes]  on a miss, the callsigns held that look like what was entered
 * @property {string[] | null} [withSuffix]  on a miss, the callsigns held with what was entered as their suffix; null where it is not one, or that could not be read
 * @property {import('./suffix-series.js').SuffixSeries | null} [suffixSeries]  on a miss, a suffix of three letters in every series; null where it is not one, or that could not be read
 * @property {boolean} [suffixWithheld]  on a miss, what was entered is a suffix on the list of withheld ones
 * @property {string | null} [startOf]  on a miss, the series whose callsigns start with what was entered
 * @property {NonNullable<LetterMeaning['more']>[]} [letterAsides]  on a miss, what is recorded of the second letter of each callsign in a longer text; where the text is the callsign alone, its parts say it
 * @property {ContestListing | null} [contestListing]  on a miss, what the contest table says of a contest-shaped callsign it lists
 * @property {DatedEntry[] | null} [contestDates]  on a miss, what the held copies of the contest table date of a contest-shaped callsign, or of the contest callsigns listed against any other
 * @property {DatedEntry[] | null} [contestLicensee]  on a held record, the same of the contest callsigns listed against it
 * @property {number} [contestCopies]  on a held record, how many copies of the contest table are held; none is said of a contest callsign, which the table lists as itself
 * @property {LetterMeaning | null} [typedLetter]what the middle letter of the callsign as typed means, when it has one and the data carries the table that says
 */

/**
 * One thing noted about a record: a flag from the build's parse, in words.
 * @typedef {object} NotedThing
 * @property {string} id  the flag's token (reference-data/flags.md)
 * @property {string} label  the flag in plain words, or its token when there is no wording for it
 * @property {string} text  what it means and does not mean; empty when there is no wording for it
 */

/**
 * One thing said about the kind of text that was typed.
 * @typedef {object} FormNote
 * @property {string} [lead]  what is known of this very callsign, set above the text where there is anything
 * @property {string} text
 * @property {string} [holder]  who the international table gives the prefix to, as a paragraph of its own
 * @property {{ label: string, href: string }[]} links  each to a page of this site, for reading more
 */

/** @typedef {NonNullable<import('../callsign.js').ShardManifest['temporaryLetters']>} TemporaryLetters */

/**
 * What the letter between a callsign's country letter and its digit means,
 * by the table of regional letters the data carries; null when the data
 * carries no such table, so nothing is claimed either way. A letter the table
 * does not list is said to be unlisted, never given a place: letters used for
 * a time are not in the table, and a guess would state a place as fact.
 * An unlisted letter that the data's table of letters used for a time does
 * name is still unlisted, and is said to be; what that table's sources record
 * of it is added.
 * @param {string} letter
 * @param {Record<string, { region: string, scope: string }> | undefined} table
 * @param {TemporaryLetters | undefined} temporary
 * @returns {LetterMeaning | null}
 */
function regionalLetterMeaning(letter, table, temporary) {
  if (table === undefined || letter === '') return null;
  const c = V1_COPY.callsign.regionalLetter;
  if (!Object.hasOwn(table, letter)) {
    const text = fillTemplate(c.unlisted, { letter });
    if (temporary === undefined || !Object.hasOwn(temporary, letter)) return { listed: false, text };
    // One sentence for each occasion, in the table's order. A notice the page
    // has no words for is left unsaid, as one the sources do not state is.
    const uses = temporary[letter].map((use) => fillTemplate(c.usedForATime, {
      recordedBy: use.recordedBy,
      scope: use.scope === undefined || use.scope === '' ? '' : ` ${use.scope}`,
      period: use.period,
      occasion: use.occasion,
      notice: Object.hasOwn(c.usedForATimeNotice, use.notice) ? c.usedForATimeNotice[/** @type {keyof typeof c.usedForATimeNotice} */ (use.notice)] : '',
    }));
    // What the letter is not is the whole of its meaning; what is known of
    // its use for a time is an elaboration, shown apart (letterAside).
    return { listed: false, text: fillTemplate(c.unlistedButUsedForATime, { letter }), more: { lead: fillTemplate(temporary[letter].some((use) => use.scope !== undefined && use.scope !== '') ? c.usedForATimeLeadScoped : c.usedForATimeLead, { letter }), uses, close: c.usedForATimeNotThisCallsign } };
  }
  const { region, scope } = table[letter];
  return { listed: true, text: fillTemplate(scope === 'full-club-only' ? c.club : c.all, { letter, region }) };
}

/**
 * The anatomy to draw for a callsign's text, with its middle letter's meaning
 * filled in from the table where the table can say.
 * @param {string} text  the callsign as its parts spell it
 * @param {{ pre?: string, rsl?: string, sfx?: string, ps?: string }} parts
 * @param {typeof import('../callsign.js').anatomyFigureParts} anatomyFigureParts
 * @param {Record<string, { region: string, scope: string }> | undefined} table
 * @param {TemporaryLetters | undefined} temporary
 * @returns {AnatomyPart[] | null}
 */
function anatomyOf(text, parts, anatomyFigureParts, table, temporary) {
  const figure = anatomyFigureParts(text, parts);
  if (figure === null) return null;
  const c = V1_COPY.callsign.regionalLetter;
  return figure.map((p) => {
    if (p.token !== 'rsl') {
      const words = V1_COPY.callsign.anatomyParts;
      return { chars: p.chars, name: p.name, meaning: Object.hasOwn(words, p.token) ? words[/** @type {keyof typeof words} */ (p.token)] : p.meaning, token: p.token };
    }
    // The build and the browser both take ANY letter in this place, so the
    // letter is called regional only where the table lists it. Unlisted, or
    // with no table to ask, it is named for where it sits and nothing more.
    const letter = regionalLetterMeaning(p.chars, table, temporary);
    if (letter !== null && letter.listed) return { chars: p.chars, name: p.name, meaning: letter.text, token: 'rsl' };
    if (letter === null) return { chars: p.chars, name: c.plainName, meaning: c.unknown, token: 'rsl' };
    // The sentence uses the glossary's term, so the glossary's cue follows it.
    return { chars: p.chars, name: c.plainName, meaning: letter.text, token: 'rsl', cue: 'rsl', more: letter.more };
  });
}

/**
 * What a letter in the regional letter's place means, and - for a letter our
 * table of letters used for a time names - the elaboration shown apart from
 * it: a lead sentence, one sentence for each occasion, and a closing one.
 * @typedef {{ listed: boolean, text: string, more?: { lead: string, uses: string[], close: string } }} LetterMeaning
 * @typedef {{ chars: string, name: string, meaning: string, token?: string, cue?: 'rsl', more?: LetterMeaning['more'], notes?: PartNote[] }} AnatomyPart  `token` is which part of the diagram it is; `notes` are things noted about this very part (notesOnParts)
 * @typedef {{ text: string, more?: { href: string, label: string } }} PartNote  `more` is where this site lists what the note goes by
 */

const START_LATER = 'forbidden-suffix-issued-after-first-known-list';

const ABBREVIATIONS = new Map(Object.entries(V1_COPY.callsign.partNotes.abbreviationMeanings));

/**
 * What is known of why Ofcom withholds a suffix that is on our list of them.
 * @param {string} suffix
 * @returns {string}
 */
export function whyWithheld(suffix) {
  const c = V1_COPY.callsign.partNotes.suffixWhy;
  const meaning = ABBREVIATIONS.get(suffix);
  if (/^Q[A-Z]{2}$/.test(suffix)) return c.qCode;
  if (suffix === 'SOS') return fillTemplate(c.signal, { suffix });
  if (meaning !== undefined) return fillTemplate(c.abbreviation, { suffix, meaning });
  return /^Z[A-Z]{2}$/.test(suffix) ? c.z : fillTemplate(c.unknown, { suffix });
}

/** @param {string} suffix @param {boolean} [startsLater]  the licence starts later than the suffix was first known to be withheld */
const withheldNote = (suffix, startsLater = false) => {
  const c = V1_COPY.callsign.partNotes;
  return `${fillTemplate(startsLater ? c.suffixWithheldStartLater : c.suffixWithheld, { suffix })} ${whyWithheld(suffix)}`;
};

/**
 * What was noted about a callsign's own letters, said on the part it is
 * about and nowhere else. A flag is taken here only when the diagram has the
 * part to say it on; one that is not taken stays in the list of things noted,
 * so nothing noted is ever dropped. That an unlisted letter is unlisted is
 * what its tile already says, so that flag adds no words.
 * @param {AnatomyPart[] | null} anatomy
 * @param {string[]} flags
 * @param {string} series  the prefix series (G9), for the one note that names it
 * @returns {{ anatomy: AnatomyPart[] | null, seriesNote: string | null, rest: string[] }}
 */
function notesOnParts(anatomy, flags, series) {
  if (anatomy === null) return { anatomy, seriesNote: null, rest: flags };
  const c = V1_COPY.callsign.partNotes;
  const letter = anatomy.find((part) => part.token === 'rsl');
  const suffix = anatomy.find((part) => part.token === 'suffix');
  /** @type {Map<AnatomyPart, PartNote[]>} */
  const said = new Map();
  /** @param {AnatomyPart} part @param {string} text @param {PartNote['more']} [more] */
  const say = (part, text, more) => { said.set(part, [...(said.get(part) ?? []), { text, more }]); };
  const allWithheld = { href: 'withheld-suffixes.html', label: c.suffixWithheldMore };
  /** @type {string | null} */
  let seriesNote = null;
  /** @type {string[]} */
  const rest = [];
  for (const flag of flags) {
    if (flag === 'unknown-rsl' && letter !== undefined && letter.cue === 'rsl') continue;
    if (flag === 'unknown-prefix-series' && series !== '') seriesNote = fillTemplate(c.seriesUnlisted, { series });
    else if (flag === 'rsl-in-register' && letter !== undefined) say(letter, c.letterShown);
    // A start noted as later than the withholding is said with the
    // withholding, as one observation: apart, one line said the list is
    // "not about a callsign already held" while the other questioned that.
    else if (flag === 'forbidden-suffix' && suffix !== undefined) say(suffix, withheldNote(suffix.chars, flags.includes(START_LATER)), allWithheld);
    else if (flag === START_LATER && suffix !== undefined) { if (!flags.includes('forbidden-suffix')) say(suffix, withheldNote(suffix.chars, true), allWithheld); }
    else if (flag === 'suffix-length-abnormal' && suffix !== undefined) say(suffix, fillTemplate(suffix.chars.length === 1 ? c.suffixLengthOne : c.suffixLength, { suffix: suffix.chars, count: String(suffix.chars.length) }));
    else rest.push(flag);
  }
  return { anatomy: anatomy.map((part) => (said.has(part) ? { ...part, notes: said.get(part) } : part)), seriesNote, rest };
}

// The elaboration on a letter used for a time, as an aside: it is worth
// knowing and is not what the letter means for this callsign.
/** @param {NonNullable<LetterMeaning['more']>} more @returns {HTMLElement} */
function letterAside(more) {
  const body = el('div', { class: 'letter-used-for-a-time' });
  body.appendChild(el('p', null, more.lead));
  const list = el('ul');
  for (const use of more.uses) list.appendChild(el('li', null, use));
  body.appendChild(list);
  body.appendChild(el('p', null, more.close));
  // Where this site lists such letters with their sources: for reading
  // more, not a way onward from this page's answer.
  const further = el('p', { class: 'good-to-know-more' });
  further.appendChild(link('anatomy.html#special', V1_COPY.callsign.regionalLetter.usedForATimeMore));
  body.appendChild(further);
  return goodToKnow(body);
}

/**
 * What a typed text is made of. Each piece is found whatever else is typed
 * around it: a page that settles on one of them leaves the others unsaid.
 * @typedef {object} TypedPieces
 * @property {{ text: string, suffix: string, uses: NonNullable<import('../callsign.js').ShardManifest['temporarySuffixes']>[string] | null }[]} additions  each suffix after the callsign, in the order typed: the text up to and including it, and what the data's table of suffixes used for a time records of it, when it names it
 * @property {string[]} callsigns  the UK callsigns in it: the whole text, where that is one
 * @property {string | null} visitorHome  the home callsign, where the text has the form of a visitor's (M/9A2PIZ)
 * @property {string | null} visitorRest  what follows the slash of a visitor's form, where that is no callsign
 * @property {string | null} prefix  what is written before the one callsign and its slash (the F of F/M7TEE)
 * @property {boolean} slashed  something other than such a suffix is across a slash from the callsign
 * @property {string[]} onward  what to look up in place of the text
 * @property {string | null} abroad  the callsign, where it has the form of one that is not from the UK (F99ZZZ)
 */

// A prefix as other countries' callsigns have it - one or two letters, or a
// number and one or two letters, or a letter and a number - then a number of any
// length, and then letters. Not one that opens as UK callsigns do.
const ABROAD = /^(?![GM2])(?:[A-Z]{1,2}|[0-9][A-Z]{1,2}|[A-Z][0-9])[0-9]+[A-Z]+$/;

/**
 * @param {string} cleaned
 * @param {import('../callsign.js').ShardManifest['temporarySuffixes']} temporarySuffixes
 * @param {((value: string) => { pre: string, rsl: string, sfx: string } | null) | undefined} callsignParts
 * @returns {TypedPieces}
 */
export function typedPiecesOf(cleaned, temporarySuffixes, callsignParts) {
  /** @type {TypedPieces['additions']} */
  const additions = [];
  let rest = cleaned;
  for (;;) {
    const used = temporarySuffixOf(rest, temporarySuffixes);
    const split = used ?? operatingSuffixOf(rest);
    if (split === null) break;
    // Typed twice, a suffix is still one thing to say.
    if (!additions.some((a) => a.suffix === split.suffix)) additions.unshift({ text: rest, suffix: split.suffix, uses: used?.uses ?? null });
    rest = split.base;
  }
  // GB callsigns are UK ones outside the letter, digit, and suffix shape.
  const isCallsign = (/** @type {string} */ piece) => /^GB\d[A-Z0-9]*$/.test(piece) || (callsignParts !== undefined && callsignParts(piece) !== null);
  const pieces = rest.split('/');
  if (pieces.length === 1) return { additions, callsigns: isCallsign(rest) ? [rest] : [], visitorHome: null, visitorRest: null, prefix: null, slashed: false, onward: additions.length > 0 ? [rest] : [], abroad: ABROAD.test(rest) ? rest : null };
  const callsigns = [...new Set(pieces.filter(isCallsign))];
  if (/^M[A-Z]?$/.test(pieces[0]) && (pieces.length === 2 || callsigns.length === 0)) {
    // The build's own test of a home callsign, as a held one is read by it.
    const home = pieces.slice(1).join('/');
    const usual = /^[A-Z0-9]{3,}$/.test(home) && lookupShape(home) === 'callsign' && !/^[01]/.test(home);
    // The files hold such callsigns whole, so what is left is offered as one.
    return { additions, callsigns, visitorHome: usual ? home : null, visitorRest: usual || home === '' ? null : home, prefix: null, slashed: false, onward: additions.length > 0 ? [rest, ...callsigns] : callsigns, abroad: null };
  }
  const prefix = pieces.length === 2 && callsigns.length === 1 && pieces[1] === callsigns[0] && /^[A-Z0-9]{1,3}$/.test(pieces[0]) ? pieces[0] : null;
  return { additions, callsigns, visitorHome: null, visitorRest: null, prefix, slashed: callsigns.length === 1, onward: callsigns.length > 0 ? callsigns : additions.length > 0 ? [rest] : [], abroad: null };
}

/** The most callsigns offered from one entry: a pasted list can hold thousands. */
const OFFERED_MAX = 8;

/**
 * The callsigns in an entry of more than one word, in the order entered. The
 * cleaning rule takes spaces out before anything is looked up, so only the
 * entry itself still shows where one callsign ended and the next began.
 * @param {string} entered
 * @param {import('../callsign.js').ShardManifest['temporarySuffixes']} temporarySuffixes
 * @param {((value: string) => { pre: string, rsl: string, sfx: string } | null) | undefined} callsignParts
 * @returns {string[]}
 */
function callsignsAmongWords(entered, temporarySuffixes, callsignParts) {
  const words = entered.toUpperCase().split(/[\s,;&+|]+/).map((word) => word.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '')).filter((word) => word !== '');
  if (words.length < 2) return [];
  // GB and a number alone is the start of a callsign and not one.
  return [...new Set(words.flatMap((word) => typedPiecesOf(word, temporarySuffixes, callsignParts).callsigns))].filter((callsign) => !/^GB\d+$/.test(callsign));
}

/** @typedef {{ callsign: string, swaps: { from: Lookalike, to: Lookalike }[] }} LookalikeCallsign  a callsign, and how it differs from what was entered */
/** @typedef {'0' | '1' | 'I' | 'O'} Lookalike */

/**
 * The callsigns that differ from a text only in having the number a callsign
 * has in one place, or the letters it has after it, where the text has the
 * letter or number that looks the same. Read by place, since a callsign can
 * have a letter O or I of its own. Whether anything holds them is for the
 * caller to find: a word such as GOLD reads as one too.
 * @param {string} cleaned
 * @param {(value: string) => { pre: string, rsl: string, sfx: string } | null} callsignParts
 * @returns {LookalikeCallsign[]}
 */
export function lookalikesOf(cleaned, callsignParts) {
  /** @type {LookalikeCallsign[]} */
  const found = [];
  // The text read with no letter between the first character and the number,
  // and read with one.
  for (const shape of [/^([GM2])([0-9IO])([A-Z01]+)$/, /^([GM2][A-Z])([0-9IO])([A-Z01]+)$/]) {
    const m = shape.exec(cleaned);
    if (m === null) continue;
    const callsign = `${m[1]}${m[2].replace('O', '0').replace('I', '1')}${m[3].replaceAll('0', 'O').replaceAll('1', 'I')}`;
    if (callsign === cleaned || callsignParts(callsign) === null) continue;
    /** @type {LookalikeCallsign['swaps']} */
    const swaps = [];
    [...callsign].forEach((to, i) => {
      if (to !== cleaned[i] && !swaps.some((s) => s.to === to)) swaps.push({ from: /** @type {Lookalike} */ (cleaned[i]), to: /** @type {Lookalike} */ (to) });
    });
    found.push({ callsign, swaps });
  }
  return found;
}

/**
 * The series a text is the start of, with nothing after it (M7, 2W0), where our
 * table lists the series and any letter in it.
 * @param {string} cleaned
 * @param {import('../callsign.js').ShardManifest} manifest
 * @returns {string | null}
 */
function seriesStartedBy(cleaned, manifest) {
  const m = /^([GM2])([A-Z])?(\d)$/.exec(cleaned);
  if (m === null || (m[2] !== undefined && !Object.hasOwn(manifest.regionalLetters ?? {}, m[2]))) return null;
  const series = `${m[1]}${m[3]}`;
  return Object.hasOwn(manifest.prefixSeries ?? {}, series) ? series : null;
}

/**
 * The home callsign of a held visitor's callsign: what the record carries
 * after the UK prefix and slash, where the build read the row as that form.
 * Null for every other record. `unusual` is the build's own note that the
 * part after the slash does not look like a callsign (it holds entries such
 * as digits alone, or a second prefix and slash): that part is then neither
 * called a home callsign nor placed in the international table.
 * @param {import('../callsign.js').CallsignRecord | null} record
 * @returns {{ home: string, unusual: boolean } | null}
 */
export function visitorHomeCallsign(record) {
  const a = record?.a;
  if (record === null || a === undefined || a.ps !== 'visitor' || a.hc === undefined || a.hc === '') return null;
  return { home: a.hc, unusual: (record.f ?? []).includes('malformed-home-callsign') };
}

/**
 * What is said of a held visitor's callsign: which part is the home
 * callsign, and whose series it opens with where the table names one holder.
 * "Has the form of" because the form is convention the files bear out, not
 * something the licence documents spell out (see the Anatomy page).
 * @param {import('../callsign.js').CallsignRecord} record
 * @param {{ holder: string, covered: string } | null} prefixHolder
 * @returns {FormNote[]}
 */
function visitorNotesFor(record, prefixHolder) {
  const form = visitorHomeCallsign(record);
  if (form === null) return [];
  const { home } = form;
  const c = V1_COPY.callsign.thisForm;
  const links = [{ label: c.slashesLink, href: 'anatomy.html#slashes' }];
  if (form.unusual) return [{ text: fillTemplate(c.visitorUnusual, { rest: home }), links }];
  if (prefixHolder === null) return [{ text: fillTemplate(c.visitor, { home }), links }];
  return [{ text: fillTemplate(c.visitor, { home }), holder: fillTemplate(c.prefixHolder, prefixHolder), links: [...links, { label: c.whoLink, href: 'anatomy.html#who' }] }];
}

/**
 * A letter G or M, a digit, and one letter: the shape of a special contest
 * callsign, whatever second letter it was typed with.
 * @param {{ pre: string, rsl: string, sfx: string } | null} parts
 * @returns {parts is { pre: string, rsl: string, sfx: string }}
 */
function isContestShape(parts) {
  return parts !== null && parts.sfx.length === 1 && parts.pre[0] !== '2';
}

/**
 * @typedef {object} ContestListing  what the newest copy held of the contest table says of a callsign
 * @property {string} code  the callsign as the table lists it, without any second letter
 * @property {string} status  as the table spells it
 * @property {string} updated  the day the table says it was updated
 * @property {string | null} against  the callsign it is listed against, where one is given
 */

/**
 * @param {{ pre: string, rsl: string, sfx: string } | null} parts
 * @param {import('../callsign.js').ShardManifest} manifest
 * @returns {ContestListing | null}  null where the table does not list it
 */
export function contestListingFor(parts, manifest) {
  const table = manifest.contestCallsigns;
  if (!isContestShape(parts) || table === undefined) return null;
  const code = `${parts.pre}${parts.sfx}`;
  const status = Object.keys(table.byStatus).find((s) => table.byStatus[s].includes(code));
  if (status === undefined) return null;
  const changes = table.history !== undefined && Object.hasOwn(table.history.changes, code) ? table.history.changes[code] : [];
  return { code, status, updated: table.updated, against: changes.length > 0 ? (changes[changes.length - 1].c ?? null) : null };
}

/**
 * The contest callsigns that the held copies of the contest table list against
 * a callsign, oldest first: the first copy to give it as the licensee or club
 * of each, and the first after that no longer to. A change of status alone is
 * told on the contest callsign's own page. The table writes some callsigns
 * with a regional letter and the files without, so the two are matched with
 * it left out. Null where no copy lists any against it.
 * @param {{ pre: string, rsl: string, sfx: string } | null} parts
 * @param {import('../callsign.js').ShardManifest} manifest
 * @param {((value: string) => { pre: string, rsl: string, sfx: string } | null) | undefined} callsignParts
 * @returns {DatedEntry[] | null}
 */
function contestLicenseeDatesFor(parts, manifest, callsignParts) {
  const history = manifest.contestCallsigns?.history;
  if (parts === null || callsignParts === undefined || history === undefined) return null;
  const c = V1_COPY.callsign.contestDates;
  /** @param {{ c?: string }} change @returns {{ written: string, letter: boolean } | null} */
  const listedFor = (change) => {
    const given = change.c === undefined ? null : callsignParts(change.c);
    if (change.c === undefined || given === null || given.pre !== parts.pre || given.sfx !== parts.sfx) return null;
    // Every 2 callsign is written with a second letter, so there it is no
    // other way of writing the callsign.
    return { written: change.c, letter: given.rsl !== '' && !given.pre.startsWith('2') };
  };
  /** @type {DatedEntry[]} */
  const entries = [];
  for (const [code, changes] of Object.entries(history.changes)) {
    let listed = false;
    changes.forEach((change, i) => {
      const now = listedFor(change);
      if ((now !== null) === listed) return;
      listed = now !== null;
      const table = history.tables[change.t];
      let what = c.licenseeNoLonger;
      if (now !== null) {
        what = now.letter ? fillTemplate(c.licenseeOfAs, { written: now.written }) : c.licenseeOf;
        if (change.t === history.tables.length - 1) what += c.licenseeInNewest;
        else if (changes.slice(i + 1).every((later) => listedFor(later) !== null)) what += c.licenseeStill;
      }
      if (table.fetched === true) what += c.fetchedDay;
      entries.push({ day: table.day, what, assertedBy: [], seen: true, pill: c.contestPill, contest: code, ...(table.saved === undefined ? {} : { saved: table.saved }), ...(table.heldOnly === true ? { heldList: true } : {}) });
    });
  }
  return entries.length === 0 ? null : entries.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

/**
 * What the held copies of the contest table date of a contest-shaped
 * callsign, oldest first: the earliest copy to list it, each later one that
 * first says something else of it, and the newest held. Null where no copy
 * lists it, or the data carries no copies.
 * @param {{ pre: string, rsl: string, sfx: string } | null} parts
 * @param {import('../callsign.js').ShardManifest} manifest
 * @returns {DatedEntry[] | null}
 */
function contestDatesFor(parts, manifest) {
  const table = manifest.contestCallsigns;
  const history = table?.history;
  if (!isContestShape(parts) || table === undefined || history === undefined || history.tables.length === 0) return null;
  const c = V1_COPY.callsign.contestDates;
  const code = `${parts.pre}${parts.sfx}`;
  const listedAs = contestListingFor(parts, manifest)?.status;
  // The history leaves out a callsign that every full copy lists with one
  // status and against no other. The oldest may list only those held.
  const heldList = history.tables[0].heldOnly === true;
  const firstFull = heldList ? 1 : 0;
  const changes = Object.hasOwn(history.changes, code) ? history.changes[code] : listedAs === undefined ? [] : [{ t: firstFull, s: listedAs }];
  if (changes.length === 0) return null;
  const last = history.tables.length - 1;
  /** @param {number} t @param {string} what @param {{ s: string, c?: string, h?: string }} [change] @returns {DatedEntry} */
  const entry = (t, what, change) => {
    const { day, fetched, saved, heldOnly } = history.tables[t];
    /** @type {DatedEntry} */
    const said = { day, what: fetched === true ? `${what}${c.fetchedDay}` : what, assertedBy: [], seen: true };
    if (heldOnly === true) said.heldList = true;
    if (change?.c !== undefined) said.against = change.c;
    if (change !== undefined && isHeld(change)) {
      said.unstated = true;
      said.pill = c.held;
      said.what = `${fillTemplate(c.heldBy, { holder: holderIn(change) })}${said.what}`;
    } else if (change !== undefined && change.s !== '') said.pill = change.s;
    if (saved !== undefined) said.saved = saved;
    return said;
  };
  // A row can give a callsign and no status; one with neither is not listed.
  /** @param {{ s: string, c?: string }} change */
  const isHeld = (change) => change.s === '' && change.c !== undefined;
  /** @param {{ s: string, c?: string }} change */
  const isGone = (change) => change.s === '' && change.c === undefined;
  /** @param {{ h?: string }} change */
  const holderIn = ({ h = '' }) => (/^individual$/i.test(h) ? c.individual : fillTemplate(c.club, { club: h }));
  const entries = changes.map((change, i) => {
    if (i === 0) {
      let first = c.firstListed;
      if (change.t === 0) first = heldList ? c.heldOnly : c.earliest;
      else if (change.t === firstFull) first = c.earliestFull;
      return entry(change.t, fillTemplate(first, { code, date: dayInWords(history.tables[0].day) }), change);
    }
    const prior = changes[i - 1];
    if (isGone(change)) return entry(change.t, c.gone);
    if (isGone(prior)) return entry(change.t, c.relisted, change);
    // What the table just before says, which the line is told against.
    const before = change.b ?? prior.s;
    let said = before === '' ? c.changedFromHeld : c.changed;
    if (change.other === true) said = change.c === undefined ? c.callsignDropped : prior.c === undefined ? c.callsignGiven : !isHeld(change) || before === '' ? c.otherCallsign : c.otherCallsignAndHolder;
    return entry(change.t, fillTemplate(said, { before, date: dayInWords(history.tables[change.t - 1].day) }), change);
  });
  if (changes[changes.length - 1].t === last) {
    if (last > 0) entries.push({ day: history.tables[last].day, what: c.newest, assertedBy: [], seen: true });
  } else entries.push(listedAs === undefined ? entry(last, fillTemplate(c.newestDoesNot, { code })) : entry(last, c.newest, { s: listedAs }));
  return entries;
}

/**
 * What kind of thing a typed text with no record is, where the page can tell:
 * a visitor's callsign, one with something across a slash, and what kind each
 * callsign in it is (kindNotesFor). Each note is a sentence and links to where
 * this site says more; the facts and their sources live on that page. Nothing
 * is said for text the page cannot place. What follows the callsign, such as
 * /P, is said beneath the answer instead (appendMiss).
 * @param {string} cleaned
 * @param {TypedPieces} typed
 * @param {import('../callsign.js').ShardManifest} manifest
 * @param {((value: string) => { pre: string, rsl: string, sfx: string } | null) | undefined} callsignParts
 * @param {{ holder: string, covered: string } | null} prefixHolder
 * @returns {FormNote[]}
 */
function formNotesFor(cleaned, typed, manifest, callsignParts, prefixHolder) {
  const c = V1_COPY.callsign.thisForm;
  /** @type {FormNote[]} */
  const notes = [];
  // As typed, so of any length.
  const shown = (/** @type {string} */ piece) => boundedQuery(piece).text;
  const acrossSlash = typed.visitorHome !== null ? fillTemplate(c.visitor, { home: shown(typed.visitorHome) })
    : typed.visitorRest !== null ? fillTemplate(c.visitorUnusual, { rest: shown(typed.visitorRest) })
    : typed.slashed ? fillTemplate(c.slashed, { base: shown(typed.callsigns[0]) }) : null;
  if (acrossSlash !== null) {
    const links = [{ label: c.slashesLink, href: 'anatomy.html#slashes' }];
    notes.push(prefixHolder === null
      ? { text: acrossSlash, links }
      : { text: acrossSlash, holder: fillTemplate(c.prefixHolder, prefixHolder), links: [...links, { label: c.whoLink, href: 'anatomy.html#who' }] });
  }
  if (typed.abroad !== null) {
    const text = fillTemplate(c.abroad, { base: shown(typed.abroad) });
    const links = [{ label: c.partsLink, href: 'anatomy.html#parts' }];
    notes.push(prefixHolder === null
      ? { text, links }
      : { text, holder: fillTemplate(c.prefixHolder, prefixHolder), links: [...links, { label: c.whoLink, href: 'anatomy.html#who' }] });
  }
  for (const callsign of typed.callsigns) {
    // The same thing is said once of two callsigns it is true of.
    for (const note of kindNotesFor(callsign, callsign === cleaned, manifest, callsignParts)) if (!notes.some((n) => n.text === note.text && n.lead === note.lead)) notes.push(note);
  }
  return notes;
}

/**
 * What kind of callsign one is, from its text: a GB one, one with the form of
 * a contest callsign, or one with a second letter outside the table.
 * @param {string} callsign
 * @param {boolean} alone  the page is about this callsign and no more: its answer and its parts are on the page, and a note need not name it
 * @param {import('../callsign.js').ShardManifest} manifest
 * @param {((value: string) => { pre: string, rsl: string, sfx: string } | null) | undefined} callsignParts
 * @returns {FormNote[]}
 */
function kindNotesFor(callsign, alone, manifest, callsignParts) {
  const c = V1_COPY.callsign.thisForm;
  const special = [{ label: c.specialLink, href: 'anatomy.html#special' }];
  if (/^GB\d/.test(callsign)) return [{ text: c.specialEvent, links: special }];
  const parts = callsignParts === undefined ? null : callsignParts(callsign);
  if (parts === null) return [];
  /** @type {FormNote[]} */
  const notes = [];
  // Contest callsigns begin G or M; the table lists them without any second
  // letter.
  if (isContestShape(parts)) {
    const code = `${parts.pre}${parts.sfx}`;
    const table = manifest.contestCallsigns;
    const links = [{ label: c.partsLink, href: 'anatomy.html#parts' }];
    const listed = contestListingFor(parts, manifest) !== null;
    if (table !== undefined && !listed) notes.push({ lead: fillTemplate(c.contestUnlisted, { date: dayInWords(table.updated), code }), text: c.contestTable, links });
    // What the table says of a callsign it lists is the page's answer where
    // the page is about that callsign, and is said there.
    else notes.push({ text: alone ? c.contestShape : fillTemplate(c.contestShapeOf, { base: callsign }) + (listed ? fillTemplate(c.contestListed, { code }) : ''), links });
  }
  // Said in general only where nothing particular is known of the letter:
  // where the table of letters used for a time names it, an aside says what
  // is recorded of this very letter.
  const letter = regionalLetterMeaning(parts.rsl, manifest.regionalLetters, manifest.temporaryLetters);
  if (letter !== null && !letter.listed && letter.more === undefined) notes.push({ text: alone ? c.temporaryLetter : fillTemplate(c.temporaryLetterOf, { letter: parts.rsl, base: callsign }), links: special });
  return notes;
}

/**
 * What kind of callsign a held record is, by the same reading as a miss's.
 * The parts of a held record are on the page and say what its second letter
 * is, so only what they do not say is said here. A contest callsign that a
 * file also lists has the file's status as its answer, so the note names it
 * and leads to what the contest table says.
 * @param {string} key
 * @param {import('../callsign.js').ShardManifest} manifest
 * @param {((value: string) => { pre: string, rsl: string, sfx: string } | null) | undefined} callsignParts
 * @returns {FormNote[]}
 */
function heldKindNotesFor(key, manifest, callsignParts) {
  const parts = callsignParts === undefined ? null : callsignParts(key);
  if (!/^GB\d/.test(key) && !isContestShape(parts)) return [];
  const [note] = kindNotesFor(key, false, manifest, callsignParts);
  // The parts of a GB callsign are not shown, so a note on its suffix has no
  // other place. It is said of a held one only: that files list such a
  // callsign is then known.
  const gbSuffix = /^GB\d+([A-Z]+)$/.exec(key)?.[1];
  if (gbSuffix !== undefined && (manifest.withheldSuffixes ?? []).includes(gbSuffix)) {
    const c = V1_COPY.callsign.partNotes;
    return [{ ...note, text: `${note.text} ${fillTemplate(c.suffixOfGb, { suffix: gbSuffix })}`, links: [...note.links, { label: c.suffixWithheldMore, href: 'withheld-suffixes.html' }] }];
  }
  const code = isContestShape(parts) && contestListingFor(parts, manifest) !== null ? `${parts.pre}${parts.sfx}` : key;
  return [code === key ? note : { ...note, links: [{ label: fillTemplate(V1_COPY.callsign.thisForm.lookUp, { base: code }), href: callsignHref(code) }, ...note.links] }];
}

/**
 * A record's flags as things noted. The wording is the shared flag-notes
 * table's (site/ledger-query.js), which is bound by test to the flag
 * vocabulary; it is injected so this module imports nothing shared. A flag
 * with no wording is shown by its token, never dropped: hiding it would hide
 * that something was noted.
 * @param {string[] | undefined} flags
 * @param {Record<string, { label: string, gloss: unknown[] }> | undefined} flagNotes
 * @param {((segments: never[]) => string) | undefined} segmentsText
 * @returns {NotedThing[]}
 */
function notedThings(flags, flagNotes, segmentsText) {
  return (flags ?? []).map((id) => {
    const note = flagNotes !== undefined && Object.hasOwn(flagNotes, id) ? flagNotes[id] : null;
    if (note === null || segmentsText === undefined) return { id, label: id, text: '' };
    return { id, label: note.label, text: segmentsText(/** @type {never[]} */ (note.gloss)) };
  });
}

/**
 * That the files write this callsign in another way, with each way shown, then
 * what is odd about the writing. A flag with no wording is shown by its token
 * (see notedThings).
 * @param {string[] | undefined} forms @param {string[] | undefined} flags @param {string} key @returns {NotedThing[]}
 */
function writtenDifferently(forms, flags, key) {
  if (forms === undefined || forms.length === 0) return [];
  const c = V1_COPY.callsign.noted;
  const shown = forms.map((form) => `“${asWritten(form)}”`);
  // "or", not "and": no one file need have more than one of them.
  const listed = shown.length < 3 ? shown.join(' or ') : `${shown.slice(0, -1).join(', ')}, or ${shown[shown.length - 1]}`;
  /** @type {Record<string, { label: string, text: string }>} */
  const words = c.writing;
  const odd = (flags ?? []).filter((id) => !saidUnderHeading(id, key)).map((id) => {
    const note = Object.hasOwn(words, id) ? words[id] : { label: id, text: '' };
    return { id, label: note.label, text: fillTemplate(note.text, { key }) };
  });
  return [{ id: 'written-differently', label: c.writtenLabel, text: fillTemplate(c.written, { forms: listed, key }) }, ...odd];
}

// Whether a flag of the written form makes the whole entry no callsign, which
// is said under the heading and not among the notes. A date is that only under
// its own digits: the same flag on 20APR says some files give it as a date.
/** @param {string} id @param {string} key */
function saidUnderHeading(id, key) {
  return id === 'spreadsheet-error-token' || (id === 'excel-date-shape' && /^\d{8}$/.test(key));
}

/**
 * An entry that is no callsign: one a spreadsheet put where a callsign should
 * be, or one written with no digit or no letter.
 * @typedef {object} DamagedEntry
 * @property {string} what             what the entry is
 * @property {string | null} joinedTo  the callsign it was, where that is known
 * @property {string} unknown          what is said where that is not known
 */

/** @param {string} key @param {import('../callsign.js').CallsignRecord} record @returns {DamagedEntry | null} */
function damagedEntry(key, record) {
  const flags = (record.w ?? []).filter((id) => saidUnderHeading(id, key));
  const c = V1_COPY.callsign.damaged;
  if (flags.length === 0) {
    const what = !/\d/.test(key) ? c.noDigit : !/[A-Z]/.test(key) ? c.noLetter : null;
    return what === null ? null : { what, joinedTo: null, unknown: c.noGuess };
  }
  const forms = (record.v ?? []).map((form) => `“${displayable(form)}”`).join(' or ');
  return {
    what: flags.includes('excel-date-shape') ? c.date : fillTemplate(c.errorCode, { forms }),
    joinedTo: record.j ?? null,
    unknown: record.n === undefined ? c.unknown : `${c.unknown} ${record.n}`,
  };
}

/**
 * What a visitor typed, set against what the page looked up: the lookup key is
 * the shared cleaning rule's output, so anything that rule drops is named here
 * and shown, never removed silently.
 * @typedef {object} LookupInput
 * @property {string} entered      the input as typed, outer whitespace trimmed
 * @property {string} shown        the entered input made safe to display: every control,
 *                                 format, and line-separator character written as [U+XXXX]
 * @property {string} lookedUp     the key actually looked up
 * @property {string[]} removed    each distinct character the cleaning left out, in order of
 *                                 first appearance (an invisible one is named as U+XXXX)
 * @property {{ from: string, to: string }[]} changed  each distinct character the cleaning
 *                                 turned into different letters (a dotless i into I, a sharp
 *                                 s into SS), named the same way
 * @property {boolean} spacesRemoved  whether whitespace inside the input was ignored
 */

/**
 * The status currency of a held record, against THE newest register list
 * held - the one register the whole site names, chosen at build time
 * (latestRegister in src/ci/build-home-holdings.ts) and served in holdings.json.
 * Two separate facts, kept apart: which register list the latest status came
 * from, and whether the newest register lists the callsign at all. Neither says
 * anything about the register itself.
 * @typedef {object} StatusCurrency
 * @property {boolean} known           whether the newest register could be identified in the manifest
 * @property {string | null} asOf      vintage of the register list the latest status row came from
 * @property {string | null} newest    vintage of the newest register list held
 * @property {boolean} inNewest        listed in the newest register list
 * @property {boolean} statusFromNewest  the latest status row is the newest register list's own
 * @property {string} [newestLeavesOut]  what the newest register list is recorded as leaving out, where that can be why it does not list this callsign
 */

/** @typedef {{ vintage: string, records: number }} NewestRegister */

/**
 * @param {string} typed
 * @param {(value: string) => string} clean  the shared cleaning rule (injected, so the rule is defined once)
 * @returns {LookupInput}
 */
export function describeLookupInput(typed, clean) {
  const entered = typed.trim();
  /** @type {string[]} */
  const removed = [];
  /** @type {{ from: string, to: string }[]} */
  const changed = [];
  let spacesRemoved = false;
  for (const ch of entered) {
    if (/\s/.test(ch)) { spacesRemoved = true; continue; }
    // Compared by the exact character, not by its upper-case form: a dotless i,
    // a sharp s, a long s, or a ligature upper-cases INTO A-Z, so "cleans to its
    // own upper case" would let them through as if nothing had happened.
    if (/[A-Z0-9/a-z]/.test(ch)) continue;
    const name = characterName(ch);
    const out = clean(ch);
    if (out === '') {
      if (!removed.includes(name)) removed.push(name);
    } else if (!changed.some((c) => c.from === name)) {
      changed.push({ from: name, to: out });
    }
  }
  return { entered, shown: displayable(entered), lookedUp: clean(entered), removed, changed, spacesRemoved };
}

// A character as a reader can see it: invisible ones (marks, controls, format
// characters such as a right-to-left override or a zero-width space, and
// separators) by code point, everything else as itself.
/** @param {string} ch @returns {string} */
function characterName(ch) {
  return /[\p{M}\p{C}\p{Z}]/u.test(ch) ? codePointName(ch) : ch;
}

/** @param {string} ch @returns {string} */
function codePointName(ch) {
  return `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}

// A callsign as a file writes it. A character that cannot be seen is named, and
// so is a plain space at either end: two ways of writing one callsign would
// otherwise look the same.
/** @param {string} form @returns {string} */
function asWritten(form) {
  return [...form].map((ch, i, all) => (ch === ' ' && i > 0 && i < all.length - 1) || characterName(ch) === ch ? ch : `[${codePointName(ch)}]`).join('');
}

// Text made safe to show: control, format, and line or paragraph separator
// characters are written as [U+XXXX] rather than printed, so an override cannot
// mirror the sentence around it and a zero-width input cannot leave a blank
// heading.
/** @param {string} text @returns {string} */
function displayable(text) {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (ch) => `[${codePointName(ch)}]`);
}

// Whether a looked-up key is shaped like a callsign. Deliberately loose - letters
// together with at least one digit - because it only chooses the wording of a
// miss: a held record is always shown whatever its shape (the archive holds rows
// such as the one-letter "C" that no grammar would admit). A key with no letter
// A-Z or digit 0-9 at all (empty, or a lone "/") has nothing to look up.
/** @param {string} lookedUp @returns {'callsign' | 'unrecognised' | 'empty'} */
export function lookupShape(lookedUp) {
  if (!/[A-Z0-9]/.test(lookedUp)) return 'empty';
  return /[A-Z]/.test(lookedUp) && /[0-9]/.test(lookedUp) ? 'callsign' : 'unrecognised';
}

// A trailing "/P"-style segment (one to three letters after the last slash) on a
// callsign-shaped base. A visitor form such as M/KQ4U ends in a callsign, not in
// letters alone, so it is never read as one.
/** @param {string} lookedUp @returns {{ base: string, suffix: string } | null} */
export function operatingSuffixOf(lookedUp) {
  const m = /^(.+)\/([A-Z]{1,3})$/.exec(lookedUp);
  if (m === null || lookupShape(m[1]) !== 'callsign') return null;
  return { base: m[1], suffix: m[2] };
}

// A trailing segment after the last slash that the data's table of suffixes
// used for a time names (/23C), on a callsign-shaped base. Unlike an operating
// suffix it may hold digits, and it is recognised only by being in the table.
/**
 * @param {string} lookedUp
 * @param {import('../callsign.js').ShardManifest['temporarySuffixes']} table
 * @returns {{ base: string, suffix: string, uses: NonNullable<import('../callsign.js').ShardManifest['temporarySuffixes']>[string] } | null}
 */
export function temporarySuffixOf(lookedUp, table) {
  if (table === undefined) return null;
  const m = /^(.+)\/([A-Z0-9]+)$/.exec(lookedUp);
  if (m === null || lookupShape(m[1]) !== 'callsign' || !Object.hasOwn(table, m[2])) return null;
  return { base: m[1], suffix: m[2], uses: table[m[2]] };
}

// The longest query shown whole in a heading or title. Well above any callsign
// held, and small enough that a pasted or crafted 3,000-character query cannot
// stretch the page sideways or fill a browser tab.
export const QUERY_DISPLAY_MAX = 24;

/** @param {string} query @returns {{ text: string, truncated: boolean, length: number }} */
export function boundedQuery(query) {
  const chars = [...query];
  if (chars.length <= QUERY_DISPLAY_MAX) return { text: query, truncated: false, length: chars.length };
  return { text: `${chars.slice(0, QUERY_DISPLAY_MAX).join('')}...`, truncated: true, length: chars.length };
}

// What a lookup is called in the heading, breadcrumb, and tab title: the key
// looked up, bounded - or, when there is nothing to look up, fixed words. The
// input itself is not echoed there: some characters (a variation selector, a
// Hangul filler) are blank however they are escaped, and left the heading,
// breadcrumb, and title empty. The callout beneath quotes the input instead.
/** @param {LookupInput} input @returns {string} */
export function lookupLabel(input) {
  return lookupShape(input.lookedUp) === 'empty' ? V1_COPY.callsign.lookup.headingNothingToLookUp : boundedQuery(input.lookedUp).text;
}

// The document title for a lookup: the query first, so tabs, history entries
// and bookmarks for different callsigns can be told apart.
/** @param {string} label @param {string} baseTitle @returns {string} */
export function callsignPageTitle(label, baseTitle) {
  return `${boundedQuery(label).text} · ${baseTitle}`;
}

// The shared data-shape and function types, referenced by type-only import() so
// this module carries no runtime dependency on them (the orchestrator injects
// the real functions at runtime). Typing the injected functions as `typeof` the
// shared exports means the reuse is checked exactly — an incompatible function
// fails the build, and buildCallsignModel calls each with the shapes it has.
/** @typedef {import('../callsign.js').CallsignRecord} CallsignRecord */
/** @typedef {import('../callsign.js').ShardManifest} ShardManifest */

// Build the resolved view model from the raw fetched data and the INJECTED
// shared pure functions. Pure given its dependencies — the orchestrator injects
// the real shared modules, the tests inject the identical real functions over a
// fixture. `eventRecord`/`eventMeta` are null when the event axis is not (yet)
// loaded or the callsign has no event-time claim.
// The twin-row conflict classification (issue #633): a NAME for the shape of
// the disagreement, never a verdict on which row is right. Mirrors the shared
// card's labels.
/** @param {{ variants: { normal: boolean, status: string }[], normalitySplit: boolean }} conflict @returns {string} */
function twinLabel(conflict) {
  const abnormalActive = conflict.variants.some((v) => !v.normal && v.status === 'Allocated');
  const normalActive = conflict.variants.some((v) => v.normal && v.status === 'Allocated');
  if (conflict.normalitySplit && abnormalActive && !normalActive) return V1_COPY.callsign.twin.inversion;
  if (conflict.normalitySplit) return V1_COPY.callsign.twin.formatSplit;
  return V1_COPY.callsign.twin.statusDisagree;
}

/**
 * @param {object} deps
 * @param {{ key: string | null, record: CallsignRecord | null, cleaned: string, typed: string, viaRendering?: boolean, ownHeld?: boolean, input?: LookupInput, lookalikes?: LookalikeCallsign[], withSuffix?: string[] | null, suffixSeries?: import('./suffix-series.js').SuffixSeries | null }} deps.res
 * @param {ShardManifest} deps.manifest
 * @param {import('../callsign-events.js').EventRecord | null} deps.eventRecord
 * @param {import('../callsign-events.js').EventsMeta | null} deps.eventMeta
 * @param {typeof import('../callsign.js').latestSummary} deps.latestSummary
 * @param {typeof import('../callsign.js').seenSummary} deps.seenSummary
 * @param {typeof import('../callsign.js').anatomyFigureParts} deps.anatomyFigureParts
 * @param {typeof import('../callsign.js').twinConflict} deps.twinConflict
 * @param {typeof import('../callsign-events.js').stripModel} deps.stripModel
 * @param {NewestRegister | null} [deps.newestRegister]  holdings.json's latestRegister; null or absent when it could not be read
 * @param {Record<string, { label: string, gloss: unknown[] }>} [deps.flagNotes]  the shared wording for each flag
 * @param {(segments: never[]) => string} [deps.segmentsText]  the shared reading of that wording as plain text
 * @param {(value: string) => { pre: string, rsl: string, sfx: string } | null} [deps.callsignParts]  the shared split of a callsign's text into its parts
 * @param {(parts: { pre: string, rsl: string, sfx: string }, tables: import('../callsign.js').ShardManifest) => string[]} [deps.callsignTextFlags]  the shared reading of what the build notes from the text alone
 * @param {{ holder: string, covered: string } | null} [deps.prefixHolder]  who the international table allocates the prefix before the slash to, or the opening of a visitor's home callsign (see typedPiecesOf), where it names one holder
 * @returns {CallsignModel}
 */
export function buildCallsignModel(deps) {
  const { res, manifest, eventRecord, eventMeta } = deps;
  const record = res.record;
  const key = res.key;
  const viaRendering = res.viaRendering ?? false;
  const input = res.input ?? null;
  const registerIndices = newestRegisterIndices(manifest, deps.newestRegister ?? null);
  // What the typed text itself says, record or no record: its parts, and what
  // its middle letter means.
  const typedParts = deps.callsignParts === undefined ? null : deps.callsignParts(res.cleaned);
  const typedLetter = typedParts === null ? null : regionalLetterMeaning(typedParts.rsl, manifest.regionalLetters, manifest.temporaryLetters);
  if (record === null || key === null) {
    // With no record, what can still be noted is what the build would have
    // noted from the text alone. A contest-shaped callsign's one-letter
    // suffix is left to the note on its form, which a note on its length
    // would contradict. Where each of the rest is said: notesOnParts.
    const contestShaped = isContestShape(typedParts);
    const textFlags = typedParts === null || deps.callsignTextFlags === undefined ? [] : deps.callsignTextFlags(typedParts, manifest).filter((f) => !(contestShaped && f === 'suffix-length-abnormal'));
    const onTypedParts = notesOnParts(typedParts === null ? null : anatomyOf(res.cleaned, typedParts, deps.anatomyFigureParts, manifest.regionalLetters, manifest.temporaryLetters), textFlags, typedParts === null ? '' : typedParts.pre);
    const notedFromText = notedThings(onTypedParts.rest, deps.flagNotes, deps.segmentsText);
    const listed = typedParts === null || manifest.prefixSeries === undefined || !Object.hasOwn(manifest.prefixSeries, typedParts.pre) ? null : manifest.prefixSeries[typedParts.pre];
    const typedSeries = typedParts === null || listed === null ? null : { series: typedParts.pre, level: listed.level, status: listed.status };
    const typedPieces = typedPiecesOf(res.cleaned, manifest.temporarySuffixes, deps.callsignParts);
    const letterAsides = typedPieces.callsigns.filter((callsign) => callsign !== res.cleaned).flatMap((callsign) => {
      const parts = deps.callsignParts?.(callsign) ?? null;
      const more = parts === null ? undefined : regionalLetterMeaning(parts.rsl, manifest.regionalLetters, manifest.temporaryLetters)?.more;
      return more === undefined ? [] : [more];
    });
    const currency = { known: registerIndices.length > 0, asOf: null, newest: registerIndices.length > 0 ? (deps.newestRegister?.vintage ?? null) : null, inNewest: false, statusFromNewest: false };
    return { key: res.cleaned !== '' ? res.cleaned : res.typed.trim(), cleaned: res.cleaned, found: false, viaRendering, latest: null, seen: null, anatomy: onTypedParts.anatomy, typedLetter, noted: notedFromText, seriesNote: onTypedParts.seriesNote, typedSeries, listedSeries: typedSeries?.series ?? null, formNotes: formNotesFor(res.cleaned, typedPieces, manifest, deps.callsignParts, deps.prefixHolder ?? null), dial: { events: [], sightings: [], findings: [], bookkeeping: [], disagreements: [], hasEvents: false, hasBookkeeping: false }, twin: null, carriedOrigin: 'neutral', series: null, seriesIntro: null, seriesIntroSource: null, currency, input, typedPieces, amongWords: callsignsAmongWords(input?.entered ?? '', manifest.temporarySuffixes, deps.callsignParts), lookalikes: res.lookalikes ?? [], withSuffix: res.withSuffix ?? null, suffixSeries: res.suffixSeries ?? null, suffixWithheld: (manifest.withheldSuffixes ?? []).includes(res.cleaned), startOf: seriesStartedBy(res.cleaned, manifest), letterAsides, contestListing:contestListingFor(typedParts, manifest), contestDates: contestDatesFor(typedParts, manifest) ?? contestLicenseeDatesFor(typedParts, manifest, deps.callsignParts) };
  }

  const latest = deps.latestSummary(record, manifest);
  const leftOut = leftOutOf(manifest, registerIndices, key);
  const currency = { ...statusCurrency(record, registerIndices, deps.newestRegister ?? null, latest === null ? null : latest.dataset), ...(leftOut === null ? {} : { newestLeavesOut: leftOut }) };
  const seen = deps.seenSummary(record, manifest);
  // Two things noted are said where the page already speaks of their
  // subject: a licence that differs from its series' class, beside the
  // answer that names the licence; and a visitor's home part that does not
  // look like a callsign, where the form is described (visitorNotesFor).
  const ownSeries = record.a?.pre ?? '';
  const flags = record.f ?? [];
  const ac = V1_COPY.callsign.answerCaveats;
  const listedSeries = manifest.prefixSeries !== undefined && Object.hasOwn(manifest.prefixSeries, ownSeries) ? manifest.prefixSeries[ownSeries] : null;
  const seriesLevels = V1_COPY.callsign.series.levels;
  const level = listedSeries !== null && Object.hasOwn(seriesLevels, listedSeries.level) ? seriesLevels[/** @type {keyof typeof seriesLevels} */ (listedSeries.level)] : null;
  const answerCaveats = !flags.includes('class-product-mismatch') ? [] : [level === null ? ac.classDiffersUnnamed : fillTemplate(ac.classDiffers, { series: ownSeries, level })];
  // And a contest-shaped callsign's one-letter suffix, as on a miss.
  /** @type {string[]} */
  const saidElsewhere = ['class-product-mismatch'];
  if (visitorHomeCallsign(record)?.unusual === true) saidElsewhere.push('malformed-home-callsign');
  const ownParts = deps.callsignParts?.(key) ?? null;
  if (isContestShape(ownParts)) saidElsewhere.push('suffix-length-abnormal');
  const onParts = notesOnParts(anatomyOf(key, record.a ?? {}, deps.anatomyFigureParts, manifest.regionalLetters, manifest.temporaryLetters), flags.filter((flag) => !saidElsewhere.includes(flag)), ownSeries);
  const anatomy = onParts.anatomy;

  // Sightings (assertion axis): every publication where the history string marks
  // a presence, with its vintage. The lower calibration track.
  /** @type {DialSighting[]} */
  const sightings = [];
  const h = record.h ?? '';
  // The files that give a date in this callsign's place, and that date. The
  // event data names a release and not which of its sheets gave a date, so a
  // release counts as inferred only where every sheet listing the callsign is.
  const inferred = new Map(record.i ?? []);
  /** @type {Map<string, string>} */
  const inferredByPage = new Map();
  /** @type {Set<string>} */
  const givenAsItself = new Set();
  for (let i = 0; i < h.length; i += 1) {
    if (h[i] === '.' || manifest.datasets[i] === undefined) continue;
    const ref = fileRefOf(manifest.datasets[i]);
    const form = inferred.get(i);
    if (ref === null) continue;
    if (form === undefined) givenAsItself.add(ref.page);
    else inferredByPage.set(ref.page, form);
  }
  for (const page of givenAsItself) inferredByPage.delete(page);
  for (const { at } of publicationsOf(manifest.datasets)) {
    const listing = at.filter((i) => i < h.length && h[i] !== '.');
    const form = listing.length === 0 ? otherFormIn(at, record.o) : undefined;
    if (listing.length === 0 && form === undefined) continue;
    const dataset = manifest.datasets[listing[0] ?? at[0]];
    if (dataset.vintage == null) continue;
    sightings.push({ vintage: dataset.vintage, title: dataset.title, ref: fileRefOf(dataset), ...(form === undefined ? { inferred: onlyAsADate(listing, inferred) } : { form }) });
  }

  // Event axis, findings, bookkeeping and cross-vintage disagreements, from the
  // event strip when the event shard is present. Each event carries its
  // assertion-time provenance so it never floats free of the source that
  // asserts it (issue #726).
  // A friendly title with no reader-facing empty label (issue #954): the build
  // is expected to always emit a non-blank title (a blank one now fails the
  // build loud, see src/ci/build-callsign-shards.ts / event-time-projection.ts),
  // but a stale or mismatched artefact reaching the browser must still render
  // something honest rather than a blank string — the raw key it is filed
  // under, never fabricated prose.
  /** @param {import('../callsign-events.js').EventDataset} dataset @returns {string} */
  const friendlyTitle = (dataset) => (dataset.title !== '' ? dataset.title : dataset.key);
  // The release a file the event data names is (see fileRefFinder: the event
  // data's own words never name a page).
  const refOfEventFile = fileRefFinder(manifest.datasets);
  /** @param {{ dataset: import('../callsign-events.js').EventDataset, nrows: number }[]} assertedBy @returns {AssertedBy[]} */
  const mapAssertedBy = (assertedBy) => assertedBy.map((a) => {
    const ref = refOfEventFile(a.dataset);
    return { title: friendlyTitle(a.dataset), href: a.dataset.href, vintage: a.dataset.vintage, nrows: a.nrows, key: a.dataset.key, ref, inferred: ref === null ? undefined : inferredByPage.get(ref.page) };
  });
  /** @type {DialEvent[]} */
  let events = [];
  /** @type {DialFinding[]} */
  let findings = [];
  /** @type {DialBookkeeping[]} */
  let bookkeeping = [];
  /** @type {DialDisagreement[]} */
  let disagreements = [];
  let hasEvents = false;
  let hasBookkeeping = false;
  if (eventRecord != null && eventMeta != null) {
    const strip = deps.stripModel(eventRecord, eventMeta);
    events = strip.licensing.map((line) => ({ day: line.day, label: line.kindLabel, kindId: line.kindId, state: false, assertedBy: mapAssertedBy(line.assertedBy) }));
    bookkeeping = [...strip.bookkeeping, ...strip.stated].map((line) => ({ day: line.day, label: line.kindLabel, kindId: line.kindId, assertedBy: mapAssertedBy(line.assertedBy) }));
    findings = strip.findings.map((f) => ({ statement: f.statement, caveats: f.caveats.map((c) => c.label) }));
    disagreements = strip.disagreements.map((d) => ({
      kindLabel: d.kindLabel,
      // Resolve the disagreeing kind's id from the matching event, so a disputed
      // marker/entry can carry the same kind tint as its undisputed siblings.
      kindId: events.find((e) => e.label === d.kindLabel)?.kindId,
      camps: d.camps.map((c) => ({ day: c.day, datasets: c.datasets.map((ds) => ({ title: friendlyTitle(ds), href: ds.href, vintage: ds.vintage, ref: refOfEventFile(ds) })) })),
    }));
    hasEvents = events.length > 0;
    hasBookkeeping = strip.bookkeeping.length > 0;
  }

  // Twin-row conflict (issue #633): classified, never adjudicated. Injected so
  // the reuse of the shared pure function is checked end to end.
  const conflict = deps.twinConflict(record, key, manifest);
  /** @type {TwinView | null} */
  const twin = conflict === null ? null : {
    label: twinLabel(conflict),
    snapshotVintage: conflict.snapshot.vintage,
    normalitySplit: conflict.normalitySplit,
    variants: conflict.variants.map((v) => ({ raw: v.raw, normal: v.normal, status: v.status, modified: v.modified })),
    recency: { kind: conflict.recency.kind, newestRaw: conflict.recency.newest?.raw ?? null, newestModified: conflict.recency.newest?.modified ?? null },
  };
  // Rows that clean to this key more than once but are not a status conflict -
  // one carries a status and the other none, or they agree. The shared twin
  // classifier rightly declines to call that a conflict, so the rows would
  // otherwise go unseen: 2#0MVL (blank) and 20MVL (Reserved) in the September
  // 2026 register showed only "Reserved". Listed verbatim, adjudicated nowhere.
  const twRows = record.tw ?? [];
  const sameKeyRows = conflict === null && twRows.length >= 2 && record.l !== undefined
    ? {
      vintage: manifest.datasets[record.l.d]?.vintage ?? null,
      rows: twRows.map((t) => ({ raw: t.r, status: t.s !== undefined && Object.hasOwn(manifest.legend.statuses, t.s) ? manifest.legend.statuses[t.s] : '' })),
    }
    : null;

  const series = record.a !== undefined && typeof record.a.pre === 'string' ? record.a.pre : null;
  // The series-introduction month (issue #921), from meta.json's seriesIntro
  // map when the event axis is loaded and the series has a recorded month.
  const introMonths = eventMeta != null ? eventMeta.seriesIntro : undefined;
  const seriesIntro = series !== null && introMonths != null ? (introMonths[series] ?? null) : null;
  // Its citation (issue #954): render honestly when meta.json does not carry
  // one (an older cached meta, or the event axis not loaded) rather than
  // fabricate a source for the context row.
  const seriesIntroSource = eventMeta != null && eventMeta.seriesIntroSource != null ? eventMeta.seriesIntroSource : null;

  // Carried-origin state, DATA-DRIVEN (issues #921, #965): compare the licence-
  // chain origin month to the series introduction month, where both are known.
  // The comparison is three-way at month precision so the boundary is described
  // accurately — an origin month EQUAL to the introduction month is not "dated
  // after" it, so it reads as 'coincident' (no confident fresh/carried claim)
  // rather than being mislabelled 'fresh'. When the series introduction is not
  // recorded, the record asserts NO path — a neutral explainer.
  const originDate = record.d !== undefined && typeof record.d.o === 'string' ? record.d.o : null;
  /** @type {'fresh' | 'carried' | 'coincident' | 'neutral'} */
  let carriedOrigin = 'neutral';
  if (seriesIntro !== null && originDate !== null && /^\d{4}-\d{2}/.test(originDate)) {
    const originMonth = originDate.slice(0, 7);
    carriedOrigin = originMonth < seriesIntro ? 'carried' : originMonth > seriesIntro ? 'fresh' : 'coincident';
  }

  // A listing that cannot be built is said on the page, in its own section,
  // rather than taking the rest of the answer down with it.
  /** @type {FileListing | null} */
  let files = null;
  /** @type {string | null} */
  let filesProblem = null;
  try {
    // The record has one start date of its own. The events are a separate file,
    // which may not load or may not have the callsign.
    const starts = [
      ...expandDisputedEvents(events, disagreements).filter((e) => isOriginKind(e.kindId)).map((e) => e.day),
      ...(originDate !== null && /^\d{4}-\d{2}/.test(originDate) ? [originDate] : []),
    ].sort();
    files = fileListing(h, manifest, inferred, { key, start: starts[0] ?? null, opened: series !== null && seriesIntro !== null ? { series, month: seriesIntro } : null, otherwise: record.o });
  } catch (err) {
    filesProblem = err instanceof Error ? err.message : String(err);
  }

  return { key, cleaned: res.cleaned, found: true, viaRendering, ownHeld: res.ownHeld ?? false, listedSeries: listedSeries === null ? null : ownSeries, formNotes: [...visitorNotesFor(record, deps.prefixHolder ?? null), ...heldKindNotesFor(key, manifest, deps.callsignParts)], latest, seen, anatomy, dial: { events, sightings, findings, bookkeeping, disagreements, hasEvents, hasBookkeeping }, twin, sameKeyRows, carriedOrigin, series, seriesIntro, seriesIntroSource, currency, input, files, filesProblem, noted: [...writtenDifferently(record.v, record.w, key), ...notedThings(onParts.rest, deps.flagNotes, deps.segmentsText)], seriesNote: onParts.seriesNote, damaged: damagedEntry(key, record), answerCaveats, typedLetter, contestLicensee: contestLicenseeDatesFor(ownParts, manifest, deps.callsignParts), contestCopies: isContestShape(ownParts) ? 0 : manifest.contestCallsigns?.history?.tables.length ?? 0 };
}

/**
 * Why a file does not list a callsign, as far as the files themselves show it.
 *   otherForm  it lists the callsign with, without, or with another regional letter
 *   before     it is from before the callsign's series opened, or its earliest start date
 *   gap        it is known to lack callsigns, and nothing shows that this one is not among them
 *   available  it is a list of the callsigns then available
 *   part       it was only ever a list of some callsigns
 *   none       nothing held says why
 * @typedef {object} WhyNotListed
 * @property {'otherForm' | 'before' | 'gap' | 'available' | 'part' | 'none'} kind
 * @property {string} [form]  the other form
 * @property {boolean} [answeredHere]  looking that form up would show this same record (see answeringRecord in ../callsign.js)
 * @property {string | null} [note]  how the file is known to be incomplete
 */

/**
 * What is known of a callsign that can explain a file's silence.
 * @typedef {object} AboutCallsign
 * @property {string} [key]
 * @property {string | null} [start]  the earliest start date that any file gives for it
 * @property {{ series: string, month: string } | null} [opened]  when its series opened, where that is known
 * @property {Record<string, number[]>} [otherwise]  its other forms, each with the positions of the files that list only that one
 */

/** @type {WhyNotListed['kind'][]} the order the reasons are given in */
const WHY_ORDER = ['otherForm', 'before', 'gap', 'available', 'part', 'none'];

// Whether a file is from before a day. Compared by as much of the day as both
// give: a file of the same month is not shown to be earlier.
/** @param {string | null} vintage @param {string | null} day @returns {boolean} */
const isFromBefore = (vintage, day) => day !== null && vintage !== null && vintage.slice(0, day.length) < day.slice(0, vintage.length);

/**
 * The other form of a callsign that a publication lists it in, if any.
 * @param {number[]} at  the positions of the publication's datasets
 * @param {Record<string, number[]>} [otherwise]  the callsign's other forms, each with the positions of the files that list only that one
 * @returns {string | undefined}
 */
const otherFormIn = (at, otherwise = {}) => Object.keys(otherwise).filter((form) => otherwise[form].some((i) => at.includes(i))).sort()[0];

/**
 * @param {ShardManifest['datasets'][number]} dataset
 * @param {number[]} at  the positions of its publication's datasets, in the manifest's own order
 * @param {boolean} listedBefore  an earlier register list has the callsign
 * @param {AboutCallsign} about
 * @param {ReadonlySet<number>} statusless  the positions of the lists that give no callsign a status
 * @returns {WhyNotListed}
 */
function whyNotListed(dataset, at, listedBefore, { key = '', start = null, opened = null, otherwise = {} }, statusless) {
  const form = otherFormIn(at, otherwise);
  // A form with a regional letter is never shorter than any other form of the
  // callsign, and one that only these lists have is answered with this record.
  if (form !== undefined) return { kind: 'otherForm', form, answeredHere: form.length >= key.length && otherwise[form].every((i) => statusless.has(i)) };
  const { vintage } = dataset;
  if (!listedBefore && (isFromBefore(vintage, opened?.month ?? null) || isFromBefore(vintage, start))) return { kind: 'before' };
  if (!dataset.classes.includes('register-snapshot')) return { kind: dataset.classes.includes('available-pool') ? 'available' : 'part' };
  const letter = dataset.leavesOut?.letter;
  const note = letter !== undefined && !key.includes(letter) ? null : incompleteNote(dataset);
  return note === null ? { kind: 'none' } : { kind: 'gap', note };
}

/**
 * The date a publication gives in a callsign's place, where that is the only
 * way it lists it: one dataset with the callsign itself is enough to list it.
 * @param {number[]} listing  the positions of its datasets that list the callsign
 * @param {ReadonlyMap<number, string>} inferred  the datasets that give a date in its place, by position, and that date
 * @returns {string | undefined}
 */
const onlyAsADate = (listing, inferred) => (listing.every((i) => inferred.has(i)) ? inferred.get(listing[0]) : undefined);

/**
 * From here to fileListing, "file" in a name or a comment means a publication.
 * @typedef {object} FileListing
 * @property {number} held    files held in all
 * @property {number} listed  files that list the callsign
 * @property {string | null} earliest  the date of the earliest file held
 * @property {import('./publication-line.js').LinePart[]} line  what they say, grouped where neighbours say the same
 * @property {{ vintage: string | null, title: string, marker: string, ref?: import('./file-ref.js').FileRef | null, inferred?: string }[]} files every file that lists the callsign, oldest first
 * @property {{ vintage: string | null, title: string, rows: number, why: WhyNotListed, ref?: import('./file-ref.js').FileRef | null }[]} others every file that does not, whether or not it was ever going to, oldest first
 * @property {AboutCallsign} about
 * @property {Record<string, string>} statuses  the manifest's name for each status letter
 */

// Which of the held files list a callsign, and the line of what they say
// (publication-line.js). Files are taken in the manifest's own order.
//
// The line starts at the first file that lists the callsign and runs to the
// newest file held, so a callsign that has dropped out of the newest files
// ends on "not listed" rather than on its last status. From the first listing
// on, a file that does not list the callsign is on the line only when it is a
// register list; any other kind of file (a list of club licences, say) was
// never going to list it, so its silence is neither shown nor splits the part
// around it.
//
// A publication split into several datasets is counted once (publicationsOf),
// and lists the callsign if any of them does. Where two of its datasets differ
// it keeps both marks: one release has a list of callsigns, and a list of
// licences that gives the licence's own status, and neither is wrong.
//
// A history string and a manifest of different lengths come from different
// builds, and counting either would be a guess, so that throws.
/**
 * @param {string} h  the record's history string, one character per dataset
 * @param {ShardManifest} manifest
 * @param {ReadonlyMap<number, string>} [inferred]  the datasets that give a date in the callsign's place, by position, and that date
 * @param {AboutCallsign} [about]
 * @returns {FileListing}
 */
export function fileListing(h, manifest, inferred = new Map(), about = {}) {
  const datasets = manifest.datasets;
  if (h.length !== datasets.length) throw new Error(`the record speaks of ${h.length} files and the list of files held has ${datasets.length}`);
  /** @type {import('./publication-line.js').LinePoint[]} */
  const points = [];
  /** @type {FileListing['files']} */
  const files = [];
  const held = publicationsOf(datasets).map(({ at }) => ({
    at,
    dataset: datasets[at[0]],
    isRegister: at.some((i) => datasets[i].classes.includes('register-snapshot')),
    marker: [...new Set(at.map((i) => h[i]).filter((c) => c !== '.'))].join('') || '.',
    rows: at.reduce((sum, i) => sum + datasets[i].rows, 0),
    inferred: onlyAsADate(at.filter((i) => h[i] !== '.'), inferred),
  }));
  // A register list that has the callsign in another form does list it, so the
  // line can start there, and a later list's silence is not for being early.
  const firstRegister = held.findIndex(({ at, marker, isRegister }) => isRegister && (marker !== '.' || otherFormIn(at, about.otherwise) !== undefined));
  const first = held.findIndex(({ marker }, i) => marker !== '.' || i === firstRegister);
  const statusless = new Set(datasets.flatMap(({ noStatuses }, i) => (noStatuses === true ? [i] : [])));
  /** @param {number} i @returns {WhyNotListed} */
  const why = (i) => whyNotListed(held[i].dataset, held[i].at, firstRegister !== -1 && firstRegister < i, about, statusless);
  for (let i = first; first !== -1 && i < held.length; i += 1) {
    const { dataset, marker, rows, isRegister, inferred: date } = held[i];
    const ref = fileRefOf(dataset);
    if (marker !== '.') files.push({ vintage: dataset.vintage, title: dataset.title, marker, ref, inferred: date });
    else if (!isRegister) continue;
    points.push({ marker, why: marker === '.' ? why(i) : null, vintage: dataset.vintage, title: dataset.title, rows, ref, ...(date === undefined ? {} : { inferred: date }) });
  }
  const others = held.flatMap(({ dataset, marker, rows }, i) => (marker === '.' ? [{ vintage: dataset.vintage, title: dataset.title, rows, why: why(i), ref: fileRefOf(dataset) }] : []));
  return { held: held.length, listed: files.length, earliest: datasets[0]?.vintage ?? null, line: publicationLine(points, manifest.legend.statuses), files, others, about, statuses: manifest.legend.statuses };
}

// The manifest positions of the newest register list holdings.json names.
// It is named by vintage and record count (the file's keyed plus unkeyable
// rows), so this finds the register-snapshot file(s) carrying both. The page
// does not re-decide which register is newest; empty when holdings.json could
// not be read or names a file this manifest does not hold.
/** @param {ShardManifest} manifest @param {NewestRegister | null} newest @returns {number[]} */
function newestRegisterIndices(manifest, newest) {
  if (newest === null) return [];
  /** @type {number[]} */
  const out = [];
  manifest.datasets.forEach((d, i) => {
    const kind = d.classes[0] ?? (d.lane === 'open-data' ? 'register-snapshot' : 'reference-context');
    if (kind === 'register-snapshot' && d.vintage === newest.vintage && d.rows + d.unkeyable === newest.records) out.push(i);
  });
  return out;
}

// What the newest register is recorded as leaving out, where the callsign has the
// letter that everything left out shares. A gap not tied to a letter is no reason
// this page can give for one callsign.
/** @param {ShardManifest} manifest @param {number[]} registerIndices  from newestRegisterIndices @param {string} callsign @returns {string | null} */
function leftOutOf(manifest, registerIndices, callsign) {
  for (const i of registerIndices) {
    const leavesOut = manifest.datasets[i].leavesOut;
    if (leavesOut?.letter !== undefined && callsign.includes(leavesOut.letter)) return leavesOut.what;
  }
  return null;
}

// Where a record's latest status row came from, against the newest register.
/**
 * @param {CallsignRecord} record
 * @param {number[]} registerIndices  from newestRegisterIndices
 * @param {NewestRegister | null} newestRegister
 * @param {{ vintage: string | null } | null} statusDataset  the register list the latest status row came from
 * @returns {StatusCurrency}
 */
function statusCurrency(record, registerIndices, newestRegister, statusDataset) {
  const known = registerIndices.length > 0;
  const h = record.h ?? '';
  const inNewest = registerIndices.some((i) => i < h.length && h[i] !== '.');
  const asOf = statusDataset === null ? null : statusDataset.vintage;
  const statusFromNewest = record.l !== undefined && registerIndices.includes(record.l.d);
  return { known, asOf, newest: known && newestRegister !== null ? newestRegister.vintage : null, inNewest, statusFromNewest };
}

export { dayInWords, formatSeriesIntroMonth };

// How a sentence tells one file from the others: "the file dated 23 June 2026".
/** @param {string | null} vintage @returns {string} */
function datedInWords(vintage) {
  return vintage === null ? 'with no date' : `dated ${dayInWords(vintage)}`;
}

// A date (YYYY, YYYY-MM or YYYY-MM-DD) as a fractional year, for axis
// positioning. Non-numeric input yields NaN and is filtered out by the caller.
/** @param {string} date @returns {number} */
export function fractionalYear(date) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(date);
  if (m === null) return NaN;
  const year = Number(m[1]);
  const month = m[2] !== undefined ? Number(m[2]) : 1;
  const day = m[3] !== undefined ? Number(m[3]) : 1;
  return year + (month - 1) / 12 + (day - 1) / 365;
}

// Group events sharing an event-time day into one dated cluster, preserving the
// order each day is first seen. Same-day events would otherwise overprint at an
// identical position on the dial and read as near-duplicate rows on the event
// rail; grouped, the day carries all its events in one place.
/**
 * @template {{ day: string }} E
 * @param {E[]} events
 * @returns {{ day: string, events: E[] }[]}
 */
export function groupEventsByDay(events) {
  /** @type {{ day: string, events: E[] }[]} */
  const groups = [];
  /** @type {Map<string, { day: string, events: E[] }>} */
  const byDay = new Map();
  for (const ev of events) {
    let group = byDay.get(ev.day);
    if (group === undefined) {
      group = { day: ev.day, events: [] };
      byDay.set(ev.day, group);
      groups.push(group);
    }
    group.events.push(ev);
  }
  return groups;
}

// The three event kinds whose coincidence on one day is the agreeing origin
// shape — a licence issued, its original start and its earliest surviving
// version start all stated for the same day (issue #921). When they coincide
// with no cross-vintage disagreement the rail tells it as one "licence origin"
// story; any divergence falls back to distinct rows.
/** @type {string[]} */
export const ORIGIN_KIND_IDS = ['licence-issued', 'licence-original-start', 'licence-version-original-start'];
const ORIGIN_KIND_SET = new Set(ORIGIN_KIND_IDS);
/** @param {string | undefined} kindId @returns {boolean} */
const isOriginKind = (kindId) => kindId !== undefined && ORIGIN_KIND_SET.has(kindId);

// Kind-tints (issue #921, owner-adopted): the licensing event kinds that carry a
// subtle per-kind hue, so a reader can match an event on the dial to its line on
// the rail by tint. The hues live in shell.css keyed by data-kind; this set only
// decides WHICH kinds are tinted (bookkeeping stamps and the state terminus keep
// the base grammar). The tint is always subordinate — a small swatch or a left
// accent beside a name that is always present, never the primary diamond or the
// green state node.
/** @type {Set<string>} */
export const TINTED_EVENT_KINDS = new Set([
  'licence-issued', 'licence-original-start', 'licence-version-original-start',
  'licence-cancelled', 'reserved-until',
]);

// The disagreement narrative's anchor id: disputed markers and entries link here
// so the visual (a hollow, tinted marker) and the verbal explanation reinforce.
export const DISAGREEMENT_ANCHOR_ID = 'record-disagreements';
// At or above this many competing dated claims, the dial carries the "examine"
// nudge (issue #921) — heavy disagreement is surfaced, not summarised away.
export const DISPUTE_NUDGE_THRESHOLD = 4;

// A representative single-line caption's width, as a fraction of the scale's
// minimum width (DIAL_AXIS_MIN_WIDTH_REM, the .scale min-width) — a reference the
// geometry tests use to reason about "near" vs "well-separated" markers. The LIVE
// tiering no longer keys off this single figure: it measures each caption's OWN
// width and tiers two markers apart exactly when their spans would overlap (see
// intervalOf in dialGeometry, issue #921 polish). Kept as documentation of the
// typical case and the tests' reference point.
const NEAR_DATED_CAPTION_WIDTH_REM = 7;
const DIAL_AXIS_MIN_WIDTH_REM = 600 / 16;
export const NEAR_DATED_SEPARATION_THRESHOLD_PERCENT = (NEAR_DATED_CAPTION_WIDTH_REM / DIAL_AXIS_MIN_WIDTH_REM) * 100;

// Whether a day-group is the agreeing origin shape (issues #921, #965): it holds
// all three origin kinds (issued, original start, version start), none of those
// kinds is also stated on a different day, no held vintage disagrees about any of
// them, and — where the series introduction month is known — the coinciding day
// is not before the series existed. Every divergence — a spread date, a surfaced
// disagreement, or a pre-series date — returns false, so the rail falls back to
// the plain grouped card with distinct rows. Record-scoped: this reads the held
// record's own coincidence, never an unqualified claim about the register.
/**
 * @param {{ day: string, events: DialEvent[] }} group
 * @param {{ day: string, events: DialEvent[] }[]} allGroups
 * @param {DialDisagreement[]} disagreements
 * @param {string | null} [seriesIntro]  the series' introduction month (yyyy-mm), when known
 * @returns {boolean}
 */
export function isAgreeingOriginGroup(group, allGroups, disagreements, seriesIntro = null) {
  const groupKinds = new Set(group.events.map((e) => e.kindId));
  if (!ORIGIN_KIND_IDS.every((k) => groupKinds.has(k))) return false;
  // Pre-series guard (issue #965): the "licence origin = issuance" story asserts
  // an issuance, so it must not fire when the coinciding origins predate the
  // callsign's own series — that would present an issuance of a callsign that did
  // not yet exist. Such a record falls to the plain grouped rows, where the
  // carried-history reading belongs.
  if (seriesIntro !== null && /^\d{4}-\d{2}/.test(group.day) && group.day.slice(0, 7) < seriesIntro) return false;
  // Divergence: an origin kind also stated on another day (dates differ).
  for (const other of allGroups) {
    if (other === group) continue;
    if (other.events.some((e) => isOriginKind(e.kindId))) return false;
  }
  // Divergence: a held vintage disagrees about one of the origin kinds. Matched
  // against the origin events' own labels, so no label vocabulary is duplicated.
  const originLabels = new Set(group.events.filter((e) => isOriginKind(e.kindId)).map((e) => e.label));
  return !disagreements.some((d) => originLabels.has(d.kindLabel));
}

// Vertical geometry of the dial scale, in px — the SINGLE source shared with
// shell.css. dialGeometry composes the tallest caption extent from these
// constants; the mount publishes them (and the derived --scale-h / --axis-top)
// as custom properties on the .scale element, and shell.css positions every
// marker from the same var()s, so the height budget the JS reserves and the
// layout the CSS paints cannot drift. A stacked or near-dated composition grows
// the panel; a lone compact reading keeps the default height.
export const DIAL_SCALE_GEOMETRY = {
  axisTopDefault: 136, // compact axis offset from the scale top; the panel only grows past this
  belowAxis: 74,       // room kept beneath the axis for the sighting (calibration) track
  tierStep: 34,        // each near-dated separation tier lifts a marker this far; kept a
                       //   few px above the rendered caption height so consecutive tiers
                       //   clear with breathing room, never touch (issue #921 polish)
  stackBase: 34,       // a co-dated stack's bottom clearance above the axis
  stackRowH: 15,       // rendered height of one named row in a stack
  stackDayH: 15,       // rendered height of the shared day line beneath a stack
  capBase: 46,         // a single marker's caption bottom clearance above the axis
  capH: 32,            // a single two-line caption's rendered height (a true upper bound
                       //   on the ~30.3px paint, so the reserved headroom never under-reserves)
  stemBase: 34,        // stem length from the axis
  dotBase: 30,         // diamond bottom clearance above the axis
  connBase: 30,        // stack connector bottom clearance above the axis
  connH: 6,            // stack connector length
  topMargin: 14,       // breathing room kept above the tallest composed caption
};

// A caption's estimated rendered width in px (issue #921 polish): the dial
// captions are 11px monospace, so width tracks character count. Clamped to the
// .cap max-width (14rem) and grown by the caption plate padding plus a small
// safety allowance (real glyph advances vary a touch, so estimating a little wide
// anchors a shade early — always safe, never an overflow). Pure, so both the
// edge decision and the caption geometry can reason about widths without a DOM.
const DIAL_MONO_CHAR_PX = 6.6;
const DIAL_CAP_MAX_PX = 224; // 14rem at 16px, the .cap max-width
const DIAL_CAP_CHROME_PX = 16; // caption plate padding + safety allowance
export const DIAL_AXIS_MIN_WIDTH_PX = DIAL_AXIS_MIN_WIDTH_REM * 16;
/** @param {string} text @returns {number} */
export function estimateCaptionWidthPx(text) {
  return Math.min(text.length * DIAL_MONO_CHAR_PX, DIAL_CAP_MAX_PX) + DIAL_CAP_CHROME_PX;
}

// Caption edge-anchoring (issue #921 polish): a dial caption is centred on its
// marker, so a marker near the axis extreme would push its caption past the scale
// edge — the overflow the owner's round-2 captures showed. WIDTH-AWARE: a caption
// only fits centred when the marker sits at least a half-caption-width from each
// edge, so a wider caption anchors further in than a narrow one. Measured against
// the scale's MINIMUM width (the worst case: captions occupy the largest fraction
// there), so the same anchoring holds at every viewport. Returns 'l' to anchor the
// caption's left to the marker (extend inward, rightward), 'r' to anchor its right
// (extend inward, leftward), or null to stay centred. Never truncates.
/** @param {number} leftPct @param {number} capWidthPx @returns {'l' | 'r' | null} */
export function captionEdge(leftPct, capWidthPx) {
  const halfPct = (capWidthPx / 2) / DIAL_AXIS_MIN_WIDTH_PX * 100;
  if (leftPct < halfPct) return 'l';
  if (leftPct > 100 - halfPct) return 'r';
  return null;
}

// The caption text a cluster paints — the single event's leading clause, or the
// widest row of a co-dated stack — used to estimate the cluster's caption width.
// The ' — ' split delimiter is the em dash KIND_LABELS (issue #954) is
// authored with (src/ci/build-callsign-event-shards.ts) — a build-time
// vocabulary separator, distinct from the copy registry's en-dash house
// style, so it stays an em dash here regardless of any copy-wording pass.
/** @param {string[]} labels @returns {string} */
export function clusterCaptionText(labels) {
  const clauses = labels.map((l) => l.split(' — ')[0]);
  return clauses.reduce((widest, c) => (c.length > widest.length ? c : widest), clauses[0] ?? '');
}

// The upward extent (px above the axis) a cluster's caption reaches at its tier:
// a co-dated stack grows by its row count, a lone marker by its two-line caption.
// The same arithmetic the stylesheet lays out, so the reserved headroom is a true
// upper bound on the painted height (issue #921 review).
/** @param {number} count @param {number} tier @returns {number} */
export function clusterCaptionExtent(count, tier) {
  const g = DIAL_SCALE_GEOMETRY;
  const lift = tier * g.tierStep;
  return count > 1
    ? g.stackBase + lift + count * g.stackRowH + g.stackDayH
    : g.capBase + lift + g.capH;
}

// Within-kind disagreements render EVERY distinct claim (issue #921): the shard
// keeps only the earliest-surviving value per kind on the primary strip and
// confines the competing dates to the disagreement block, which hid them from
// the instrument. This expands the event list so each camp day of a disagreeing
// kind becomes its own event — marked disputed and carrying that camp's asserting
// datasets — while an existing event on a camp day is marked disputed in place.
// The result feeds the normal layout machinery (same-day stacking, near-dated
// tiering, kind tints), so disputed claims collide and grow the panel exactly as
// undisputed ones do. No cap: heavy disagreement is surfaced, not summarised
// away. Events are returned in day order so the rail reads chronologically.
/**
 * @param {DialEvent[]} events
 * @param {DialDisagreement[]} disagreements
 * @returns {DialEvent[]}
 */
export function expandDisputedEvents(events, disagreements) {
  /** @type {DialEvent[]} */
  const out = events.map((e) => ({ ...e }));
  for (const d of disagreements) {
    const kindId = d.kindId ?? out.find((e) => e.label === d.kindLabel)?.kindId;
    for (const camp of d.camps) {
      const existing = out.find((e) => e.label === d.kindLabel && e.day === camp.day);
      if (existing !== undefined) {
        existing.disputed = true;
        continue;
      }
      out.push({
        day: camp.day,
        label: d.kindLabel,
        kindId,
        state: false,
        disputed: true,
        assertedBy: camp.datasets.map((ds) => ({ ...ds, nrows: 1 })),
      });
    }
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

// How many distinct competing dated claims a record holds across all its
// disagreeing kinds — the count behind the high-density "examine" nudge (issue
// #921). Each camp is one asserted date, so the total is the number of
// conflicting claims on the instrument.
/** @param {DialDisagreement[]} disagreements @returns {number} */
export function disputedClaimCount(disagreements) {
  return disagreements.reduce((n, d) => n + d.camps.length, 0);
}

// The most year labels the dial's scale carries: at its 600px minimum width
// that leaves each label about fifty pixels, clear of its neighbours.
export const DIAL_MAX_YEAR_LABELS = 12;
const DIAL_YEAR_STEPS = [1, 2, 5, 10, 20, 25, 50, 100];
/** @param {number} span whole years between the axis ends @returns {number} */
export function dialYearStep(span) {
  if (span <= 8) return 1;
  for (const step of DIAL_YEAR_STEPS.slice(1)) {
    if (Math.floor(span / step) + 1 <= DIAL_MAX_YEAR_LABELS) return step;
  }
  return DIAL_YEAR_STEPS[DIAL_YEAR_STEPS.length - 1];
}

// Pure geometry for the dial: map event days and sighting vintages onto one
// shared year axis. Returns the axis domain, the year ticks and each marker's
// left-percentage — everything the mount needs, and everything the test pins.
// Co-dated events collapse into one positioned cluster (carrying every event's
// label and kind), adjacent clusters closer than a caption width take stepped
// separation tiers, and an optional current-state terminus is positioned on the
// same axis.
/**
 * @param {DialEvent[]} events
 * @param {DialSighting[]} sightings
 * @param {{ label: string, day: string } | null} [state]  the current-state terminus, or null for none
 * @returns {{ minYear: number, maxYear: number, years: { year: number, left: number }[], events: { left: number, day: string, labels: string[], kinds: (string | null)[], disputed: boolean[], count: number, tier: number }[], sightings: { left: number, vintage: string, title?: string }[], state: { left: number, label: string, day: string, tier: number } | null, axisTop: number, scaleHeight: number }}
 */
export function dialGeometry(events, sightings, state = null) {
  const fracs = [
    ...events.map((e) => fractionalYear(e.day)),
    ...sightings.map((s) => fractionalYear(s.vintage)),
  ].filter((f) => !Number.isNaN(f));
  const minYear = fracs.length > 0 ? Math.floor(Math.min(...fracs)) : new Date().getFullYear();
  let maxYear = fracs.length > 0 ? Math.ceil(Math.max(...fracs)) : minYear + 1;
  if (maxYear <= minYear) maxYear = minYear + 1;
  const span = maxYear - minYear;
  // Positions map into an inset [4%, 96%] band, not the full width, so a marker
  // hard against the earliest or latest year keeps room for its centred caption
  // rather than clipping at the panel edge.
  /** @param {number} frac */
  const pos = (frac) => Math.max(0, Math.min(100, 4 + ((frac - minYear) / span) * 92));
  // Year ticks: every year on a short span, otherwise the smallest round step
  // that keeps the axis to DIAL_MAX_YEAR_LABELS (see dialYearStep). A
  // fixed two-year step drew 39 overlapping labels across a reservation stated
  // to run to 2099. Steps of five and over start on a multiple of the step.
  const step = dialYearStep(span);
  const firstTick = step >= 5 ? Math.ceil(minYear / step) * step : minYear;
  /** @type {{ year: number, left: number }[]} */
  const years = [];
  for (let y = firstTick; y <= maxYear; y += step) years.push({ year: y, left: pos(y) });
  const clusters = groupEventsByDay(events.filter((e) => !Number.isNaN(fractionalYear(e.day))))
    .map((grp) => {
      const labels = grp.events.map((e) => e.label);
      return { left: pos(fractionalYear(grp.day)), day: grp.day, labels, kinds: grp.events.map((e) => e.kindId ?? null), disputed: grp.events.map((e) => e.disputed === true), count: grp.events.length, tier: 0, capText: clusterCaptionText(labels) };
    });
  // Near-dated separation: walking the clusters left-to-right, any cluster
  // whose gap to the one before it is under the caption-width threshold joins a
  // run and steps up one tier; a gap at or above the threshold starts a fresh
  // run at tier 0. This keeps every caption in a crowded run at a distinct
  // height while leaving well-spaced markers flat.
  const g = DIAL_SCALE_GEOMETRY;
  // Base clearance and content height of a cluster's caption, in px — a stack
  // grows by its rows, a lone marker by its two-line caption.
  /** @param {{ count: number }} c */
  const baseOf = (c) => (c.count > 1 ? g.stackBase : g.capBase);
  /** @param {{ count: number }} c */
  const contentOf = (c) => (c.count > 1 ? c.count * g.stackRowH + g.stackDayH : g.capH);
  // Each caption's anchored horizontal span, as a fraction of the axis at the
  // MINIMUM scale width (the worst case for fit). A centred caption spans a half
  // each side of its marker; an edge-anchored one spans its full width inward. Two
  // captions must tier apart exactly when these spans would overlap (issue #921
  // polish), so the criterion tracks each caption's OWN width rather than a single
  // assumed figure.
  /** @param {{ left: number, capText: string }} t @returns {{ lo: number, hi: number }} */
  const spanOf = (t) => {
    const half = (estimateCaptionWidthPx(t.capText) / 2) / DIAL_AXIS_MIN_WIDTH_PX * 100;
    const edge = captionEdge(t.left, estimateCaptionWidthPx(t.capText));
    if (edge === 'l') return { lo: t.left, hi: t.left + 2 * half };
    if (edge === 'r') return { lo: t.left - 2 * half, hi: t.left };
    return { lo: t.left - half, hi: t.left + half };
  };
  // The current-state terminus joins the SAME tiering pass as the event clusters
  // (issue #921 polish): it is not one of the clusters, so without this a terminus
  // whose caption would overlap the newest event's would overprint it at tier 0.
  // Placed in the left-to-right pass, whichever sits rightmost lifts clear.
  const stateFrac = state !== null ? fractionalYear(state.day) : NaN;
  /** @type {{ left: number, count: number, tier: number, capText: string } | null} */
  const stateTierable = state !== null && !Number.isNaN(stateFrac) ? { left: pos(stateFrac), count: 1, tier: 0, capText: state.label } : null;
  const byLeft = [...clusters, ...(stateTierable !== null ? [stateTierable] : [])].sort((a, b) => a.left - b.left);
  for (let i = 1; i < byLeft.length; i += 1) {
    const prev = byLeft[i - 1];
    const cur = byLeft[i];
    // No horizontal overlap between the two captions → the later one stays flat.
    if (spanOf(cur).lo >= spanOf(prev).hi - 0.01) {
      cur.tier = 0;
      continue;
    }
    // Lift this caption clear of the previous caption's full painted top, so
    // overlapping captions never collide — whatever the mix of stacks, singles and
    // the state terminus (issue #921). At least one step.
    const prevTop = baseOf(prev) + prev.tier * g.tierStep + contentOf(prev);
    cur.tier = Math.max(1, Math.ceil((prevTop - baseOf(cur)) / g.tierStep));
  }
  // Compose the vertical height budget (issue #921 review): grow the scale so the
  // tallest stacked-and-tiered caption always clears the axis with no spill into
  // the controls above and no accidental scrollbar, and keep the compact default
  // when nothing needs the room. Stacks, near-dated singles and the state caption
  // are all measured at their tier.
  let maxExtent = 0;
  for (const c of clusters) maxExtent = Math.max(maxExtent, clusterCaptionExtent(c.count, c.tier));
  if (stateTierable !== null) maxExtent = Math.max(maxExtent, clusterCaptionExtent(1, stateTierable.tier));
  const axisTop = Math.max(g.axisTopDefault, maxExtent + g.topMargin);
  const scaleHeight = axisTop + g.belowAxis;
  const stateOut = state !== null && stateTierable !== null
    ? { left: stateTierable.left, label: state.label, day: state.day, tier: stateTierable.tier }
    : null;
  return {
    minYear,
    maxYear,
    years,
    events: clusters,
    sightings: sightings.filter((s) => !Number.isNaN(fractionalYear(s.vintage))).map((s) => ({ left: pos(fractionalYear(s.vintage)), vintage: s.vintage, title: s.title })),
    state: stateOut,
    axisTop,
    scaleHeight,
  };
}

// The current-state terminus (issue #921): the record's latest held status as a
// round node closing the event story on both the dial scale and the event rail
// (green when current, hollow when last recorded; shell.css draws both).
// It is an assertion-anchored claim, dated by the register list its status
// came from whenever that is dated: a newer sighting in an availability list
// carries no register status, so dating the status by it would make an old
// status look newer than it is. Only an undated status publication falls back to
// the newest sighting, then to the newest event day. It carries the latest
// dataset as its assertion-time provenance, so the terminus expands to which
// publication asserts it exactly as every other rail node does. Absent when the
// record carries no status, so a status-less record renders no terminus and
// never a bare node. A status that is not the newest register list's own row
// (see StatusCurrency) is labelled the last recorded state, never the current one.
/** @param {CallsignModel} model @returns {{ label: string, day: string, assertedBy: AssertedBy[], current: boolean } | null} */
export function currentStateNode(model) {
  if (model.latest === null || model.latest.statuses.length === 0) return null;
  const dataset = model.latest.dataset;
  let day = dataset.vintage != null && !Number.isNaN(fractionalYear(dataset.vintage)) ? dataset.vintage : null;
  if (day === null) {
    const sightingDays = model.dial.sightings.map((s) => s.vintage).filter((d) => !Number.isNaN(fractionalYear(d)));
    const eventDays = model.dial.events.map((e) => e.day).filter((d) => !Number.isNaN(fractionalYear(d)));
    const anchorDays = sightingDays.length > 0 ? sightingDays : eventDays;
    if (anchorDays.length === 0) return null;
    day = anchorDays.reduce((newest, d) => (fractionalYear(d) > fractionalYear(newest) ? d : newest));
  }
  const assertedBy = dataset.title !== '' ? [{ title: dataset.title, href: dataset.href, vintage: dataset.vintage, nrows: 1 }] : [];
  const current = model.currency.statusFromNewest;
  const suffix = current ? V1_COPY.callsign.dial.currentStateLabel : V1_COPY.callsign.dial.lastRecordedStateLabel;
  return { label: `${model.latest.statuses.join(' / ')} – ${suffix}`, day, assertedBy, current };
}

// ---------------------------------------------------------------------------
// Section mounts.

// A sideways scroller takes keyboard focus exactly when it scrolls: without it
// a keyboard user could never reach the dial's newer end on a phone, and with
// it at a width where nothing scrolls it would be a tab stop that does nothing.
// Call after layout, and again when the width changes.
/** @param {Element} scroller */
export function syncScrollerFocus(scroller) {
  if (scroller.scrollWidth > scroller.clientWidth) scroller.setAttribute('tabindex', '0');
  else scroller.removeAttribute('tabindex');
}

// A scale that scrolls opened at its earliest year, so on a phone the status
// the page is about began off-screen. It now opens with the state terminus
// centred, as far as the scale allows. Not simply at the right-hand end: a
// future-dated event (GB2RS's reservation window ends 2099-12-31) can sit far
// to the right of a terminus dated years earlier, and the right-hand end then
// hides the status. With no terminus drawn, it opens at the newest end. Called
// after layout through holdStateInView, which decides when it may run again.
/** @param {Element} scroller */
export function openAtState(scroller) {
  const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
  const state = scroller.querySelector('.ev.state');
  if (state === null) {
    scroller.scrollLeft = max;
    return;
  }
  const x = state.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft;
  scroller.scrollLeft = Math.min(max, Math.max(0, x - scroller.clientWidth / 2));
}

// Opening once was not enough: a page opened where nothing scrolls (a phone in
// landscape) and then narrowed (turned to portrait) left the status off-screen.
// So the scale is re-opened at its state on every resize - until the reader
// scrolls it themselves, after which it is never moved for them. Reader
// scrolling is recognised by the gestures that start it, not by the scroll
// position, because a resize can also move the position.
/**
 * Opens the scale at its state now, and returns the function to call on resize.
 * @param {Element} scroller
 * @returns {() => void}
 */
export function holdStateInView(scroller) {
  let readerScrolled = false;
  for (const gesture of ['wheel', 'pointerdown', 'touchstart']) {
    scroller.addEventListener(gesture, () => { readerScrolled = true; }, { passive: true });
  }
  // Only the keys that scroll: Tab passing through the focused box is not a
  // reader scrolling it.
  const scrollKeys = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
  scroller.addEventListener('keydown', (event) => {
    if (event instanceof KeyboardEvent && scrollKeys.has(event.key)) readerScrolled = true;
  });
  const reopen = () => { if (!readerScrolled) openAtState(scroller); };
  reopen();
  return reopen;
}

// Marks a state terminus whose status is not the newest register list's own, so
// the stylesheet can draw it apart from a current one; the label already says so
// in words, which stay the primary cue.
/** @param {HTMLElement} node @param {boolean} current */
function markStateCurrency(node, current) {
  if (!current) node.setAttribute('data-currency', 'last-recorded');
}

// The note saying what was typed against what was looked up, or null when they
// differ only in letter case or outer spaces (nothing a reader needs told), or
// when nothing was left to look up (the miss callout says that instead).
/** @param {LookupInput} input @returns {HTMLElement | null} */
function lookupInputNote(input) {
  if (lookupShape(input.lookedUp) === 'empty') return null;
  const shown = boundedQuery(input.lookedUp);
  const differs = input.removed.length > 0 || input.changed.length > 0 || input.spacesRemoved;
  if (!differs && !shown.truncated) return null;
  const c = V1_COPY.callsign.lookup;
  const note = el('p', { class: 'note muted lookup-input' });
  if (differs) {
    note.append(...fillTemplateNodes(c.entered, { entered: enteredNode(input), lookedUp: shown.text }));
    if (input.spacesRemoved) note.append(` ${c.spacesIgnored}`);
    if (input.changed.length > 0) note.append(` ${fillTemplate(c.changed, { pairs: boundedList(input.changed.map((p) => fillTemplate(c.changedPair, p))) })}`);
    if (input.removed.length > 0) note.append(` ${fillTemplate(c.leftOut, { chars: boundedList(input.removed.map((char) => (char.startsWith('U+') ? char : `"${char}"`))) })}`);
  }
  if (shown.truncated) note.append(`${differs ? ' ' : ''}${fillTemplate(c.truncated, { length: String(shown.length), shown: String(QUERY_DISPLAY_MAX) })}`);
  return note;
}

// The most distinct characters a note lists by name; the rest are counted, so
// a pasted page of symbols cannot make the note itself run off the screen.
const NOTE_LIST_MAX = 8;
/** @param {string[]} items @returns {string} */
function boundedList(items) {
  if (items.length <= NOTE_LIST_MAX) return items.join(', ');
  return `${items.slice(0, NOTE_LIST_MAX).join(', ')}, and ${items.length - NOTE_LIST_MAX} more`;
}

// The input as typed, for quoting inside a sentence: displayable (see
// displayable), bounded like every other echo of the query, and isolated in a
// <bdi> so right-to-left text in it cannot reorder the sentence around it.
/** @param {LookupInput} input @returns {HTMLElement} */
function enteredNode(input) {
  return el('bdi', null, boundedQuery(input.shown).text);
}

// fillTemplate for a sentence that carries an element: returns the pieces to
// append, each {name} replaced by its string or node.
/** @param {string} tpl @param {Record<string, string | Node>} vars @returns {(string | Node)[]} */
function fillTemplateNodes(tpl, vars) {
  /** @type {(string | Node)[]} */
  const out = [];
  let last = 0;
  for (const m of tpl.matchAll(/\{(\w+)\}/g)) {
    if (!Object.hasOwn(vars, m[1])) continue;
    out.push(tpl.slice(last, m.index), vars[m[1]]);
    last = (m.index ?? 0) + m[0].length;
  }
  out.push(tpl.slice(last));
  // A value ending in the "..." of a bounded query already ends the sentence,
  // so a template's own full stop straight after it is dropped rather than
  // printed as a fourth dot.
  for (let i = 1; i < out.length; i += 1) {
    const prev = out[i - 1];
    const cur = out[i];
    if (typeof prev === 'string' && prev.endsWith('...') && typeof cur === 'string' && cur.startsWith('.')) out[i] = cur.slice(1);
  }
  return out.filter((p) => p !== '');
}

// The miss: what was looked up is not held. Distinguishes input with nothing to
// look up, input not shaped like a callsign, and a callsign-shaped key that is
// simply absent - and offers the base callsign when the key ends in what looks
// like an operating suffix. Every branch keeps the register-safe absence wording.
/** @param {HTMLElement} head @param {CallsignModel} model */
function appendMiss(head, model) {
  const c = V1_COPY.callsign.lookup;
  const callout = el('div', { class: 'callout' });
  const lookedUp = boundedQuery(model.key).text;
  const shape = lookupShape(model.cleaned);
  if (shape === 'empty') {
    const entered = model.input != null ? enteredNode(model.input) : el('bdi', null, boundedQuery(displayable(model.key)).text);
    callout.append(...fillTemplateNodes(c.nothingToLookUp, { entered }));
    head.appendChild(callout);
    return;
  }
  const withSuffix = model.withSuffix ?? null;
  if (withSuffix !== null && withSuffix.length > 0) {
    // In place of saying there is no record: a suffix was asked about, and
    // this answers that.
    const tabled = model.suffixSeries?.levels.flatMap(({ rows }) => rows.map(({ callsign }) => callsign)) ?? null;
    const one = withSuffix.length === 1;
    const sentence = tabled === null ? (one ? c.withSuffixOne : c.withSuffix) : one ? c.withSuffixTabledOne : c.withSuffixTabled;
    callout.append(fillTemplate(sentence, { suffix: lookedUp, count: String(withSuffix.length) }));
    // The table of every series has the rest.
    const listed = tabled === null ? withSuffix : withSuffix.filter((callsign) => !tabled.includes(callsign));
    if (tabled !== null && listed.length > 0) callout.append(` ${c.withSuffixElsewhere}`);
    if (listed.length > 0) callout.appendChild(el('ul', { class: 'with-suffix' }, listed.map((callsign) => el('li', null, callsignLink(callsign)))));
  } else {
    if (shape === 'unrecognised') callout.append(`${fillTemplate(c.unrecognisedShape, { lookedUp })} `);
    callout.append(fillTemplate(c.noRecord, { lookedUp }));
    if (withSuffix !== null) callout.append(` ${fillTemplate(c.withSuffixNone, { suffix: lookedUp })}`);
  }
  head.appendChild(callout);
  // Every way onward, then an aside for each thing worth knowing: none stands
  // in for another. The callsigns among words are offered in place of those in
  // the text with its spaces out, which runs one callsign into the next.
  const amongWords = model.amongWords ?? [];
  if (amongWords.length > 1) {
    callout.appendChild(el('p', { class: 'callout-lead' }, amongWords.length > OFFERED_MAX
      ? `${c.oneAtATime} ${fillTemplate(c.firstOfSeveral, { shown: String(OFFERED_MAX), count: String(amongWords.length) })}`
      : c.oneAtATime));
  }
  const ways = amongWords.length > 0 ? amongWords.slice(0, OFFERED_MAX) : model.typedPieces?.onward ?? [];
  for (const way of ways) callout.appendChild(wayOnward(way));
  for (const { callsign, swaps } of model.lookalikes ?? []) {
    const said = swaps.map((s) => fillTemplate(c.lookalikeSwap, { from: c.characters[s.from], to: c.characters[s.to] })).join(' and ');
    callout.appendChild(el('p', { class: 'callout-lead' }, fillTemplate(c.lookalike, { callsign, swaps: said })));
    callout.appendChild(wayOnward(callsign));
  }
  if (model.startOf != null) {
    callout.appendChild(el('p', { class: 'callout-lead' }, fillTemplate(c.startOfSeries, { lookedUp })));
    callout.appendChild(el('p', { class: 'callout-action' }, link(seriesHref(model.startOf), fillTemplate(V1_COPY.callsign.seriesLinkOut, { series: seriesName(model.startOf) }))));
  }
  if (model.suffixWithheld === true) {
    const notes = V1_COPY.callsign.partNotes;
    const gb = (model.withSuffix ?? []).some((callsign) => /^GB\d/.test(callsign)) ? `${fillTemplate(notes.suffixGb, { suffix: lookedUp })} ` : '';
    const body = el('p', null, `${withheldNote(lookedUp)} ${gb}`);
    body.appendChild(link('withheld-suffixes.html', notes.suffixWithheldMore));
    head.appendChild(goodToKnow(body));
  }
  for (const more of model.letterAsides ?? []) head.appendChild(letterAside(more));
  for (const addition of model.typedPieces?.additions ?? []) head.appendChild(goodToKnow(additionBody(addition)));
}

// What is said of a suffix typed after a callsign. What is recorded of this
// very suffix is said in place of the guess that it "looks like" an operating
// one.
/** @param {TypedPieces['additions'][number]} addition @returns {HTMLElement} */
function additionBody(addition) {
  const c = V1_COPY.callsign.lookup;
  const { suffix, uses } = addition;
  const lookedUp = boundedQuery(addition.text).text;
  const p = el('p');
  if (uses === null) {
    p.append(fillTemplate(c.operatingSuffix, { lookedUp, suffix }));
    // The hint uses the term without defining it: the glossary's definition
    // is offered beside it, and not restated here.
    p.appendChild(termCue('operatingSuffix'));
    return p;
  }
  const letter = V1_COPY.callsign.regionalLetter;
  p.append(fillTemplate(c.suffixUsedForATime, { lookedUp, suffix }));
  for (const use of uses) {
    p.append(fillTemplate(c.suffixUse, {
      recordedBy: use.recordedBy,
      suffix,
      period: use.period,
      reason: use.reason,
      notice: Object.hasOwn(letter.usedForATimeNotice, use.notice) ? letter.usedForATimeNotice[/** @type {keyof typeof letter.usedForATimeNotice} */ (use.notice)] : '',
    }));
  }
  p.append(c.suffixNotThisCallsign);
  const body = el('div', { class: 'suffix-used-for-a-time' });
  body.appendChild(p);
  // As for a letter: where such suffixes are listed with their sources.
  const further = el('p', { class: 'good-to-know-more' });
  further.appendChild(link('anatomy.html#temporary-suffixes', c.suffixUsedForATimeMore));
  body.appendChild(further);
  return body;
}

// The callsign the contest table lists another against, as a sentence with a
// link to its page.
/** @param {string} sentence @param {string} callsign @returns {(string | Node)[]} */
function listedAgainst(sentence, callsign) {
  return fillTemplateNodes(sentence, { callsign: callsignLink(callsign) });
}

// The answer for a contest callsign the table lists, in the same order as a
// held record's: the status, what may change how it reads, and its source.
/** @param {HTMLElement} head @param {ContestListing} listing @param {string} lookedUp */
function appendContestAnswer(head, listing, lookedUp) {
  const c = V1_COPY.callsign.contestAnswer;
  const { code, status } = listing;
  const answer = el('p', { class: 'cs-answer' }, fillTemplate(c.answer, { status }));
  answer.setAttribute('data-current', '');
  head.appendChild(answer);
  if (lookedUp !== code) {
    const box = el('div', { class: 'callout cs-caveats' });
    box.appendChild(el('p', { class: 'cs-answer-caveat' }, fillTemplate(c.rendering, { code, lookedUp })));
    head.appendChild(box);
  }
  const note = el('p', { class: 'note' }, fillTemplate(c.source, { date: dayInWords(listing.updated) }));
  if (listing.against !== null) note.append(...listedAgainst(c.against, listing.against));
  note.append(fillTemplate(c.notInFiles, { code }));
  head.appendChild(note);
}

// The way onward from a miss: what to look up instead. It answers the miss,
// so it sits in the same box, and what is merely worth knowing about the
// typed text is kept apart from it (goodToKnow).
/** @param {string} base @returns {HTMLElement} */
function wayOnward(base) {
  const p = el('p', { class: 'callout-action' });
  const a = link(callsignHref(base), '');
  a.append(...fillTemplateNodes(V1_COPY.callsign.lookup.operatingSuffixTry, { base: el('span', { class: 'cs' }, boundedQuery(base).text) }));
  p.appendChild(a);
  return p;
}

// Something worth knowing that is not the answer and asks nothing of the
// reader: labelled as an aside, and holding no way onward of its own.
/** @param {HTMLElement} body @returns {HTMLElement} */
function goodToKnow(body) {
  const aside = el('aside', { class: 'good-to-know' });
  aside.appendChild(el('p', { class: 'good-to-know-label' }, V1_COPY.callsign.lookup.goodToKnow));
  aside.appendChild(body);
  return aside;
}

// Ofcom's words for a status, and the glossary entry that explains each. A word
// not here is shown with no explanation rather than with a guess at one.
/** @type {ReadonlyMap<string, import('./glossary.js').GlossaryKey>} */
export const STATUS_TERMS = new Map([
  ['Allocated', 'statusAllocated'],
  ['Reserved', 'statusReserved'],
  ['Available', 'statusAvailable'],
  ['Forbidden', 'statusForbidden'],
  ['Live', 'statusOther'],
  ['Surrendered', 'statusOther'],
  ['Terminated', 'statusOther'],
  ['Quarantine', 'statusOther'],
]);

// Which register list the latest status row came from, and whether the
// callsign is in the newest register list held (see StatusCurrency). A row
// with a blank status is described as listed with no status recorded - never
// with a sentence about a status it does not have.
/** @param {CallsignModel} model @returns {HTMLElement | null} */
function currencyNote(model) {
  const c = V1_COPY.callsign.currency;
  const cur = model.currency;
  const hasStatus = model.latest !== null && model.latest.statuses.length > 0;
  /** @type {(string | Node)[][]} */
  const parts = [];
  if (model.latest !== null) {
    const publication = fileRefNode(publicationName(model.latest.dataset), fileRefOf(model.latest.dataset));
    if (cur.statusFromNewest) parts.push(fillTemplateNodes(hasStatus ? c.recordedInNewest : c.noStatusInNewest, { publication }));
    else parts.push(fillTemplateNodes(hasStatus ? c.recordedIn : c.noStatusIn, { publication }));
  }
  if (!cur.known) {
    parts.push([c.newestUnknown]);
  } else if (!cur.statusFromNewest && cur.newest !== null) {
    // Not being in it at all is said in the box above: see answerCaveatLines.
    if (cur.inNewest) parts.push([fillTemplate(c.listedInNewest, { newest: dayInWords(cur.newest) })]);
    if (hasStatus) parts.push([c.lastHeld]);
  }
  for (const status of model.latest?.statuses ?? []) {
    const term = STATUS_TERMS.get(status);
    if (term !== undefined) parts.push([inlineTerm(term, fillTemplate(c.statusMeans, { status }))]);
  }
  if (parts.length === 0) return null;
  const note = el('p', { class: 'note status-currency' });
  parts.forEach((part, i) => {
    if (i > 0) note.append(' ');
    note.append(...part);
  });
  if (!cur.statusFromNewest) note.setAttribute('data-currency', 'last-recorded');
  return note;
}

// Everything that changes how the answer reads, in the order a reader needs it:
// whose record this is, why the status reads as it does, whether it is still
// listed, then what was noted about the licence. A routine note is not one of
// these and stays outside the box.
/** @param {CallsignModel} model @returns {string[]} */
function answerCaveatLines(model) {
  const c = V1_COPY.callsign;
  const cur = model.currency;
  /** @type {string[]} */
  const lines = [];
  if (model.viaRendering) {
    // Called regional only where the table says the letter is; a letter it does
    // not list is said to be unlisted, and the record shown is named either way.
    const letter = model.typedLetter ?? null;
    if (letter !== null && !letter.listed) lines.push(fillTemplate(c.viaUnlistedLetterNote, { cleaned: model.cleaned, key: model.key, meaning: letter.text }));
    else lines.push(fillTemplate(model.ownHeld === true ? c.viaRenderingHeldNote : c.viaRenderingNote, { cleaned: model.cleaned, key: model.key }) + (letter === null ? '' : ` ${letter.text}`));
  }
  if (model.twin !== null) {
    // Quoted, because the rows can differ by no more than a space. Rows alike
    // in both are counted: one corrupt file repeats an error code on fourteen.
    /** @type {Map<string, { raw: string, status: string, count: number }>} */
    const kinds = new Map();
    for (const v of model.twin.variants) {
      const id = JSON.stringify([v.raw, v.status]);
      const kind = kinds.get(id) ?? { raw: v.raw, status: v.status !== '' ? v.status : c.twin.rowNoStatus, count: 0 };
      kind.count += 1;
      kinds.set(id, kind);
    }
    const rows = [...kinds.values()].map((k) => `“${asWritten(k.raw)}” (${k.status}${k.count > 1 ? `, ${fillTemplate(c.twin.rowsAlike, { count: String(k.count) })}` : ''})`);
    lines.push(fillTemplate(c.twin.caveat, { rows: rows.join('; ') }));
  }
  if (cur.known && !cur.inNewest && cur.newest !== null) {
    const hasStatus = model.latest !== null && model.latest.statuses.length > 0;
    const leftOut = cur.newestLeavesOut ?? null;
    lines.push([fillTemplate(c.currency.notInNewest, { newest: dayInWords(cur.newest) }), ...(leftOut === null ? [] : [fillTemplate(c.currency.newestLeavesOut, { what: leftOut })]), ...(hasStatus ? [c.currency.statusElsewhere] : []), c.currency.absence].join(' '));
  }
  return [...lines, ...(model.answerCaveats ?? [])];
}

/** @param {HTMLElement} host @param {CallsignModel} model */
function mountFastAnswer(host, model) {
  const head = el('header', { class: 'cshead surface' });
  // A miss is headed by what was looked up (or, with nothing left to look up,
  // by the input made displayable); a found record by the record's own key.
  const heading = !model.found && model.input != null ? lookupLabel(model.input) : boundedQuery(displayable(model.key)).text;
  const h1 = el('h1', null, heading);
  const damaged = model.damaged ?? null;
  if (damaged !== null) h1.append(' ', el('span', { class: 'fileref-warn cs-warn', role: 'img', 'aria-label': V1_COPY.callsign.damaged.mark }, '!'));
  head.appendChild(h1);
  const inputNote = model.input != null ? lookupInputNote(model.input) : null;
  if (!model.found) {
    const listing = model.contestListing ?? null;
    if (listing !== null) appendContestAnswer(head, listing, model.cleaned);
    if (inputNote !== null) head.appendChild(inputNote);
    if (listing === null) appendMiss(head, model);
    host.appendChild(head);
    return;
  }

  // The answer, as a sentence straight under the callsign: the status, then
  // the licence. A blank status or licence is said in words (many legitimate
  // allocations carry no licence type), never left as a gap or a dash. The
  // series is not repeated here: it is the start of the callsign in the
  // heading above.
  const statuses = model.latest !== null ? model.latest.statuses : [];
  const products = model.latest !== null ? model.latest.products : [];
  const hasStatus = statuses.length > 0;
  const c = V1_COPY.callsign;
  const sentence = !hasStatus && products.length === 0
    ? c.answerNoStatusOrProduct
    : [hasStatus ? `${statuses.join(' / ')}.` : c.answerNoStatus, products.length > 0 ? `${products.join(' / ')}.` : c.answerNoProduct].join(' ');
  const answer = el('p', { class: 'cs-answer' }, sentence);
  // Marked as current only when the status is the newest register list's
  // own. Unmarked, the line is set quieter: beside a ten-year-old status, a
  // mark of currency read as the present one.
  if (model.currency.statusFromNewest && hasStatus) answer.setAttribute('data-current', '');
  head.appendChild(answer);
  const caveats = answerCaveatLines(model);
  if (caveats.length > 0 || damaged !== null) {
    const box = el('div', { class: 'callout cs-caveats' });
    if (damaged !== null) {
      const p = el('p', { class: 'cs-answer-caveat cs-damaged' }, damaged.what);
      if (damaged.joinedTo !== null) p.append(...fillTemplateNodes(c.damaged.joined, { callsign: callsignLink(damaged.joinedTo) }));
      else p.append(damaged.unknown);
      box.appendChild(p);
    }
    for (const caveat of caveats) box.appendChild(el('p', { class: 'cs-answer-caveat' }, caveat));
    head.appendChild(box);
  }
  const currency = currencyNote(model);
  if (currency !== null) head.appendChild(currency);
  // What was done to the typed text comes after the answer, not between the
  // callsign and it.
  if (inputNote !== null) head.appendChild(inputNote);
  // The record shown has no such letter, so its anatomy will not say this.
  if (model.viaRendering && model.typedLetter?.more !== undefined) head.appendChild(letterAside(model.typedLetter.more));
  host.appendChild(head);
}

// Give a dial marker its tooltip (issue #921, A2): the same text on `title` (the
// hover tooltip) and `aria-label` (the accessible equivalent), so a marker is
// never a bare unlabelled dot. The scale as a whole keeps its role="img"
// overview; these per-marker labels name the individual reading.
/** @param {HTMLElement} node @param {string} text */
function markerTooltip(node, text) {
  node.setAttribute('title', text);
  node.setAttribute('aria-label', text);
}

// Apply a kind-tint to a node (issue #921): mark it with data-kind so shell.css
// paints the kind's swatch/accent. Only the licensing event kinds are tinted;
// anything else is left in the base grammar. The tint is decorative — the event
// name is always present, so it is never the sole discriminator.
/** @param {HTMLElement} node @param {string | null | undefined} kindId */
function applyKindTint(node, kindId) {
  if (kindId != null && TINTED_EVENT_KINDS.has(kindId)) node.setAttribute('data-kind', kindId);
}

// Publish the composed vertical geometry as custom properties on the scale (issue
// #921): --scale-h / --axis-top are the height and axis offset dialGeometry grew
// to fit this composition; the rest are the shared constant offsets shell.css
// lays every marker out from. One writer keeps the JS budget and the CSS layout
// locked together.
/** @param {HTMLElement} scale @param {{ scaleHeight: number, axisTop: number }} geo */
function applyScaleGeometry(scale, geo) {
  const g = DIAL_SCALE_GEOMETRY;
  /** @type {Record<string, number>} */
  const props = {
    '--scale-h': geo.scaleHeight, '--axis-top': geo.axisTop, '--tier-step': g.tierStep,
    '--stem-base': g.stemBase, '--dot-base': g.dotBase, '--cap-base': g.capBase,
    '--stack-base': g.stackBase, '--stack-row-h': g.stackRowH, '--stack-day-h': g.stackDayH,
    '--conn-base': g.connBase, '--conn-h': g.connH,
  };
  for (const [k, v] of Object.entries(props)) scale.style.setProperty(k, `${v}px`);
}

// The instrument legend (issue #921, A2): a plain-English row decoding the dial
// so a first-time reader need not infer the marker vocabulary from prose. Each
// marker TYPE is named only when it is actually drawn (no phantom entries), and
// the row is the natural home for the kind-tint scheme — every tinted kind
// present is named beside a swatch in its stable hue, so the colour scheme is
// learnable. Returns null when there is nothing to decode.
/**
 * @param {{ hasEvents: boolean, hasSightings: boolean, hasState: boolean, stateIsCurrent: boolean, stateChecked: boolean, hasDisputed: boolean, tintedKinds: string[] }} present
 * @returns {HTMLElement | null}
 */
function buildDialLegend(present) {
  if (!present.hasEvents && !present.hasSightings && !present.hasState) return null;
  const legend = el('div', { class: 'dial-legend' });
  legend.setAttribute('role', 'group');
  legend.setAttribute('aria-label', V1_COPY.callsign.dial.legendLabel);
  legend.appendChild(el('span', { class: 'dl-lbl' }, V1_COPY.callsign.dial.legendLabel));
  /** @param {string} markCls @param {string} text @returns {HTMLElement} the marker sample */
  const item = (markCls, text) => {
    const it = el('span', { class: 'dl-item' });
    const mk = el('span', { class: `dl-mk ${markCls}` });
    it.appendChild(mk);
    it.append(` ${text}`);
    legend.appendChild(it);
    return mk;
  };
  if (present.hasEvents) item('ev', V1_COPY.callsign.dial.legendEvent);
  if (present.hasSightings) item('si', V1_COPY.callsign.dial.legendSighting);
  if (present.hasState) {
    const d = V1_COPY.callsign.dial;
    // The sample carries the terminus's own currency mark, so the stylesheet
    // draws it in the terminus's shape and fill (callsign-dial-style.test.ts
    // holds every legend sample to its mark).
    markStateCurrency(item('state', present.stateIsCurrent ? d.legendState : present.stateChecked ? d.legendLastRecordedState : d.legendUncheckedState), present.stateIsCurrent);
  }
  if (present.hasDisputed) item('disputed', V1_COPY.callsign.dial.legendDisputed);
  const kindNames = V1_COPY.callsign.dial.kindLegend;
  for (const kindId of present.tintedKinds) {
    // A tinted kind with no registered legend name is skipped rather than drawn
    // nameless — the swatch is never the sole cue.
    if (!Object.hasOwn(kindNames, kindId)) continue;
    const name = kindNames[/** @type {keyof typeof kindNames} */ (kindId)];
    const it = el('span', { class: 'dl-item' });
    const sw = el('span', { class: 'dl-sw' });
    sw.setAttribute('data-kind', kindId);
    it.appendChild(sw);
    it.append(` ${name}`);
    legend.appendChild(it);
  }
  return legend;
}

// The tinted event kinds present among a record's events, in first-seen order —
// the set the legend names beside their swatches. Bookkeeping and the state
// terminus keep the base grammar, so only the TINTED_EVENT_KINDS appear.
/** @param {DialEvent[]} events @returns {string[]} */
function tintedKindsPresent(events) {
  /** @type {string[]} */
  const out = [];
  for (const e of events) {
    if (e.kindId != null && TINTED_EVENT_KINDS.has(e.kindId) && !out.includes(e.kindId)) out.push(e.kindId);
  }
  return out;
}

// The bitemporal dial (the signature element).
/** @param {HTMLElement} host @param {CallsignModel} model */
function mountEvidenceDial(host, model) {
  const surface = el('section', { class: 'surface' });
  surface.appendChild(sectionLabel(V1_COPY.callsign.evidenceLabel));
  surface.appendChild(el('p', { class: 'note' }, V1_COPY.callsign.evidenceLead));
  // A one-line worked micro-example in the framing copy (issue #921, A2): reads
  // one diamond and one pip so the event-time / assertion-time distinction is
  // concrete before the reader meets the instrument.
  surface.appendChild(el('p', { class: 'note dial-example' }, V1_COPY.callsign.dial.microExample));

  const dial = el('div', { class: 'dial' });

  // Upper track label + gloss (verbatim).
  const evLab = el('div', { class: 'tracklab event' });
  evLab.appendChild(el('span', { class: 'sw' }));
  evLab.appendChild(el('b', null, V1_COPY.callsign.dial.eventLabel));
  // The one-line gloss stays verbatim in the prose; a "?" cue after it opens the
  // fuller definition as a popover rather than sending the reader off the page
  // (issue #921, B1). Kept as a trailing sibling so the verbatim gloss text is
  // never broken up.
  evLab.append(` — ${V1_COPY.callsign.dial.eventGloss.replace(`${V1_COPY.callsign.dial.eventLabel} — `, '')} `);
  evLab.appendChild(termCue('eventTime'));
  dial.appendChild(evLab);

  // Controls.
  const ctl = el('div', { class: 'dial-ctl' });
  ctl.setAttribute('role', 'group');
  ctl.setAttribute('aria-label', 'Highlight one clock');
  const scale = el('div', { class: 'scale' });
  scale.setAttribute('role', 'img');
  /** @param {string} label @param {'both'|'event'|'assert'} track @param {boolean} pressed */
  const ctlBtn = (label, track, pressed) => {
    const b = el('button', null, label);
    b.setAttribute('type', 'button');
    b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', () => {
      for (const other of ctl.querySelectorAll('button')) other.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-pressed', 'true');
      scale.classList.toggle('dim-assert', track === 'event');
      scale.classList.toggle('dim-event', track === 'assert');
    });
    return b;
  };
  ctl.appendChild(ctlBtn(V1_COPY.callsign.dial.showBoth, 'both', true));
  ctl.appendChild(ctlBtn(V1_COPY.callsign.dial.eventOnly, 'event', false));
  ctl.appendChild(ctlBtn(V1_COPY.callsign.dial.assertOnly, 'assert', false));
  dial.appendChild(ctl);

  // The scale.
  const stateNode = currentStateNode(model);
  // Expand within-kind disagreements into a marker per distinct claim (issue #921)
  // before laying out, so disputed claims join the same stacking/tiering machinery.
  const events = expandDisputedEvents(model.dial.events, model.dial.disagreements);
  const geo = dialGeometry(events, model.dial.sightings, stateNode);
  const ariaBits = [`One year axis from ${geo.minYear} to ${geo.maxYear}.`];
  if (geo.events.length > 0) ariaBits.push(`Event time, above the axis: ${geo.events.flatMap((c) => c.labels.map((l) => `${l} (${c.day})`)).join('; ')}.`);
  if (geo.sightings.length > 0) ariaBits.push(`Assertion time, below the axis: ${geo.sightings.length} publication sightings.`);
  if (geo.state !== null) {
    const by = stateNode !== null && stateNode.assertedBy.length > 0 ? `, asserted by ${stateNode.assertedBy[0].title}` : '';
    ariaBits.push(`${geo.state.label}, as of ${geo.state.day}${by}.`);
  }
  scale.setAttribute('aria-label', ariaBits.join(' '));
  applyScaleGeometry(scale, geo);
  scale.appendChild(el('div', { class: 'axis' }));
  for (const y of geo.years) {
    const yr = el('div', { class: 'yr' }, String(y.year));
    yr.setAttribute('style', `left:${y.left.toFixed(1)}%`);
    scale.appendChild(yr);
  }
  for (const cl of geo.events) {
    // The separation tier rides a CSS custom property; the stylesheet steps the
    // stem, dot and caption up by it so a near-dated run's captions never
    // overlap while every x stays true (issue #921).
    const allDisputed = cl.disputed.every((d) => d);
    const cls = ['ev'];
    if (cl.count > 1) cls.push('stacked');
    // A single wholly-disputed marker reads hollow; a stack marks its disputed
    // rows individually and only goes hollow when every row is disputed.
    if (allDisputed) cls.push('disputed');
    const marker = el('div', { class: cls.join(' ') });
    marker.setAttribute('style', `left:${cl.left.toFixed(1)}%;--tier:${cl.tier}`);
    // Anchor the caption inward when a centred caption would overflow the scale
    // edge, sized to this cluster's own caption width (issue #921 polish).
    const edge = captionEdge(cl.left, estimateCaptionWidthPx(clusterCaptionText(cl.labels)));
    if (edge !== null) marker.setAttribute('data-edge', edge);
    if (cl.count === 1) applyKindTint(marker, cl.kinds[0]);
    marker.appendChild(el('span', { class: 'stem' }));
    marker.appendChild(el('span', { class: 'dot' }));
    if (cl.count === 1) {
      // A single event shows the leading clause of its kind label, the day
      // beneath — no interaction needed to read what happened.
      const cap = el('span', { class: 'cap' }, cl.labels[0].split(' — ')[0]);
      cap.appendChild(el('small', null, cl.day));
      marker.appendChild(cap);
      markerTooltip(marker, fillTemplate(V1_COPY.callsign.dial.tooltipEvent, { label: cl.labels[0], day: cl.day }));
    } else {
      // Co-dated events: the centred vertical stack (issue #921). Every event is
      // named on its own row in record order, the shared day shown once beneath.
      // No count teaser and nothing to hunt for — a tall stack is accepted. Each
      // row carries its own kind tint and disputed state so a mixed day reads
      // honestly.
      marker.appendChild(el('span', { class: 'conn' }));
      const stack = el('span', { class: 'vstack' });
      cl.labels.forEach((label, i) => {
        const r = el('span', { class: cl.disputed[i] ? 'r disputed' : 'r' }, label.split(' — ')[0]);
        applyKindTint(r, cl.kinds[i]);
        stack.appendChild(r);
      });
      stack.appendChild(el('span', { class: 'd' }, cl.day));
      markerTooltip(marker, fillTemplate(V1_COPY.callsign.dial.tooltipEvent, { label: cl.labels.join('; '), day: cl.day }));
      marker.appendChild(stack);
    }
    scale.appendChild(marker);
  }
  // The current-state terminus — the record's latest held status, in the green
  // node the shell already styles (.scale .ev.state), closing the event story.
  if (geo.state !== null) {
    const marker = el('div', { class: 'ev state' });
    markStateCurrency(marker, stateNode !== null && stateNode.current);
    marker.setAttribute('style', `left:${geo.state.left.toFixed(1)}%;--tier:${geo.state.tier}`);
    const sEdge = captionEdge(geo.state.left, estimateCaptionWidthPx(geo.state.label));
    if (sEdge !== null) marker.setAttribute('data-edge', sEdge);
    marker.appendChild(el('span', { class: 'stem' }));
    marker.appendChild(el('span', { class: 'dot' }));
    const cap = el('span', { class: 'cap' }, geo.state.label);
    cap.appendChild(el('small', null, geo.state.day));
    // The dial marker cannot host a disclosure fold; its assertion-time
    // provenance rides the title/aria instead, with the expandable fold on the
    // matching event-rail terminus. Every state node carries a tooltip naming its
    // status and date, gaining the asserting publication when one is held.
    if (stateNode !== null && stateNode.assertedBy.length > 0) {
      const source = citedPublication(stateNode.assertedBy[0]);
      markerTooltip(marker, fillTemplate(V1_COPY.callsign.dial.tooltipStateAssertedBy, { label: geo.state.label, day: geo.state.day, source }));
    } else {
      markerTooltip(marker, fillTemplate(V1_COPY.callsign.dial.tooltipState, { label: geo.state.label, day: geo.state.day }));
    }
    marker.appendChild(cap);
    scale.appendChild(marker);
  }
  for (const si of geo.sightings) {
    const marker = el('div', { class: 'si' });
    marker.setAttribute('style', `left:${si.left.toFixed(1)}%`);
    marker.appendChild(el('span', { class: 'stem' }));
    marker.appendChild(el('span', { class: 'pip' }));
    // Each pip names the publication that recorded the sighting and its vintage
    // (issue #921, A2), falling back to the vintage alone when no title is held.
    markerTooltip(marker, si.title != null && si.title !== ''
      ? fillTemplate(V1_COPY.callsign.dial.tooltipSighting, { title: si.title, vintage: si.vintage })
      : fillTemplate(V1_COPY.callsign.dial.tooltipSightingNoTitle, { vintage: si.vintage }));
    scale.appendChild(marker);
  }
  // Only the scale scrolls on a narrow screen. When the whole instrument was the
  // scroller, opening it at its newest end pushed the track labels, the clock
  // buttons and the legend out of view to the left. The scroller is named; it
  // takes keyboard focus only while it scrolls (syncScrollerFocus) and opens at
  // its state terminus (openAtState), both from the page script after layout.
  const scroller = el('div', { class: 'dial-scroll' });
  scroller.setAttribute('role', 'group');
  scroller.setAttribute('aria-label', V1_COPY.callsign.dial.scrollerLabel);
  scroller.appendChild(scale);
  dial.appendChild(scroller);

  // Lower track label + gloss (verbatim).
  const asLab = el('div', { class: 'tracklab assert' });
  asLab.appendChild(el('span', { class: 'sw' }));
  asLab.appendChild(el('b', null, V1_COPY.callsign.dial.assertLabel));
  asLab.append(` — ${V1_COPY.callsign.dial.assertGloss.replace(`${V1_COPY.callsign.dial.assertLabel} — `, '')} `);
  asLab.appendChild(termCue('assertionTime'));
  dial.appendChild(asLab);

  // The instrument legend (issue #921, A2): decode the marker vocabulary and the
  // kind-tint scheme, naming only the marker types actually drawn on this record.
  const legend = buildDialLegend({
    hasEvents: geo.events.length > 0,
    hasSightings: geo.sightings.length > 0,
    hasState: geo.state !== null,
    stateIsCurrent: model.currency.statusFromNewest,
    stateChecked: model.currency.known,
    hasDisputed: events.some((e) => e.disputed === true),
    tintedKinds: tintedKindsPresent(events),
  });
  if (legend !== null) dial.appendChild(legend);

  // Reading / calibration note.
  const note = el('div', { class: 'dial-note' });
  const g1 = el('span', { class: 'g event' });
  g1.appendChild(el('b', null, V1_COPY.callsign.dial.readingLead));
  // The count is honest about CLAIMS: every distinct dated event reading, disputed
  // ones included (issue #921), so a record whose vintages disagree reads as more
  // claims, not fewer.
  const claimCount = events.length;
  g1.append(` – ${claimCount} dated event claim${claimCount === 1 ? '' : 's'} on the primary scale.`);
  note.appendChild(g1);
  const g2 = el('span', { class: 'g assert' });
  g2.appendChild(el('b', null, V1_COPY.callsign.dial.calibrationLead));
  g2.append(` – ${geo.sightings.length} sighting${geo.sightings.length === 1 ? '' : 's'}. ${V1_COPY.callsign.dial.calibrationNote}`);
  note.appendChild(g2);
  dial.appendChild(note);

  // Series-introduction context marker (issue #921): only when meta.json
  // records when this callsign's SERIES was opened. A series-level fact that
  // frames the event scale — never a claim about this record's own issuance.
  // Carries an asserted-by fold like every other rail row (issue #954), when
  // meta.json ships the citation; rendered without one otherwise, honestly,
  // rather than inventing a source.
  if (model.seriesIntro !== null && model.series !== null) {
    const context = el('div', { class: 'dial-context' });
    context.appendChild(provenanceChip('context'));
    const text = V1_COPY.callsign.dial.seriesIntro
      .replace('{series}', model.series)
      .replace('{month}', formatSeriesIntroMonth(model.seriesIntro));
    context.append(` ${text}.`);
    if (model.seriesIntroSource !== null) context.appendChild(assertedByFold([model.seriesIntroSource]));
    dial.appendChild(context);
  }

  // High-density disagreement nudge (issue #921): where a record carries many
  // competing dated claims the instrument is deliberately cluttered — the mess is
  // the signal. Pair it with an explicit invitation into the plain-language
  // narrative rather than smoothing the clutter away.
  const disputes = disputedClaimCount(model.dial.disagreements);
  if (disputes >= DISPUTE_NUDGE_THRESHOLD) {
    const nudge = el('div', { class: 'dial-dispute-nudge' });
    nudge.appendChild(provenanceChip('derived'));
    nudge.append(` ${V1_COPY.callsign.dial.disputeNudge.replace('{count}', String(disputes))} `);
    nudge.appendChild(link(`#${DISAGREEMENT_ANCHOR_ID}`, V1_COPY.callsign.dial.disputeNudgeCta, 'nudge-cta'));
    dial.appendChild(nudge);
  }

  surface.appendChild(dial);

  // Findings, VERBATIM (never a bare rule badge).
  if (model.dial.findings.length > 0) {
    for (const f of model.dial.findings) {
      const fEl = el('div', { class: 'dial-finding' });
      fEl.appendChild(provenanceChip('inferred'));
      fEl.append(` ${f.statement}.`);
      if (f.caveats.length > 0) fEl.append(` Caveats: ${f.caveats.join('; ')}.`);
      surface.appendChild(fEl);
    }
  } else if (!model.dial.hasEvents) {
    // No dated licensing evidence. Distinguish bookkeeping-only (dated system
    // presence) from genuine non-observation — the two are not the same, and
    // reading bookkeeping stamps as "no evidence" would understate the record.
    surface.appendChild(el('p', { class: 'note' }, model.dial.hasBookkeeping ? V1_COPY.callsign.dial.bookkeepingOnly : V1_COPY.callsign.dial.noEvidence));
  }

  const card = disagreementCard(model);
  if (card !== null) surface.appendChild(card);

  host.appendChild(surface);
}

// Cross-vintage disagreements (#467): every camp kept, adjudicated nowhere.
// Dataset names render as plain text — the v1 surface links only to itself.
// The card carries the anchor a "disputed" link points at, so whichever
// section draws those links must draw this too. Null when nothing disagrees.
/** @param {CallsignModel} model @returns {HTMLElement | null} */
function disagreementCard(model) {
  if (model.dial.disagreements.length === 0) return null;
  const card = el('div', { class: 'dial-disagree' });
  card.setAttribute('id', DISAGREEMENT_ANCHOR_ID);
  const dhead = el('div', { class: 'dd-head' });
  dhead.appendChild(provenanceChip('derived'));
  dhead.append(` ${V1_COPY.callsign.dial.disagreementLabel}`);
  card.appendChild(dhead);
  card.appendChild(el('p', { class: 'note' }, V1_COPY.callsign.dial.disagreementGloss));
  const c = V1_COPY.callsign.dial;
  for (const d of model.dial.disagreements) {
    // One table per kind of date the files disagree about: a row for each date
    // given, with the files that give it beside it. Two kinds of date meet
    // here - the date a file gives and the date of the file - and as a
    // sentence, or with the files under a heading, the file dates read as the
    // dates in dispute. The first column holds the only dates in dispute.
    // Record-scoped, every date shown, none adjudicated (issue #921).
    // Named exactly as on the line of dates above.
    const kind = dateName(d.kindId, d.kindLabel.split(' — ')[0]);
    const camp = el('div', { class: 'dd-camp' });
    camp.appendChild(el('p', { class: 'dd-says' }, fillTemplate(c.disagreementSays, { count: String(d.camps.length), kind })));
    const table = el('table', { class: 'dd-table' });
    const head = el('tr');
    head.append(el('th', { scope: 'col' }, c.disagreementDate), el('th', { scope: 'col' }, c.disagreementFiles));
    table.appendChild(el('thead', null, head));
    const body = el('tbody');
    // Earliest date first, as on the line of dates above.
    for (const given of [...d.camps].sort((a, b) => a.day.localeCompare(b.day))) {
      const tr = el('tr');
      tr.appendChild(el('th', { scope: 'row', class: 'dd-day' }, dayInWords(given.day)));
      const files = el('ul', { class: 'dd-files' });
      for (const ds of given.datasets) {
        const li = el('li');
        li.append(fileRefNode(citedPublication(ds), ds.ref));
        files.appendChild(li);
      }
      tr.appendChild(el('td', null, files));
      body.appendChild(tr);
    }
    table.appendChild(body);
    camp.appendChild(table);
    camp.appendChild(el('p', { class: 'note dd-end' }, c.disagreementEnd));
    card.appendChild(camp);
  }
  return card;
}

// An event's assertion-time provenance, as a compact expandable list — the
// assertion axis carried one affordance away from each event-time claim (issue
// #726). Each file is a reference to its page on this site (see file-ref.js);
// one with no page here is named by its friendly title (issue #954). The raw
// archive key, where carried, rides as a native-tooltip secondary detail.

/** @param {AssertedBy[]} assertedBy @param {string} [summary] the fold's own words, where the count alone says enough @returns {HTMLElement} */
function assertedByFold(assertedBy, summary) {
  const details = el('details', { class: 'evt-assert' });
  const n = assertedBy.length;
  details.appendChild(el('summary', null, summary ?? `asserted by ${n} publication${n === 1 ? '' : 's'}`));
  const ul = el('ul');
  for (const a of assertedBy) {
    const li = el('li');
    if (a.key != null && a.key !== '') li.setAttribute('title', a.key);
    li.append(fileRefNode(citedPublication(a), a.ref));
    if (a.nrows > 1) li.append(`, ${a.nrows} rows`);
    if (a.inferred !== undefined) li.append(' ', inferredMark(a.inferred));
    if (a.form !== undefined) li.append(' ', formMark(a.form));
    ul.appendChild(li);
  }
  details.appendChild(ul);
  return details;
}

// The mark on what is known of a callsign only by reading a date as it.
/** @param {string} form @returns {HTMLElement} */
function inferredMark(form) {
  return el('span', { class: 'inferred' }, fillTemplate(V1_COPY.callsign.inferred, { form }));
}

// The mark on a file that has the callsign only in another form.
/** @param {string} form @returns {HTMLElement} */
function formMark(form) {
  return el('span', { class: 'inferred' }, fillTemplate(V1_COPY.callsign.listedInForm, { form }));
}

// The files that give a date: their count, with the list one click away. A
// date no file is named for says so rather than showing nothing.
/** @param {AssertedBy[]} assertedBy @param {boolean} [seen]  the entry is the date of the files themselves @returns {HTMLElement} */
function filesOfDate(assertedBy, seen = false) {
  const c = V1_COPY.callsign.dates;
  const files = el('span', { class: 'files' });
  const n = assertedBy.length;
  const count = String(n);
  if (seen) {
    // The entry already says a file lists the callsign; with no file named
    // there is nothing further to add.
    if (n > 0) files.appendChild(assertedByFold(assertedBy, n === 1 ? c.oneFileOfDate : fillTemplate(c.manyFilesOfDate, { count })));
  } else if (n === 0) files.append(c.noFile);
  else files.appendChild(assertedByFold(assertedBy, n === 1 ? c.oneFileSays : fillTemplate(c.manyFilesSay, { count })));
  return files;
}

/**
 * The dates of the earliest and the newest dated files that list the
 * callsign, as entries for the line of dates. They are there so the line has
 * two points wherever the files allow: most records have one licensing day,
 * which alone is a single mark and no line. A file's date is not an event,
 * so each entry is worded as the date of a file, and files between the two
 * are left to the table of files further down the page. A file whose date
 * is not a year, a year and month, or a day cannot be placed, and is left out.
 * @param {DialSighting[]} sightings
 * @returns {DatedEntry[]}
 */
function fileDateEntries(sightings) {
  const c = V1_COPY.callsign.dates;
  const dated = sightings.filter((s) => wholeYearsBetween(s.vintage, s.vintage) !== null);
  if (dated.length === 0) return [];
  const sorted = [...dated].sort((a, b) => (a.vintage < b.vintage ? -1 : a.vintage > b.vintage ? 1 : 0));
  const first = sorted[0].vintage;
  const last = sorted[sorted.length - 1].vintage;
  /** @param {string} day @param {string} what @returns {DatedEntry} */
  const entry = (day, what) => ({
    day,
    what,
    seen: true,
    assertedBy: sorted.filter((s) => s.vintage === day && s.title !== undefined && s.title !== '').map((s) => ({ title: s.title ?? '', href: '', vintage: s.vintage, nrows: 1, ref: s.ref ?? null, inferred: s.inferred, form: s.form })),
  });
  if (first === last) return [entry(first, sorted.length === 1 ? c.seenOnly : c.seenBoth)];
  return [entry(first, c.seenEarliest), entry(last, c.seenNewest)];
}

// Two dates no closer than this many whole years get a break in the line
// between them. Measured over four of the lookup files (December 2026): gaps
// of one to five years are the ordinary rhythm of a record, on most
// callsigns; gaps of five years and more are a separate group, almost all on
// callsigns with a start date decades ago. A break at every ordinary gap would
// mark nothing.
const SUBSTANTIAL_GAP_YEARS = 5;

/**
 * The whole years from one date to a later one, each a year, a year and
 * month, or a full day. Where either is not a full day the count is made on
 * what both share (years, or years and months) and is not exact. Null where
 * either value is not a date, or the second is not later.
 * @param {string} earlier
 * @param {string} later
 * @returns {{ years: number, exact: boolean } | null}
 */
export function wholeYearsBetween(earlier, later) {
  /** @param {string} day */
  const parts = (day) => {
    const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(day);
    if (m === null) return null;
    const month = m[2] === undefined ? null : Number(m[2]);
    const date = m[3] === undefined ? null : Number(m[3]);
    if ((month !== null && (month < 1 || month > 12)) || (date !== null && (date < 1 || date > 31))) return null;
    return { year: Number(m[1]), month, date };
  };
  const a = parts(earlier);
  const b = parts(later);
  if (a === null || b === null) return null;
  let years = b.year - a.year;
  const exact = a.date !== null && b.date !== null;
  if (a.month !== null && b.month !== null) {
    const beforeAnniversary = b.month < a.month || (b.month === a.month && a.date !== null && b.date !== null && b.date < a.date);
    if (beforeAnniversary) years -= 1;
  }
  return years < 0 ? null : { years, exact };
}

/**
 * @typedef {object} DatedEntry  one thing the files date, for the line of dates
 * @property {string} day
 * @property {string} what
 * @property {AssertedBy[]} assertedBy
 * @property {boolean} [disputed]  the held files disagree about this date
 * @property {boolean} [seen]  the date of a file that lists the callsign, not of anything the files date
 * @property {boolean} [kept]  a record-keeping date: the publisher's system created or changed the record
 * @property {string} [pill]  the status the contest table gives, or our word where it names a holder instead
 * @property {string} [against]  the callsign the contest table lists this one against
 * @property {string} [contest]  the contest callsign this entry is about, on the page of the callsign it is listed against; `what` has {code} where its link goes
 * @property {boolean} [unstated]  that table gives the callsign and no status
 * @property {boolean} [heldList]  that table lists only held callsigns, and is dated by the day it was saved
 * @property {string} [saved]  when the Internet Archive saved the copy this is from, as its addresses write it
 */

// The dates as a line down the page, oldest first: each day once, with what
// the files date to it beneath, and a break wherever two neighbouring days
// are a substantial time apart. The break states the length and nothing
// else: the files give no dates in between, which is not to say nothing
// happened.
//
// The stretch from the earliest to the newest file that lists the callsign
// never breaks. Files are held through it and only left off the line, so a
// break there would say no dates are held where they are.
/**
 * @param {DatedEntry[]} entries  in date order
 * @param {{ from: string, to: string }[]} [covered]  the dates of the earliest and newest files on the line, and of the earliest and newest copies of the contest table
 * @returns {HTMLElement}
 */
function datesLine(entries, covered = []) {
  const c = V1_COPY.callsign.dates;
  const line = el('ol', { class: 'dates-line' });
  /** @type {string | null} */
  let previous = null;
  for (const group of groupEventsByDay(entries)) {
    const since = previous;
    const within = since !== null && covered.some(({ from, to }) => since >= from && group.day <= to);
    const gap = since === null || within ? null : wholeYearsBetween(since, group.day);
    if (gap !== null && gap.years >= SUBSTANTIAL_GAP_YEARS) {
      line.appendChild(el('li', { class: 'dates-gap' }, fillTemplate(gap.exact ? c.gap : c.gapAbout, { years: String(gap.years) })));
    }
    previous = group.day;
    // A day holding only the date of a file is marked apart from a day the
    // files date something to.
    // Likewise a day holding nothing the files date for the licence.
    const allSeen = group.events.every((entry) => entry.seen === true);
    const noneLicensing = group.events.every((entry) => entry.seen === true || entry.kept === true);
    const day = el('li', { class: allSeen ? 'dates-day seen-only' : noneLicensing ? 'dates-day kept-only' : 'dates-day' });
    day.appendChild(el('p', { class: 'when' }, dayInWords(group.day)));
    const list = el('ul', { class: 'dates-events' });
    for (const entry of group.events) {
      const item = el('li', { class: entry.disputed === true ? 'dates-event disputed' : entry.seen === true ? 'dates-event seen' : entry.kept === true ? 'dates-event kept' : 'dates-event' });
      if (entry.pill !== undefined) item.append(el('span', { class: 'status-pill' }, entry.pill), ' ');
      const what = el('span', { class: 'what' });
      if (entry.contest === undefined) what.append(entry.what);
      else what.append(...fillTemplateNodes(entry.what, { code: callsignLink(entry.contest) }));
      if (entry.against !== undefined) what.append(...listedAgainst(V1_COPY.callsign.contestDates.against, entry.against));
      item.appendChild(what);
      if (entry.saved !== undefined && /^\d{14}$/.test(entry.saved)) {
        const c = V1_COPY.callsign.contestDates;
        item.append(' ');
        item.appendChild(link(`https://web.archive.org/web/${entry.saved}/${c.sourceHref}`, c.archivedLink, 'archived'));
      }
      if (entry.disputed === true) {
        item.append(' ');
        item.appendChild(link(`#${DISAGREEMENT_ANCHOR_ID}`, V1_COPY.callsign.dial.disputeLink, 'dispute-link'));
      }
      // Said on the entry itself where no file behind it gives the callsign:
      // the list of files, which marks each, is closed until asked for.
      const [form] = entry.assertedBy.map((a) => a.inferred);
      if (form !== undefined && entry.assertedBy.every((a) => a.inferred !== undefined)) item.append(' ', inferredMark(form));
      const [otherForm] = entry.assertedBy.map((a) => a.form);
      if (otherForm !== undefined && entry.assertedBy.every((a) => a.form !== undefined)) item.append(' ', formMark(otherForm));
      item.appendChild(filesOfDate(entry.assertedBy, entry.seen === true));
      list.appendChild(item);
    }
    day.appendChild(list);
    line.appendChild(day);
  }
  return line;
}

// The issued date Ofcom's lists have given since September 2026 (issue #1089).
const LICENCE_VERSION_ISSUED = 'licence-version-issued';

// What a kind of date is called: its plain name where it has one, and the
// data's own name where it has not.
/** @param {string | undefined} kindId @param {string} label @returns {string} */
function dateName(kindId, label) {
  const names = /** @type {Record<string, string>} */ (V1_COPY.callsign.dates.kinds);
  return kindId !== undefined && Object.hasOwn(names, kindId) ? names[kindId] : label;
}

// One licensing event for the line.
/** @param {DialEvent} ev @returns {DatedEntry} */
function eventEntry(ev) {
  return { day: ev.day, what: dateName(ev.kindId, ev.label), assertedBy: ev.assertedBy, disputed: ev.disputed === true };
}

// The link-out to the deeper event-time surfaces (issue #932): the same
// event-first hierarchy, zoomed out to the whole record. The v1 history pages
// are part of the v1 surface, so these link on-surface.
/** @returns {HTMLElement} */
function eventTimelineMore() {
  const p = el('p', { class: 'note evt-more' });
  p.append(V1_COPY.callsign.eventTimelineMoreLead);
  p.appendChild(link('on-this-day.html', V1_COPY.callsign.eventTimelineMoreOnThisDay));
  p.append(' · ');
  p.appendChild(link('timeline.html', V1_COPY.callsign.eventTimelineMoreTimeline));
  p.append('.');
  return p;
}

// Whether any start date shown, including one the files disagree about, is
// from before the callsign's own series opened. Compared by month, as that is
// all the table of prefixes gives; a year alone is not enough to say.
/** @param {CallsignModel} model @returns {boolean} */
function startsBeforeSeries(model) {
  const { seriesIntro } = model;
  return seriesIntro !== null && expandDisputedEvents(model.dial.events, model.dial.disagreements)
    .some((e) => isOriginKind(e.kindId) && /^\d{4}-\d{2}/.test(e.day) && e.day.slice(0, 7) < seriesIntro);
}

/** @param {HTMLElement} host @param {CallsignModel} model */
function mountEventTimeline(host, model) {
  const c = V1_COPY.callsign.dates;
  const surface = el('section', { class: 'surface cs-dates' });
  surface.appendChild(sectionLabel(V1_COPY.callsign.eventTimelineLabel));

  // A date the held files disagree about gets a row per distinct claim (issue
  // #921), so every camp is shown, not just the earliest.
  const events = expandDisputedEvents(model.dial.events, model.dial.disagreements);
  const hasEvents = events.length > 0;
  const hasBookkeeping = model.dial.bookkeeping.length > 0;

  // Whether a date shown can be taken as it stands is said before the dates:
  // beneath them, among notes on how file dates work, it read as one of those.
  const caveats = el('div', { class: 'callout cs-caveats' });
  const starts = events.filter((e) => isOriginKind(e.kindId)).map((e) => e.day);
  // A start date before 1977 is shown as held. A 1960s date in a plain table
  // reads as settled without this.
  if (starts.some((day) => /^\d{4}(-|$)/.test(day) && day.slice(0, 4) < '1977')) {
    const source = CAVEAT_SOURCES['pre-1977'];
    caveats.appendChild(el('p', { class: 'dates-pre1977' }, ...(source === undefined ? [c.pre1977] : withLink(c.pre1977, source.named, source.href))));
  }
  const { series, seriesIntro } = model;
  if (series !== null && seriesIntro !== null && startsBeforeSeries(model)) {
    caveats.appendChild(el('p', { class: 'dates-before-series' }, ...withLink(fillTemplate(c.beforeSeries, { series, month: formatSeriesIntroMonth(seriesIntro) }), c.seriesTable, seriesHref(series))));
  }
  if (caveats.childElementCount > 0) surface.appendChild(caveats);

  // No dated licensing evidence. Record-keeping dates alone are not the same
  // as nothing: reading them as "no evidence" would understate the record.
  // The sentence about record-keeping dates is placed beneath the line:
  // above it, it would sit over the dates of files and contradict them.
  if (!hasEvents && !hasBookkeeping) surface.appendChild(el('p', { class: 'note muted' }, V1_COPY.callsign.dial.noEvidence));

  // The status has no row here. Its date is the date of the file that gives
  // it, and beside a status in a table of dates that read as the day the
  // callsign was allocated. The status and its file are stated at the top of
  // the page; this line holds only dates the files give for events.
  // The dates of the earliest and newest files listing the callsign join the
  // line as dates of files (see fileDateEntries), after anything the files
  // date to the same day.
  const fileDates = fileDateEntries(model.dial.sightings);
  // So do the dates of the contest table, where it lists the callsign.
  const contest = model.contestLicensee ?? [];
  const covered = [fileDates, contest].filter((dates) => dates.length > 0).map((dates) => ({ from: dates[0].day, to: dates[dates.length - 1].day }));

  // Record-keeping dates (when the publisher's system created or changed the
  // record, never licensing events) share the one line, so each kind of date
  // can be read against the others. Where licensing dates are held they stay
  // off the line until asked for, by one control: a record commonly has more
  // of them than of anything else. Where they are the only dated evidence
  // held they are on it from the start, and the sentence beneath says so.
  /** @type {DatedEntry[]} */
  const kept = model.dial.bookkeeping.map((bk) => ({ day: bk.day, what: dateName(bk.kindId, bk.label), assertedBy: bk.assertedBy, kept: true }));
  // The issued date in Ofcom's lists stays off the line with them, though it
  // is not one of them. Ofcom has not said what it is, so the wording around
  // the line names it apart, and it is explained wherever it is shown.
  const hasIssued = model.dial.bookkeeping.some((bk) => bk.kindId === LICENCE_VERSION_ISSUED);
  const onlyIssued = hasIssued && model.dial.bookkeeping.every((bk) => bk.kindId === LICENCE_VERSION_ISSUED);
  const issuedNote = hasIssued ? el('p', { class: 'note dates-issued-note' }, c.issuedNote) : null;
  // Said beside the date, not in the box above: the date is off the line until
  // asked for, and the box would speak of one the reader cannot see.
  if (issuedNote !== null && series !== null && seriesIntro !== null
    && model.dial.bookkeeping.some((bk) => bk.kindId === LICENCE_VERSION_ISSUED && bk.day.slice(0, 7) < seriesIntro)) {
    issuedNote.append(' ', ...withLink(fillTemplate(c.issuedBeforeSeries, { series, month: formatSeriesIntroMonth(seriesIntro) }), c.seriesTable, seriesHref(series)));
  }
  /** @param {boolean} withKept @returns {HTMLElement | null} */
  const lineWith = (withKept) => {
    const onLine = [...events.map(eventEntry), ...(withKept ? kept : []), ...contest, ...fileDates].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    return onLine.length > 0 ? datesLine(onLine, covered) : null;
  };
  let line = lineWith(!hasEvents);
  if (hasEvents && hasBookkeeping && line !== null) {
    const box = /** @type {HTMLInputElement} */ (el('input', { type: 'checkbox' }));
    const toggle = el('label', { class: 'dates-kept-toggle' }, box);
    // The control counts dates, which is what appears on the line: several
    // record-keeping entries can share one.
    const keptDays = new Set(kept.map((entry) => entry.day)).size;
    const [one, many] = onlyIssued ? [c.issuedShowOne, c.issuedShowMany]
      : hasIssued ? [c.keptAndIssuedShowOne, c.keptAndIssuedShowMany]
      : [c.keptShowOne, c.keptShowMany];
    toggle.append(fillTemplate(keptDays === 1 ? one : many, { count: String(keptDays) }));
    // The breaks depend on what is on the line, so it is drawn again.
    box.addEventListener('change', () => {
      const next = lineWith(box.checked);
      if (line === null || next === null) return;
      // The new line's files are drawn afresh, after the pass over the
      // finished page (see renderCallsignSections) has been and gone.
      if (model.found) carryCallsign(next, model.key);
      line.replaceWith(next);
      line = next;
      if (issuedNote !== null) {
        if (box.checked) next.after(issuedNote);
        else issuedNote.remove();
      }
    });
    surface.appendChild(toggle);
  }
  if (line !== null) surface.appendChild(line);
  if (issuedNote !== null && !hasEvents) surface.appendChild(issuedNote);
  if (fileDates.length > 0) surface.appendChild(el('p', { class: 'note dates-seen-note' }, c.seenNote));
  if (contest.length > 0) {
    const cc = V1_COPY.callsign.contestDates;
    const source = el('p', { class: 'note dates-contest-note' }, cc.licenseeNoteLead);
    source.append(link(cc.sourceHref, cc.sourceLink), cc.licenseeNote, link('contest-callsigns.html', cc.tablesLink), '.');
    surface.appendChild(source);
    const heldList = contest.find((entry) => entry.heldList === true);
    if (heldList !== undefined) surface.appendChild(el('p', { class: 'note' }, fillTemplate(cc.heldOnlyNote, { date: dayInWords(heldList.day) })));
  }
  if (!hasEvents && hasIssued) surface.appendChild(el('p', { class: 'note muted dates-none-licensing' }, c.noneLicensing));
  else if (!hasEvents && hasBookkeeping) surface.appendChild(el('p', { class: 'note muted dates-kept-only' }, V1_COPY.callsign.dial.bookkeepingOnly));

  // The plain row names leave out a caveat the data's own names carry, so it
  // is said once here, and only where a start date is shown.
  if (events.some((e) => e.kindId === 'licence-original-start' || e.kindId === 'licence-version-original-start')) {
    surface.appendChild(el('p', { class: 'note dates-caveat' }, c.startCaveat));
  }

  // The common case where a licence's issue, original-start and version-start
  // dates fall on one day and no held file disagrees. The line shows that they
  // do; the sourced meaning of the original-start field is one click away
  // (issue #921).
  const groups = groupEventsByDay(events);
  if (groups.some((group) => isAgreeingOriginGroup(group, groups, model.dial.disagreements, model.seriesIntro))) {
    const note = el('details', { class: 'fold origin-note' });
    note.appendChild(el('summary', null, V1_COPY.callsign.dial.originSemantic.interpretationLabel));
    const nb = el('div', { class: 'b' });
    nb.appendChild(el('p', null, ...withLink(V1_COPY.callsign.dial.originSemantic.interpretation, OFCOM_LETTERS.reissued.named, OFCOM_LETTERS.reissued.href)));
    note.appendChild(nb);
    surface.appendChild(note);
  }

  // Where held files disagree about a date, each claim is set out here: the
  // disputed rows above link to it.
  const disagreement = disagreementCard(model);
  if (disagreement !== null) surface.appendChild(disagreement);

  surface.appendChild(eventTimelineMore());
  host.appendChild(surface);
}

// The link-out to the full structure-reference page (issue #931): the terse
// grid above answers "what are THIS callsign's parts"; the anatomy page answers
// "what the parts mean, with every fact sourced". Appended to the surface in
// both branches (a decomposed record and an unparsed one) so the explainer is
// reachable from the section whether or not a diagram was drawn. Before it, a
// link to the callsign's series, where our table of prefixes lists it.
/** @param {HTMLElement} surface @param {string | null} [series] */
function appendAnatomyLinkOut(surface, series = null) {
  if (series !== null) {
    surface.appendChild(el('p', { class: 'note anat-more' }, link(seriesHref(series), fillTemplate(V1_COPY.callsign.seriesLinkOut, { series: seriesName(series) }))));
  }
  const p = el('p', { class: 'note anat-more' });
  p.appendChild(link('anatomy.html', V1_COPY.callsign.anatomyLinkOut));
  surface.appendChild(p);
}

// Another form of the callsign, linked only where it has something else to show.
/** @param {string} form @param {WhyNotListed} why @returns {HTMLElement} */
const otherFormNode = (form, why) => (why.answeredHere === true ? el('span', { class: 'cs' }, form) : callsignLink(form));

// The files that do not list a callsign, under the reason each does not. Each
// other form of the callsign is a reason of its own.
/** @param {FileListing} listing @returns {{ heading: (string | Node)[], files: FileListing['others'] }[]} */
function othersByReason({ others, about }) {
  const c = V1_COPY.callsign.files.why;
  const { start = null, opened = null } = about;
  return WHY_ORDER.flatMap((kind) => {
    const files = others.filter((f) => f.why.kind === kind);
    if (files.length === 0) return [];
    if (kind === 'otherForm') {
      const forms = [...new Set(files.flatMap((f) => f.why.form ?? []))].sort();
      return forms.map((form) => {
        const listing = files.filter((f) => f.why.form === form);
        return { heading: fillTemplateNodes(c.otherForm, { form: otherFormNode(form, listing[0].why) }), files: listing };
      });
    }
    if (kind !== 'before') return [{ heading: [c[kind]], files }];
    // The opening of the series is the plainer reason, where it covers every
    // file. Where it does not, the start date is the later of the two.
    const heading = opened !== null && files.every((f) => isFromBefore(f.vintage, opened.month))
      ? fillTemplate(c.beforeSeries, { series: seriesName(opened.series), month: formatSeriesIntroMonth(opened.month) })
      : fillTemplate(c.beforeStart, { date: dayInWords(start ?? '') });
    return [{ heading: [heading], files }];
  });
}

/** @param {{ vintage: string | null }} point @returns {string} */
const datedAs = ({ vintage }) => (vintage === null ? V1_COPY.callsign.files.undated : dayInWords(vintage));

// The line of what each publication says, as stretches of one status with its
// name beside them. Each part has how many publications it covers beside it,
// which a screen reader hears as a count. No part rests on being solid or
// dotted alone: its words say the same.
/** @param {HTMLElement} surface @param {FileListing} listing @param {(marker: string) => string} says */
function mountPublicationLine(surface, listing, says) {
  const c = V1_COPY.callsign.files;
  const shared = sharedReasons(listing.line);
  surface.appendChild(el('p', { class: 'note line-key' }, c.lineKey));
  const stretches = el('div', { class: 'stretches' });
  for (const { status, parts } of stretchesOf(listing.line)) {
    const name = status !== null ? listing.statuses[status] : parts[0].drawn === 'boxed' ? c.notListed : null;
    const stretch = el('div', { class: 'stretch' });
    if (name !== null) stretch.appendChild(el('p', { class: 'stretch-name' }, name));
    const line = el('ol', { class: 'publication-line', role: 'list' });
    if (name !== null) line.setAttribute('aria-label', name);
    for (const part of parts) line.appendChild(linePart(part, shared, says));
    stretch.appendChild(line);
    stretches.appendChild(stretch);
  }
  surface.appendChild(stretches);
  for (const [reason, points] of shared) {
    const warn = el('span', { class: 'fileref-warn' }, '!');
    warn.setAttribute('aria-hidden', 'true');
    surface.appendChild(el('p', { class: 'note line-reason' }, warn, fillTemplate(c.reasonOnce, { dates: inWordsList(points.map(datedAs)), reason })));
  }
}

/**
 * One part of the line.
 * @param {import('./publication-line.js').LinePart} part
 * @param {ReadonlyMap<string, unknown>} shared  the reasons given once under the line
 * @param {(marker: string) => string} says
 * @returns {HTMLElement}
 */
function linePart({ drawn, marker, points }, shared, says) {
  const c = V1_COPY.callsign.files;
  const [only] = points;
  const count = points.length;
  const from = datedAs(only);
  const to = datedAs(points[count - 1]);
  const dates = el('span', { class: 'when' }, from === to ? from : fillTemplate(c.dateRange, { from, to }));
  /** @param {import('./publication-line.js').LinePoint} point */
  const named = (point) => fileRefNode(`${datedAs(point)} – ${point.title}`, point.ref);
  // One publication alone is named. Several are a range of dates.
  const which = count === 1 ? named(only) : dates;
  const said = el('div', { class: 'said' });
  if (drawn === 'solid') {
    said.appendChild(dates);
  } else if (drawn === 'boxed') {
    const none = points.every(({ why }) => why?.kind === 'none');
    if (count > 1) said.append(dates, none ? `. ${c.why.none}.` : '');
    else said.append(none ? `${c.why.none}. ` : '', ...fillTemplateNodes(c.notListedIn, { title: named(only), rows: inFigures(only.rows) }));
  } else if (only.why?.form !== undefined) {
    said.append(...fillTemplateNodes(c.listedAs, { form: otherFormNode(only.why.form, only.why), which }));
  } else if (marker === '.') {
    for (const point of points) {
      const note = point.why?.note ?? null;
      const one = el('div');
      one.append(...fillTemplateNodes(c.notIn, { title: named(point) }));
      if (note !== null && !shared.has(note)) one.append(' ', el('span', { class: 'file-why' }, note));
      said.appendChild(one);
    }
  } else if (count === 1 && (marker === '?' || marker === '-')) {
    said.append(...fillTemplateNodes(c.noStatusIn, { title: which }));
  } else {
    said.append(says(marker), ' ', which);
  }
  const inferred = points.filter((point) => point.inferred !== undefined).length;
  if (inferred > 0) {
    const how = inferred < count ? c.inferredSome : count === 1 ? c.inferredOnly : c.inferredAll;
    said.append(' ', el('span', { class: 'inferred' }, fillTemplate(how, { count: inFigures(inferred) })));
  }
  const number = el('span', { class: 'count' });
  const times = el('span', null, fillTemplate(c.times, { count: inFigures(count) }));
  times.setAttribute('aria-hidden', 'true');
  number.append(times, el('span', { class: 'visually-hidden' }, fillTemplate(count === 1 ? c.timesSaidOne : c.timesSaid, { count: inFigures(count) })));
  return el('li', { class: drawn }, number, said);
}

/** @param {string[]} items @returns {string} */
const inWordsList = (items) => items.map((item, i) => (i === 0 ? '' : i < items.length - 1 ? ', ' : items.length === 2 ? ' and ' : ', and ') + item).join('');

/** @param {HTMLElement} host @param {CallsignModel} model */
function mountFileListing(host, model) {
  const c = V1_COPY.callsign.files;
  const listing = model.files ?? null;
  const problem = model.filesProblem ?? null;
  if (listing === null && problem === null) return;
  const surface = el('section', { class: 'surface cs-files' });
  if (listing === null) {
    surface.appendChild(sectionLabel(c.problemLabel));
    surface.appendChild(el('p', { class: 'callout' }, fillTemplate(c.problem, { problem: String(problem) })));
    host.appendChild(surface);
    return;
  }
  /** @param {string} marker @returns {string} */
  const says = (marker) => {
    const named = [...marker].flatMap((mark) => (Object.hasOwn(listing.statuses, mark) ? [listing.statuses[mark]] : []));
    if (marker.length === 2 && named.length === 2) return fillTemplate(c.twoStatuses, { first: named[0], second: named[1] });
    return [...marker].map((mark) => markInWords(mark, listing.statuses)).join(' ');
  };
  const others = listing.held - listing.listed;

  surface.appendChild(sectionLabel(others === 0
    ? fillTemplate(c.headingAll, { held: inFigures(listing.held) })
    : fillTemplate(c.heading, { listed: inFigures(listing.listed), held: inFigures(listing.held) })));

  if (listing.line.length > 0) mountPublicationLine(surface, listing, says);

  // A reference carries the file's date; plain words for a file do not.
  /** @param {{ vintage: string | null, title: string, ref?: import('./file-ref.js').FileRef | null }} f @param {{ plain: string, ref: string }} line @param {string} says */
  const fileLine = (f, line, says) => {
    const li = el('li');
    li.append(...(f.ref === null || f.ref === undefined
      ? fillTemplateNodes(line.plain, { date: f.vintage === null ? c.undated : dayInWords(f.vintage), title: f.title, says })
      : fillTemplateNodes(line.ref, { title: fileRefNode(f.title, f.ref), says })));
    return li;
  };
  /** @param {string} className @param {string} summary @param {HTMLElement[]} content */
  const fold = (className, summary, content) => el('details', { class: `fold ${className}` }, el('summary', null, summary), ...content);

  surface.appendChild(fold('files-all', listing.listed === 1 ? c.showOne : fillTemplate(c.showAll, { listed: inFigures(listing.listed) }), [el('ul', null, ...listing.files.map((f) => {
    const line = fileLine(f, c.fileLine, says(f.marker));
    if (f.inferred !== undefined) line.append(' ', inferredMark(f.inferred));
    return line;
  }))]));
  if (others > 0) {
    surface.appendChild(fold('files-others', fillTemplate(others === 1 ? c.showOther : c.showOthers, { others: inFigures(others), callsign: model.key }),
      othersByReason(listing).flatMap(({ heading, files }) => {
        const h3 = el('h3');
        h3.append(...heading);
        return [h3, el('ul', null, ...files.map((f) => {
          const line = fileLine(f, c.otherLine, inFigures(f.rows));
          if (typeof f.why.note === 'string') line.append(' ', el('span', { class: 'file-why' }, f.why.note));
          return line;
        }))];
      })));
  }

  if (listing.earliest !== null) surface.appendChild(el('p', { class: 'note files-rest' }, fillTemplate(c.earliest, { month: formatSeriesIntroMonth(listing.earliest.slice(0, 7)) })));
  const copies = model.contestCopies ?? 0;
  if (copies > 0) {
    const also = el('p', { class: 'note files-also' });
    also.append(...fillTemplateNodes(c.alsoContest, { count: inFigures(copies), table: link('contest-callsigns.html', c.alsoContestTable) }));
    const codes = [...new Set((model.contestLicensee ?? []).flatMap((entry) => entry.contest ?? []))].sort();
    if (codes.length === 0) also.append(c.alsoContestNot);
    else {
      /** @type {(string | Node)[]} */
      const named = codes.flatMap((code, i) => {
        const before = i === 0 ? '' : i < codes.length - 1 ? ', ' : codes.length === 2 ? ' and ' : ', and ';
        return [before, callsignLink(code)];
      });
      const [lead, close] = c.alsoContestGiven.split('{codes}');
      also.append(lead, ...named, close);
    }
    surface.appendChild(also);
  }
  host.appendChild(surface);
}

/** @param {HTMLElement} host @param {CallsignModel} model */
function mountAnatomy(host, model) {
  const surface = el('section', { class: 'surface' });
  surface.appendChild(sectionLabel(V1_COPY.callsign.anatomyLabel));
  if (model.anatomy === null || model.anatomy.length === 0) {
    // Where the page has already said what form this is, "nothing could be
    // made of it" would contradict the section above: point there instead.
    if ((model.formNotes ?? []).length > 0) {
      surface.appendChild(el('p', { class: 'note muted' }, V1_COPY.callsign.anatomyOtherForm));
      appendAnatomyLinkOut(surface);
      host.appendChild(surface);
      return;
    }
    surface.appendChild(el('p', { class: 'note muted' }, V1_COPY.callsign.anatomyUnsplit));
    appendAnatomyLinkOut(surface);
    host.appendChild(surface);
    return;
  }
  // With no record, the parts are all the page has: say where they come from,
  // and what they cannot show.
  if (!model.found) surface.appendChild(el('p', { class: 'note muted' }, fillTemplate(V1_COPY.callsign.anatomyFromText, { key: model.key })));
  // What the table of prefixes says of the series, attributed to the table
  // and kept apart from the callsign: no record is held, so it has no class.
  const series = model.found ? null : (model.typedSeries ?? null);
  if (series !== null) {
    const s = V1_COPY.callsign.series;
    const level = Object.hasOwn(s.levels, series.level) ? s.levels[/** @type {keyof typeof s.levels} */ (series.level)] : null;
    const status = Object.hasOwn(s.statuses, series.status) ? s.statuses[/** @type {keyof typeof s.statuses} */ (series.status)] : null;
    if (level !== null && status !== null) surface.appendChild(el('p', { class: 'note muted anat-series' }, fillTemplate(s.listed, { series: series.series, level, status, key: model.key })));
  }
  if ((model.seriesNote ?? null) !== null) surface.appendChild(el('p', { class: 'note muted anat-series' }, model.seriesNote));
  const grid = el('div', { class: 'anat' });
  for (const part of model.anatomy) {
    const p = el('div', { class: 'p' });
    p.appendChild(el('span', { class: 'g' }, part.chars));
    const m = el('span', { class: 'm' });
    m.appendChild(el('span', { class: 'role' }, part.name));
    // The cue is kept on one line with the sentence's last word, so it never
    // starts a line by itself. (A no-break space does not hold it: the cue
    // is a box, not text.)
    const cut = part.cue === undefined ? -1 : part.meaning.lastIndexOf(' ');
    const meaning = el('span', { class: 'd' }, part.cue === undefined ? part.meaning : part.meaning.slice(0, cut + 1));
    if (part.cue !== undefined) {
      const tail = el('span', { class: 'cue-tail' }, part.meaning.slice(cut + 1));
      tail.append(' ', termCue(part.cue));
      meaning.appendChild(tail);
    }
    m.appendChild(meaning);
    p.appendChild(m);
    grid.appendChild(p);
  }
  surface.appendChild(grid);
  // What was noted about a part, under the diagram and named for the part,
  // so the tiles stay one sentence each.
  const notes = el('ul', { class: 'anat-notes' });
  for (const part of model.anatomy) {
    for (const { text, more } of part.notes ?? []) {
      const item = el('li');
      item.appendChild(el('span', { class: 'anat-note-chars' }, part.chars));
      const said = el('span', { class: 'anat-note-text' }, text);
      if (more !== undefined) said.append(' ', link(more.href, more.label));
      item.appendChild(said);
      notes.appendChild(item);
    }
  }
  if (notes.childElementCount > 0) surface.appendChild(notes);
  for (const part of model.anatomy) if (part.more !== undefined) surface.appendChild(letterAside(part.more));
  appendAnatomyLinkOut(surface, model.listedSeries);
  host.appendChild(surface);
}

/**
 * What was noted about the record when its rows were read. Each is stated as
 * something seen, with what it does not show: the wording table owns that.
 * @param {HTMLElement} host @param {CallsignModel} model
 */
function mountNoted(host, model) {
  const c = V1_COPY.callsign.noted;
  const surface = el('section', { class: 'surface cs-noted' });
  surface.appendChild(sectionLabel(c.label));
  // With a record these were seen in the files; without one they are read
  // from the text, and the lead must not claim a file said them.
  surface.appendChild(el('p', { class: 'note muted' }, model.found ? c.lead : c.leadFromText));
  const list = el('ul', { class: 'noted-list' });
  for (const thing of model.noted ?? []) {
    const item = el('li', { class: 'noted-item' });
    item.appendChild(el('span', { class: 'noted-label' }, thing.label));
    item.appendChild(el('span', { class: 'noted-text' }, thing.text));
    list.appendChild(item);
  }
  surface.appendChild(list);
  host.appendChild(surface);
}

/** @param {HTMLElement} host @param {CallsignModel} model */
function mountThisForm(host, model) {
  const surface = el('section', { class: 'surface cs-form' });
  surface.appendChild(sectionLabel(V1_COPY.callsign.thisForm.label));
  const list = el('ul', { class: 'noted-list' });
  for (const note of model.formNotes ?? []) {
    const item = el('li', { class: 'noted-item form-item' });
    if (note.lead !== undefined) item.appendChild(el('span', { class: 'noted-label' }, note.lead));
    item.appendChild(el('span', { class: 'noted-text form-text' }, note.text));
    if (note.holder !== undefined) item.appendChild(el('span', { class: 'noted-text form-text form-holder' }, note.holder));
    const more = el('span', { class: 'form-links' });
    note.links.forEach((l, i) => {
      if (i > 0) more.append(' · ');
      more.appendChild(link(l.href, l.label));
    });
    item.appendChild(more);
    list.appendChild(item);
  }
  surface.appendChild(list);
  host.appendChild(surface);
}

// The dates of a contest callsign, on the same line down the page as any
// other's. They are dates of tables, so no licensing mark is given to one,
// and no break is drawn: copies are held between those shown, and are left
// off because they say nothing new of this callsign.
/** @param {HTMLElement} host @param {CallsignModel} model */
function mountContestDates(host, model) {
  const c = V1_COPY.callsign.contestDates;
  const entries = model.contestDates ?? [];
  const surface = el('section', { class: 'surface cs-dates cs-contest-dates' });
  surface.appendChild(sectionLabel(V1_COPY.callsign.eventTimelineLabel));
  if (entries.length > 0) surface.appendChild(datesLine(entries, [{ from: entries[0].day, to: entries[entries.length - 1].day }]));
  surface.appendChild(el('p', { class: 'note' }, c.note));
  const heldList = entries.find((entry) => entry.heldList === true);
  if (heldList !== undefined) surface.appendChild(el('p', { class: 'note' }, fillTemplate(c.heldOnlyNote, { date: dayInWords(heldList.day) })));
  if (entries.some((entry) => entry.unstated === true)) surface.appendChild(el('p', { class: 'note' }, c.heldNote));
  const source = el('p', { class: 'note' }, c.sourceLead);
  source.appendChild(link(c.sourceHref, c.sourceLink));
  source.append('.');
  if (entries.some((entry) => entry.saved !== undefined)) source.append(c.archivedNote);
  source.append(' ');
  source.appendChild(link('contest-callsigns.html', c.tablesLink));
  source.append('.');
  surface.appendChild(source);
  host.appendChild(surface);
}

/** @param {HTMLElement} host @param {CallsignModel} model */
function mountRecordFidelity(host, model) {
  const surface = el('section', { class: 'surface' });
  surface.appendChild(sectionLabel(V1_COPY.callsign.recordFidelityLabel));

  // Twin-row conflict (#633): the latest snapshot lists this callsign more than
  // once with differing status. Classified and shown with its working from the
  // register's own values — adjudicated nowhere.
  if (model.twin !== null) {
    const t = model.twin;
    const card = el('div', { class: 'fid-note' });
    const cardHead = el('div', { class: 'fid-note-head' });
    cardHead.appendChild(el('span', { class: 'fn' }, t.label));
    cardHead.appendChild(provenanceChip('derived'));
    card.appendChild(cardHead);
    card.appendChild(el('p', { class: 'note' }, V1_COPY.callsign.twin.gloss));
    const detail = el('p', { class: 'note' });
    const file = `In the file ${datedInWords(t.snapshotVintage)}`;
    const states = t.variants.map((v) => `${asWritten(v.raw)}${v.status !== '' ? ` (${v.status}${v.modified !== '' ? `, modified ${dayInWords(v.modified)}` : ''})` : ''}`);
    detail.append(`${file}: ${states.join('; ')}. `);
    if (t.recency.kind === 'ordered' && t.recency.newestRaw !== null) {
      detail.append(`${asWritten(t.recency.newestRaw)} was changed most recently${t.recency.newestModified !== null ? ` (${dayInWords(t.recency.newestModified)})` : ''}. That does not make it the right one.`);
    } else if (t.recency.kind === 'tied') {
      detail.append('They were last changed on the same date, so that does not tell them apart.');
    } else if (t.recency.kind === 'partial') {
      detail.append('Some rows do not say when they were changed. That does not make them out of date.');
    } else {
      detail.append('No row says when it was changed.');
    }
    card.appendChild(detail);
    surface.appendChild(card);
  }

  if (model.sameKeyRows != null) {
    const s = model.sameKeyRows;
    const rows = s.rows.map((r) => `${asWritten(r.raw)} (${r.status !== '' ? r.status : V1_COPY.callsign.noStatusRecorded.replace(/^\(|\)$/g, '')})`);
    const card = el('div', { class: 'fid-note' });
    card.appendChild(el('p', { class: 'note' }, fillTemplate(V1_COPY.callsign.twin.sameKeyRows, { dated: datedInWords(s.vintage), rows: rows.join('; ') })));
    surface.appendChild(card);
  }

  host.appendChild(surface);
}

/** @param {HTMLElement} host @param {CallsignModel} model */
function mountExtras(host, model) {
  // Whether the start date reads as this callsign's own (folded): "fresh" when
  // it is after the month the series opened, "coincident" when in that month.
  // On most records that month is not recorded ("neutral") and there is
  // nothing to explain. Where any start date is before it, the note above the
  // dates says so: this reads one date only, and would repeat that note or
  // contradict it.
  if ((model.carriedOrigin === 'fresh' || model.carriedOrigin === 'coincident') && !startsBeforeSeries(model)) {
    const carried = el('details', { class: 'fold' });
    carried.appendChild(el('summary', null, V1_COPY.callsign.carriedOrigin.label));
    const cb = el('div', { class: 'b' });
    const co = V1_COPY.callsign.carriedOrigin;
    cb.appendChild(el('p', null, model.carriedOrigin === 'fresh' ? co.ordinary : co.coincident));
    carried.appendChild(cb);
    host.appendChild(carried);
  }

  // Related views + provenance — only surfaces the v1 site itself serves.
  const prov = el('details', { class: 'fold' });
  prov.appendChild(el('summary', null, V1_COPY.callsign.extrasLabel));
  const pb = el('div', { class: 'b' });
  const ul = el('ul');
  ul.appendChild(el('li', null, link('using-the-data.html', V1_COPY.journeys.using), ` ${V1_COPY.callsign.usingLead}`));
  pb.appendChild(ul);
  pb.appendChild(el('p', null, V1_COPY.callsign.footer));
  prov.appendChild(pb);
  host.appendChild(prov);
}

// ---------------------------------------------------------------------------
// The registry + order (the config array).

export const CALLSIGN_SECTION_ORDER = [
  'fast-answer',
  'suffix-series',
  'this-form',
  'contest-dates',
  'noted',
  'event-timeline',
  'file-listing',
  'anatomy',
  'record-fidelity',
  'extras',
];

// Sections that only make sense with a resolved record (issue #921, A4). On a
// no-record lookup these are suppressed entirely, so the no-record card does
// not front an empty evidence instrument or a bare axis — which read as broken
// and undercut the clean no-record message. Kept as a set so the suppression
// is one greppable rule, not a literal id test scattered through the renderer.
// The anatomy and the things noted are not among them (issue #1232): what a
// callsign's own text says needs no record, so each is shown for a miss
// whenever the text gives it something to show, and left out when it does not.
export const RECORD_DEPENDENT_SECTIONS = new Set([
  'event-timeline',
  'file-listing',
  'record-fidelity',
  'extras',
]);

/**
 * `shown`, where a section has one, says whether it has anything to say about
 * this record; a section without it is always drawn.
 * @type {Record<string, { id: string, mount: (host: HTMLElement, model: CallsignModel) => void, shown?: (model: CallsignModel) => boolean }>}
 */
export const CALLSIGN_SECTION_REGISTRY = {
  'fast-answer': { id: 'fast-answer', mount: mountFastAnswer },
  'suffix-series': { id: 'suffix-series', mount: (host, model) => { if (model.suffixSeries) mountSuffixSeries(host, model.suffixSeries); }, shown: (model) => (model.suffixSeries ?? null) !== null },
  // Most records have nothing noted, and a heading over nothing would read as
  // a finding in itself.
  'this-form': { id: 'this-form', mount: mountThisForm, shown: (model) => (model.formNotes ?? []).length > 0 },
  'contest-dates': { id: 'contest-dates', mount: mountContestDates, shown: (model) => (model.contestDates ?? null) !== null },
  noted: { id: 'noted', mount: mountNoted, shown: (model) => (model.noted ?? []).length > 0 },
  'event-timeline': { id: 'event-timeline', mount: mountEventTimeline },
  'file-listing': { id: 'file-listing', mount: mountFileListing },
  // With a record, always (it says so when the record's parts could not be
  // read). Without one, only when the typed text has parts to draw.
  anatomy: { id: 'anatomy', mount: mountAnatomy, shown: (model) => model.found || (model.anatomy !== null && model.anatomy.length > 0) },
  'record-fidelity': { id: 'record-fidelity', mount: mountRecordFidelity, shown: (model) => model.twin !== null || model.sameKeyRows != null },
  extras: { id: 'extras', mount: mountExtras },
};

// Sections no longer on the page, whose code and tests are kept. The year-axis
// dial came off when the page became an answer, a table of dates, and a table
// of files: it drew the same dates and file sightings as those tables, with a
// legend and a worked example needed to read it. It is kept mountable so its
// tests still hold it to its behaviour; nothing renders it.
/** @type {Record<string, { id: string, mount: (host: HTMLElement, model: CallsignModel) => void }>} */
export const RETIRED_CALLSIGN_SECTIONS = {
  'the-evidence-dial': { id: 'the-evidence-dial', mount: mountEvidenceDial },
};

/**
 * Render the callsign sections in order into `root`, one
 * <section data-section="id"> per entry. Throws on any id with no registered
 * mount — a config array can never render a silent gap.
 * @param {HTMLElement} root
 * @param {CallsignModel} model
 * @param {readonly string[]} [order]
 * @param {Record<string, { id: string, mount: (host: HTMLElement, model: CallsignModel) => void, shown?: (model: CallsignModel) => boolean }>} [registry]
 */
export function renderCallsignSections(root, model, order = CALLSIGN_SECTION_ORDER, registry = CALLSIGN_SECTION_REGISTRY) {
  for (const id of order) {
    // A no-record lookup suppresses the record-dependent sections (issue #921,
    // A4): the no-record card stands alone. The id is still validated below when
    // it is not suppressed, so an unregistered id never renders a silent gap.
    if (!model.found && RECORD_DEPENDENT_SECTIONS.has(id)) continue;
    const entry = registry[id];
    if (entry === undefined) {
      throw new Error(`renderCallsignSections: no registered section for id "${id}" — every id in CALLSIGN_SECTION_ORDER must have a registry entry`);
    }
    if (entry.shown !== undefined && !entry.shown(model)) continue;
    const section = el('section');
    section.setAttribute('data-section', id);
    entry.mount(section, model);
    root.appendChild(section);
  }
  // A file named anywhere on a callsign's page leads to that file's page
  // for this callsign.
  if (model.found) carryCallsign(root, model.key);
}
