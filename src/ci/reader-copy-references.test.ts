import * as fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { CAVEAT_GLOSSES, RULE_GLOSSES } from './state-at-t.ts';
import { CAVEAT_LABELS, KIND_LABELS } from './build-callsign-event-shards.ts';
import { V1_COPY, V1_COPY_STRINGS, CAVEAT_GLOSSARY_TERMS } from '../../site/v1/copy.js';
import { assertNonEmpty } from '../testing/non-vacuity.ts';
import { pageWords } from '../testing/page-words.ts';
import { internalReferenceOffenders, internalReferencesIn, TRACKER_REFERENCE } from '../testing/reader-copy-references.ts';

// The reader-facing reference guard (issue #965).
//
// Every string here RENDERS: the copy registries are the launch surface's
// wording, and the gloss/label vocabularies below ship inside the event-shard
// and history manifests and are shown verbatim beside a dated figure. A tracker
// number or a repository path in one of them stands in for an explainer that was
// never written, and asks a visitor to leave the site to understand what they
// were shown.
//
// Code comments, module headers and decision records are DELIBERATELY not walked
// — a tracker reference there is traceability a reader never sees, and is worth
// keeping. Test names follow Subject_Scenario_Outcome.

// Each walked vocabulary as (label, string) pairs, so an offender names where it
// lives rather than only what it says.
function labelled(name: string, values: Iterable<[unknown, string]>): [string, string][] {
  return [...values].map(([key, value]) => [`${name}[${String(key)}]`, value]);
}

const GLOSS_VOCABULARIES: [string, string][] = [
  ...labelled('CAVEAT_GLOSSES', CAVEAT_GLOSSES.entries()),
  ...labelled('RULE_GLOSSES', RULE_GLOSSES.entries()),
  ...labelled('CAVEAT_LABELS', CAVEAT_LABELS.entries()),
  ...labelled('KIND_LABELS', KIND_LABELS.entries()),
];

describe('reader-facing copy carries no internal reference', { tags: ['unit'] }, () => {
  it('EngineGlossVocabularies_AsShippedInTheManifests_CiteNoTrackerNumberOrRepositoryFile', () => {
    assertNonEmpty(GLOSS_VOCABULARIES, 'gloss vocabularies shipped to readers');
    expect(internalReferenceOffenders(GLOSS_VOCABULARIES)).toEqual([]);
  });

  it('V1CopyRegistry_EveryReaderFacingString_CitesNoTrackerNumberOrRepositoryFile', () => {
    const strings = assertNonEmpty(V1_COPY_STRINGS, 'v1 copy strings')
      .map((s, i) => [`V1_COPY_STRINGS[${i}]`, s] as [string, string]);
    expect(internalReferenceOffenders(strings)).toEqual([]);
  });

  it('V1Pages_TheWordsWrittenInThem_CiteNoTrackerNumberOrRepositoryFile', () => {
    // The raw data page is about the files themselves, so it names them. It is
    // held to tracker numbers only.
    const RAW = 'how-to-get-the-raw-data.html';
    const words = assertNonEmpty(pageWords(), 'words of the v1 pages');
    expect(internalReferenceOffenders(words.filter(([where]) => !where.startsWith(RAW)))).toEqual([]);
    const raw = assertNonEmpty(words.filter(([where]) => where.startsWith(RAW)), 'words of the raw data page');
    expect(raw.filter(([, said]) => said.match(TRACKER_REFERENCE) !== null)).toEqual([]);
  });

  it('ReferenceDetector_GivenTheReferenceFormsThisSurfaceHasShipped_FlagsEveryOne', () => {
    // The guard proved able to fail, against the exact shapes that were found on
    // the surface: a prefixed issue number, a bare parenthesised one, a
    // repository markdown path, and a bare source-file name.
    for (const shipped of [
      'issue #800 — a version-scoped start date is the earliest start surviving',
      'the disagreement is resolved nowhere (issue #467)',
      'earliest SURVIVING start only (#800), pre-1977 unreliability (#565)',
      'inside a detected mass-update episode window (see reports/event-time-coherency.md)',
      'the full working lives in state-at-t.md',
      'the rules are authored in src/ci/state-at-t.ts',
    ]) {
      expect(internalReferencesIn(shipped), `not flagged: ${shipped}`).not.toEqual([]);
    }
  });

  it('ReferenceDetector_GivenOrdinaryReaderCopy_FlagsNothing', () => {
    // The unhappy direction for a guard: over-reach. These are the shapes in the
    // shipped copy that look superficially like a reference — a deep-link cue, a
    // callsign, a slashed operating form, a disclosure year span, a page name.
    for (const ordinary of [
      'Each entry is one clear line, deep-linkable by its #anchor.',
      'Look up any UK amateur callsign’s recorded history. For example M7TEE.',
      'An optional addition after a forward slash, such as /P for portable.',
      'The column headings of Ofcom’s licence database, disclosed under FOI, 2014/15.',
      'Zoom out to the whole record: the on-this-day calendar and the timeline.',
      'MW/ before a non-UK callsign keeps the reciprocal forms distinct.',
      'In Ofcom’s table the Intermediate format is written 2#0/2#1.',
    ]) {
      expect(internalReferencesIn(ordinary), `over-flagged: ${ordinary}`).toEqual([]);
    }
  });
});

// An explanation a reader needs belongs on the site (issue #1043). A link to a
// data file, to code, or to the project's own licence is a link to the thing
// itself; a link to a markdown document sends them to read notes on GitHub.
const DOCUMENT_ON_GITHUB = /https?:\/\/(?:www\.)?(?:github\.com|raw\.githubusercontent\.com)\/[^\s"'`<>)]*\.md\b/gi;

describe('no page sends a reader to a document on GitHub', { tags: ['unit'] }, () => {
  it('V1Pages_AndWhatWritesThem_LinkToNoMarkdownDocumentInARepository', () => {
    const pages = fs.readdirSync('site/v1').filter((f) => /\.(?:html|js)$/.test(f)).map((f) => `site/v1/${f}`);
    const builders = fs.readdirSync('src/ci').filter((f) => f.startsWith('build-v1-') && !f.endsWith('.test.ts')).map((f) => `src/ci/${f}`);
    assertNonEmpty(pages, 'v1 pages and scripts');
    assertNonEmpty(builders, 'v1 page builders');
    const found = [...pages, ...builders].flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(DOCUMENT_ON_GITHUB)].map(([address]) => `${file}: ${address}`));
    expect(found).toEqual([]);
  });

  it.each([
    ['ADocumentPage', 'https://github.com/a/b/blob/main/reports/data-quality.md', 1],
    ['ADocumentAtAPlaceInIt', 'https://github.com/a/b/blob/main/reference-data/flags.md#carried', 1],
    ['ADocumentAsRawText', 'https://raw.githubusercontent.com/a/b/main/docs/notes.md', 1],
    ['ADataFile', 'https://github.com/a/b/raw/main/archive/2026-12-24/raw.csv', 0],
    ['Code', 'https://github.com/a/b/blob/main/src/ci/build-sqlite.ts', 0],
    ['TheLicence', 'https://github.com/a/b/blob/main/LICENSE', 0],
  ])('LinkCheck_Given%s_FindsItOnlyIfItIsADocument', (_what, address, times) => {
    expect([...`<a href="${address}">x</a>`.matchAll(DOCUMENT_ON_GITHUB)]).toHaveLength(times);
  });
});

describe('caveats route to a published explainer', { tags: ['unit'] }, () => {
  // The caveats whose gloss used to carry a tracker reference as its only
  // pointer. Removing a reference without putting an explanation in its place
  // would leave a reader with strictly less than before, so each of these must
  // resolve to a published glossary term. Pinned by id: a caveat dropping off
  // this list is a deliberate decision, not a silent regression.
  const CAVEATS_THAT_LOST_A_REFERENCE = ['earliest-surviving', 'pre-1977', 'mass-episode-window', 'vintages-disagree'] as const;

  it('EveryCaveatWhoseTrackerReferenceWasRemoved_StillOffers_ARouteToItsExplanation', () => {
    for (const caveat of assertNonEmpty(CAVEATS_THAT_LOST_A_REFERENCE, 'caveats that lost a reference')) {
      expect(CAVEAT_GLOSSES.has(caveat), `"${caveat}" is no longer a caveat the engine emits`).toBe(true);
      const term = CAVEAT_GLOSSARY_TERMS[caveat];
      expect(term, `caveat "${caveat}" has no glossary term to route a reader to`).toBeDefined();
      expect(V1_COPY.glossary[term].def.length).toBeGreaterThan(20);
    }
  });

  it('CaveatGlossaryTermMap_EveryEntry_NamesARealCaveatAndARealPublishedTerm', () => {
    // The map couples two independently-authored vocabularies — the engine's
    // caveat ids and the glossary registry — so a rename on either side has to
    // fail here rather than render a bullet whose definition silently vanished.
    const caveatIds: ReadonlySet<string> = new Set(CAVEAT_GLOSSES.keys());
    const entries = assertNonEmpty(Object.entries(CAVEAT_GLOSSARY_TERMS), 'caveat → glossary term map');
    for (const [caveat, term] of entries) {
      expect(caveatIds.has(caveat), `"${caveat}" is not a caveat the engine emits`).toBe(true);
      expect(Object.hasOwn(V1_COPY.glossary, term), `"${term}" is not a term in the glossary registry`).toBe(true);
    }
  });
});
