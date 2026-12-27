// @vitest-environment jsdom
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { listArchiveKeys, parseSourceFileName } from '../../shared/archive.ts';
import { DIRS } from '../../shared/constants.ts';
import { parseJsonObject } from '../../shared/json-shape.ts';
import type { ArchiveMeta } from '../../shared/utils.ts';
import { withFrozenBaselineArchive, withWholeArchive } from '../../testing/frozen-baseline-archive.ts';
import { assertNonEmpty } from '../../testing/non-vacuity.ts';
import { parseRawRegister, rawColumnForCanonical } from './normalise.ts';

// Named examples follow the newest publication (issue #1091, item 6).
//
// Two pages carry one hand-written sentence observed from the register: a
// suffix-length share, and two real callsigns named with the status the
// register gives them. The share is held to the snapshot the sentence dates
// itself by (suffix-length-witness.test.ts) and cannot go stale: it is a
// statement about that snapshot. A named callsign is different. "M/KQ4U
// (Reserved)" reads as a statement about a real callsign today, and the day a
// later publication releases or reallocates it the page says something untrue
// while the snapshot-pinned test stays green.
//
// So this suite reads the examples FROM the pages and looks each one up in the
// newest open-data publication held, whatever that is on the day.
//
// WHY THIS IS NOT SCOPED TO THE FROZEN BASELINE (ADR 0021, addendum). That
// rule is for tests that pin a figure of the real corpus in order to guard
// CODE: their answer must not move when data arrives. This suite pins nothing
// about the corpus and guards no code. It holds a hand-written claim to the
// data, so moving with the data is its whole purpose, and the pull request
// that lands a publication is exactly where it should go red: that is when a
// person has to re-read the sentence. It can fail a data pull request for one
// reason only, a named example that is absent or has changed status, and the
// message names it. It reads raw bytes through the authored header binding, so
// it needs no derived file and no projection.
//
// REJECTED, recorded on the issue: generating the sentence at build time
// (needs a rule for choosing a replacement example, for one sentence), and
// dropping the named examples (loses the only concrete instances of the
// set-aside forms).

const PAGES = ['site/v1/anatomy.html', 'site/callsign-structure.html'] as const;

// The sentence is found by the source note it ends with, not by position. The
// two pages name the file differently: "register list" on the current page,
// "register snapshot" on the older one.
const WITNESS_SOURCE_NOTE = /register (?:list|snapshot) dated/;

interface NamedExample { page: string; callsign: string; statedStatus: string; }
interface RegisterRow { callsign: string; status: string; }

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

// Every callsign the witness sentence names together with a status: a <code>
// element directly followed by a parenthesised status. Only that paragraph is
// read, because the same markup elsewhere on these pages means something else
// (a suffix and its gloss). Refuses a page with no such paragraph, a page whose
// paragraph names nothing, and a callsign-shaped <code> left without a status,
// since each of those would otherwise drop an example from the check unseen.
function namedExamples(html: string, page: string): NamedExample[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const paragraphs = [...doc.querySelectorAll('p')]
    .filter(p => WITNESS_SOURCE_NOTE.test(norm(p.querySelector('.src')?.textContent)));
  if (paragraphs.length !== 1) {
    throw new Error(`${page}: expected exactly one paragraph whose source note says "register list dated" or "register snapshot dated", found ${paragraphs.length}`);
  }
  const examples: NamedExample[] = [];
  for (const code of paragraphs[0].querySelectorAll('code')) {
    const callsign = norm(code.textContent);
    const following = code.nextSibling?.nodeType === Node.TEXT_NODE ? code.nextSibling.textContent ?? '' : '';
    const stated = /^\s*\(([^)]+)\)/.exec(following);
    if (stated === null) {
      // Every callsign carries a digit; a bare prefix such as G does not.
      if (/\d/.test(callsign)) {
        throw new Error(`${page}: the witness sentence names ${callsign} without a status in brackets after it, so it cannot be held to the register`);
      }
      continue;
    }
    examples.push({ page, callsign, statedStatus: norm(stated[1]) });
  }
  return assertNonEmpty(examples, `callsigns named with a status in the witness sentence of ${page}`);
}

// One line per example the publication does not bear out; empty when it bears
// out all of them. A callsign held on several rows must carry the stated
// status on every one of them.
function exampleDisagreements(examples: readonly NamedExample[], rows: readonly RegisterRow[], publicationKey: string): string[] {
  const wanted = new Set(assertNonEmpty(examples, 'named examples').map(e => e.callsign.toUpperCase()));
  const statuses = new Map<string, Set<string>>();
  for (const row of assertNonEmpty(rows, `rows of publication ${publicationKey}`)) {
    const callsign = row.callsign.trim().toUpperCase();
    if (!wanted.has(callsign)) continue;
    const held = statuses.get(callsign) ?? new Set<string>();
    held.add(row.status.trim());
    statuses.set(callsign, held);
  }
  const disagreements: string[] = [];
  for (const example of examples) {
    const held = [...(statuses.get(example.callsign.toUpperCase()) ?? [])].sort();
    const says = `${example.page} names ${example.callsign} as ${example.statedStatus}, but the newest publication held (${publicationKey})`;
    if (held.length === 0) {
      disagreements.push(`${says} does not list it`);
    } else if (held.length !== 1 || held[0] !== example.statedStatus) {
      disagreements.push(`${says} lists it as ${held.join(' and ')}`);
    }
  }
  return disagreements;
}

// The newest open-data publication held. Any archive scope is lifted for the
// lookup: under the frozen-baseline scope "newest" would silently mean June
// 2026 for ever, which is the very staleness this suite exists to notice.
function newestPublicationKey(): string {
  const key = withWholeArchive(() => listArchiveKeys().at(-1));
  if (key === undefined) throw new Error('no open-data publication is held - nothing to hold the named examples to');
  return key;
}

// Callsign and status of every row of one publication, read from its raw bytes
// with the reader and header binding the claim ledger uses, so this works for
// an entry that has no committed derived files.
function readPublication(key: string): RegisterRow[] {
  const metaPath = path.join(DIRS.archive, key, 'meta.json');
  const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta;
  const raw = fs.readFileSync(path.join(DIRS.archive, key, parseSourceFileName(meta)), 'utf8');
  const parsed = parseRawRegister(raw, meta.ignoredLines ?? [], meta.converter?.variant);
  const callsignColumn = rawColumnForCanonical(parsed.mapping, 'callsign');
  const statusColumn = rawColumnForCanonical(parsed.mapping, 'status');
  if (callsignColumn === undefined || statusColumn === undefined) {
    throw new Error(`archive/${key}: variant "${parsed.variant}" does not map both a callsign and a status column, so a named example's status cannot be read`);
  }
  return parsed.records.map(record => ({ callsign: record[callsignColumn] ?? '', status: record[statusColumn] ?? '' }));
}

const witnessPage = (sentence: string): string =>
  `<main><p>A suffix such as <code>/P</code> (portable) is not an example.</p>`
  + `<p>${sentence} <span class="src">Observation - derived from the\n held register snapshot dated 1 January 2000.</span></p></main>`;

describe('named examples check (the checker itself, on constructed pages and publications)', { tags: ['unit'] }, () => {
  const page = 'constructed.html';
  const examples: NamedExample[] = [
    { page, callsign: 'M/AB1C', statedStatus: 'Reserved' },
    { page, callsign: '2XYZW', statedStatus: 'Allocated' },
  ];

  it('NamedExamples_WhenTheSentenceNamesTwoCallsignsWithStatuses_ReadsExactlyThoseAndIgnoresMarkupElsewhere', () => {
    const html = witnessPage('Mostly <code>G</code>-series; for example <code>M/AB1C</code> (Reserved), one letter, and <code>2XYZW</code>\n   (Allocated), four.');
    expect(namedExamples(html, page)).toEqual(examples);
  });

  it('NamedExamples_WhenTheSentenceNamesNoCallsignWithAStatus_RefusesRatherThanCheckNothing', () => {
    const html = witnessPage('Mostly <code>G</code>-series forms.');
    expect(() => namedExamples(html, page)).toThrow('callsigns named with a status in the witness sentence of constructed.html is empty');
  });

  it('NamedExamples_WhenACallsignLosesItsBracketedStatus_RefusesRatherThanDropItFromTheCheck', () => {
    const html = witnessPage('For example <code>M/AB1C</code> (Reserved) and <code>2XYZW</code>, four.');
    expect(() => namedExamples(html, page)).toThrow('constructed.html: the witness sentence names 2XYZW without a status in brackets after it');
  });

  it('NamedExamples_WhenThePageHasNoWitnessSentence_RefusesNamingThePage', () => {
    const html = '<main><p>For example <code>M/AB1C</code> (Reserved).</p></main>';
    expect(() => namedExamples(html, page)).toThrow('constructed.html: expected exactly one paragraph whose source note says "register list dated" or "register snapshot dated", found 0');
  });

  it('ExampleDisagreements_WhenThePublicationBearsOutEveryExample_ReportsNothing', () => {
    const rows = [{ callsign: 'M/AB1C', status: 'Reserved' }, { callsign: 'G1AAA', status: 'Allocated' }, { callsign: '2xyzw ', status: 'Allocated' }];
    expect(exampleDisagreements(examples, rows, '2000-01-01')).toEqual([]);
  });

  it('ExampleDisagreements_WhenAnExampleHasADifferentStatus_NamesTheCallsignThePageBothStatusesAndThePublication', () => {
    const rows = [{ callsign: 'M/AB1C', status: 'Allocated' }, { callsign: '2XYZW', status: 'Allocated' }];
    expect(exampleDisagreements(examples, rows, '2000-01-01')).toEqual([
      'constructed.html names M/AB1C as Reserved, but the newest publication held (2000-01-01) lists it as Allocated',
    ]);
  });

  it('ExampleDisagreements_WhenAnExampleIsAbsent_SaysThePublicationDoesNotListIt', () => {
    const rows = [{ callsign: 'M/AB1C', status: 'Reserved' }, { callsign: '2XYZ', status: 'Allocated' }];
    expect(exampleDisagreements(examples, rows, '2000-01-01')).toEqual([
      'constructed.html names 2XYZW as Allocated, but the newest publication held (2000-01-01) does not list it',
    ]);
  });

  it('ExampleDisagreements_WhenAnExampleIsHeldOnTwoRowsWithDifferentStatuses_ReportsBothRatherThanLetOneRowWin', () => {
    const rows = [{ callsign: 'M/AB1C', status: 'Reserved' }, { callsign: '2XYZW', status: 'Allocated' }, { callsign: '2XYZW', status: 'Reserved' }];
    expect(exampleDisagreements(examples, rows, '2000-01-01')).toEqual([
      'constructed.html names 2XYZW as Allocated, but the newest publication held (2000-01-01) lists it as Allocated and Reserved',
    ]);
  });

  it('ExampleDisagreements_WhenThePublicationHasNoRows_RefusesRatherThanReportEveryExampleAbsent', () => {
    expect(() => exampleDisagreements(examples, [], '2000-01-01')).toThrow('rows of publication 2000-01-01 is empty');
  });
});

describe('named examples on the anatomy pages against the newest publication held', { tags: ['data-validity'] }, () => {
  let newestKey = '';
  let newest: RegisterRow[] = [];
  beforeAll(() => {
    newestKey = newestPublicationKey();
    newest = readPublication(newestKey);
  });

  it.each(PAGES)('NamedExamples_OnThePageAsCommitted_AreListedWithTheStatedStatusInTheNewestPublication (%s)', (page) => {
    const examples = namedExamples(fs.readFileSync(page, 'utf8'), page);
    expect(exampleDisagreements(examples, newest, newestKey)).toEqual([]);
  });

  it('NewestPublication_WhenAnArchiveScopeIsSetAroundTheLookup_IsStillTheNewestHeldNotTheNewestBaselineEntry', () => {
    const everyDatedEntry = fs.readdirSync(DIRS.archive).filter(name => /^\d{4}-\d{2}-\d{2}/.test(name)).sort();
    expect(withFrozenBaselineArchive(() => newestPublicationKey())).toBe(everyDatedEntry.at(-1));
    expect(newestKey).toBe(everyDatedEntry.at(-1));
  });

  // The three below break the real inputs on purpose, each with an answer
  // decided beforehand, so the check is seen to fail on the real page markup
  // and the real publication's shape and not only on the constructed ones.
  it.each(PAGES)('NamedExamples_WhenTheNewestPublicationGivesOneExampleAnotherStatus_FailsNamingIt (%s)', (page) => {
    const examples = namedExamples(fs.readFileSync(page, 'utf8'), page);
    const first = examples[0];
    const altered = newest.map(row => (row.callsign === first.callsign ? { ...row, status: 'Revoked' } : row));
    expect(altered.filter(row => row.status === 'Revoked' && row.callsign === first.callsign).length).toBe(1);
    expect(exampleDisagreements(examples, altered, newestKey)).toEqual([
      `${page} names ${first.callsign} as ${first.statedStatus}, but the newest publication held (${newestKey}) lists it as Revoked`,
    ]);
  });

  it.each(PAGES)('NamedExamples_WhenTheNewestPublicationNoLongerListsOneExample_FailsNamingIt (%s)', (page) => {
    const examples = namedExamples(fs.readFileSync(page, 'utf8'), page);
    const last = examples[examples.length - 1];
    const without = newest.filter(row => row.callsign !== last.callsign);
    expect(without.length).toBe(newest.length - 1);
    expect(exampleDisagreements(examples, without, newestKey)).toEqual([
      `${page} names ${last.callsign} as ${last.statedStatus}, but the newest publication held (${newestKey}) does not list it`,
    ]);
  });

  it.each(PAGES)('NamedExamples_WhenAPageCopyNamesACallsignTheNewestPublicationDoesNotList_FailsNamingIt (%s)', (page) => {
    const html = fs.readFileSync(page, 'utf8');
    const first = namedExamples(html, page)[0];
    // No UK amateur callsign begins with Q.
    const copy = html.replace(`<code>${first.callsign}</code>`, '<code>Q0QQQ</code>');
    expect(copy).not.toBe(html);
    expect(exampleDisagreements(namedExamples(copy, page), newest, newestKey)).toEqual([
      `${page} names Q0QQQ as ${first.statedStatus}, but the newest publication held (${newestKey}) does not list it`,
    ]);
  });
});
