// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildCallsignModel,
  renderCallsignSections,
  RETIRED_CALLSIGN_SECTIONS,
  currentStateNode,
  dialGeometry,
  describeLookupInput,
  lookupShape,
  lookupLabel,
  operatingSuffixOf,
  boundedQuery,
  callsignPageTitle,
  syncScrollerFocus,
  openAtState,
  holdStateInView,
  QUERY_DISPLAY_MAX,
} from './callsign-sections.js';
// The real shared functions the deployed page loads at runtime, so the
// known-answer tables below exercise the cleaning rule actually used.
import { cleanCallsign } from '../ledger-query.js';
import { lookupBreadcrumb } from './callsign-page.js';
import { latestSummary, seenSummary, anatomyFigureParts, twinConflict } from '../callsign.js';
import { stripModel } from '../callsign-events.js';
import { WRITING_FLAGS } from '../../src/ci/build-callsign-shards.ts';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';
import { readingText } from '../../src/testing/reading-text.ts';

type CallsignRecord = import('../callsign.js').CallsignRecord;
type ShardManifest = import('../callsign.js').ShardManifest;
type ShardDataset = import('../callsign.js').ShardDataset;
type NewestRegister = { vintage: string, records: number };

// What a visitor types into the lookup, and what the callsign page then says
// about it and about the record it finds. Every expected value in the tables
// below was decided before the code that produces it was written, so a fault
// shows as a disagreement rather than as something to judge. Characters that are
// hard to see or to type are written as escapes.

// Words only the answer to a miss has. A test on a miss finds them, so the
// tests that they are absent elsewhere cannot outlive a change of wording.
const MISS_ONLY = 'not the register itself';

beforeEach(() => {
  document.body.innerHTML = '';
  document.title = '';
});

function dataset(i: number, vintage: string | null, classes: string[], title = `publication ${i}`, rows = 1, unkeyable = 0): ShardDataset {
  return { key: `k${i}`, lane: 'open-data', entry: `e${i}`, file: null, vintage, title, classes, href: '#', rows, unkeyable, intendedComplete: null, scopeNotes: '', coverageNote: '' };
}

function manifestOf(datasets: ShardDataset[]): ShardManifest {
  return {
    schemaVersion: 1,
    counts: { datasets: datasets.length, callsigns: 1, shards: 1, unkeyableRows: 0 },
    legend: { statuses: { O: 'Allocated', R: 'Reserved', A: 'Available' }, markers: {} },
    vocab: { product: [], type: [], impliedClass: [] },
    shards: ['G3U'],
    datasets,
  };
}

// The live archive's shape at the time of writing, reduced: an old register
// snapshot, the newest whole register (163,341 keyed rows plus one unkeyable),
// and a 1,074-row partial file of the same date that is not the newest register.
const ARCHIVE = manifestOf([
  dataset(0, '2016-09-20', ['register-snapshot'], 'Amateur callsign database, 20 September 2016', 139758),
  dataset(1, '2026-09-22', ['register-snapshot'], 'Ofcom open data, 2026-09-22', 163341, 1),
  dataset(2, '2026-09-22', ['register-snapshot'], 'Ofcom open data, 2026-09-22', 1074),
]);
// holdings.json's latestRegister for ARCHIVE, as the build would write it.
const NEWEST: NewestRegister = { vintage: '2026-09-22', records: 163342 };

function modelFor(record: CallsignRecord | null, manifest: ShardManifest, typed: string, newestRegister: NewestRegister | null = NEWEST) {
  const cleaned = cleanCallsign(typed.trim());
  return buildCallsignModel({
    res: { key: record === null ? null : cleaned, record, cleaned, typed, input: describeLookupInput(typed, cleanCallsign) },
    manifest, eventRecord: null, eventMeta: null,
    latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    newestRegister,
  });
}

function render(record: CallsignRecord | null, manifest: ShardManifest, typed: string, newestRegister: NewestRegister | null = NEWEST): HTMLElement {
  const root = document.createElement('div');
  renderCallsignSections(root, modelFor(record, manifest, typed, newestRegister));
  return root;
}

// The year-axis dial is no longer on the page; its code is kept, retired, and
// these tests still hold it to its behaviour by mounting it directly.
function dialOf(record: CallsignRecord | null, manifest: ShardManifest, typed: string, newestRegister: NewestRegister | null = NEWEST): HTMLElement {
  const root = document.createElement('div');
  RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, modelFor(record, manifest, typed, newestRegister));
  return root;
}

describe('Callsign page: the dates of a publication that we split into several datasets', { tags: ['ui'] }, () => {
  // Two datasets of one release, and then a later list.
  const part = (i: number): ShardDataset => ({ ...dataset(i, '2024-10', ['register-snapshot'], 'Licence breakdown', 100), lane: 'foi', entry: 'one-release' });
  const SPLIT = manifestOf([part(0), part(1), dataset(2, '2026-09-22', ['register-snapshot'], 'Ofcom open data, 2026-09-22', 163341, 1)]);
  const earliest = (more: Partial<CallsignRecord>) => render({ h: 'OOO', l: { d: 2, s: ['O'], p: [], t: [] }, ...more }, SPLIT, 'G3UO').querySelector('.dates-line .seen-only');

  it('DatesSection_WhenBothDatasetsListTheCallsign_CountsOnePublicationOfThatDate', () => {
    expect(earliest({})?.querySelector('.evt-assert summary')?.textContent).toBe('1 publication of this date');
    expect(earliest({})?.querySelectorAll('.evt-assert li')).toHaveLength(1);
  });

  it('DatesSection_WhenOnlyOneDatasetGivesADateInItsPlace_DoesNotSayThePublicationLacksTheCallsign', () => {
    const marks = (i: [number, string][]) => earliest({ i })?.querySelectorAll('.evt-assert li .inferred').length;
    expect([marks([[1, '01-OCT']]), marks([[0, '01-OCT'], [1, '01-OCT']])]).toEqual([0, 1]);
  });
});

const fastAnswer = (root: HTMLElement) => root.querySelector('section[data-section="fast-answer"]')?.textContent ?? '';

describe('Callsign lookup input: what was typed against what was looked up', { tags: ['unit'] }, () => {
  // typed → [looked up, characters left out, inner spaces removed, shape]
  const KNOWN: [string, string, string[], boolean, 'callsign' | 'unrecognised' | 'empty'][] = [
    ['M7TEE', 'M7TEE', [], false, 'callsign'],
    ['m7tee', 'M7TEE', [], false, 'callsign'],
    ['  M7TEE ', 'M7TEE', [], false, 'callsign'],
    ['M7 TEE', 'M7TEE', [], true, 'callsign'],
    ['hello world', 'HELLOWORLD', [], true, 'unrecognised'],
    ['12345', '12345', [], false, 'unrecognised'],
    ['!?!', '', ['!', '?'], false, 'empty'],
    ['M7TÉE', 'M7TE', ['É'], false, 'callsign'],
    ['M7TEE/P', 'M7TEE/P', [], false, 'callsign'],
    ['M/KQ4U', 'M/KQ4U', [], false, 'callsign'],
    ['GB200ADA', 'GB200ADA', [], false, 'callsign'],
    ['C', 'C', [], false, 'unrecognised'],
    ['/', '/', [], false, 'empty'],
    ['АБВ', '', ['А', 'Б', 'В'], false, 'empty'],
    ['١٢', '', ['١', '٢'], false, 'empty'],
    ['\u200B', '', ['U+200B'], false, 'empty'],
    ['', '', [], false, 'empty'],
    ['   ', '', [], false, 'empty'],
  ];

  for (const [typed, lookedUp, removed, spaces, shape] of KNOWN) {
    it(`LookupInput_Typed${JSON.stringify(typed)}_LooksUp${JSON.stringify(lookedUp)}AndSaysWhatWasLeftOut`, () => {
      const input = describeLookupInput(typed, cleanCallsign);
      expect(input.entered).toBe(typed.trim());
      expect(input.lookedUp).toBe(lookedUp);
      expect(input.removed).toEqual(removed);
      expect(input.changed).toEqual([]);
      expect(input.spacesRemoved).toBe(spaces);
      expect(lookupShape(input.lookedUp)).toBe(shape);
    });
  }

  // Letters whose upper-case form lands in A-Z, so the old "cleans to its own
  // upper case" test let them through unannounced.
  const CHANGED: [string, string, { from: string, to: string }[]][] = [
    ['M7TıE', 'M7TIE', [{ from: 'ı', to: 'I' }]],
    ['M7TEß', 'M7TESS', [{ from: 'ß', to: 'SS' }]],
    ['M7TEEſ', 'M7TEES', [{ from: 'ſ', to: 'S' }]],
    ['M7TEﬁ', 'M7TEFI', [{ from: 'ﬁ', to: 'FI' }]],
  ];
  for (const [typed, lookedUp, changed] of CHANGED) {
    it(`LookupInput_Typed${JSON.stringify(typed)}_NamesTheLetterTheCleaningChanged`, () => {
      const input = describeLookupInput(typed, cleanCallsign);
      expect(input.lookedUp).toBe(lookedUp);
      expect(input.changed).toEqual(changed);
      expect(input.removed).toEqual([]);
    });
  }

  it('LookupInput_DecomposedAccent_NamesTheCombiningMarkByCodePoint', () => {
    const input = describeLookupInput('M7TÉE', cleanCallsign);
    expect(input.lookedUp).toBe('M7TEE');
    expect(input.removed).toEqual(['U+0301']);
  });

  it('LookupInput_RightToLeftOverride_IsNamedAndNeverShownRaw', () => {
    const input = describeLookupInput('M7TEE\u202E', cleanCallsign);
    expect(input.removed).toEqual(['U+202E']);
    expect(input.shown).toBe('M7TEE[U+202E]');
  });

  // Inputs with nothing to look up are labelled in fixed words, never by echoing
  // the input: a variation selector or a Hangul filler is invisible however it is
  // escaped, and would leave the heading, breadcrumb, and title blank.
  for (const typed of ['\u200B', '️', '\u3164', '!?!', '/']) {
    it(`LookupLabel_NothingToLookUpIn${JSON.stringify(typed)}_IsFixedWordsNeverBlank`, () => {
      expect(lookupLabel(describeLookupInput(typed, cleanCallsign))).toBe('Nothing to look up');
    });
  }

  const SUFFIXES: [string, { base: string, suffix: string } | null][] = [
    ['M7TEE/P', { base: 'M7TEE', suffix: 'P' }],
    ['MW0ABC/P', { base: 'MW0ABC', suffix: 'P' }],
    ['G4ABC/MM', { base: 'G4ABC', suffix: 'MM' }],
    ['M/KQ4U/P', { base: 'M/KQ4U', suffix: 'P' }],
    ['M/KQ4U', null],
    ['/P', null],
    ['HELLO/P', null],
    ['M7TEE', null],
  ];
  for (const [lookedUp, expected] of SUFFIXES) {
    it(`OperatingSuffix_LookedUp${JSON.stringify(lookedUp)}_${expected === null ? 'IsNotRead' : `SplitsOffSlash${expected.suffix}`}`, () => {
      expect(operatingSuffixOf(lookedUp)).toEqual(expected);
    });
  }

  it('BoundedQuery_ThreeHundredLetters_ShowsTheFirstFewAndCountsTheRest', () => {
    const q = boundedQuery('A'.repeat(300));
    expect(q.truncated).toBe(true);
    expect(q.length).toBe(300);
    expect(q.text).toBe(`${'A'.repeat(QUERY_DISPLAY_MAX)}...`);
  });

  it('BoundedQuery_ACallsign_IsShownWhole', () => {
    expect(boundedQuery('GB200ADA')).toEqual({ text: 'GB200ADA', truncated: false, length: 8 });
  });

  it('Breadcrumb_BeforeAnyLookup_EndsAtLookUpWithoutRepeatingIt', () => {
    expect(lookupBreadcrumb(null).map((c) => c.label)).toEqual(['Home', 'Look up']);
    expect(lookupBreadcrumb('').map((c) => c.label)).toEqual(['Home', 'Look up']);
  });

  it('Breadcrumb_AfterAnOverlongLookup_EndsWithTheBoundedForm', () => {
    expect(lookupBreadcrumb('A'.repeat(300)).at(-1)?.label).toBe(`${'A'.repeat(QUERY_DISPLAY_MAX)}...`);
  });

  it('PageTitle_ForALookup_NamesTheCallsignBeforeThePageName', () => {
    expect(callsignPageTitle('M7TEE', 'Look up a callsign · UK amateur radio callsigns')).toBe('M7TEE · Look up a callsign · UK amateur radio callsigns');
  });

  it('PageTitle_ForAnOverlongQuery_CarriesOnlyTheBoundedForm', () => {
    const title = callsignPageTitle('A'.repeat(3000), 'Look up a callsign · UK amateur radio callsigns');
    expect(title.length).toBeLessThan(80);
    expect(title).toContain('...');
  });
});

describe('Callsign page: input that is not a held callsign', { tags: ['ui'] }, () => {
  it('FastAnswer_WellFormedButAbsentCallsign_KeepsTheRegisterSafeNoRecordWording', () => {
    const root = render(null, ARCHIVE, 'ZZ9ZZZ');
    const text = root.textContent ?? '';
    expect(root.querySelector('h1')?.textContent).toBe('ZZ9ZZZ');
    expect(text).toContain('No record for ZZ9ZZZ');
    expect(text).toContain('That does not show that it is not on Ofcom’s register');
    expect(text).toContain(MISS_ONLY);
    expect(text).not.toContain('not shaped like a callsign');
  });

  for (const typed of ['hello world', '12345']) {
    it(`FastAnswer_${JSON.stringify(typed)}NotShapedLikeACallsign_SaysSoRatherThanOnlyNoRecord`, () => {
      const root = render(null, ARCHIVE, typed);
      const text = root.textContent ?? '';
      expect(text).toContain('is not shaped like a callsign this page recognises');
      expect(text).toContain('No record for');
      expect(text).toContain('That does not show that it is not on Ofcom’s register');
    });
  }

  for (const [typed, quoted] of [['!?!', '!?!'], ['/', '/'], ['АБВ', 'АБВ'], ['١٢', '١٢']]) {
    it(`FastAnswer_${JSON.stringify(typed)}WithNoLetterAToZOrDigit_SaysThereIsNothingToLookUp`, () => {
      const root = render(null, ARCHIVE, typed);
      const text = root.textContent ?? '';
      expect(text).toContain(`"${quoted}" has no letters A to Z or digits 0 to 9 in it, so there is nothing to look up`);
      expect(text).not.toContain('No record for');
      expect(text).not.toContain('This page looked up');
      expect(root.querySelectorAll('h1').length).toBe(1);
      expect(root.querySelector('h1')?.textContent).toBe('Nothing to look up');
    });
  }

  it('FastAnswer_OnlyAZeroWidthSpace_QuotesItByCodePointUnderAFixedHeading', () => {
    const root = render(null, ARCHIVE, '\u200B');
    expect(root.querySelector('h1')?.textContent).toBe('Nothing to look up');
    expect(root.querySelector('.callout bdi')?.textContent).toBe('[U+200B]');
    expect(root.textContent ?? '').not.toContain('\u200B');
  });

  it('FastAnswer_AccentedLetterLeftOut_ShowsWhatWasEnteredWhatWasLookedUpAndWhatWasLeftOut', () => {
    const root = render(null, ARCHIVE, 'M7TÉE');
    const text = root.textContent ?? '';
    expect(root.querySelector('h1')?.textContent).toBe('M7TE');
    expect(text).toContain('You entered "M7TÉE". This page looked up M7TE.');
    expect(text).toContain('Left out: "É", because');
  });

  it('FastAnswer_PunctuationLeftOut_IsSetApartFromTheSentence', () => {
    // Unquoted, a comma read "Left out: ,, because".
    expect(render(null, ARCHIVE, 'M7TEE,*').textContent).toContain('Left out: ",", "*", because a lookup matches');
    // A character with nothing to see is named by its number, without quotes.
    expect(render(null, ARCHIVE, 'M7\u202ETEE').textContent).toContain('Left out: U+202E, because');
  });

  it('FastAnswer_DotlessIInAHeldCallsign_SaysTheLetterWasReadAsI', () => {
    const record: CallsignRecord = { h: '.O.', l: { d: 1, s: ['O'] } };
    const root = render(record, ARCHIVE, 'G3UıO');
    expect(fastAnswer(root)).toContain('You entered "G3UıO". This page looked up G3UIO. Read as plain capitals: ı as I.');
  });

  it('FastAnswer_RightToLeftOverrideInTheInput_QuotesItIsolatedAndNamedNeverRaw', () => {
    const root = render(null, ARCHIVE, 'M7TEE\u202E');
    const note = root.querySelector('.lookup-input');
    expect(note?.querySelector('bdi')?.textContent).toBe('M7TEE[U+202E]');
    expect(root.textContent ?? '').not.toContain('\u202E');
  });

  it('FastAnswer_InnerSpaceInAFoundCallsign_SaysSpacesWereIgnored', () => {
    const record: CallsignRecord = { h: '.O.', l: { d: 1, s: ['O'] } };
    const root = render(record, ARCHIVE, 'g3 uo');
    expect(root.querySelector('h1')?.textContent).toBe('G3UO');
    expect(root.textContent ?? '').toContain('You entered "g3 uo". This page looked up G3UO. Spaces are ignored.');
  });

  it('FastAnswer_CaseOnlyDifference_AddsNoNote', () => {
    const record: CallsignRecord = { h: '.O.', l: { d: 1, s: ['O'] } };
    const root = render(record, ARCHIVE, 'g3uo');
    expect(root.textContent ?? '').not.toContain('You entered');
  });

  it('FastAnswer_PortableSuffixMiss_OffersTheCallsignWithoutTheSuffixAsALink', () => {
    const root = render(null, ARCHIVE, 'M7TEE/P');
    expect(root.querySelector('a[href="callsign.html?c=M7TEE"]')).not.toBeNull();
    expect(root.textContent ?? '').toContain('M7TEE/P ends in what looks like an operating suffix (/P)');
  });

  it('FastAnswer_VisitorFormMiss_OffersNoSuffixLink', () => {
    const root = render(null, ARCHIVE, 'M/ZZ9Z');
    expect(root.textContent ?? '').not.toContain('operating suffix');
    expect(root.querySelector('a[href^="callsign.html?c="]')).toBeNull();
  });

  it('FastAnswer_OverlongKeyWithALetterLeftOut_EndsTheLookedUpSentenceWithOneEllipsisNotFourDots', () => {
    const text = render(null, ARCHIVE, `${'A'.repeat(300)}É`).querySelector('.lookup-input')?.textContent ?? '';
    expect(text).toContain(`This page looked up ${'A'.repeat(QUERY_DISPLAY_MAX)}... Left out:`);
    expect(text).not.toContain('....');
  });

  it('FastAnswer_OverlongQuery_HeadingShowsABoundedFormAndSaysHowLongTheInputWas', () => {
    const root = render(null, ARCHIVE, 'A'.repeat(300));
    expect(root.querySelector('h1')?.textContent).toBe(`${'A'.repeat(QUERY_DISPLAY_MAX)}...`);
    expect(root.textContent ?? '').toContain(`300 characters; the first ${QUERY_DISPLAY_MAX} are shown`);
  });

  // The cases where the quoted input itself used to run unbounded: a long input
  // with something the cleaning left out, and one made of many distinct symbols.
  for (const [name, typed] of [
    ['ThreeHundredLettersAndAnAccent', `${'A'.repeat(300)}É`],
    ['LongCallsignShapedKeyEndingInSlashP', `A1${'A'.repeat(300)}/P`],
    ['ThreeHundredDistinctSymbols', Array.from({ length: 300 }, (_, i) => String.fromCodePoint(0x2190 + i)).join('')],
  ]) {
    it(`FastAnswer_${name}_QuotesAndListsOnlyABoundedPart`, () => {
      const root = render(null, ARCHIVE, typed);
      // Every text node in the answer, link text included: no unbroken run longer
      // than a bounded query (its "..." included) once the surrounding quotes and
      // punctuation are set aside.
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const words: string[] = [];
      for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) words.push(...(n.textContent ?? '').split(/\s+/));
      expect(words.length).toBeGreaterThan(0);
      for (const word of words) expect(word.replace(/^["(]+|[".,):]+$/g, '').length, word).toBeLessThanOrEqual(QUERY_DISPLAY_MAX + 3);
    });
  }

  // Markup-shaped strings, kept here as fixtures: each must come back as text.
  const MARKUP_SHAPED = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '"><b id="injected">x</b>',
    '</title><svg/onload=alert(1)>',
  ];
  for (const typed of MARKUP_SHAPED) {
    it(`FastAnswer_MarkupShapedInput${JSON.stringify(typed)}_RendersAsTextWithNoElementBorn`, () => {
      const root = render(null, ARCHIVE, typed);
      expect(root.querySelectorAll('script, img, svg, b#injected').length).toBe(0);
      for (const node of root.querySelectorAll('*')) {
        for (const attr of [...node.attributes]) expect(attr.name.startsWith('on')).toBe(false);
      }
      expect(root.textContent ?? '').toContain(`You entered "${boundedQuery(typed).text}"`);
    });
  }
});

describe('Callsign page: a status against the newest Ofcom register list we hold', { tags: ['ui'] }, () => {
  // G3UO in the live archive: seen only in 2016, absent from the newest register.
  const STALE: CallsignRecord = { h: 'O..', l: { d: 0, s: ['O'] } };
  const CURRENT: CallsignRecord = { h: '.O.', l: { d: 1, s: ['O'] } };

  it('CallsignPage_ForARecordInOneOfThreeFiles_SaysWhichAndAccountsForTheOtherTwo', () => {
    const root = render(STALE, ARCHIVE, 'G3UO');
    const section = root.querySelector('[data-section="file-listing"]');
    expect(section?.querySelector('h2')?.textContent).toBe('In 1 of the 3 Ofcom publications we hold');
    expect([...(section?.querySelectorAll('.stretch') ?? [])].map((stretch) => stretch.textContent)).toEqual([
      'Allocated1x1 publication: 20 September 2016',
      // Two files of one date read as that date, not as a range from it to itself.
      'Not listed2x2 publications: 22 September 2026. No reason known.',
    ]);
    expect(section?.querySelector('.files-others summary')?.textContent).toBe('Show the other 2 publications, which do not list G3UO');
    expect(section?.querySelectorAll('.files-others li')).toHaveLength(2);
    expect(section?.querySelector('.files-rest')?.textContent).toBe('The earliest Ofcom file we hold is from September 2016.');
  });

  it('CallsignPage_WhenTheDatesFileGivesNoStartDate_TakesTheRecordsOwnToExplainAnEarlierFile', () => {
    // The dates are a separate file, which may not load or may not have the callsign.
    const root = render({ ...CURRENT, d: { o: '2020-02-10' } }, ARCHIVE, 'M0TQQQ');
    expect([...root.querySelectorAll('.files-others h3')].map((h3) => h3.textContent)).toEqual(['From before 10 February 2020, the earliest start date the files give for it', 'No reason known']);
  });

  it('CallsignPage_WhenTheRecordAndTheListOfFilesAreFromDifferentBuilds_SaysTheFilesCouldNotBeListedAndStillAnswers', () => {
    const root = render({ h: 'O.', l: { d: 0, s: ['O'] } }, ARCHIVE, 'G3UO');
    expect(root.querySelector('[data-section="file-listing"] .callout')?.textContent).toContain('the record speaks of 2 files and the list of files held has 3');
    expect(root.querySelector('[data-section="file-listing"] table')).toBeNull();
    expect(root.querySelector('.cs-answer')?.textContent).toContain('Allocated');
  });

  it('CallsignModel_StatusOnlyFromAnOldRegister_IsNotFromTheNewestAndNotInIt', () => {
    expect(modelFor(STALE, ARCHIVE, 'G3UO').currency).toEqual({ known: true, asOf: '2016-09-20', newest: '2026-09-22', inNewest: false, statusFromNewest: false });
  });

  it('CallsignModel_StatusFromTheNewestRegister_IsFromTheNewestAndInIt', () => {
    expect(modelFor(CURRENT, ARCHIVE, 'G3UO').currency).toEqual({ known: true, asOf: '2026-09-22', newest: '2026-09-22', inNewest: true, statusFromNewest: true });
  });

  it('CallsignModel_ListedOnlyInAPartialFileOfTheSameDate_IsNotInTheNewestRegister', () => {
    // The newest register is the one file holdings.json names, not every file of its date.
    const m = modelFor({ h: '..O', l: { d: 2, s: ['O'] } }, ARCHIVE, 'G3UO');
    expect(m.currency.inNewest).toBe(false);
    expect(m.currency.statusFromNewest).toBe(false);
  });

  it('CallsignModel_NewestPublicationIsATinyPartialRegisterFile_TheWholeRegisterBeforeItStillReadsAsCurrent', () => {
    // The live archive at 2025-06-08: a 1,074-row truncated file four days after a
    // whole register. The build names the whole one; the callsign still reads as current.
    const archive = manifestOf([dataset(0, '2025-06-04', ['register-snapshot'], 'whole', 157427), dataset(1, '2025-06-08', ['register-snapshot'], 'truncated', 1074)]);
    const root = render({ h: 'O.', l: { d: 0, s: ['O'] } }, archive, 'M7TEE', { vintage: '2025-06-04', records: 157427 });
    expect(root.querySelector('.cs-answer[data-current]')).not.toBeNull();
    expect(fastAnswer(root)).toContain('the newest Ofcom register list we hold');
  });

  it('CallsignModel_NewerAvailabilityListDoesNotListIt_TheRegisterStatusStaysCurrent', () => {
    // A newer publication of another kind never displaces the newest register.
    const archive = manifestOf([dataset(0, '2026-06-23', ['register-snapshot'], 'r', 158318), dataset(1, '2026-09-22', ['available-pool'], 'p', 77)]);
    const m = modelFor({ h: 'O.', l: { d: 0, s: ['O'] } }, archive, 'G3UO', { vintage: '2026-06-23', records: 158318 });
    expect(m.currency).toEqual({ known: true, asOf: '2026-06-23', newest: '2026-06-23', inNewest: true, statusFromNewest: true });
  });

  it('CallsignModel_HoldingsCouldNotBeRead_CurrencyIsUnknownNotCurrent', () => {
    expect(modelFor(CURRENT, ARCHIVE, 'G3UO', null).currency).toEqual({ known: false, asOf: '2026-09-22', newest: null, inNewest: false, statusFromNewest: false });
  });

  it('FastAnswer_ForACallsignInTheNewestRegister_SaysItsStatusInOnePlainLineUnderTheCallsign', () => {
    // The answer is a sentence under the callsign, not a grid of labelled
    // boxes: the status, then the licence where one is recorded.
    const root = render(CURRENT, ARCHIVE, 'G3UO');
    const head = root.querySelector('header.cshead');
    expect(head?.querySelector('h1')?.textContent).toBe('G3UO');
    expect(head?.firstElementChild?.tagName).toBe('H1');
    const answer = head?.querySelector('.cs-answer');
    expect(answer?.textContent).toMatch(/^Allocated\./);
    expect(answer?.previousElementSibling?.tagName).toBe('H1');
    expect(head?.querySelector('.status-row')).toBeNull();
    expect(head?.querySelector('.ey')).toBeNull();
    expect(head?.textContent?.toLowerCase()).not.toContain('uk amateur register');
    for (const label of ['status', 'product', 'series']) expect([...(head?.querySelectorAll('.k') ?? [])].map(k => k.textContent)).not.toContain(label);
  });

  // The status is the first thing the page says, in Ofcom's word for it.
  const calling = (status: string): ShardManifest => ({ ...ARCHIVE, legend: { ...ARCHIVE.legend, statuses: { O: status } } });
  const meanings = (root: HTMLElement) => [...root.querySelectorAll('[data-section="fast-answer"] .status-currency details.term:not(.cue)')]
    .map((term) => [term.querySelector('summary')?.textContent, term.querySelector('.pop-more')?.getAttribute('href')]);
  it.each([
    ['Allocated', 'def-status-allocated'],
    ['Reserved', 'def-status-reserved'],
    ['Available', 'def-status-available'],
    ['Forbidden', 'def-status-forbidden'],
    ['Quarantine', 'def-status-other'],
  ])('FastAnswer_WithTheStatus%s_OffersWhatItMeansUnderIt', (status, anchor) => {
    expect(meanings(render(CURRENT, calling(status), 'G3UO'))).toEqual([[`What “${status}” means`, `glossary.html#${anchor}`]]);
  });

  it('FastAnswer_WhereOneFileGivesTwoStatuses_OffersWhatEachMeans', () => {
    expect(meanings(render({ h: '.!.', l: { d: 1, s: ['O', 'R'] } }, ARCHIVE, 'G3UO'))).toEqual([
      ['What “Allocated” means', 'glossary.html#def-status-allocated'],
      ['What “Reserved” means', 'glossary.html#def-status-reserved'],
    ]);
  });

  it('FastAnswer_WithNoStatusOrOneNobodyHasDescribed_OffersNoMeaning', () => {
    const none = render({ h: '.-.', l: { d: 1 } }, ARCHIVE, 'G1RRV');
    const unknown = render(CURRENT, calling('Paused'), 'G3UO');
    expect(unknown.querySelector('.cs-answer')?.textContent).toContain('Paused');
    for (const root of [none, unknown]) {
      expect(root.querySelector('.status-currency')).not.toBeNull();
      expect(meanings(root)).toEqual([]);
    }
  });

  it('FastAnswer_StatusOnlyFromAnOldRegister_DoesNotPresentTheAnswerAsCurrent', () => {
    // An old status must not look like today's: the line is marked, and the
    // sentence under it says which register it came from.
    const root = render(STALE, ARCHIVE, 'G3UO');
    const answer = root.querySelector('.cs-answer');
    expect(answer?.textContent).toMatch(/^Allocated\./);
    expect(answer?.hasAttribute('data-current')).toBe(false);
    // First what changes how it reads, then where it came from.
    expect(answer?.nextElementSibling?.classList.contains('cs-caveats')).toBe(true);
    expect(answer?.nextElementSibling?.nextElementSibling?.classList.contains('status-currency')).toBe(true);
  });

  it('FastAnswer_HoldingsCouldNotBeRead_SaysTheCurrencyWasNotCheckedAndIsNotShownAsCurrent', () => {
    const root = render(CURRENT, ARCHIVE, 'G3UO', null);
    expect(fastAnswer(root)).toContain('We could not check whether that is the newest Ofcom register list we hold.');
    expect(root.querySelector('.cs-answer[data-current]')).toBeNull();
    expect(dialOf(CURRENT, ARCHIVE, 'G3UO', null).querySelector('.dial-legend')?.textContent ?? '').toContain('not checked against the newest Ofcom register list we hold');
  });

  it('FastAnswer_StatusOnlyFromAnOldRegister_NamesThatRegisterAndSaysItIsNotInTheNewest', () => {
    const root = render(STALE, ARCHIVE, 'G3UO');
    const head = fastAnswer(root);
    expect(head).toContain('Allocated');
    // The register is a reference to its file: its kind and date in the
    // sentence, its name one tap away.
    expect(readingText(root.querySelector('.status-currency'))).toContain('Status as recorded in Ofcom open data 20 Sep 2016.');
    expect(root.querySelector('.status-currency .fileref-name')?.textContent).toBe('Amateur callsign database, 20 September 2016');
    expect(head).toContain('Not in the newest Ofcom register list we hold, dated 22 September 2026.');
    expect(head).toContain('This is the last status recorded for it in an Ofcom register list we hold, not a reading of the register today.');
    expect(head).toContain('Being missing from one list does not show that a callsign is not on Ofcom’s register.');
    for (const word of ['lapsed', 'no longer', 'expired', 'cancelled', 'revoked', MISS_ONLY]) expect(head.toLowerCase()).not.toContain(word);
    expect(root.querySelector('.cs-answer[data-current]')).toBeNull();
  });

  it('FastAnswer_LaterAvailabilityListCarriesItsOwnLetter_CallsTheStatusTheLastOneInARegisterSnapshot', () => {
    // Register 2016 says Allocated; a 2020 availability list marks it A; the newest
    // register does not list it. The availability letter is not a register status.
    const archive = manifestOf([
      dataset(0, '2016-09-20', ['register-snapshot'], 'Amateur callsign database, 20 September 2016', 139758),
      dataset(1, '2020-01-01', ['available-pool'], 'pool', 9000),
      dataset(2, '2026-09-22', ['register-snapshot'], 'Ofcom open data, 2026-09-22', 163342),
    ]);
    const head = fastAnswer(render({ h: 'OA.', l: { d: 0, s: ['O'] } }, archive, 'G3UO'));
    expect(head).toContain('This is the last status recorded for it in an Ofcom register list we hold');
    expect(head).not.toContain(MISS_ONLY);
  });

  it('FastAnswer_StatusFromTheNewestRegister_IsShownAsCurrentAndSaysItIsTheNewest', () => {
    const root = render(CURRENT, ARCHIVE, 'G3UO');
    expect(root.querySelector('.cs-answer[data-current]')).not.toBeNull();
    expect(readingText(root.querySelector('.status-currency'))).toContain('Status as recorded in Ofcom open data 22 Sep 2026, the newest Ofcom register list we hold.');
    expect(fastAnswer(root)).not.toContain('Not in the newest');
  });

  it('FastAnswer_LatestRegisterRowHasABlankStatus_SaysListedWithNoStatusAndNothingAboutAStatus', () => {
    // G1BWQ's live shape: listed in 2016 with a blank status, absent since.
    const root = render({ h: '-..', l: { d: 0 } }, ARCHIVE, 'G1BWQ');
    const head = fastAnswer(root);
    expect(root.querySelector('.cs-answer')?.textContent).toBe('No status or licence type recorded.');
    expect(readingText(root.querySelector('.status-currency'))).toContain('Ofcom open data 20 Sep 2016 lists it with no status recorded.');
    expect(head).toContain('Not in the newest Ofcom register list we hold, dated 22 September 2026.');
    expect(head).not.toContain('Status as recorded in');
    expect(head).not.toContain('last status');
    expect(root.querySelector('.cs-answer[data-current]')).toBeNull();
  });

  it('FastAnswer_NewestRegisterListsItWithABlankStatus_SaysSoAndIsNotShownAsCurrent', () => {
    // G1RRV's live shape: in the September 2026 register with a blank status.
    const root = render({ h: '.-.', l: { d: 1 } }, ARCHIVE, 'G1RRV');
    const head = fastAnswer(root);
    expect(readingText(root.querySelector('.status-currency'))).toContain('The newest Ofcom register list we hold, Ofcom open data 22 Sep 2026, lists it with no status recorded.');
    expect(head).not.toContain('Status as recorded in');
    expect(root.querySelector('.cs-answer[data-current]')).toBeNull();
  });

  // What changes how the answer reads is in one box straight under it: each
  // paragraph one thing. Routine notes stay outside the box.
  const caveats = (root: HTMLElement): string[] => [...root.querySelectorAll('.cs-answer + .cs-caveats > p')].map((p) => p.textContent ?? '');

  it('FastAnswer_CallsignInTheNewestListWithNothingUnusual_HasNoCaveatBox', () => {
    expect(render(CURRENT, ARCHIVE, 'G3UO').querySelector('.cs-caveats')).toBeNull();
  });

  it('FastAnswer_StatusFromAnOldListAndNotInTheNewest_SaysSoInTheBoxUnderTheStatus', () => {
    expect(caveats(render(STALE, ARCHIVE, 'G3UO'))).toEqual([
      'Not in the newest Ofcom register list we hold, dated 22 September 2026. The status above is from another Ofcom file. Being missing from one list does not show that a callsign is not on Ofcom’s register.',
    ]);
  });

  it('FastAnswer_NotInTheNewestListWhichLeavesOutCallsignsWithItsLetter_SaysWhatThatListLeavesOut', () => {
    // G0HZN's live shape: Reserved with a Z, and so left out of the list of 24
    // December 2026 (issue #1307).
    const leavesOut = { what: 'callsigns with a Z in them, except Allocated ones', letter: 'Z' };
    const short = manifestOf(ARCHIVE.datasets.map((d) => (d.vintage === '2026-09-22' ? { ...d, leavesOut } : d)));
    expect(caveats(render(STALE, short, 'G3UZ'))).toEqual([
      'Not in the newest Ofcom register list we hold, dated 22 September 2026. That list leaves out callsigns with a Z in them, except Allocated ones. The status above is from another Ofcom file. Being missing from one list does not show that a callsign is not on Ofcom’s register.',
    ]);
    // The gap says nothing of a callsign without the letter, nor of one the list holds.
    expect(caveats(render(STALE, short, 'G3UO')).join(' ')).not.toContain('leaves out');
    expect(render(CURRENT, short, 'G3UZ').querySelector('.cs-caveats')).toBeNull();
    // A gap not tied to a letter cannot be tied to a callsign.
    const other = manifestOf(short.datasets.map((d) => ({ ...d, leavesOut: { what: 'some callsigns' } })));
    expect(caveats(render(STALE, other, 'G3UZ')).join(' ')).not.toContain('leaves out');
  });

  it('FastAnswer_NotInTheNewestListAndNoStatusAnywhere_SaysSoWithoutSpeakingOfAStatusAbove', () => {
    // A list with a blank status for it, and an availability list only: neither
    // leaves a status above for the sentence to be about.
    const pool = manifestOf([dataset(0, '2015-04-16', ['available-pool'], 'pool', 9000), dataset(1, '2026-09-22', ['register-snapshot'], 'r', 163342)]);
    const said = ['Not in the newest Ofcom register list we hold, dated 22 September 2026. Being missing from one list does not show that a callsign is not on Ofcom’s register.'];
    expect(caveats(render({ h: '-..', l: { d: 0 } }, ARCHIVE, 'G1BWQ'))).toEqual(said);
    expect(caveats(render({ h: 'A.' }, pool, 'M7TEE'))).toEqual(said);
  });

  it('FastAnswer_WhichListIsNewestIsNotKnown_DoesNotClaimTheCallsignIsMissingFromIt', () => {
    expect(render(STALE, ARCHIVE, 'G3UO', null).querySelector('.cs-caveats')).toBeNull();
  });

  it('FastAnswer_TwoRowsOfOneFileDisagreeOnStatus_ExplainsTheTwoStatusesUnderThem', () => {
    // G6FMU's live shape: the answer reads "Allocated / Available". The rows
    // differ only by a space, so each is quoted.
    const record: CallsignRecord = { h: '.!.', l: { d: 1, s: ['O', 'A'] }, tw: [{ r: 'G6 FMU', s: 'O' }, { r: 'G6FMU', s: 'A' }] };
    const root = render(record, ARCHIVE, 'G6FMU');
    expect(caveats(root)).toEqual([
      'The file this comes from lists the callsign more than once, and the rows give different statuses: “G6FMU” (Available); “G6 FMU” (Allocated). We do not say which is right.',
    ]);
  });

  it('FastAnswer_ManyRowsWrittenTheSameWithTheSameStatus_AreCountedNotRepeated', () => {
    // REF's live shape: a spreadsheet error code on 14 rows of one corrupt file.
    const rows = [...Array.from({ length: 12 }, () => ({ r: '#REF!', s: 'O' })), { r: '#REF!', s: 'A' }, { r: '#REF!', s: 'A' }, { r: 'REF', s: 'A' }];
    const root = render({ h: '.!.', l: { d: 1, s: ['O', 'A'] }, v: ['#REF!'], w: ['spreadsheet-error-token'], tw: rows }, ARCHIVE, 'REF');
    expect(caveats(root)).toEqual([
      expect.stringMatching(/^This is not a callsign\. At least one file has “#REF!” here/),
      'The file this comes from lists the callsign more than once, and the rows give different statuses: “REF” (Available); “#REF!” (Allocated, 12 rows); “#REF!” (Available, 2 rows). We do not say which is right.',
    ]);
  });

  it('FastAnswer_TwoRowsOfOneFileThatDoNotDisagree_HaveNoCaveat', () => {
    // One blank status, and two equal ones: listed further down, but nothing
    // that changes how the one status above reads.
    const blank: CallsignRecord = { h: '.!.', l: { d: 1, s: ['R'] }, tw: [{ r: '2#0MVL' }, { r: '20MVL', s: 'R' }] };
    const equal: CallsignRecord = { h: '.!.', l: { d: 1, s: ['R'] }, tw: [{ r: '2#0MVL', s: 'R' }, { r: '20MVL', s: 'R' }] };
    for (const record of [blank, equal]) expect(render(record, ARCHIVE, '20MVL').querySelector('.cs-caveats')).toBeNull();
  });

  it('RecordFidelity_TwoRawRowsCleaningToOneKey_ShowsBothRowsVerbatim', () => {
    // 20MVL in the September 2026 register: "20MVL" Reserved, and "2#0MVL" with a
    // blank status, which cleans to the same key - one record, two raw rows.
    const record: CallsignRecord = { h: '.!.', l: { d: 1, s: ['R'] }, tw: [{ r: '2#0MVL' }, { r: '20MVL', s: 'R' }] };
    const section = render(record, ARCHIVE, '20MVL').querySelector('section[data-section="record-fidelity"]');
    expect(section?.querySelector('h2')?.textContent).toBe('More than one row for this callsign');
    expect(section?.textContent).toContain('2#0MVL (no status recorded); 20MVL (Reserved)');
  });

  it('RecordFidelity_WhenRowsDifferOnlyInACharacterThatCannotBeSeen_NamesTheCharacter', () => {
    // G0TQK in most open-data lists: once plain, once with a no-break space.
    const spaced = `G0TQK${String.fromCharCode(0xa0)}`;
    const agree: CallsignRecord = { h: '.!.', l: { d: 1, s: ['R'] }, tw: [{ r: 'G0TQK', s: 'R' }, { r: spaced, s: 'R' }] };
    const said = (record: CallsignRecord): string =>
      render(record, ARCHIVE, 'G0TQK').querySelector('section[data-section="record-fidelity"]')?.textContent ?? '';
    expect(said(agree)).toContain('G0TQK (Reserved); G0TQK[U+00A0] (Reserved). Each row is shown as published, with any unseen character named.');

    const differ: CallsignRecord = { h: '.!.', l: { d: 1, s: ['R', 'O'] }, tw: [{ r: 'G0TQK', s: 'R', m: '2020-01-01' }, { r: spaced, s: 'O', m: '2024-01-01' }] };
    expect(said(differ)).toContain('G0TQK[U+00A0] (Allocated, modified 1 January 2024)');
    expect(said(differ)).toContain('G0TQK[U+00A0] was changed most recently');
    expect(render(differ, ARCHIVE, 'G0TQK').querySelector('.cs-caveats')?.textContent).toContain('“G0TQK[U+00A0]” (Allocated)');
  });

  it('RecordFidelity_RowsThatGiveDifferentStatuses_HaveTheSameHeading', () => {
    const record: CallsignRecord = { h: '.!.', l: { d: 1, s: ['O', 'A'] }, tw: [{ r: 'G6FMU', s: 'A' }, { r: 'G6 FMU', s: 'O' }] };
    const section = render(record, ARCHIVE, 'G6FMU').querySelector('section[data-section="record-fidelity"]');
    expect(section?.querySelector('h2')?.textContent).toBe('More than one row for this callsign');
    expect(section?.textContent).toContain('One file lists this callsign more than once');
  });

  it('RecordFidelity_OneRowInEachFile_IsNotOnThePage', () => {
    // What was left was two notes on how the site treats any record, the same
    // on every page, under a heading that promised something about this one.
    const root = render(CURRENT, ARCHIVE, 'G3UO');
    expect(root.querySelector('section[data-section="record-fidelity"]')).toBeNull();
    expect(root.textContent).not.toMatch(/self-consistent|not corrected|derived rules/i);
  });

  it('FastAnswer_NoStatusRecordedAnywhere_IsNotShownAsCurrent', () => {
    const archive = manifestOf([dataset(0, '2015-04-16', ['available-pool'], 'pool', 9000), dataset(1, '2026-09-22', ['register-snapshot'], 'r', 163342)]);
    const root = render({ h: 'A.' }, archive, 'C');
    expect(root.querySelector('.cs-answer[data-current]')).toBeNull();
    expect(root.textContent ?? '').toContain('Not in the newest Ofcom register list we hold, dated 22 September 2026.');
  });

  it('EvidenceDialAndRail_StatusOnlyFromAnOldRegister_CallItTheLastRecordedStateNotTheCurrentOne', () => {
    const dial = dialOf(STALE, ARCHIVE, 'G3UO');
    const dialCap = dial.querySelector('.scale .ev.state .cap')?.textContent ?? '';
    expect(dialCap).toContain('Allocated');
    expect(dialCap).toContain('last recorded');
    expect(dialCap).not.toContain('current state');
    // Nowhere on the page itself is a status from an old register called current.
    expect(render(STALE, ARCHIVE, 'G3UO').textContent ?? '').not.toContain('current state');
    const legend = dial.querySelector('.dial-legend')?.textContent ?? '';
    expect(legend).not.toContain('current state');
    expect(legend).not.toContain(MISS_ONLY);
    expect(dial.querySelector('.scale')?.getAttribute('aria-label') ?? '').not.toContain('current state');
  });

  it('EvidenceDial_StatusFromTheNewestRegister_StillCallsItTheCurrentState', () => {
    expect(dialOf(CURRENT, ARCHIVE, 'G3UO').querySelector('.scale .ev.state .cap')?.textContent ?? '').toContain('current state');
  });

  // The terminus and its legend sample are marked together, so the stylesheet
  // can draw both apart from a current state.
  for (const [name, record, newest, marked] of [
    ['StatusOnlyFromAnOldRegister', STALE, NEWEST, true],
    ['HoldingsCouldNotBeRead', CURRENT, null, true],
    ['StatusFromTheNewestRegister', CURRENT, NEWEST, false],
  ] as const) {
    it(`StateMarks_${name}_${marked ? 'AreAllMarkedLastRecorded' : 'AreNoneMarkedLastRecorded'}`, () => {
      const root = dialOf(record, ARCHIVE, 'G3UO', newest);
      const marks = ['.scale .ev.state', '.dial-legend .dl-mk.state'].map((sel) => root.querySelector(sel));
      expect(marks.every((m) => m !== null)).toBe(true);
      expect(marks.map((m) => m?.getAttribute('data-currency') ?? null)).toEqual(marks.map(() => (marked ? 'last-recorded' : null)));
    });
  }

  it('StateTerminus_NewerPoolSightingThanTheStatusRegister_IsDatedByTheRegisterThatGaveTheStatus', () => {
    const archive = manifestOf([dataset(0, '2016-09-20', ['register-snapshot'], 'a', 139758), dataset(1, '2020-01-01', ['available-pool'], 'p', 9000), dataset(2, '2026-09-22', ['register-snapshot'], 'b', 163342)]);
    expect(currentStateNode(modelFor({ h: 'OA.', l: { d: 0, s: ['O'] } }, archive, 'G3UO'))?.day).toBe('2016-09-20');
  });
});

describe('Callsign page: structure and wording', { tags: ['ui'] }, () => {
  const html = fs.readFileSync(path.join('site', 'v1', 'callsign.html'), 'utf8');

  it('CallsignPage_EmptyStateWithNoScript_HasExactlyOneLevelOneHeading', () => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('h1').length).toBe(1);
  });

  it('CallsignSections_SectionTitles_AreLevelTwoHeadingElementsNamedByTheirTitleAlone', () => {
    // Real heading elements, as on every other page (shell.css, "section
    // label"), not divs given the heading role.
    const root = render(CURRENT_RECORD(), ARCHIVE, 'G3UO');
    const names = [...root.querySelectorAll('h2.lbl')].map((h) => h.getAttribute('aria-label') ?? (h.textContent ?? '').trim());
    expect(names).toEqual(['Dates', 'In 1 of the 3 Ofcom publications we hold', 'The parts of this callsign']);
    expect([...root.querySelectorAll('details.fold > summary')].map((s) => s.textContent)).toContain('Where this comes from');
    // The year-axis dial, its legend, and its boxed notes are not on the page.
    expect(root.querySelector('[data-section="the-evidence-dial"], .dial, .dial-finding')).toBeNull();
    expect(root.querySelectorAll('[role="heading"]')).toHaveLength(0);
  });

  it('EvidenceDial_WhenMounted_ItsScaleScrollerIsNamedButNotATabStopUntilItIsKnownToScroll', () => {
    const scroller = dialOf(CURRENT_RECORD(), ARCHIVE, 'G3UO').querySelector('.dial-scroll');
    expect(scroller?.getAttribute('aria-label') ?? '').not.toBe('');
    expect(scroller?.hasAttribute('tabindex')).toBe(false);
  });

  it('EvidenceDial_OnANarrowScreen_ScrollsOnlyItsScaleSoTheLabelsButtonsAndLegendStayInView', () => {
    // When the whole instrument scrolled, opening it at its newest end pushed the
    // track labels, the clock buttons and the legend off to the left.
    const dial = dialOf(CURRENT_RECORD(), ARCHIVE, 'G3UO').querySelector('.dial');
    const scroller = dial?.querySelector('.dial-scroll');
    expect(scroller).not.toBeNull();
    expect([...(scroller?.children ?? [])].map((c) => c.className)).toEqual(['scale']);
    for (const sel of ['.tracklab', '.dial-ctl', '.dial-legend', '.dial-note']) {
      expect(dial?.querySelector(sel), sel).toBeTruthy();
      expect(scroller?.querySelector(sel), sel).toBeNull();
    }
    expect(dial?.hasAttribute('tabindex')).toBe(false);
  });

  // [state terminus x within the scale, or null for none, scale width, box width, opens at]
  for (const [stateX, scrollWidth, clientWidth, opensAt] of [
    [620, 638, 291, 347],   // terminus at the right-hand end (M7TEE at 375 wide): the far end
    [40, 638, 291, 0],      // terminus at the left, with a future-dated event far to its right (GB2RS)
    [320, 638, 291, 174.5], // terminus in the middle: centred in the box
    [null, 638, 291, 347],  // no terminus drawn: the newest end
    [620, 940, 940, 0],     // nothing scrolls
  ] as const) {
    it(`DialScroller_StateAt${stateX ?? 'None'}InA${scrollWidth}ScaleIn${clientWidth}Box_OpensScrolledTo${opensAt}`, () => {
      // The page is about the status, so a scrolling scale opens with the state
      // terminus in view, not at the earliest year.
      const scroller = dialOf(CURRENT_RECORD(), ARCHIVE, 'G3UO').querySelector('.dial-scroll');
      if (scroller === null) throw new Error('no dial scroller');
      const state = scroller.querySelector('.ev.state');
      if (stateX === null) state?.remove();
      else if (state === null) throw new Error('no state terminus');
      // jsdom does no layout: the box sits at x=10 on the page, unscrolled.
      Object.defineProperty(scroller, 'scrollWidth', { value: scrollWidth });
      Object.defineProperty(scroller, 'clientWidth', { value: clientWidth });
      Object.defineProperty(scroller, 'scrollLeft', { value: 0, writable: true });
      scroller.getBoundingClientRect = () => DOMRect.fromRect({ x: 10, y: 0, width: clientWidth, height: 200 });
      if (stateX !== null && state !== null) state.getBoundingClientRect = () => DOMRect.fromRect({ x: 10 + stateX, y: 0, width: 0, height: 0 });
      openAtState(scroller);
      expect(scroller.scrollLeft).toBe(opensAt);
    });
  }

  // A scale whose layout can be changed mid-test, as a window narrowing does:
  // the terminus sits at x within a 638 px scale, in a box `width` wide.
  function narrowableScroller(stateX: number): { scroller: Element, setWidth: (w: number) => void } {
    const scroller = dialOf(CURRENT_RECORD(), ARCHIVE, 'G3UO').querySelector('.dial-scroll');
    const state = scroller?.querySelector('.ev.state');
    if (scroller === null || scroller === undefined || state === null || state === undefined) throw new Error('no dial scroller or terminus');
    let width = 940;
    Object.defineProperty(scroller, 'scrollWidth', { get: () => Math.max(638, width) });
    Object.defineProperty(scroller, 'clientWidth', { get: () => width });
    Object.defineProperty(scroller, 'scrollLeft', { value: 0, writable: true });
    scroller.getBoundingClientRect = () => DOMRect.fromRect({ x: 10, y: 0, width, height: 200 });
    state.getBoundingClientRect = () => DOMRect.fromRect({ x: 10 + stateX - (scroller as HTMLElement).scrollLeft, y: 0, width: 0, height: 0 });
    return { scroller, setWidth: (w) => { width = w; } };
  }

  it('DialScroller_WindowNarrowedAfterOpening_ReCentresTheStatus', () => {
    // A phone turned from landscape to portrait: opened where nothing scrolls,
    // then narrowed to 291 px, the status at 620 must come into view.
    const { scroller, setWidth } = narrowableScroller(620);
    const reopen = holdStateInView(scroller);
    expect(scroller.scrollLeft).toBe(0);
    setWidth(291);
    reopen();
    expect(scroller.scrollLeft).toBe(347);
  });

  const gestures: [string, () => Event][] = [
    ['Wheel', () => new Event('wheel', { bubbles: true })],
    ['Pointer', () => new Event('pointerdown', { bubbles: true })],
    ['Touch', () => new Event('touchstart', { bubbles: true })],
    ['ArrowKey', () => new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })],
  ];
  for (const [name, gesture] of gestures) {
    it(`DialScroller_AfterTheReaderScrollsItBy${name}_IsNotMovedAgainOnResize`, () => {
      const { scroller, setWidth } = narrowableScroller(620);
      setWidth(291);
      const reopen = holdStateInView(scroller);
      expect(scroller.scrollLeft).toBe(347);
      scroller.dispatchEvent(gesture());
      (scroller as HTMLElement).scrollLeft = 100;
      setWidth(320);
      reopen();
      expect(scroller.scrollLeft).toBe(100);
    });
  }

  it('DialScroller_TabPassingThroughTheFocusedBox_DoesNotCountAsTheReaderScrolling', () => {
    const { scroller, setWidth } = narrowableScroller(620);
    const reopen = holdStateInView(scroller);
    scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    setWidth(291);
    reopen();
    expect(scroller.scrollLeft).toBe(347);
  });

  for (const [scrollWidth, clientWidth, focusable] of [[638, 291, true], [940, 940, false], [600, 940, false]] as const) {
    it(`ScrollerFocus_ContentWidth${scrollWidth}InABox${clientWidth}Wide_${focusable ? 'TakesKeyboardFocus' : 'IsNoTabStop'}`, () => {
      const dial = dialOf(CURRENT_RECORD(), ARCHIVE, 'G3UO').querySelector('.dial-scroll');
      if (dial === null) throw new Error('no dial');
      dial.setAttribute('tabindex', '0');
      Object.defineProperty(dial, 'scrollWidth', { value: scrollWidth });
      Object.defineProperty(dial, 'clientWidth', { value: clientWidth });
      syncScrollerFocus(dial);
      expect(dial.getAttribute('tabindex')).toBe(focusable ? '0' : null);
    });
  }

  it('EvidenceDial_SpanOfSeventySixYears_DrawsNoMoreThanTwelveYearLabels', () => {
    const geo = dialGeometry([{ day: '2099-12-31', label: 'reserved until', state: false, assertedBy: [] }], [{ vintage: '2024-09' }]);
    expect(geo.years.length).toBeGreaterThan(1);
    expect(geo.years.length).toBeLessThanOrEqual(12);
  });

  it('EvidenceDial_SpanOfNineYears_KeepsLabellingEverySecondYear', () => {
    const geo = dialGeometry([{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], [{ vintage: '2026-06-23' }]);
    expect(geo.years.map((y) => y.year)).toEqual([2018, 2020, 2022, 2024, 2026]);
  });

  it('EvidenceDial_SpanOfFiveYears_LabelsEveryYear', () => {
    const geo = dialGeometry([{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], [{ vintage: '2025-06-23' }]);
    expect(geo.years.map((y) => y.year)).toEqual([2021, 2022, 2023, 2024, 2025, 2026]);
  });

  it('RelatedViews_UsingTheDataLink_SaysWhatThatPageAnswersAndPromisesNoDownload', () => {
    const extras = render(CURRENT_RECORD(), ARCHIVE, 'G3UO').querySelector('section[data-section="extras"]');
    const said = extras?.textContent ?? '';
    expect(said).toContain('Using the data says who owns it, and what you may do with it.');
    expect([...(extras?.querySelectorAll('li a') ?? [])].map(a => a.getAttribute('href'))).toContain('using-the-data.html');
    for (const promise of ['zip', 'SQLite', 'ledger', 'download the']) expect(said).not.toContain(promise);
  });
});

describe('A callsign the files write in another way', { tags: ['ui'] }, () => {
  const items = (root: HTMLElement) => [...root.querySelectorAll('[data-section="noted"] .noted-item')].map((item) => [...item.children].map((part) => part.textContent));

  const DATE_ENTRY: CallsignRecord = { h: 'O..', l: { d: 0, s: ['O'] }, a: { ps: 'unparseable' }, v: ['2023-04-20'], w: ['excel-date-shape'] };
  const warnings = (root: HTMLElement) => [...root.querySelectorAll('h1 [role="img"]')].map((mark) => mark.getAttribute('aria-label'));
  const said = (root: HTMLElement) => root.querySelector('.cs-damaged')?.textContent;

  it('CallsignPage_ForADateWhoseCallsignIsKnown_WarnsInTheHeadingAndLinksToTheCallsign', () => {
    const root = render({ ...DATE_ENTRY, j: '20APR' }, ARCHIVE, '2023-04-20');
    expect(warnings(root)).toEqual(['Not a callsign']);
    expect(said(root)).toBe('This is a date, not a callsign. A spreadsheet can turn a callsign that ends in the letters of a month into a date. The file shows only the day and month, and we write the date in full. We read it as 20APR, whose page counts this entry too, with any dates it gives.');
    expect(root.querySelector('.cs-damaged a')?.getAttribute('href')).toBe('callsign.html?c=20APR');
    // The file's own entry is still there to see.
    expect(items(root)).toEqual([['Written differently in the Ofcom files', 'We read “2023-04-20” in at least one file, where this page says 20230420.']]);
    expect(root.querySelector('[data-section="file-listing"], .cs-files')?.textContent).toContain('Allocated');
  });

  it('CallsignPage_ForADateThatCouldBeTwoCallsigns_SaysWhyNoneIsNamed', () => {
    const root = render({ ...DATE_ENTRY, n: 'Two callsigns fit.' }, ARCHIVE, '2023-04-20');
    expect(warnings(root)).toEqual(['Not a callsign']);
    expect(said(root)).toMatch(/We do not know which callsign was here\. Two callsigns fit\.$/);
    expect(root.querySelector('.cs-damaged a')).toBeNull();
  });

  it('CallsignPage_ForASpreadsheetErrorCode_WarnsAndShowsTheCodeTheFileHas', () => {
    const root = render({ h: 'O..', l: { d: 0, s: ['O'] }, a: { ps: 'unparseable' }, v: ['#REF!'], w: ['spreadsheet-error-token'], n: 'Nothing is left of the callsign.' }, ARCHIVE, 'REF');
    expect(warnings(root)).toEqual(['Not a callsign']);
    expect(said(root)).toBe('This is not a callsign. At least one file has “#REF!” here, which a spreadsheet shows when a formula breaks. We do not know which callsign was here. Nothing is left of the callsign.');
  });

  it('CallsignPage_ForAnOrdinaryCallsignOrOneSomeFilesGiveAsADate_HasNoWarning', () => {
    for (const record of [CURRENT_RECORD(), { ...CURRENT_RECORD(), v: ['20-Apr'], w: ['excel-date-shape'] }]) {
      const root = render(record, ARCHIVE, '20APR');
      expect(warnings(root)).toEqual([]);
      expect(said(root)).toBeUndefined();
    }
  });

  it('CallsignPage_ForAnEntryWithNoDigitOrNoLetter_SaysThatAsWrittenItIsNoCallsignAndDoesNotGuess', () => {
    const entry: CallsignRecord = { h: 'O..', l: { d: 0, s: ['O'] }, a: { ps: 'unparseable' } };
    const noDigit = 'As written, this is not a callsign. It has no digit, and a callsign has letters and at least one digit. We do not guess what was meant.';
    for (const key of ['MTQQQ', 'M/TQQQ', 'QQQQ']) {
      const root = render(entry, ARCHIVE, key);
      expect(warnings(root), key).toEqual(['Not a callsign']);
      expect(said(root), key).toBe(noDigit);
    }
    const digits = render(entry, ARCHIVE, '99999999');
    expect(warnings(digits)).toEqual(['Not a callsign']);
    expect(said(digits)).toBe('As written, this is not a callsign. It has no letter, and a callsign has letters and at least one digit. We do not guess what was meant.');
  });

  it('CallsignPage_ForAnEntryThatCannotBeReadButHasLettersAndADigit_HasNoWarning', () => {
    const root = render({ h: 'O..', l: { d: 0, s: ['O'] }, a: { ps: 'unparseable' } }, ARCHIVE, 'QQ99');
    expect(warnings(root)).toEqual([]);
    expect(said(root)).toBeUndefined();
  });

  it('CallsignPage_WhereSomeFilesGiveTheCallsignAsADate_MarksThoseFilesAsInferredAndNoOthers', () => {
    const root = render({ ...CURRENT_RECORD(), h: 'OO.', v: ['20-Apr'], w: ['excel-date-shape'], i: [[0, '20-Apr']] }, ARCHIVE, '20APR');
    const lines = [...root.querySelectorAll('.files-all li')].map((li) => li.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/Allocated\. inferred from “20-Apr”$/);
    expect(lines[1]).not.toContain('inferred');
    // On the dates, the entry says so without its list of files being opened.
    const marked = [...root.querySelectorAll('.dates-event')].map((event) => [...event.children].some((part) => part.classList.contains('inferred')));
    expect(marked).toEqual([true, false]);
  });

  it('CallsignPage_WhereSomeFilesGiveTheCallsignAsADate_CountsThemOnTheLine', () => {
    const lists = (count: number) => manifestOf(Array.from({ length: count }, (_, i) => dataset(i, `202${i}-10-01`, ['register-snapshot'])));
    const says = (h: string, inferred: number[]) => {
      const record: CallsignRecord = { ...CURRENT_RECORD(), h, l: { d: h.lastIndexOf('O'), s: ['O'] }, ...(inferred.length === 0 ? {} : { i: inferred.map((at): [number, string] => [at, '20-Apr']) }) };
      return [...render(record, lists(h.length), '20APR').querySelectorAll('.publication-line .said')].map((part) => part.textContent);
    };
    const all = '1 October 2020 to 1 October 2022';
    expect(says('OOO', [])).toEqual([all]);
    expect(says('OOO', [1])).toEqual([`${all} callsign inferred from a date in 1 of them`]);
    expect(says('OOO', [0, 1, 2])).toEqual([`${all} callsign inferred from a date in all of them`]);
    // Each part counts its own files only.
    expect(says('O.O', [2])).toEqual(['1 October 2020', expect.stringContaining('No reason known.'), '1 October 2022 callsign inferred from a date']);
  });

  it('CallsignPage_ForADateGivenByAReleaseOfSeveralSheets_IsMarkedInferredOnlyWhereEverySheetListingItIs', () => {
    // The event data names a release and not its sheet, so where one sheet
    // gives the callsign itself, which one gave the date is not known.
    const sheet = (i: number, entry: string): ShardDataset => ({ ...dataset(i, '2024-10-01', ['register-snapshot']), lane: 'foi', entry, file: `normalised--sheet-${i}.csv` });
    const manifest = manifestOf([sheet(0, 'mixed'), sheet(1, 'mixed'), sheet(2, 'all-dates'), sheet(3, 'all-dates')]);
    const eventMeta: Parameters<typeof buildCallsignModel>[0]['eventMeta'] = {
      schemaVersion: 1, asAt: '2024-10-01', counts: { datasets: 2, subjects: 1, shards: 1, unkeyableEventClaims: 0 },
      datasets: ['mixed', 'all-dates'].map((key) => ({ lane: 'foi', key, vintage: '2024-10-01', title: key, href: '' })),
      kinds: [{ id: 'licence-issued', label: 'licence issued', contribution: 'licensing' }],
      rules: [], caveats: [], episodes: [], shards: [],
    };
    // Sheet 3 does not list the callsign, which takes nothing from sheet 2.
    const record: CallsignRecord = { ...CURRENT_RECORD(), h: 'OOO.', l: { d: 2, s: ['O'] }, v: ['20-Apr'], w: ['excel-date-shape'], i: [[0, '20-Apr'], [2, '20-Apr']] };
    const model = buildCallsignModel({
      res: { key: '20APR', record, cleaned: '20APR', typed: '20APR', input: describeLookupInput('20APR', cleanCallsign) },
      manifest, eventRecord: { e: [[0, '2016-08-17', [[0, 1]]], [0, '2016-08-18', [[1, 1]]]], f: [] }, eventMeta,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel, newestRegister: null,
    });
    expect(model.dial.events.map((event) => [event.day, event.assertedBy.map((by) => by.inferred)])).toEqual([
      ['2016-08-17', [undefined]],
      ['2016-08-18', ['20-Apr']],
    ]);
  });

  it('CallsignPage_ForACallsignSomeFilesWriteAsADayAndMonth_SaysTheRowIsCountedAsThatCallsign', () => {
    const record: CallsignRecord = { ...CURRENT_RECORD(), v: ['20-Apr'], w: ['excel-date-shape'] };
    expect(items(render(record, ARCHIVE, '20APR'))[1]?.[1]).toBe('At least one file has a date here. A spreadsheet can turn a callsign that ends in the letters of a month into a date. We read it as 20APR, and say so beside the file.');
  });

  it('CallsignPage_ForEveryOtherOddityOfWriting_SaysWhatWasReadAndNeverThatTheFileHoldsOurOwnReplacementCharacter', () => {
    const said = (form: string, flag: string) => items(render({ ...CURRENT_RECORD(), v: [form], w: [flag] }, ARCHIVE, 'M7TEE'))[1];
    expect(said('M7TEE\uFFFD', 'encoding-failure')).toEqual(['A character we could not read', 'At least one file has a character here that we could not read. We show it as \uFFFD.']);
    expect(said('m7tee', 'lowercase')).toEqual(['Lower-case letters', 'At least one file has lower-case letters here. We read them as capitals.']);
    expect(said('M7 TEE', 'whitespace')).toEqual(['A space or unseen character', 'At least one file has a space, or a character that cannot be seen, in this entry. We leave it out.']);
    expect(said('M/#M7TEE', 'hash-in-register')?.[1]).toBe('At least one file has a “#” just after the slash. We read it as a gap to be filled in, not as part of the callsign, and leave it out.');
    // One with no wording yet is shown by its token, never dropped.
    expect(said('M7TEE?', 'a-flag-added-later')).toEqual(['a-flag-added-later', '']);
  });

  it('CallsignPage_ForEveryFlagTheBuildCanRaiseAboutWriting_SaysItInWordsAndNeverByItsCode', () => {
    for (const flag of assertNonEmpty([...WRITING_FLAGS], 'flags about writing')) {
      const root = render({ ...CURRENT_RECORD(), v: ['x'], w: [flag] }, ARCHIVE, 'M7TEE');
      // Among the notes, or under the heading where the entry is no callsign.
      const [label, words] = items(root)[1] ?? ['', root.querySelector('.cs-damaged')?.textContent];
      expect(words ?? '', `${flag} has no words on the callsign page`).not.toBe('');
      expect(label, `${flag} is shown by its code`).not.toBe(flag);
    }
  });

  it('CallsignPage_ForWritingWithNoNoteOfItsOwn_StillShowsHowTheFileWritesIt', () => {
    const record: CallsignRecord = { ...CURRENT_RECORD(), v: ['M/M7-TEE'] };
    expect(items(render(record, ARCHIVE, 'M/M7TEE'))).toEqual([['Written differently in the Ofcom files', 'We read “M/M7-TEE” in at least one file, where this page says M/M7TEE.']]);
  });

  it('CallsignPage_ForWritingWithCharactersThatCannotBeSeen_NamesThem', () => {
    const record: CallsignRecord = { ...CURRENT_RECORD(), v: ['M7 TEE', 'M7TEE ', 'M7TEE\u00A0'] };
    expect(items(render(record, ARCHIVE, 'M7TEE'))[0]?.[1]).toBe('We read “M7 TEE”, “M7TEE[U+0020]”, or “M7TEE[U+00A0]” in at least one file, where this page says M7TEE.');
  });

  it('CallsignPage_ForACallsignEveryFileWritesTheSameWay_HasNothingNoted', () => {
    expect(items(render(CURRENT_RECORD(), ARCHIVE, 'M7TEE'))).toEqual([]);
  });
});

function CURRENT_RECORD(): CallsignRecord {
  return { h: '.O.', l: { d: 1, s: ['O'] } };
}
