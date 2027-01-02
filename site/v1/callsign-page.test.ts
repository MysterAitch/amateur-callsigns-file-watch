// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// The page's entry point, driven end to end: the real callsign.html, the real
// orchestrator, and the real shared modules, over stubbed data files. These
// are the only tests that reach initCallsignPageV1, so they hold the promises
// that live there - that the tab title, the breadcrumb, the heading, and the
// status line name the same key, that the status line names the shard that
// answered, and what the page says when its data cannot be fetched.

import { initCallsignPageV1 } from './callsign-page.js';
import * as sharedCallsign from '../callsign.js';
import * as sharedEvents from '../callsign-events.js';
import * as sharedQuery from '../browser-query.js';
import * as sharedLedger from '../ledger-query.js';
import * as sharedPrefix from '../prefix-country.js';
import { CALLSIGN_ANSWER, SUFFIX_ANSWER } from '../../src/ci/live-check-answers.ts';

// The same shared modules the deployed page imports from beside itself, handed
// in by static import (see initCallsignPageV1).
const loadShared = () => Promise.resolve({ sharedCallsign, sharedEvents, sharedQuery, sharedLedger, sharedPrefix });

const PAGE = fs.readFileSync(path.join('site', 'v1', 'callsign.html'), 'utf8');
const BASE_TITLE = 'Look up a callsign · UK amateur radio callsigns';

function ds(i: number, vintage: string, rows: number, unkeyable = 0) {
  return { key: `k${i}`, lane: 'open-data', entry: `e${i}`, file: null, vintage, title: `Ofcom open data, ${vintage}`, classes: ['register-snapshot'], href: '#', rows, unkeyable, intendedComplete: true, scopeNotes: '', coverageNote: '' };
}

const DATA: Record<string, unknown> = {
  'callsign/data/datasets.json': {
    schemaVersion: 1,
    counts: { datasets: 2, callsigns: 1, shards: 2, unkeyableRows: 1 },
    legend: { statuses: { O: 'Allocated' }, markers: {} },
    vocab: { product: [], type: [], impliedClass: [] },
    shards: ['M7T', 'MW7', 'G3U', 'GR3', 'G0O'],
    regionalLetters: { W: { region: 'Wales', scope: 'all' }, C: { region: 'Wales', scope: 'full-club-only' } },
    temporaryLetters: { R: [{ occasion: 'the Coronation', period: 'May and June 2023', notice: 'required', recordedBy: 'The RSGB' }] },
    temporarySuffixes: { '23C': [{ reason: 'for the Coronation', period: 'May and June 2023', notice: 'not-required', recordedBy: 'The RSGB' }] },
    prefixSeries: { G3: { level: 'Full', status: 'currently-issuing' }, 20: { level: 'Intermediate', status: 'formerly-issued' }, M7: { level: 'Foundation', status: 'currently-issuing' } },
    withheldSuffixes: ['CFM'],
    // 'Withdrawb' is as the published table spells one row's status.
    contestCallsigns: { updated: '2026-12-01', byStatus: { Issued: ['G0A'], Available: ['G0B'], Withdrawb: ['M5Z'] } },
    datasets: [ds(0, '2016-09-20', 139758), ds(1, '2026-09-22', 163341, 1)],
  },
  'callsign/data/M7T.json': {
    callsigns: {
      M7TEE: { h: '.O', l: { d: 1, s: ['O'] }, a: { pre: 'M7', sfx: 'TEE', ph: 'M#7TEE' } },
      // The first list has each of these only with a regional letter.
      M7TQQQ: { h: '.O', l: { d: 1, s: ['O'] }, a: { pre: 'M7', sfx: 'TQQQ', ph: 'M#7TQQQ' }, o: { MW7TQQQ: [0] } },
      M7TQQZ: { h: '.O', l: { d: 1, s: ['O'] }, a: { pre: 'M7', sfx: 'TQQZ', ph: 'M#7TQQZ' }, o: { MW7TQQZ: [0] } },
    },
  },
  // One with no status there, and one with.
  'callsign/data/MW7.json': {
    callsigns: {
      MW7TQQQ: { h: '?.', l: { d: 0 }, a: { pre: 'M7', rsl: 'W', sfx: 'TQQQ', ph: 'M#7TQQQ' }, o: { M7TQQQ: [1] } },
      MW7TQQZ: { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'M7', rsl: 'W', sfx: 'TQQZ', ph: 'M#7TQQZ' }, o: { M7TQQZ: [1] } },
    },
  },
  // Its number is a 0, and the first letter after it an O.
  'callsign/data/G0O.json': { callsigns: { G0OO: { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'G0', sfx: 'OO', ph: 'G#0OO' } } } },
  'callsign/data/G3U.json': {
    callsigns: {
      G3UO: { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'G3', sfx: 'UO', ph: 'G#3UO' } },
      // Two things noted about it when its row was read, in the order recorded.
      G3UX: { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'G3', sfx: 'UX', ph: 'G#3UX' }, f: ['class-product-mismatch', 'forbidden-suffix'] },
      // A withheld suffix, with a licence start noted as later than the withholding.
      G3UZ: { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'G3', sfx: 'UZ', ph: 'G#3UZ' }, f: ['forbidden-suffix', 'forbidden-suffix-issued-after-first-known-list'] },
      // Noted with a flag this site has no wording for.
      G3UY: { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'G3', sfx: 'UY', ph: 'G#3UY' }, f: ['a-flag-added-later'] },
    },
  },
  // Visitors' callsigns as the files hold them: a UK prefix, a slash, and a
  // home callsign, which the record carries as `hc`. One home callsign opens
  // with a series the fixture table places, one with a split block, one with
  // characters no series begins.
  'callsign/data/irregular.json': {
    callsigns: {
      'M/9A2PIZ': { h: '.O', l: { d: 1, s: ['O'] }, a: { ps: 'visitor', ph: 'M#/9A2PIZ', hc: '9A2PIZ' } },
      'M/3D2AB': { h: '.O', l: { d: 1, s: ['O'] }, a: { ps: 'visitor', ph: 'M#/3D2AB', hc: '3D2AB' } },
      // Three whose part after the slash was noted, when the row was read,
      // as not looking like a callsign: digits alone; one with a second
      // slash; and one that opens with characters the table does place.
      'M/1234': { h: '.O', l: { d: 1, s: ['O'] }, a: { ps: 'visitor', ph: 'M#/1234', hc: '1234' }, f: ['malformed-home-callsign'] },
      'M/M/9A4BZB': { h: '.O', l: { d: 1, s: ['O'] }, a: { ps: 'visitor', ph: 'M#/M/9A4BZB', hc: 'M/9A4BZB' }, f: ['malformed-home-callsign'] },
      'M/EITEST': { h: '.O', l: { d: 1, s: ['O'] }, a: { ps: 'visitor', ph: 'M#/EITEST', hc: 'EITEST' }, f: ['malformed-home-callsign'] },
      // Not read as a visitor's form, though it carries the same field.
      'X/EI9ZZ': { h: '.O', l: { d: 1, s: ['O'] }, a: { ps: 'other', hc: 'EI9ZZ' } },
      // Something noted of a suffix, on a form the diagram does not draw.
      'X/EI8ZZ': { h: '.O', l: { d: 1, s: ['O'] }, a: { ps: 'other', hc: 'EI8ZZ' }, f: ['suffix-length-abnormal'] },
    },
  },
  // Held with its second letter, as the file gave it: a letter the fixture's
  // table of regional letters does not list, and its table of letters used
  // for a time does.
  'callsign/data/GR3.json': {
    callsigns: { GR3UO: { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'G3', rsl: 'R', sfx: 'UO', ph: 'G#3UO' }, f: ['rsl-in-register', 'unknown-rsl'] } },
  },
  // The callsigns held with each suffix, in the files the build writes: one
  // for every first letter.
  'callsign/data/suffixes/T.json': { suffixes: { TEE: ['M7TEE'], TQQQ: ['20TQQQ', 'G3TQQQ', 'M7TQQQ'] } },
  'callsign/data/suffixes/C.json': { suffixes: {} },
  // A slice of the international table, in the rows' own form: a whole first
  // letter with one holder, a two-character block, a block split on its
  // third letter, and a block that opens with a digit.
  'callsign/data/itu-series.json': {
    series: [
      { series: 'FAA - FAZ', allocated_to: 'France' },
      { series: 'FBA - FBZ', allocated_to: 'France' },
      { series: 'EAA - EAZ', allocated_to: 'Spain' },
      { series: 'EIA - EIZ', allocated_to: 'Ireland' },
      { series: '3DA - 3DM', allocated_to: 'Eswatini (Kingdom of)' },
      { series: '3DN - 3DZ', allocated_to: 'Fiji (Republic of)' },
      { series: '9AA - 9AZ', allocated_to: 'Croatia (Republic of)' },
      { series: 'GAA - GAZ', allocated_to: 'United Kingdom of Great Britain and Northern Ireland' },
      { series: 'ZBA - ZBZ', allocated_to: 'United Kingdom of Great Britain and Northern Ireland' },
    ],
  },
  'holdings.json': { latestRegister: { vintage: '2026-09-22', records: 163342 } },
};

let failing: string[] = [];
const requested: string[] = [];

function stubFetch(): void {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const pathname = new URL(url).pathname;
    requested.push(pathname);
    const key = Object.keys(DATA).find((k) => pathname.endsWith(`/${k}`));
    if (key === undefined || failing.some((f) => pathname.endsWith(f))) return Promise.resolve(new Response('not found', { status: 404 }));
    return Promise.resolve(new Response(JSON.stringify(DATA[key]), { status: 200, headers: { 'content-type': 'application/json' } }));
  }));
}

async function openPage(query: string): Promise<void> {
  const doc = new DOMParser().parseFromString(PAGE, 'text/html');
  document.head.innerHTML = doc.head.innerHTML;
  document.body.innerHTML = doc.body.innerHTML;
  window.history.replaceState(null, '', `/callsign.html${query}`);
  await initCallsignPageV1(loadShared);
}

const page = () => ({
  title: document.title,
  crumb: [...document.querySelectorAll('.crumbs > *')].filter((n) => !n.classList.contains('arw')).map((n) => n.textContent),
  h1s: [...document.querySelectorAll('h1')].map((h) => h.textContent),
  status: document.getElementById('lookup-status')?.textContent ?? '',
  alert: document.getElementById('lookup-alert')?.hidden === false ? (document.getElementById('lookup-alert')?.textContent ?? '') : null,
});

beforeEach(() => {
  failing = [];
  requested.length = 0;
  stubFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Callsign page entry point', { tags: ['ui'] }, () => {
  it('CallsignPage_RegionalRenderingResolvedThroughItsCore_TitleBreadcrumbAndHeadingAllNameTheCoreRecord', async () => {
    await openPage('?c=MW7TEE');
    const p = page();
    expect(p.alert).toBeNull();
    expect(p.title).toBe(`M7TEE · ${BASE_TITLE}`);
    expect(p.crumb).toEqual(['Home', 'Look up', 'M7TEE']);
    expect(p.h1s).toEqual(['M7TEE']);
    // The answer is on the page; the status line does not narrate how the
    // page fetched it.
    expect(p.status).toBe('');
  });

  // G3UO is held. GB3UO is a different callsign - GB is the special-event
  // prefix, not G with a regional letter - and nothing is held under it.
  it('CallsignPage_SpecialEventCallsignWhoseLettersMatchAHeldOne_IsNotAnsweredWithTheOtherCallsignsRecord', async () => {
    await openPage('?c=GB3UO');
    const p = page();
    expect(p.alert).toBeNull();
    expect(p.title).toBe(`GB3UO · ${BASE_TITLE}`);
    expect(p.crumb).toEqual(['Home', 'Look up', 'GB3UO']);
    expect(p.h1s).toEqual(['GB3UO']);
    expect(document.querySelector('[data-section="fast-answer"]')?.textContent).not.toContain('G3UO');
    expect(requested.some((r) => r.endsWith('/G3U.json'))).toBe(false);
  });

  it('CallsignPage_RegionalRenderingOfTheSameHeldCallsign_IsStillAnsweredWithItsRecord', async () => {
    await openPage('?c=GW3UO');
    expect(page().h1s).toEqual(['G3UO']);
  });

  // No record is held for G3ZZ, but its text is a callsign's, and says things.
  const anatomy = () => document.querySelector('[data-section="anatomy"]');
  const anatomyParts = () => [...(anatomy()?.querySelectorAll('.anat .p') ?? [])].map((p) => ({
    chars: p.querySelector('.g')?.textContent ?? '',
    role: p.querySelector('.role')?.textContent ?? '',
    // What the tile says, without the glossary's definition that a cue
    // beside it holds.
    meaning: [...(p.querySelector('.d')?.childNodes ?? []), ...(p.querySelector('.d .cue-tail')?.childNodes ?? [])].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim(),
  }));
  const answerText = () => document.querySelector('[data-section="fast-answer"]')?.textContent ?? '';
  // What was noted about one of the parts, said under the diagram and named
  // for the part it is about.
  const partNotes = () => [...(anatomy()?.querySelectorAll('.anat-notes li') ?? [])].map((li) => `${li.querySelector('.anat-note-chars')?.textContent ?? ''}: ${li.querySelector('.anat-note-text')?.textContent ?? ''}`);
  const seriesNote = () => anatomy()?.querySelector('.anat-series')?.textContent ?? null;
  const LETTER_SHOWN = 'The Ofcom files usually give a callsign without the letter in this place. This callsign is listed with it.';
  const WITHHELD_START_LATER = (suffix: string) => `${suffix} is on our list of suffixes Ofcom has withheld from new licences. The start date recorded for this licence is later than the earliest date we have for ${suffix} as a withheld suffix. We draw no conclusion from that: the date is the start of a licence, which need not be when this callsign was issued. We have found no reason from Ofcom for withholding ${suffix}. See the withheld suffixes`;
  const WITHHELD = (suffix: string) => `${suffix} is on our list of suffixes Ofcom has withheld from new licences. That is about new issues, not about a callsign already held. ${suffix === 'CFM' ? 'CFM is also an ITU operating abbreviation (“Confirm”), which may be why.' : `We have found no reason from Ofcom for withholding ${suffix}.`} See the withheld suffixes`;
  const LENGTH = (suffix: string, count: number) => `${suffix} has ${count} ${count === 1 ? 'character' : 'characters'}, outside the usual two or three.`;
  // What is said beside the answer about how to read it.
  const answerCaveats = () => [...document.querySelectorAll('[data-section="fast-answer"] p.cs-answer-caveat')].map((p) => p.textContent ?? '');
  // These records are also missing from the newest list, which has its own
  // sentence there; this is the one about the licence.
  const licenceCaveats = () => answerCaveats().filter((t) => t.startsWith('The licence recorded'));
  const CLASS_DIFFERS = (series: string, level: string) => `The licence recorded differs from the class of the series: our table of prefixes lists ${series} as ${level} series. We draw no conclusion from the difference: its cause is not known, and the table is our own reading.`;
  const SERIES_UNLISTED = (series: string) => `Our table of prefixes does not list ${series}, so no licence class is read from it.`;

  it('CallsignPage_ForAWellFormedCallsignWithNoRecord_StillShowsItsPartsAndSaysTheyAreReadFromTheTextAlone', async () => {
    await openPage('?c=G3ZZ');
    expect(answerText()).toContain('No record for G3ZZ');
    expect(anatomyParts().map((p) => p.chars)).toEqual(['G', '3', 'ZZ']);
    expect(anatomy()?.textContent).toContain('read from its text alone');
    expect(anatomy()?.textContent).toContain('says nothing about whether it was ever issued');
    // The answer comes first; the parts follow it.
    expect(anatomy()?.previousElementSibling?.getAttribute('data-section')).toBe('fast-answer');
  });

  it('CallsignPage_ForAWellFormedCallsign_SaysWhatEachPartIsInPlainWords', async () => {
    await openPage('?c=G3ZZ');
    expect(anatomyParts().map((p) => p.meaning)).toEqual([
      'UK callsigns begin with G, M, or 2, which the ITU allocates to the UK.',
      'A single number.',
      'The letters at the end.',
    ]);
  });

  it('CallsignPage_ForACallsignWithNoRecordThatCarriesARegionalLetter_NamesTheLettersPlace', async () => {
    await openPage('?c=GW3ZZ');
    expect(answerText()).toContain('No record for GW3ZZ');
    const parts = anatomyParts();
    expect(parts.map((p) => p.chars)).toEqual(['G', 'W', '3', 'ZZ']);
    expect(parts[1].role).toBe('Regional Secondary Locator');
    expect(parts[1].meaning).toBe('W is the regional letter for Wales.');
  });

  it('CallsignPage_ForARegionalLetterKeptForClubs_SaysSo', async () => {
    await openPage('?c=GC3ZZ');
    expect(anatomyParts()[1].meaning).toBe('C is the regional letter for Wales, for club callsigns under a Full licence.');
  });

  it('CallsignPage_ForALetterInThatPlaceThatIsNotInOurTable_SaysItIsNotAndDoesNotGuessAPlace', async () => {
    await openPage('?c=GQ3ZZ');
    const parts = anatomyParts();
    expect(parts.map((p) => p.chars)).toEqual(['G', 'Q', '3', 'ZZ']);
    expect(parts[1].role).toBe('Second letter');
    expect(parts[1].meaning).toBe('Q is not recognised by us as a geographic Regional Secondary Locator (RSL).');
    // The term is used only to say what the letter is not, and the glossary's
    // definition of it is offered beside the sentence.
    expect(anatomy()?.textContent).not.toMatch(/nation letter|regional letter for|is the regional/);
    expect([...(anatomy()?.querySelectorAll('.anat .p details.term.cue summary') ?? [])].map((s) => s.getAttribute('aria-label'))).toEqual(['Regional Secondary Locator – glossary definition']);
    // Nothing more is known of Q here, so nothing more is said.
    expect(letterAsides('anatomy')).toEqual([]);
  });

  // What a letter is not is all its tile says; what is recorded of its use
  // for a time is an aside below, labelled as one: a lead, one line for each
  // occasion, and a closing sentence.
  const letterAsides = (section: string) => [...document.querySelectorAll(`[data-section="${section}"] aside.good-to-know`)]
    .filter((aside) => aside.querySelector('.letter-used-for-a-time') !== null)
    .map((aside) => ({
      label: aside.querySelector('.good-to-know-label')?.textContent ?? '',
      paragraphs: [...aside.querySelectorAll('.letter-used-for-a-time > p:not(.good-to-know-more)')].map((p) => p.textContent ?? ''),
      more: [...aside.querySelectorAll('.letter-used-for-a-time > p.good-to-know-more a')].map((a) => `${a.textContent} -> ${a.getAttribute('href')}`),
      occasions: [...aside.querySelectorAll('.letter-used-for-a-time > ul > li')].map((li) => li.textContent ?? ''),
    }));
  // Not a routine letter, and one there is something to know of.
  const R_TILE = 'R is not recognised by us as a geographic Regional Secondary Locator (RSL), but is recognised as a special or temporary RSL.';
  const LEAD = (letter: string) => `${letter} has been a non-geographic RSL, used for a time to mark an occasion, not to stand for a place.`;
  const MORE = 'Temporary RSLs, and where they are documented -> anatomy.html#special';
  const CLOSE = 'That is about the letter, not about this callsign, and our table may not hold every occasion.';
  const R_ASIDE = {
    label: 'Good to know',
    paragraphs: [LEAD('R'), CLOSE],
    // To where the site lists such letters with their sources.
    more: [MORE],
    occasions: ['The RSGB records that it could be used in callsigns in May and June 2023, for the Coronation, with a Notice of Variation.'],
  };

  it('CallsignPage_ForALetterOurSourcesSayWasUsedForATime_SaysWhatItIsNotInItsTileAndTheOccasionsApart', async () => {
    await openPage('?c=GR3ZZ');
    const parts = anatomyParts();
    expect(parts.map((p) => p.chars)).toEqual(['G', 'R', '3', 'ZZ']);
    expect(parts[1].role).toBe('Second letter');
    expect(parts[1].meaning).toBe(R_TILE);
    expect(letterAsides('anatomy')).toEqual([R_ASIDE]);
    expect(anatomy()?.textContent).not.toMatch(/nation letter|regional letter for|is the regional/);
    // The aside says of this very letter what "About this callsign format" would only
    // say in general, so that general note is not also shown.
    expect(form()).toBeNull();
  });

  it('CallsignPage_FormOfAHeldCallsignWithALetterUsedForATime_ShowsTheRecordAndSaysWhatTheLetterWas', async () => {
    await openPage('?c=MR7TEE');
    expect(page().h1s).toEqual(['M7TEE']);
    expect(answerCaveats()).toEqual([`This is the record for M7TEE, which is MR7TEE without its second letter. ${R_TILE}`]);
    // The record shown has no R in it, so the aside sits with the note that
    // says which record is shown, not in the anatomy.
    expect(letterAsides('fast-answer')).toEqual([R_ASIDE]);
    expect(letterAsides('anatomy')).toEqual([]);
    expect(answerText()).not.toContain('with a regional letter');
  });

  it('CallsignPage_WhenTheDataHoldsNoTableOfLettersUsedForATime_SaysOnlyThatTheLetterIsNotInOurTable', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.temporaryLetters;
    delete manifest.temporaryLetters;
    try {
      await openPage('?c=GR3ZZ');
      expect(anatomyParts()[1].meaning).toBe('R is not recognised by us as a geographic Regional Secondary Locator (RSL).');
    } finally {
      manifest.temporaryLetters = kept;
    }
  });

  it('CallsignPage_ForALetterUsedOnTwoOccasionsRecordedByDifferentBodies_SaysEachInOrderAndOnlyWhatEachSaysOfTheNotice', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.temporaryLetters;
    manifest.temporaryLetters = {
      Q: [
        { occasion: 'a jubilee', period: 'June 2002', notice: 'not-stated', recordedBy: 'A society' },
        { occasion: 'another jubilee', period: 'June 2022', notice: 'not-required', recordedBy: 'Ofcom' },
      ],
    };
    try {
      await openPage('?c=GQ3ZZ');
      expect(anatomyParts()[1].meaning).toBe('Q is not recognised by us as a geographic Regional Secondary Locator (RSL), but is recognised as a special or temporary RSL.');
      expect(letterAsides('anatomy')).toEqual([{
        label: 'Good to know',
        // The closing sentence is said once, after the last occasion.
        paragraphs: [LEAD('Q'), CLOSE],
        more: [MORE],
        occasions: [
          'A society records that it could be used in callsigns in June 2002, for a jubilee.',
          'Ofcom records that it could be used in callsigns in June 2022, for another jubilee, without a Notice of Variation.',
        ],
      }]);
    } finally {
      manifest.temporaryLetters = kept;
    }
  });

  it('CallsignPage_ForALetterOnlySomeLicenseesCouldUse_SaysWhoCouldAndSaysNothingOfThatForAnOccasionOpenToAll', async () => {
    // Without the scope, a letter one nation's licensees could use reads as
    // one anybody could.
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.temporaryLetters;
    manifest.temporaryLetters = {
      Q: [
        { occasion: 'a gathering', period: '2009', notice: 'not-stated', recordedBy: 'Ofcom', scope: 'by licensees with a main station address in Scotland' },
        { occasion: 'a jubilee', period: 'June 2022', notice: 'required', recordedBy: 'Ofcom' },
      ],
    };
    try {
      await openPage('?c=GQ3ZZ');
      // A letter limited to one place's licensees is not said to be
      // non-geographic, or to stand for no place: its source may say it did.
      expect(letterAsides('anatomy').map((aside) => aside.paragraphs[0])).toEqual(['Q has been a temporary RSL, used for a time to mark an occasion.']);
      expect(letterAsides('anatomy').map((aside) => aside.occasions)).toEqual([[
        'Ofcom records that it could be used in callsigns by licensees with a main station address in Scotland in 2009, for a gathering.',
        'Ofcom records that it could be used in callsigns in June 2022, for a jubilee, with a Notice of Variation.',
      ]]);
    } finally {
      manifest.temporaryLetters = kept;
    }
  });

  it('CallsignPage_ForAnOccasionWhoseNoticeIsAWordThePageDoesNotKnow_SaysNothingOfTheNotice', async () => {
    // The build refuses such a row; data from another build might carry one.
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.temporaryLetters;
    manifest.temporaryLetters = { Q: [{ occasion: 'a jubilee', period: 'June 2002', notice: 'constructor', recordedBy: 'A society' }] };
    try {
      await openPage('?c=GQ3ZZ');
      expect(letterAsides('anatomy').map((aside) => aside.occasions)).toEqual([['A society records that it could be used in callsigns in June 2002, for a jubilee.']]);
    } finally {
      manifest.temporaryLetters = kept;
    }
  });

  it('CallsignPage_ForALetterTheTableOfLettersUsedForATimeDoesNotName_SaysOnlyThatItIsNotInOurTable', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.temporaryLetters;
    manifest.temporaryLetters = { A: [{ occasion: 'an occasion', period: 'June 2001', notice: 'required', recordedBy: 'Ofcom' }] };
    try {
      await openPage('?c=GR3ZZ');
      expect(anatomyParts()[1].meaning).toBe('R is not recognised by us as a geographic Regional Secondary Locator (RSL).');
    } finally {
      manifest.temporaryLetters = kept;
    }
  });

  it('CallsignPage_ForTheSpecialEventPrefixsLetterAfterAnM_DoesNotCallItRegionalEither', async () => {
    await openPage('?c=MB3ZZ');
    const parts = anatomyParts();
    expect(parts.map((p) => p.chars)).toEqual(['M', 'B', '3', 'ZZ']);
    expect(parts[1].role).toBe('Second letter');
    expect(parts[1].meaning).toBe('B is not recognised by us as a geographic Regional Secondary Locator (RSL).');
  });

  // What kind of thing the typed text is, where the page can tell and no
  // record is held: each a sentence and a link to where the site says more.
  const form = () => document.querySelector('[data-section="this-form"]');
  const formLeads = () => [...(form()?.querySelectorAll('.form-item > .noted-label') ?? [])].map((lead) => lead.textContent ?? '');
  const formItems = () => [...(form()?.querySelectorAll('.form-item') ?? [])].map((item) => ({
    // One line here for each paragraph on the page.
    text: [...item.querySelectorAll('.form-text')].map((p) => p.textContent).join('\n'),
    links: [...item.querySelectorAll('a')].map((a) => `${a.textContent ?? ''} -> ${a.getAttribute('href') ?? ''}`),
  }));

  it('CallsignPage_ForASpecialEventCallsignWithNoRecord_SaysWhatKindItIsAndPointsToWhereThatIsExplained', async () => {
    await openPage('?c=GB3ZZ');
    expect(answerText()).toContain('No record for GB3ZZ');
    expect(form()?.querySelector('h2')?.textContent).toBe('About this callsign format');
    expect(formItems()).toEqual([{
      text: 'Callsigns beginning GB are a kind of their own, special-event stations among them, and not the letter, digit, and suffix shape drawn on this site.',
      links: ['Special-event and temporary callsigns -> anatomy.html#special'],
    }]);
    expect(form()?.previousElementSibling?.getAttribute('data-section')).toBe('fast-answer');
  });

  const answerLine = () => document.querySelector('[data-section="fast-answer"] .cs-answer')?.textContent ?? null;

  it('CallsignPage_ForAContestCallsignTheTableLists_AnswersWithItsStatusAndNotThatThereIsNoRecord', async () => {
    await openPage('?c=G0A');
    // "No record" at the head of a page that goes on to show where the
    // callsign was seen contradicts itself.
    expect(answerText()).not.toContain('No record');
    expect(answerLine()).toBe('Listed as “Issued”. Special contest callsign.');
    expect(answerText()).toContain('From the RSGB Contest Committee’s table, updated 1 December 2026. The Ofcom files we hold do not list G0A.');
    // Said once: the section beneath gives only what the shape is.
    expect(formItems()).toEqual([{
      text: 'A single-letter suffix is the shape of a special contest callsign.',
      links: ['The parts of a callsign -> anatomy.html#parts'],
    }]);
    expect(formLeads()).toEqual([]);
    // The table's own spelling of a status is shown, not corrected.
    await openPage('?c=M5Z');
    expect(answerLine()).toBe('Listed as “Withdrawb”. Special contest callsign.');
  });

  it('CallsignPage_ForAContestShapedCallsignTypedWithARegionalLetter_AnswersForTheOneListedAndSaysSo', async () => {
    await openPage('?c=GW0A');
    expect(answerLine()).toBe('Listed as “Issued”. Special contest callsign.');
    expect(answerText()).toContain('The table lists G0A. You looked up GW0A, which is that callsign with a second letter added.');
    expect(answerText()).not.toContain('No record');
    await openPage('?c=G0A');
    expect(answerText()).not.toContain('You looked up');
  });

  it('CallsignPage_ForAListedContestCallsignWithSomethingAcrossASlash_KeepsTheMissAndTheWayToIt', async () => {
    // The table lists neither text, and what was added is not a second letter.
    for (const query of ['?c=G0A/P', '?c=F/G0A']) {
      await openPage(query);
      expect(answerText(), query).toContain('No record for');
      expect(answerText(), query).not.toContain('second letter added');
      expect(document.querySelector('[data-section="fast-answer"] .callout a')?.getAttribute('href'), query).toBe('callsign.html?c=G0A');
    }
  });

  // The dates of a contest callsign, from copies of the table with known
  // changes: G0A issued then moved, G0B dropped, G0C listed again, and G0D
  // the same throughout.
  const contestDates = () => document.querySelector('[data-section="contest-dates"]');
  // Each entry as "[status pill] detail", and the detail alone without a pill.
  const contestLine = () => [...(contestDates()?.querySelectorAll('.dates-day') ?? [])].map((day) => [
    day.querySelector('.when')?.textContent ?? '',
    ...[...day.querySelectorAll('.dates-event')].map((entry) => {
      const pill = entry.querySelector('.status-pill');
      const what = entry.querySelector('.what')?.textContent ?? '';
      return pill === null ? what : `[${pill.textContent}] ${what}`;
    }),
  ]);
  const withContestHistory = async (run: () => Promise<void>): Promise<void> => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.contestCallsigns;
    manifest.contestCallsigns = {
      updated: '2026-12-01',
      byStatus: { Issued: ['G0A', 'G0C', 'G0E'], Available: ['G0D'] },
      history: {
        tables: [{ day: '2026-06-15' }, { day: '2026-07-20' }, { day: '2026-09-01', fetched: true }, { day: '2026-12-01' }],
        changes: {
          G0A: [{ t: 0, s: 'Available' }, { t: 1, s: 'Issued', c: 'M7TEE' }, { t: 3, s: 'Issued', c: 'M7TEF', other: true }],
          G0B: [{ t: 0, s: 'Withdrawn' }, { t: 2, s: '' }],
          G0C: [{ t: 1, s: 'Available' }, { t: 2, s: '' }, { t: 3, s: 'Issued', c: 'M7TEE' }],
          G0E: [{ t: 0, s: 'Issued', c: 'M7TEE' }, { t: 1, s: 'Issued', other: true }, { t: 3, s: 'Issued', c: 'M7TEE', other: true }],
        },
      },
    };
    try { await run(); } finally { manifest.contestCallsigns = kept; }
  };

  it('CallsignPage_ForAContestCallsignWhoseStatusChanged_DatesEachChangeByTheTableThatFirstSaysIt', async () => {
    await withContestHistory(async () => {
      await openPage('?c=G0A');
      expect(contestDates()?.querySelector('h2')?.textContent).toBe('Dates');
      expect(contestLine()).toEqual([
        ['15 June 2026', '[Available] Earliest contest table we hold.'],
        ['20 July 2026', '[Issued] The table we hold before this one (15 June 2026) has “Available”. This table gives M7TEE as the licensee or club.'],
        ['1 December 2026', '[Issued] Now against a different callsign from the table we hold before this one (1 September 2026). This table gives M7TEF as the licensee or club.', 'Newest contest table we hold.'],
      ]);
      // Read as text, a status does not run into the sentence after it, and a
      // callsign that is a link looks like one wherever it is.
      expect(contestDates()?.querySelector('.dates-event')?.textContent).toMatch(/^Available Earliest/);
      expect([...document.querySelectorAll('[data-section="contest-dates"] .what a, [data-section="fast-answer"] .note a')].map((a) => a.className)).toEqual(['cs', 'cs', 'cs']);
      // Each callsign named leads to its own page, and the answer names the
      // one in the newest table.
      expect([...(contestDates()?.querySelectorAll('.what a') ?? [])].map((a) => a.getAttribute('href'))).toEqual(['callsign.html?c=M7TEE', 'callsign.html?c=M7TEF']);
      expect(answerText()).toContain('The table gives M7TEF as the licensee or club.');
      expect(document.querySelector('[data-section="fast-answer"] .note a')?.getAttribute('href')).toBe('callsign.html?c=M7TEF');
      expect(contestDates()?.textContent).toContain('not the day a callsign was issued or withdrawn');
      expect([...(contestDates()?.querySelectorAll('p a') ?? [])].map((a) => a.getAttribute('href'))).toEqual(['https://www.rsgbcc.org/hf/information/scc.shtml', 'contest-callsigns.html']);
      // The other dates on a page are of files, and say so; these are not.
      expect(contestDates()?.textContent).not.toMatch(/\bfiles?\b/);
      expect(contestDates()?.previousElementSibling?.getAttribute('data-section')).toBe('this-form');
      // The regional letter is not part of the table's code.
      await openPage('?c=GW0A');
      expect(contestLine().length).toBe(3);
    });
  });

  it('CallsignPage_ForAContestCallsignWithOneStatusThroughout_ShowsTheEarliestAndNewestTables', async () => {
    await withContestHistory(async () => {
      await openPage('?c=G0D');
      expect(contestLine()).toEqual([
        ['15 June 2026', '[Available] Earliest contest table we hold.'],
        ['1 December 2026', '[Available] Newest contest table we hold.'],
      ]);
    });
  });

  it('CallsignPage_ForAContestCallsignThatLeftOrJoinedTheTable_SaysWhen', async () => {
    await withContestHistory(async () => {
      await openPage('?c=G0B');
      expect(contestLine()).toEqual([
        ['15 June 2026', '[Withdrawn] Earliest contest table we hold.'],
        ['1 September 2026', 'No longer listed. This is the day we fetched the table, as its own date is no later than the day we give for the one before it.'],
        ['1 December 2026', 'Newest contest table we hold. It does not list G0B.'],
      ]);
      await openPage('?c=G0C');
      expect(contestLine()).toEqual([
        ['20 July 2026', '[Available] The first contest table we hold that lists G0C.'],
        ['1 September 2026', 'No longer listed. This is the day we fetched the table, as its own date is no later than the day we give for the one before it.'],
        ['1 December 2026', '[Issued] Listed again. This table gives M7TEE as the licensee or club.', 'Newest contest table we hold.'],
      ]);
      // The newest table no longer lists G0B, so the answer is still a miss.
      await openPage('?c=G0B');
      expect(answerText()).toContain('No record for G0B');
      expect(answerLine()).toBeNull();
    });
  });

  it('CallsignPage_ForAContestCallsignWhoseLicenseeWasLeftOutThenGiven_DoesNotCallItADifferentCallsign', async () => {
    await withContestHistory(async () => {
      await openPage('?c=G0E');
      expect(contestLine()).toEqual([
        ['15 June 2026', '[Issued] Earliest contest table we hold. This table gives M7TEE as the licensee or club.'],
        ['20 July 2026', '[Issued] No longer listed against a callsign.'],
        ['1 December 2026', '[Issued] Now listed against a callsign. This table gives M7TEE as the licensee or club.', 'Newest contest table we hold.'],
      ]);
    });
  });

  // The other end of the same listing: what the page of the callsign listed
  // says of the contest callsigns it was listed for.
  const contestEntries = () => [...document.querySelectorAll('.dates-event')].filter((entry) => entry.querySelector('.status-pill')?.textContent === 'Contest callsign').map((entry) => [
    entry.closest('.dates-day')?.querySelector('.when')?.textContent ?? '',
    entry.querySelector('.what')?.textContent ?? '',
    entry.querySelector('.what a')?.getAttribute('href') ?? '',
  ]);
  const withContestChanges = async (changes: Record<string, unknown[]>, run: () => Promise<void>): Promise<void> => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.contestCallsigns;
    manifest.contestCallsigns = {
      updated: '2026-12-01',
      byStatus: { Issued: Object.keys(changes) },
      history: { tables: [{ day: '2013-01-16', saved: '20130116061912', heldOnly: true }, { day: '2015-10-20' }, { day: '2021-02-18' }, { day: '2026-12-01' }], changes },
    };
    try { await run(); } finally { manifest.contestCallsigns = kept; }
  };

  it('CallsignPage_ForACallsignListedForContestCallsigns_DatesEachOnItsTimeline', async () => {
    await withContestChanges({
      // Held at first, then another callsign's.
      G0A: [{ t: 0, s: '', c: 'M7TEE', h: 'Individual' }, { t: 2, s: 'Issued', c: 'M7TEF', other: true }],
      // Its status changes and the callsign does not; still listed.
      G0B: [{ t: 1, s: '', c: 'M7TEE', h: 'Individual' }, { t: 2, s: 'Issued', c: 'M7TEE' }],
      // Left out for a time, and given again.
      G0C: [{ t: 0, s: '', c: 'M7TEE', h: 'Individual' }, { t: 1, s: 'Available' }, { t: 3, s: 'Issued', c: 'M7TEE' }],
      // Never this callsign's.
      G0D: [{ t: 1, s: 'Issued', c: 'M7TEF' }],
    }, async () => {
      await openPage('?c=M7TEE');
      expect(contestEntries()).toEqual([
        ['16 January 2013', 'G0A: the contest table gives this callsign as the licensee or club.', 'callsign.html?c=G0A'],
        ['16 January 2013', 'G0C: the contest table gives this callsign as the licensee or club.', 'callsign.html?c=G0C'],
        ['20 October 2015', 'G0B: the contest table gives this callsign as the licensee or club. So does the newest contest table we hold.', 'callsign.html?c=G0B'],
        ['20 October 2015', 'G0C: the contest table no longer gives this callsign as the licensee or club.', 'callsign.html?c=G0C'],
        ['18 February 2021', 'G0A: the contest table no longer gives this callsign as the licensee or club.', 'callsign.html?c=G0A'],
        ['1 December 2026', 'G0C: the contest table gives this callsign as the licensee or club. This is the newest contest table we hold.', 'callsign.html?c=G0C'],
      ]);
      const dates = document.querySelector('[data-section="event-timeline"]')?.textContent ?? '';
      expect(dates).toContain('The contest callsign dates are from copies of the RSGB Contest Committee’s table. Each is the first copy we hold that says so, not the day a callsign was issued or given up.');
      // Its own dates and files are told as they were, and the table is
      // counted among neither.
      expect(dates).toContain('The only dated Ofcom file we hold that lists this callsign');
      expect(answerText()).toContain('Allocated');
    });
  });

  // The count of files is of Ofcom's alone, so the section says what else is
  // checked, and what that says.
  it('CallsignPage_ForAHeldCallsign_SaysTheContestTableIsCheckedBesideTheFilesCounted', async () => {
    const files = () => document.querySelector('[data-section="file-listing"]');
    const also = () => files()?.querySelector('.files-also')?.textContent ?? null;
    await withContestChanges({
      G0A: [{ t: 0, s: '', c: 'M7TEE' }],
      G0B: [{ t: 1, s: 'Issued', c: 'MW7TEE' }, { t: 2, s: 'Available' }],
      G0C: [{ t: 0, s: '', c: 'M7TEE' }, { t: 1, s: 'Available' }, { t: 3, s: 'Issued', c: 'M7TEE' }],
      G0D: [{ t: 1, s: 'Issued', c: 'M7TEF' }],
    }, async () => {
      await openPage('?c=M7TEE');
      expect(files()?.querySelector('h2')?.textContent).toBe('In 1 of the 2 Ofcom publications we hold');
      // Each contest callsign once, however often it was listed.
      expect(also()).toBe('We also check the 4 copies we hold of the RSGB Contest Committee’s table of special contest callsigns. This callsign is given there as the licensee or club of G0A, G0B, and G0C.');
      expect([...(files()?.querySelectorAll('.files-also a') ?? [])].map((a) => a.getAttribute('href'))).toEqual(['contest-callsigns.html', 'callsign.html?c=G0A', 'callsign.html?c=G0B', 'callsign.html?c=G0C']);
      await openPage('?c=G3UO');
      expect(also()).toBe('We also check the 4 copies we hold of the RSGB Contest Committee’s table of special contest callsigns. None gives this callsign as the licensee or club.');
    });
    // Data with no copies of the table has nothing to say of it.
    await openPage('?c=M7TEE');
    expect(also()).toBeNull();
  });

  it('CallsignPage_ForACallsignTheTableWritesWithARegionalLetter_NamesItAsTheTableDoes', async () => {
    await withContestChanges({ G0A: [{ t: 1, s: 'Issued', c: 'MW7TEE' }, { t: 2, s: 'Issued', c: 'M7TEE', other: true }] }, async () => {
      for (const query of ['?c=M7TEE', '?c=MW7TEE']) {
        await openPage(query);
        // The same callsign with and without its letter, so not two listings.
        expect(contestEntries(), query).toEqual([['20 October 2015', 'G0A: the contest table gives this callsign as the licensee or club, as MW7TEE. So does the newest contest table we hold.', 'callsign.html?c=G0A']]);
      }
    });
  });

  it('CallsignPage_ForACallsignWithNoRecordListedForAContestCallsign_StillDatesIt', async () => {
    await withContestChanges({ G0A: [{ t: 1, s: 'Issued', c: 'G3ZZ' }] }, async () => {
      await openPage('?c=G3ZZ');
      expect(answerText()).toContain('No record for G3ZZ');
      expect(contestEntries()).toEqual([['20 October 2015', 'G0A: the contest table gives this callsign as the licensee or club. So does the newest contest table we hold.', 'callsign.html?c=G0A']]);
      expect(contestDates()?.querySelectorAll('.note').length).toBeGreaterThan(0);
    });
  });

  it('CallsignPage_ForACallsignListedForNoContestCallsign_SaysNothingOfTheTable', async () => {
    await withContestChanges({ G0A: [{ t: 1, s: 'Issued', c: 'M7TEF' }] }, async () => {
      for (const query of ['?c=M7TEE', '?c=G3ZZ', '?c=M/9A2PIZ', '?c=M7TEE/P']) {
        await openPage(query);
        expect(contestEntries(), query).toEqual([]);
        expect(document.body.textContent, query).not.toContain('contest table');
        expect(document.body.textContent, query).not.toContain('contest callsign dates');
      }
    });
  });

  it('CallsignPage_ForAContestCallsignWhereTheOldestCopyListsOnlyHeldOnes_SaysWhatThatListCanTell', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.contestCallsigns;
    manifest.contestCallsigns = {
      updated: '2026-12-01',
      byStatus: { Issued: ['G0B'], Available: ['G0A', 'G0C'] },
      history: {
        tables: [{ day: '2013-01-16', saved: '20130116061912', heldOnly: true }, { day: '2015-10-20', saved: '20151021234906' }, { day: '2026-12-01' }],
        changes: {
          G0E: [{ t: 0, s: '', c: 'M7TEE', h: 'An Example Club' }, { t: 1, s: '', c: 'M7TEF', h: 'An Example Club', other: true }],
          G0D: [{ t: 0, s: '', c: 'M7TEE', h: 'An Example Club' }, { t: 1, s: '', c: 'M7TEE', h: 'Another Club', b: 'An Example Club' }],
          G0A: [{ t: 0, s: '', c: 'M7TEE', h: 'INDIVIDUAL' }, { t: 1, s: 'Available' }],
          G0B: [{ t: 1, s: '', c: 'M7TEE', h: 'An Example Club' }],
        },
      },
    };
    try {
      await openPage('?c=G0A');
      expect(contestLine().slice(0, 2)).toEqual([
        ['16 January 2013', '[Held] By an individual. Earliest contest list we hold, of held callsigns only. It has no date, so this is the day the Internet Archive saved it. This table gives M7TEE as the licensee or club.'],
        ['20 October 2015', '[Available] The table we hold before this one (16 January 2013) lists it as held.'],
      ]);
      // That day is when it was saved, and what it says may be older.
      expect(contestDates()?.textContent).toContain('The contest list saved on 16 January 2013 may already have been out of date. A change shown in the table after it may have been made before that day.');
      // Another callsign, and the same club: not told as another holder.
      await openPage('?c=G0E');
      expect(contestLine()[1]).toEqual(['20 October 2015', '[Held] By “An Example Club”. Now against a different callsign from the table we hold before this one (16 January 2013). This table gives M7TEF as the licensee or club.']);
      // The same callsign, and another name for who holds it.
      await openPage('?c=G0D');
      expect(contestLine()[1]).toEqual(['20 October 2015', '[Held] By “Another Club”. The table we hold before this one (16 January 2013) has “An Example Club”. This table gives M7TEE as the licensee or club.']);
      // Missing from the list, which is not the same as being listed later for
      // the first time, whether or not the callsign has changed since.
      await openPage('?c=G0B');
      expect(contestLine()[0]).toEqual(['20 October 2015', '[Held] By “An Example Club”. Earliest full contest table we hold. An older list of held callsigns, saved on 16 January 2013, does not have G0B. This table gives M7TEE as the licensee or club.']);
      expect(contestDates()?.textContent).not.toContain('may already have been out of date');
      await openPage('?c=G0C');
      expect(contestLine()).toEqual([
        ['20 October 2015', '[Available] Earliest full contest table we hold. An older list of held callsigns, saved on 16 January 2013, does not have G0C.'],
        ['1 December 2026', '[Available] Newest contest table we hold.'],
      ]);
    } finally {
      manifest.contestCallsigns = kept;
    }
  });

  it('CallsignPage_ForAContestCallsignInArchivedTables_SaysWhatEachGivesAndNeverCallsAHeldOneIssued', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.contestCallsigns;
    // The first two tables gave no status where a callsign was held; the third
    // comes after a gap of years.
    manifest.contestCallsigns = {
      updated: '2026-12-01',
      byStatus: { Issued: ['G0A', 'G0B'], Withdrawn: ['G0C', 'G0E'], Available: ['G0D'] },
      history: {
        tables: [{ day: '2015-10-20', saved: '20151021234906' }, { day: '2017-07-28', saved: '20170828022910' }, { day: '2021-02-18', saved: '20210227053159' }, { day: '2026-12-01' }],
        changes: {
          G0A: [{ t: 0, s: '', c: 'M7TEE', h: 'Individual' }, { t: 1, s: '', c: 'M7TEF', h: 'An Example Club', other: true, b: 'Individual' }, { t: 2, s: 'Issued', c: 'M7TEG', other: true }],
          G0B: [{ t: 0, s: 'Withdrawn until 01.01.2016' }, { t: 1, s: '', c: 'M7TEE', h: 'An Example Club' }],
          G0C: [{ t: 0, s: '', c: 'M7TEE', h: 'Individual' }, { t: 2, s: 'Withdrawn' }],
          G0D: [{ t: 0, s: 'Available' }],
          G0E: [{ t: 0, s: '', c: 'M7TEE', h: 'Individual' }, { t: 3, s: 'Withdrawn', b: 'Issued' }],
        },
      },
    };
    // A first "Issued" goes unlisted, so the note must say so.
    const NAMED = 'Up to 2017 the tables we hold never say “Issued”. Where a callsign is held they say “Individual”, or name the club or group; “Held” is our word for both. We do not list a move from that to “Issued” as a change.';
    try {
      await openPage('?c=G0A');
      expect(contestLine()).toEqual([
        ['20 October 2015', '[Held] By an individual. Earliest contest table we hold. This table gives M7TEE as the licensee or club.'],
        ['28 July 2017', '[Held] By “An Example Club”. Now against a different callsign. The table we hold before this one (20 October 2015) has “Individual”. This table gives M7TEF as the licensee or club.'],
        ['18 February 2021', '[Issued] Now against a different callsign from the table we hold before this one (28 July 2017). This table gives M7TEG as the licensee or club.'],
        ['1 December 2026', '[Issued] Newest contest table we hold.'],
      ]);
      expect(contestDates()?.textContent).toContain(NAMED);
      // Each archived table leads to the page the archive saved.
      expect([...(contestDates()?.querySelectorAll('.dates-day') ?? [])].map((day) => day.querySelector('a.archived')?.getAttribute('href') ?? null)).toEqual([
        'https://web.archive.org/web/20151021234906/https://www.rsgbcc.org/hf/information/scc.shtml',
        'https://web.archive.org/web/20170828022910/https://www.rsgbcc.org/hf/information/scc.shtml',
        'https://web.archive.org/web/20210227053159/https://www.rsgbcc.org/hf/information/scc.shtml',
        null,
      ]);

      await openPage('?c=G0B');
      expect(contestLine().slice(0, 2)).toEqual([
        ['20 October 2015', '[Withdrawn until 01.01.2016] Earliest contest table we hold.'],
        ['28 July 2017', '[Held] By “An Example Club”. The table we hold before this one (20 October 2015) has “Withdrawn until 01.01.2016”. This table gives M7TEE as the licensee or club.'],
      ]);

      await openPage('?c=G0C');
      expect(contestLine()[1]).toEqual(['18 February 2021', '[Withdrawn] The table we hold before this one (28 July 2017) lists it as held.']);
      expect(contestLine().flat().join(' ')).not.toContain('Issued');

      // Held in 2015, and "Issued" by the table just before the change: that
      // table is quoted, and not the one that last said something new.
      await openPage('?c=G0E');
      expect(contestLine()[1]).toEqual(['1 December 2026', '[Withdrawn] The table we hold before this one (18 February 2021) has “Issued”.', 'Newest contest table we hold.']);

      // Nothing about names where no table shown gave one.
      await openPage('?c=G0D');
      expect(contestLine().length).toBe(2);
      expect(contestDates()?.textContent).not.toContain(NAMED);
    } finally {
      manifest.contestCallsigns = kept;
    }
  });

  it('CallsignPage_WhereNoCopyOfTheTableDatesTheCallsign_HasNoDatesSection', async () => {
    await withContestHistory(async () => {
      // Of the shape and never listed; not of the shape; and a held record.
      for (const query of ['?c=G9A', '?c=20A', '?c=M7TEE']) {
        await openPage(query);
        expect(contestDates(), query).toBeNull();
      }
    });
    // Data built before the history was sent.
    await openPage('?c=G0A');
    expect(answerLine()).toBe('Listed as “Issued”. Special contest callsign.');
    expect(contestDates()).toBeNull();
  });

  it('CallsignPage_ForAContestShapeTheTableDoesNotList_SaysOnlyWhatTheShapeIs', async () => {
    // G9A is of the shape and is not in this table; 20A is not of the shape
    // at all (contest callsigns begin G or M).
    await openPage('?c=G9A');
    expect(formLeads()).toEqual(['The RSGB Contest Committee’s table of special contest callsigns, updated 1 December 2026, does not list G9A.']);
    expect(formItems().map((i) => i.text)).toEqual(['A single-letter suffix is the shape of those callsigns. We keep that table for reference; it is not one of the Ofcom files searched above.']);
    await openPage('?c=20A');
    expect(form()).toBeNull();
  });

  it('CallsignPage_ForAContestShapedCallsign_DoesNotAlsoCallItsOneLetterSuffixAnUnusualLength', async () => {
    // The length note speaks of two-letter suffixes being historic, which
    // would contradict the contest note standing directly above it.
    for (const query of ['?c=G0A', '?c=GW0A', '?c=G9A']) {
      await openPage(query);
      expect(anatomyParts().map((p) => p.chars), query).toContain('A');
      expect(partNotes().filter((note) => note.includes('outside the usual')), query).toEqual([]);
      expect(noted(), query).toBeNull();
    }
    // Where no contest note is given, the length is still noted: 20A is not
    // of the contest shape, and G3ZZZZ is long rather than short.
    for (const [query, note] of [['?c=20A', `A: ${LENGTH('A', 1)}`], ['?c=G3ZZZZ', `ZZZZ: ${LENGTH('ZZZZ', 4)}`]]) {
      await openPage(query);
      expect(form(), query).toBeNull();
      expect(partNotes(), query).toContain(note);
    }
  });

  it('CallsignPage_WhenTheDataCarriesNoContestTable_SaysTheShapeAndNothingOfATable', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.contestCallsigns;
    delete manifest.contestCallsigns;
    try {
      await openPage('?c=G0A');
      expect(formLeads()).toEqual([]);
      expect(formItems().map((i) => i.text)).toEqual(['A single-letter suffix is the shape of a special contest callsign.']);
    } finally {
      manifest.contestCallsigns = kept;
    }
  });

  it('CallsignPage_ForAnUnlistedSecondLetterWithNoRecord_PointsToTheTemporaryLettersWithoutNamingAnOccasion', async () => {
    await openPage('?c=GQ3ZZ');
    expect(formItems()).toEqual([{
      text: 'Letters outside our table have been used in this place for a time, to mark an occasion.',
      links: ['Special-event and temporary callsigns -> anatomy.html#special'],
    }]);
    // A listed letter needs no such pointer.
    await openPage('?c=GW3ZZ');
    expect(form()).toBeNull();
  });

  it('CallsignPage_ForACallsignTypedWithSomethingBeforeASlash_NamesTheCallsignAndOffersToLookItUp', async () => {
    // Q begins no series in the international table; 3D is split between two
    // holders there; and EA8 here stands after the callsign, where it is an
    // addition made when operating and not a prefix. None is given a holder.
    // 3DB falls inside one holder's series, but the page reads a prefix by
    // at most its first two characters, and 3D is split.
    for (const [query, base] of [['?c=Q/M7TEE', 'M7TEE'], ['?c=3D/GW3ZZ', 'GW3ZZ'], ['?c=3DB/M7TEE', 'M7TEE'], ['?c=G3ZZ/EA8', 'G3ZZ']] as const) {
      await openPage(query);
      expect(formItems(), query).toEqual([{
        text: `${base} is the callsign here. What is written before or after a slash is added when operating, and is not part of the callsign in the Ofcom files.`,
        links: ['Operating away or abroad -> anatomy.html#slashes'],
      }]);
      // Offered where the page says "No record", and only there.
      expect(onward(), query).toEqual([`Look up ${base} instead -> callsign.html?c=${base}`]);
    }
  });

  it('CallsignPage_ForAPrefixBeforeTheSlashThatTheInternationalTablePlaces_SaysWhoItsSeriesAreAllocatedTo', async () => {
    // The holder is named as the table spells it. EA8 is read as EA: no
    // series begins EA8, and every series beginning EA has the one holder.
    for (const [query, base, covered, holder] of [
      ['?c=F/M7TEE', 'M7TEE', 'F', 'France'],
      ['?c=EA8/G3ZZ', 'G3ZZ', 'EA', 'Spain'],
      ['?c=9A/GW3ZZ', 'GW3ZZ', '9A', 'Croatia (Republic of)'],
      // Three letters are read by their first two, so that "every series
      // beginning ..." stays true: no series begins EAB, one contains it.
      ['?c=EAB/G3ZZ', 'G3ZZ', 'EA', 'Spain'],
    ] as const) {
      await openPage(query);
      expect(formItems(), query).toEqual([{
        text: `${base} is the callsign here. What is written before or after a slash is added when operating, and is not part of the callsign in the Ofcom files.\nIn the international table of call-sign series, every series beginning ${covered} is allocated to ${holder}.`,
        links: ['Operating away or abroad -> anatomy.html#slashes', 'Who decides what is allowed -> anatomy.html#who'],
      }]);
      expect(onward(), query).toEqual([`Look up ${base} instead -> callsign.html?c=${base}`]);
    }
  });

  // Every file the page names is a link to that file's own page, marked as a
  // reference to a file. The fixture's list of files carries '#' as each
  // file's own address, standing for the addresses in the real list, which
  // lead to the previous site: none of those may be followed.
  const fileRefs = (within: string): (string | null)[] => [...document.querySelectorAll(`${within} a.fileref`)].map((a) => a.getAttribute('href'));

  it('CallsignPage_ForAHeldCallsign_EveryFileItNamesLinksToThatFilesPage', async () => {
    await openPage('?c=M7TEE');
    // M7TEE is listed in the second file only. Each link carries the
    // callsign, so the file's page can say what the file records for it.
    expect(fileRefs('.status-currency')).toEqual(['file-open-data-e1.html?c=M7TEE']);
    expect(fileRefs('.dates-line')).toEqual(['file-open-data-e1.html?c=M7TEE']);
    expect(fileRefs('.files-all')).toEqual(['file-open-data-e1.html?c=M7TEE']);
    // The link inside a reference's detail leads to the same place.
    expect([...document.querySelectorAll('.files-all a.fileref-open')].map((a) => a.getAttribute('href'))).toEqual(['file-open-data-e1.html?c=M7TEE']);
    expect(document.querySelector('.dates-line a.fileref')?.textContent).toBe('Ofcom open data 22 Sep 2026');
    expect(document.querySelectorAll('a[href="#"]')).toHaveLength(0);
    expect(document.querySelectorAll('a[href^="datasets/"]')).toHaveLength(0);
  });

  it('CallsignPage_ForACallsignThatALaterFileDoesNotList_LinksTheFileThatDoesNotListItToo', async () => {
    await openPage('?c=G3UO');
    // G3UO is listed in the first file and not in the second.
    expect(fileRefs('.publication-line')).toEqual(['file-open-data-e1.html?c=G3UO']);
    expect(fileRefs('.files-all')).toEqual(['file-open-data-e0.html?c=G3UO']);
    expect(document.querySelector('.publication-line a.fileref')?.textContent).toBe('Ofcom open data 22 Sep 2026');
  });

  it('CallsignPage_ForAHeldVisitorsCallsign_NamesTheHomeCallsignAndWhoItsSeriesAreAllocatedTo', async () => {
    await openPage('?c=M/9A2PIZ');
    expect(document.querySelector('h1')?.textContent).toBe('M/9A2PIZ');
    expect(formItems()).toEqual([{
      text: 'This has the form of a visitor’s callsign: a UK prefix, a slash, and then a home callsign, here 9A2PIZ.\nIn the international table of call-sign series, every series beginning 9A is allocated to Croatia (Republic of).',
      links: ['Operating away or abroad -> anatomy.html#slashes', 'Who decides what is allowed -> anatomy.html#who'],
    }]);
    // It follows the answer, ahead of the dates and files.
    expect(form()?.previousElementSibling?.getAttribute('data-section')).toBe('fast-answer');
  });

  it('CallsignPage_ForAHeldVisitorsCallsign_TheAnatomySectionPointsAtTheFormAndDoesNotSayItCouldNotBeRead', async () => {
    // The page has just said which part is which; a line further down saying
    // nothing could be made of the callsign would contradict it.
    const anatomyText = () => document.querySelector('[data-section="anatomy"]')?.textContent ?? '';
    const pointer = 'No diagram is drawn here. The diagram is of the letter, digit, and suffix shape of a UK callsign, and this callsign has another format, described under About this callsign format, above.';
    for (const query of ['?c=M/9A2PIZ', '?c=M/1234']) {
      await openPage(query);
      expect(anatomyText(), query).toContain(pointer);
      expect(anatomyText(), query).not.toContain('We could not split this');
    }
    // A held record the page says nothing about the form of keeps the old line.
    await openPage('?c=X/EI9ZZ');
    expect(anatomyText()).toContain('We could not split this into the parts of a standard UK callsign, and we do not guess.');
    expect(anatomyText()).not.toContain(pointer);
  });

  it('CallsignPage_ForAHeldVisitorsCallsignTheTableCannotPlace_NamesTheHomeCallsignAndNoHolder', async () => {
    // 3D is split between two holders. And with the table unfetchable, the
    // holder is dropped and the record still shown.
    const plain = (hc: string) => [{
      text: `This has the form of a visitor’s callsign: a UK prefix, a slash, and then a home callsign, here ${hc}.`,
      links: ['Operating away or abroad -> anatomy.html#slashes'],
    }];
    await openPage('?c=M/3D2AB');
    expect(formItems()).toEqual(plain('3D2AB'));
    failing = ['callsign/data/itu-series.json'];
    await openPage('?c=M/9A2PIZ');
    expect(document.querySelector('h1')?.textContent).toBe('M/9A2PIZ');
    expect(formItems()).toEqual(plain('9A2PIZ'));
  });

  it('CallsignPage_ForAHeldVisitorsCallsignWhoseHomePartWasNotedAsUnusual_DoesNotCallItAHomeCallsignNorPlaceIt', async () => {
    // The note beneath says the part after the slash does not look like a
    // callsign, so this one must not name it as one; and a holder read from
    // its opening characters (EI, 9A) would be a claim about a non-callsign.
    for (const [query, rest] of [['?c=M/1234', '1234'], ['?c=M/M/9A4BZB', 'M/9A4BZB'], ['?c=M/EITEST', 'EITEST']] as const) {
      requested.length = 0;
      await openPage(query);
      expect(formItems(), query).toEqual([{
        text: `This has the form of a visitor’s callsign: a UK prefix and a slash. What follows the slash here is ${rest}, which does not have the shape of a callsign.`,
        links: ['Operating away or abroad -> anatomy.html#slashes'],
      }]);
      expect(requested.some((p) => p.endsWith('/itu-series.json')), query).toBe(false);
      // Said once, where the form is described, and not again in a list.
      expect(noted(), query).toBeNull();
    }
  });

  it('CallsignPage_ForAHeldCallsignThatIsNotAVisitors_ShowsNothingAboutItsForm', async () => {
    // X/EI9ZZ carries a home-callsign field without being read as a visitor's.
    for (const query of ['?c=M7TEE', '?c=G3UO', '?c=G3UX', '?c=X/EI9ZZ']) {
      await openPage(query);
      expect(form(), query).toBeNull();
    }
  });

  it('CallsignPage_InternationalTable_IsFetchedOnlyWhereThereIsAPrefixToPlace', async () => {
    const asked = async (query: string) => {
      requested.length = 0;
      await openPage(query);
      return requested.some((p) => p.endsWith('/itu-series.json'));
    };
    for (const query of ['?c=M7TEE', '?c=G3ZZ', '?c=GB3ZZ', '?c=G0A', '?c=M7TEE/P', '?c=G3ZZ/EA8', '?c=M/1ABC', '?c=A/B']) expect(await asked(query), query).toBe(false);
    for (const query of ['?c=F/M7TEE', '?c=Q/M7TEE', '?c=F/M7TEE/P']) expect(await asked(query), query).toBe(true);
    // And for a visitor's callsign, whose home callsign it places, held or not.
    for (const query of ['?c=M/9A2PIZ', '?c=M/F1ABC']) expect(await asked(query), query).toBe(true);
  });

  it('CallsignPage_WhenTheInternationalTableCannotBeFetched_StillNamesTheCallsignAndSaysNothingOfAHolder', async () => {
    failing = ['callsign/data/itu-series.json'];
    await openPage('?c=F/M7TEE');
    expect(answerText()).toContain('No record for F/M7TEE');
    expect(formItems()).toEqual([{
      text: 'M7TEE is the callsign here. What is written before or after a slash is added when operating, and is not part of the callsign in the Ofcom files.',
      links: ['Operating away or abroad -> anatomy.html#slashes'],
    }]);
    // The way to the callsign answers "No record", so it is in that box.
    expect(onward()).toEqual(['Look up M7TEE instead -> callsign.html?c=M7TEE']);
  });

  it('CallsignPage_ForACallsignTypedWithAnOperatingSuffix_SaysItOnceAndSaysNothingOfAFormThereIsNothingToSayOf', async () => {
    await openPage('?c=M7TEE/P');
    expect(answerText().split('ends in what looks like an operating suffix (/P)')).toHaveLength(2);
    expect(form()).toBeNull();
    await openPage('?c=M7TEE/P/P');
    expect(answerText().split('ends in what looks like an operating suffix')).toHaveLength(2);
  });

  // Typed text can be several things at once. Each piece is said to be what it
  // is, whatever else is typed around it: the pieces used to be alternatives,
  // so an added /P hid that a callsign has the form of a contest one.
  it('CallsignPage_ForTextWithSeveralThingsToSayOfIt_SaysEveryOne', async () => {
    const SLASHED = (base: string) => `${base} is the callsign here.`;
    const FRANCE = 'every series beginning F is allocated to France.';
    const CONTEST = (base: string, code: string) => `${base} has a single-letter suffix, the shape of a special contest callsign. The RSGB Contest Committee’s table of those lists ${code}.`;
    const GB = 'Callsigns beginning GB are a kind of their own';
    const LETTER_Q = 'The Q in GQ3ZZ is not in our table of regional letters.';
    const VISITOR = (home: string) => `This has the form of a visitor’s callsign: a UK prefix, a slash, and then a home callsign, here ${home}.`;
    const OPERATING = (text: string) => `${text} ends in what looks like an operating suffix`;
    const CORONATION = (text: string) => `${text} ends in /23C. The RSGB records`;
    const LETTER_R = LEAD('R');
    // Two sentences in brackets are both in the one note.
    const cases: { typed: string, form: (string | string[])[], asides: string[], onward: string[] }[] = [
      { typed: 'G0A/P', form: [CONTEST('G0A', 'G0A')], asides: [OPERATING('G0A/P')], onward: ['G0A'] },
      { typed: 'GW0A/P', form: [CONTEST('GW0A', 'G0A')], asides: [OPERATING('GW0A/P')], onward: ['GW0A'] },
      { typed: 'G0A/23C', form: [CONTEST('G0A', 'G0A')], asides: [CORONATION('G0A/23C')], onward: ['G0A'] },
      { typed: 'F/G0A', form: [[SLASHED('G0A'), FRANCE], CONTEST('G0A', 'G0A')], asides: [], onward: ['G0A'] },
      { typed: 'F/G0A/P', form: [[SLASHED('G0A'), FRANCE], CONTEST('G0A', 'G0A')], asides: [OPERATING('F/G0A/P')], onward: ['G0A'] },
      { typed: 'GB3ZZ/P', form: [GB], asides: [OPERATING('GB3ZZ/P')], onward: ['GB3ZZ'] },
      { typed: 'F/GB3ZZ', form: [[SLASHED('GB3ZZ'), FRANCE], GB], asides: [], onward: ['GB3ZZ'] },
      { typed: 'GR3ZZ/P', form: [], asides: [LETTER_R, OPERATING('GR3ZZ/P')], onward: ['GR3ZZ'] },
      { typed: 'F/GR3ZZ', form: [[SLASHED('GR3ZZ'), FRANCE]], asides: [LETTER_R], onward: ['GR3ZZ'] },
      { typed: 'GQ3ZZ/P', form: [LETTER_Q], asides: [OPERATING('GQ3ZZ/P')], onward: ['GQ3ZZ'] },
      { typed: 'F/M7TEE/P', form: [[SLASHED('M7TEE'), FRANCE]], asides: [OPERATING('F/M7TEE/P')], onward: ['M7TEE'] },
      { typed: 'F/M7TEE/23C', form: [[SLASHED('M7TEE'), FRANCE]], asides: [CORONATION('F/M7TEE/23C')], onward: ['M7TEE'] },
      { typed: 'M7TEE/23C/P', form: [], asides: [CORONATION('M7TEE/23C'), OPERATING('M7TEE/23C/P')], onward: ['M7TEE'] },
      { typed: 'M/F1ABC', form: [[VISITOR('F1ABC'), FRANCE]], asides: [], onward: [] },
      { typed: 'MW/F1ABC', form: [[VISITOR('F1ABC'), FRANCE]], asides: [], onward: [] },
      { typed: 'M/F1ABC/P', form: [[VISITOR('F1ABC'), FRANCE]], asides: [OPERATING('M/F1ABC/P')], onward: ['M/F1ABC'] },
      // The home callsign may be one the files list by itself.
      { typed: 'M/G3ZZ', form: [VISITOR('G3ZZ')], asides: [], onward: ['G3ZZ'] },
      { typed: 'MW/G0A', form: [VISITOR('G0A'), CONTEST('G0A', 'G0A')], asides: [], onward: ['G0A'] },
      // Two callsigns: nothing says which is meant, so both are offered.
      { typed: 'M7TEE/G0A', form: [CONTEST('G0A', 'G0A')], asides: [], onward: ['M7TEE', 'G0A'] },
    ];
    for (const { typed, form: forms, asides: said, onward: ways } of cases) {
      await openPage(`?c=${typed}`);
      const items = formItems().map((item) => item.text);
      expect(items, typed).toHaveLength(forms.length);
      forms.forEach((expected, i) => { for (const part of [expected].flat()) expect(items[i], typed).toContain(part); });
      const aside = [...document.querySelectorAll('[data-section="fast-answer"] aside.good-to-know')].map((a) => a.textContent ?? '');
      expect(aside, typed).toHaveLength(said.length);
      said.forEach((expected, i) => { expect(aside[i], typed).toContain(expected); });
      expect(onward(), typed).toEqual(ways.map((way) => `Look up ${way} instead -> callsign.html?c=${encodeURIComponent(way)}`));
    }
  });

  // The box under a miss, without the sentences every miss has.
  const callout = (): string => (document.querySelector('[data-section="fast-answer"] .callout')?.textContent ?? '').replace(/^.*and not the register itself\./s, '');
  const offered = (...callsigns: string[]): string[] => callsigns.map((c) => `Look up ${c} instead -> callsign.html?c=${encodeURIComponent(c)}`);

  it('CallsignPage_ForMoreThanOneCallsignEnteredTogether_SaysItTakesOneAndOffersEach', async () => {
    const cases: [string, string[]][] = [
      ['M7TEE G0A', ['M7TEE', 'G0A']],
      ['M7TEE, G0A', ['M7TEE', 'G0A']],
      ['m7tee and gw3zz', ['M7TEE', 'GW3ZZ']],
      ['M7TEE\nGB3ZZ;G3ZZ', ['M7TEE', 'GB3ZZ', 'G3ZZ']],
      // The suffix is not part of the callsign; and one entered twice is one.
      ['M7TEE/P G0A/P M7TEE', ['M7TEE', 'G0A']],
    ];
    for (const [typed, callsigns] of cases) {
      await openPage(`?c=${encodeURIComponent(typed)}`);
      expect(onward(), typed).toEqual(offered(...callsigns));
      expect(callout(), typed).toMatch(/^This page looks up one callsign at a time\.Look up M7TEE instead/);
    }
  });

  it('CallsignPage_ForOneCallsignEnteredAmongWords_OffersItAndSaysNothingOfSeveral', async () => {
    for (const typed of ['call sign M7TEE', 'M7TEE please', 'M7TEE M7TEE']) {
      await openPage(`?c=${encodeURIComponent(typed)}`);
      expect(onward(), typed).toEqual(offered('M7TEE'));
      expect(callout(), typed).toBe('Look up M7TEE instead');
    }
  });

  it('CallsignPage_ForALongListOfCallsigns_OffersTheFirstFewAndSaysHowManyThereWere', async () => {
    const all = 'ABCDEFGHIJKLMNOPQRST'.split('').map((letter) => `G3Z${letter}`);
    await openPage(`?c=${encodeURIComponent(all.join(' '))}`);
    expect(onward()).toEqual(offered(...all.slice(0, 8)));
    expect(callout()).toMatch(/^This page looks up one callsign at a time\. The first 8 of the 20 entered are below\./);
  });

  it('CallsignPage_ForSpacesInsideOneCallsign_AnswersItAndOffersNothingElse', async () => {
    await openPage(`?c=${encodeURIComponent('M7 TEE')}`);
    expect(answerText()).not.toContain('No record');
    expect(onward()).toEqual([]);
    // Nor is a piece of one that is not held offered as if it were whole.
    for (const typed of ['G3 ZZ', 'G 3 Z Z', 'GB3 ZZ', 'John Smith']) {
      await openPage(`?c=${encodeURIComponent(typed)}`);
      expect(answerText(), typed).toContain('No record');
      expect(onward(), typed).toEqual([]);
    }
  });

  it('CallsignPage_ForALetterEnteredInPlaceOfTheNumberLikeIt_OffersTheOneWeHoldAndSaysWhatDiffers', async () => {
    const WHY = (...swaps: string[]) => ` has ${swaps.join(' and ')}, and we hold a record of it.`;
    const ZERO = 'the number 0 where the letter O was entered';
    const LETTER_O = 'the letter O where the number 0 was entered';
    const cases: [string, string, string][] = [
      // Listed in the contest table only.
      ['GOA', 'G0A', WHY(ZERO)],
      ['GWOA', 'GW0A', WHY(ZERO)],
      // Listed in an Ofcom file, the second without the regional letter.
      ['G3U0', 'G3UO', WHY(LETTER_O)],
      ['GW3U0', 'GW3UO', WHY(LETTER_O)],
      // Both ways at once.
      ['GOO0', 'G0OO', WHY(ZERO, LETTER_O)],
    ];
    for (const [typed, held, why] of cases) {
      await openPage(`?c=${typed}`);
      expect(onward(), typed).toEqual(offered(held));
      expect(callout(), typed).toBe(`${held}${why}Look up ${held} instead`);
    }
  });

  it('CallsignPage_ForALetterLikeANumberWhereNoSuchCallsignIsHeld_OffersNothing', async () => {
    // A word can be read as a callsign with the letter O for a number.
    for (const typed of ['MOABC', 'G3Z0', 'GOLD', 'MOON', '2EOAAA', 'GBOZZ']) {
      await openPage(`?c=${typed}`);
      expect(answerText(), typed).toContain('No record');
      expect(onward(), typed).toEqual([]);
    }
  });

  const suffixLinks = () => [...document.querySelectorAll('.callout .with-suffix a')].map((a) => `${a.textContent ?? ''} -> ${a.getAttribute('href') ?? ''}`);
  const callsignPages = (...callsigns: string[]) => callsigns.map((c) => `${c} -> callsign.html?c=${c}`);

  it('CallsignPage_ForASuffixAlone_ListsTheCallsignsHeldWithIt', async () => {
    // With a wildcard before it too, as it is searched for elsewhere.
    for (const typed of ['TQQQ', 'tqqq', '*TQQQ']) {
      await openPage(`?c=${encodeURIComponent(typed)}`);
      expect(document.querySelector('.callout')?.textContent, typed).toContain('TQQQ is not a whole callsign. We hold a record of 3 callsigns with the suffix TQQQ:');
      expect(answerText(), typed).not.toContain('No record');
      expect(suffixLinks(), typed).toEqual(callsignPages('20TQQQ', 'G3TQQQ', 'M7TQQQ'));
      expect(requested.filter((r) => r.includes('/suffixes/')), typed).toEqual(['/callsign/data/suffixes/T.json']);
      requested.length = 0;
    }
    await openPage('?c=TEE');
    expect(document.querySelector('.callout')?.textContent).toContain('TEE is not a whole callsign. We hold a record of 1 callsign with the suffix TEE:');
    expect(suffixLinks()).toEqual(callsignPages('M7TEE'));
  });

  describe('with each series in the file of suffixes', () => {
    const FILE = 'callsign/data/suffixes/T.json';
    const before = DATA[FILE];
    beforeEach(() => {
      DATA[FILE] = {
        suffixes: { TEE: ['M7TEE'], TQQ: ['20TQQ', 'GB3TQQ', 'M7TQQ'], TQQQ: ['M7TQQQ'] },
        inSeries: { list: 1, said: { TEE: { M7: 'O' }, TQQ: { 20: ['O', 0], M7: 'O' } } },
      };
    });
    afterEach(() => { DATA[FILE] = before; });
    const tabled = () => [...document.querySelectorAll('.suffix-table td:first-child')].map((c) => c.textContent);

    it('CallsignPage_ForAThreeLetterSuffix_TablesItInEverySeriesAndListsOnlyWhatTheTableLacks', async () => {
      await openPage('?c=TQQ');
      expect(tabled()).toEqual(['M7TQQ', '20TQQ', 'G3TQQ']);
      expect(document.querySelector('.callout')?.textContent).toContain('We hold a record of 3 callsigns with the suffix TQQ. Not in the table below:');
      expect(suffixLinks()).toEqual(callsignPages('GB3TQQ'));
      await openPage('?c=TEE');
      expect(document.querySelector('.callout')?.textContent).toContain('We hold a record of 1 callsign with the suffix TEE.');
      expect(document.querySelector('.callout')?.textContent).not.toContain('Not in the table');
      expect(suffixLinks()).toEqual([]);
    });

    it('CallsignPage_ForWhatTheLiveCheckLooksUp_ShowsWhatThatCheckWaitsFor', async () => {
      for (const { typed, selector } of [CALLSIGN_ANSWER, SUFFIX_ANSWER]) {
        await openPage(`?c=${typed}`);
        expect(document.querySelector(selector)?.textContent, typed).toContain(typed);
      }
    });

    it('CallsignPage_WhenTheFileOfSuffixesCannotBeRead_LacksWhatTheLiveCheckWaitsFor', async () => {
      delete DATA[FILE];
      await openPage(`?c=${SUFFIX_ANSWER.typed}`);
      expect(document.querySelector(SUFFIX_ANSWER.selector)).toBeNull();
    });

    it('CallsignPage_ForAThreeLetterSuffixNoCallsignHeldHas_StillTablesEverySeries', async () => {
      await openPage('?c=TQZ');
      expect(answerText()).toContain('We hold no record of a callsign with the suffix TQZ either.');
      expect(tabled()).toEqual(['M7TQZ', '20TQZ', 'G3TQZ']);
    });

    it('CallsignPage_ForASuffixOfAnotherLengthOrAWholeCallsign_HasNoTableOfSeries', async () => {
      for (const typed of ['TQQQ', 'TQ', 'M7TEE']) {
        await openPage(`?c=${typed}`);
        expect(document.querySelector('.suffix-table'), typed).toBeNull();
      }
    });
  });

  it('CallsignPage_ForASuffixThatNoCallsignHeldHas_SaysSo', async () => {
    await openPage('?c=TQQ');
    expect(answerText()).toContain('No record for TQQ');
    expect(answerText()).toContain('We hold no record of a callsign with the suffix TQQ either.');
    expect(suffixLinks()).toEqual([]);
  });

  it('CallsignPage_WhenTheListOfSuffixesCannotBeRead_SaysNothingOfThem', async () => {
    failing = ['/suffixes/T.json'];
    await openPage('?c=TEE');
    expect(page().alert).toBeNull();
    expect(answerText()).toContain('No record for TEE');
    expect(answerText()).not.toContain('suffix');
  });

  it('CallsignPage_ForAWithheldSuffixAlone_SaysThatItIsWithheld', async () => {
    await openPage('?c=CFM');
    expect(answerText()).toContain(WITHHELD('CFM'));
    expect(document.querySelector('.good-to-know a')?.getAttribute('href')).toBe('withheld-suffixes.html');
    expect(answerText()).not.toContain('beginning GB');
    await openPage('?c=TEE');
    expect(answerText()).not.toContain('withheld');
  });

  it('CallsignPage_ForAWithheldSuffixThatAGbCallsignHas_SaysThatOfcomListsSuchCallsignsAllTheSame', async () => {
    const FILE = 'callsign/data/suffixes/C.json';
    const before = DATA[FILE];
    DATA[FILE] = { suffixes: { CFM: ['GB3CFM'] } };
    try {
      await openPage('?c=CFM');
      expect(document.querySelector('.good-to-know')?.textContent).toContain('which may be why. Ofcom’s files do list callsigns beginning GB that end in CFM. See the withheld suffixes');
    } finally {
      if (before === undefined) delete DATA[FILE]; else DATA[FILE] = before;
    }
  });

  it('CallsignPage_ForAHeldGbCallsign_SaysOfAWithheldSuffixThatSuchCallsignsAreListedAllTheSame', async () => {
    const irregular = (DATA as Record<string, { callsigns: Record<string, unknown> }>)['callsign/data/irregular.json'].callsigns;
    const said = 'CFM is on our list of suffixes Ofcom has withheld from new licences, but its files do list callsigns beginning GB that end in it.';
    irregular.GB3CFM = { h: '.O', l: { d: 1, s: ['O'] } };
    irregular.GB90ZZ = { h: '.O', l: { d: 1, s: ['O'] } };
    try {
      await openPage('?c=GB3CFM');
      expect(document.querySelector('.form-item')?.textContent).toContain(said);
      expect([...document.querySelectorAll('.form-item a')].map((a) => a.getAttribute('href'))).toContain('withheld-suffixes.html');
      await openPage('?c=GB90ZZ');
      expect(document.querySelector('.form-item')?.textContent).not.toContain('withheld');
    } finally {
      delete irregular.GB3CFM;
      delete irregular.GB90ZZ;
    }
  });

  it('CallsignPage_ForWhatIsNotASuffixAlone_AsksForNoListOfSuffixes', async () => {
    for (const typed of ['M7TEE', 'M7TQQQ', 'T', 'HELLO', 'M7', '123', 'TEE/P', 'FOUNDATION']) {
      await openPage(`?c=${encodeURIComponent(typed)}`);
      expect(requested.filter((r) => r.includes('/suffixes/')), typed).toEqual([]);
    }
  });

  it('CallsignPage_WhenTheFileForASimilarCallsignCannotBeRead_StillAnswersAndOffersNothing', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as { shards: string[] };
    const kept = manifest.shards;
    manifest.shards = [...kept, 'G1U'];
    DATA['callsign/data/G1U.json'] = { callsigns: { G1UX: { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'G1', sfx: 'UX', ph: 'G#1UX' } } } };
    try {
      await openPage('?c=GIUX');
      expect(onward()).toEqual(offered('G1UX'));
      expect(callout()).toContain('the number 1 where the letter I was entered');
      failing = ['/G1U.json'];
      await openPage('?c=GIUX');
      expect(page().alert).toBeNull();
      expect(answerText()).toContain('No record for GIUX');
      expect(onward()).toEqual([]);
    } finally {
      manifest.shards = kept;
      delete DATA['callsign/data/G1U.json'];
    }
  });

  it('CallsignPage_ForAMissWithNoLetterLikeANumber_AsksForNoFurtherFile', async () => {
    // The files of callsigns, each of which is named for how they start.
    const asked = (): string[] => requested.filter((r) => /\/data\/(?:[A-Z0-9]{2,3}|irregular)\.json$/.test(r)).map((r) => r.replace(/^.*\//, ''));
    await openPage('?c=G3ZZ');
    expect(asked()).toEqual(['irregular.json']);
    // Nor is a file already read asked for again, for the callsign it might
    // have been.
    requested.length = 0;
    await openPage('?c=G3U0');
    expect(asked()).toEqual(['G3U.json']);
  });

  it('CallsignPage_ForTheStartOfASeriesAlone_SaysSoAndLinksToTheSeries', async () => {
    for (const [typed, named, anchor] of [['M7', 'M7', 'M7'], ['G3', 'G3', 'G3'], ['GW3', 'G3', 'G3'], ['2W0', '2#0', '20'], ['20', '2#0', '20']]) {
      await openPage(`?c=${typed}`);
      expect(callout(), typed).toBe(`${typed} is the start of a callsign, not a whole one.The ${named} series, and how many callsigns are in it`);
      expect(document.querySelector('.callout-action > a')?.getAttribute('href'), typed).toBe(`callsign-series.html#series-${anchor}`);
    }
  });

  it('CallsignPage_ForACallsignFromAnotherCountry_SaysItIsNotAUkOneAndWhoseSeriesItIsIn', async () => {
    const NOT_UK = (callsign: string) => `UK amateur callsigns begin with G, M, or 2, and ${callsign} does not.`;
    const HELD_BY = (covered: string, holder: string) => `\nIn the international table of call-sign series, every series beginning ${covered} is allocated to ${holder}.`;
    const PARTS = 'The parts of a callsign -> anatomy.html#parts';
    const WHO = 'Who decides what is allowed -> anatomy.html#who';
    const cases: [string, string, string, string[]][] = [
      ['F99ZZZ', 'F99ZZZ', HELD_BY('F', 'France'), [PARTS, WHO]],
      ['EI99ZZ', 'EI99ZZ', HELD_BY('EI', 'Ireland'), [PARTS, WHO]],
      ['9A99ZZ', '9A99ZZ', HELD_BY('9A', 'Croatia (Republic of)'), [PARTS, WHO]],
      // What follows a slash is not part of it.
      ['F99ZZZ/P', 'F99ZZZ', HELD_BY('F', 'France'), [PARTS, WHO]],
      // Two holders share 3D, and no series in the table begins with Q.
      ['3D99ZZ', '3D99ZZ', '', [PARTS]],
      ['Q1ZZ', 'Q1ZZ', '', [PARTS]],
      // The UK holds ZB as well as G: to say so here would read as a
      // contradiction of the sentence before.
      ['ZB99ZZ', 'ZB99ZZ', '', [PARTS]],
    ];
    for (const [typed, callsign, holder, links] of cases) {
      await openPage(`?c=${typed}`);
      expect(answerText(), typed).toContain('No record');
      expect(formItems(), typed).toEqual([{ text: NOT_UK(callsign) + holder, links }]);
    }
  });

  it('CallsignPage_ForTextThatIsNoCallsignFromAnotherCountry_SaysNothingOfOne', async () => {
    // Words, codes, a UK callsign with a letter too many, and one run into another.
    for (const typed of ['FRANCE', 'FOUNDATION2', 'F1', 'F123', 'M7TEEE', 'FM7TEEF99ZZZ', '12345']) {
      await openPage(`?c=${typed}`);
      expect(form()?.textContent ?? '', typed).not.toContain('UK amateur callsigns begin');
      expect(requested.some((r) => r.endsWith('/itu-series.json')), typed).toBe(false);
    }
  });

  it('CallsignPage_ForAStartThatOurTableOfSeriesDoesNotList_LinksToNoSeries', async () => {
    // G9 is no series in the table, Z no regional letter, and GB no series.
    for (const typed of ['G9', 'GZ3', 'GB3', 'M', 'W1', 'M7TEEE']) {
      await openPage(`?c=${typed}`);
      expect(answerText(), typed).toContain('No record');
      expect(callout(), typed).toBe('');
    }
  });

  it('CallsignPage_ForAHeldRecordOfAKindTheTextShows_SaysWhatKindItIsAsAMissDoes', async () => {
    const shards = DATA as Record<string, { callsigns: Record<string, unknown> }>;
    const irregular = shards['callsign/data/irregular.json'].callsigns;
    const gr3 = shards['callsign/data/GR3.json'].callsigns;
    // A special event callsign, and one with the form of a contest callsign.
    irregular.GB90ZZ = { h: '.O', l: { d: 1, s: ['O'] } };
    gr3.GR3A = { h: 'O.', l: { d: 0, s: ['O'] }, a: { pre: 'G3', rsl: 'R', sfx: 'A', ph: 'G#3A' }, f: ['suffix-length-abnormal'] };
    try {
      await openPage('?c=GB90ZZ');
      expect(answerText()).not.toContain('No record');
      expect(formItems().map((item) => item.text)).toEqual([expect.stringMatching(/^Callsigns beginning GB are a kind of their own/)]);
      await openPage('?c=GR3A');
      expect(answerText()).not.toContain('No record');
      expect(formItems()).toEqual([{ text: 'A single-letter suffix is the shape of those callsigns. We keep that table for reference; it is not one of the Ofcom files searched above.', links: ['The parts of a callsign -> anatomy.html#parts'] }]);
      // One letter is what that form has, so its length is not also noted.
      expect(partNotes().join(' ')).not.toContain('outside the usual two or three');
    } finally {
      delete irregular.GB90ZZ;
      delete gr3.GR3A;
    }
  });

  const SUFFIX_23C = 'Good to knowM7TEE/23C ends in /23C. The RSGB records that /23C could be added to a callsign in May and June 2023, for the Coronation, without a Notice of Variation. That is about the suffix, not about this callsign, and our table may not hold every occasion.Suffixes used for a time, and where they are documented';
  // The way onward answers "No record", so it sits with it in the box; what
  // is said of the suffix is an aside, labelled as one, and holds no way
  // onward of its own. Links are counted but for the glossary's own, inside
  // its definition of a term.
  const onward = (): string[] => [...document.querySelectorAll('[data-section="fast-answer"] .callout > p.callout-action > a')].map((a) => `${a.textContent} -> ${a.getAttribute('href')}`);
  const asides = (): { label: string, links: number }[] => [...document.querySelectorAll('[data-section="fast-answer"] aside.good-to-know')]
    .map((aside) => ({ label: aside.querySelector('.good-to-know-label')?.textContent ?? '', links: aside.querySelectorAll('a:not(details.term a)').length }));

  it('CallsignPage_ForACallsignTypedWithAnOperatingSuffix_OffersTheCallsignInTheBoxAndKeepsTheHintAsAnAside', async () => {
    await openPage('?c=M7TEE/P');
    expect(onward()).toEqual(['Look up M7TEE instead -> callsign.html?c=M7TEE']);
    expect(asides()).toEqual([{ label: 'Good to know', links: 0 }]);
    // The box says the miss and then the way onward, in that order.
    expect(document.querySelector('[data-section="fast-answer"] .callout')?.textContent).toMatch(/^No record for M7TEE\/P .*Look up M7TEE instead$/);
    expect(document.querySelector('.callout-action > a > .cs')?.textContent).toBe('M7TEE');
    // A plain miss has nothing to offer and no aside.
    await openPage('?c=G3ZZ');
    expect(onward()).toEqual([]);
    expect(asides()).toEqual([]);
  });

  it('CallsignPage_ForACallsignTypedWithASuffixOurSourcesSayWasUsedForATime_SaysWhenAndWhatForAndOffersTheCallsign', async () => {
    for (const query of ['?c=M7TEE/23C', '?c=m7tee/23c']) {
      await openPage(query);
      expect(answerText(), query).toContain(SUFFIX_23C);
      expect(onward(), query).toEqual(['Look up M7TEE instead -> callsign.html?c=M7TEE']);
      expect(answerText(), query).not.toContain('operating suffix');
      // One link, for reading more: where the Anatomy page lists the suffix
      // with its sources.
      expect(asides(), query).toEqual([{ label: 'Good to know', links: 1 }]);
      expect(document.querySelector('.suffix-used-for-a-time .good-to-know-more a')?.getAttribute('href'), query).toBe('anatomy.html#temporary-suffixes');
      expect(form(), query).toBeNull();
    }
  });

  it('CallsignPage_ForASuffixOfLettersThatTheTableNames_SaysWhatIsRecordedAndNotThatItLooksLikeAnOperatingSuffix', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.temporarySuffixes;
    manifest.temporarySuffixes = { NHS: [
      { reason: 'in recognition of the NHS', period: '2020', notice: 'not-stated', recordedBy: 'Ofcom' },
      { reason: 'for a second occasion', period: '2021', notice: 'required', recordedBy: 'A society' },
    ] };
    try {
      await openPage('?c=M7TEE/NHS');
      expect(answerText()).toContain('M7TEE/NHS ends in /NHS. Ofcom records that /NHS could be added to a callsign in 2020, in recognition of the NHS. '
        + 'A society records that /NHS could be added to a callsign in 2021, for a second occasion, with a Notice of Variation. '
        + 'That is about the suffix, not about this callsign, and our table may not hold every occasion.');
      expect(answerText()).not.toContain('what looks like an operating suffix');
      expect(onward()).toEqual(['Look up M7TEE instead -> callsign.html?c=M7TEE']);
    } finally {
      manifest.temporarySuffixes = kept;
    }
  });

  it('CallsignPage_ForASuffixTheTableDoesNotNameOrWithNoTable_SaysNothingOfASuffixUsedForATime', async () => {
    await openPage('?c=M7TEE/24C');
    expect(answerText()).not.toContain('ends in /24C');
    // Not a callsign before the slash: nothing to offer.
    await openPage('?c=ABC/23C');
    expect(answerText()).not.toContain('ends in /23C');
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.temporarySuffixes;
    delete manifest.temporarySuffixes;
    try {
      await openPage('?c=M7TEE/23C');
      expect(answerText()).not.toContain('ends in /23C');
      // And the hint for an operating suffix is as it was.
      await openPage('?c=M7TEE/P');
      expect(answerText()).toContain('ends in what looks like an operating suffix (/P)');
    } finally {
      manifest.temporarySuffixes = kept;
    }
  });

  it('CallsignPage_ForACallsignTypedWithAnOperatingSuffix_OffersTheGlossarysDefinitionOfOneBesideTheHint', async () => {
    // The hint uses the term; the glossary is where it is defined, so the
    // hint carries the glossary's own cue and not a second definition.
    // (A reference to a file has a "?" of its own, which is not the glossary's.)
    const cues = () => [...document.querySelectorAll('[data-section="fast-answer"] details.term.cue:not(.fileref-about)')];
    await openPage('?c=M7TEE/P');
    expect(cues().map((cue) => cue.querySelector('summary')?.getAttribute('aria-label'))).toEqual(['Operating suffix – glossary definition']);
    expect(cues()[0]?.closest('p')?.textContent).toContain('ends in what looks like an operating suffix (/P)');
    expect(cues()[0]?.textContent).toContain('An optional addition after a forward slash');
    // No hint, no cue: a held callsign, a plain miss, and a prefix before a slash.
    for (const query of ['?c=M7TEE', '?c=G3ZZ', '?c=F/M7TEE']) {
      await openPage(query);
      expect(cues(), query).toEqual([]);
    }
  });

  it('CallsignPage_ForSlashedTextItCannotPlace_SaysNothingOfItsForm', async () => {
    // No callsign, and two with nothing to say of either.
    for (const query of ['?c=A/B', '?c=M7TEE/G3ZZ', '?c=M/']) {
      await openPage(query);
      expect(form(), query).toBeNull();
    }
  });

  it('CallsignPage_ForAVisitorsFormWithNoHomeCallsignInIt_SaysSoWhetherOrNotItIsHeld', async () => {
    // M/1234 is held; the rest are not.
    for (const [typed, rest] of [['M/1234', '1234'], ['MW/5678', '5678'], ['M/1ABC', '1ABC'], ['MW/XYZW', 'XYZW'], ['M/M/9A2ZZ', 'M/9A2ZZ']]) {
      await openPage(`?c=${typed}`);
      expect(formItems().map((item) => item.text), typed).toEqual([`This has the form of a visitor’s callsign: a UK prefix and a slash. What follows the slash here is ${rest}, which does not have the shape of a callsign.`]);
    }
  });

  it('CallsignPage_ForAnOrdinaryMissOrAHeldCallsign_HasNoSuchSection', async () => {
    for (const query of ['?c=G3ZZ', '?c=M7TEE', '?c=MW7TEE', '?c=HELLO']) {
      await openPage(query);
      expect(form(), query).toBeNull();
    }
  });

  it('CallsignPage_WhatKindOfFormThisIs_NeverLeadsOffThisSite', async () => {
    for (const query of ['?c=GB3ZZ', '?c=G0A', '?c=GQ3ZZ', '?c=F/M7TEE']) {
      await openPage(query);
      const hrefs = [...(form()?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href') ?? '');
      expect(hrefs.length, query).toBeGreaterThan(0);
      for (const href of hrefs) expect(href, query).toMatch(/^(anatomy\.html#[a-z]+|callsign\.html\?c=[A-Z0-9]+)$/);
    }
  });

  it('CallsignPage_WhatKindOfFormThisIs_LinksOnlyToHeadingsTheAnatomyPageHas', async () => {
    // Each note leaves its facts to a section of the Anatomy page; a link to
    // a heading that page does not have would land a reader at its top.
    const headings = new Set([...fs.readFileSync(path.join('site', 'v1', 'anatomy.html'), 'utf8').matchAll(/<h2[^>]* id="([a-z]+)"/g)].map((m) => m[1]));
    const used = new Set<string>();
    for (const query of ['?c=GB3ZZ', '?c=G0A', '?c=GQ3ZZ', '?c=F/M7TEE']) {
      await openPage(query);
      for (const a of form()?.querySelectorAll('a') ?? []) {
        const fragment = /^anatomy\.html#(.+)$/.exec(a.getAttribute('href') ?? '');
        if (fragment !== null) used.add(fragment[1]);
      }
    }
    expect([...used].sort()).toEqual(['parts', 'slashes', 'special', 'who']);
    for (const fragment of used) expect(headings, fragment).toContain(fragment);
  });

  it('CallsignPage_ForTextThatIsNotOfACallsignsShape_ShowsNoPartsAtAll', async () => {
    for (const query of ['?c=GB3ZZ', '?c=HELLO', '?c=M/F1ABC']) {
      await openPage(query);
      expect(anatomy(), query).toBeNull();
    }
  });

  it('CallsignPage_WhenTheDataHoldsNoTableOfRegionalLetters_StillShowsThePartsAndClaimsNothingAboutTheLetter', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = manifest.regionalLetters;
    delete manifest.regionalLetters;
    try {
      await openPage('?c=GW3ZZ');
      const parts = anatomyParts();
      expect(parts.map((p) => p.chars)).toEqual(['G', 'W', '3', 'ZZ']);
      expect(parts[1].role).toBe('Second letter');
      expect(parts[1].meaning).toBe('The letter between the country letter and the digit.');
      expect(anatomy()?.textContent).not.toMatch(/Wales|Regional Secondary Locator|nation letter|regional letter/);
    } finally {
      manifest.regionalLetters = kept;
    }
  });

  it('CallsignPage_RegionalFormOfAHeldCallsign_NamesTheLettersPlaceInItsNote', async () => {
    await openPage('?c=MW7TEE');
    expect(page().h1s).toEqual(['M7TEE']);
    // Whose record this is comes before anything else said about it: the
    // heading is not the callsign that was looked up.
    expect(answerCaveats()).toEqual(['This is the record for M7TEE. You looked up MW7TEE, which is that callsign with a regional letter; the Ofcom files list it without one. W is the regional letter for Wales.']);
  });

  it('CallsignPage_RegionalFormThatAListHasWithNoStatus_IsAnsweredWithTheCallsignsStatusAndSaysBothFormsAreListed', async () => {
    await openPage('?c=MW7TQQQ');
    expect(page().h1s).toEqual(['M7TQQQ']);
    expect(answerLine()).toContain('Allocated');
    expect(answerCaveats()).toEqual(['This is the record for M7TQQQ. You looked up MW7TQQQ, which is that callsign with a regional letter. The Ofcom files list it both with and without the letter, and give a status only for the form without. W is the regional letter for Wales.']);
  });

  it('CallsignPage_WhereTheEarliestListHasTheCallsignOnlyInAnotherForm_CountsThatListAndNamesTheForm', async () => {
    await openPage('?c=M7TQQQ');
    const dates = [...document.querySelectorAll('.dates-day')].map((day) => day.textContent);
    expect(dates).toHaveLength(2);
    expect(dates[0]).toContain('20 September 2016');
    expect(dates[0]).toContain('Earliest Ofcom file we hold that lists this callsign listed as MW7TQQQ');
    expect(dates[1]).toContain('Newest Ofcom file we hold that lists this callsign');
    expect(dates[1]).not.toContain('listed as');
    // The line starts there too.
    const line = [...document.querySelectorAll('.publication-line .said')].map((said) => said.textContent);
    expect(line).toHaveLength(2);
    expect(line[0]).toMatch(/^Listed as MW7TQQQ in /);
  });

  it('CallsignPage_RegionalFormThatAListGivesAStatus_IsAnsweredWithItsOwnRecord', async () => {
    await openPage('?c=MW7TQQZ');
    expect(page().h1s).toEqual(['MW7TQQZ']);
    expect(answerText()).not.toContain('This is the record for');
  });

  it('CallsignPage_FormOfAHeldCallsignWithALetterNotInOurTable_DoesNotCallItRegional', async () => {
    await openPage('?c=MQ7TEE');
    expect(page().h1s).toEqual(['M7TEE']);
    expect(answerText()).toContain('This is the record for M7TEE, which is MQ7TEE without its second letter.');
    expect(answerCaveats()).toHaveLength(1);
    expect(answerCaveats()[0]).toContain('Q is not recognised by us as a geographic Regional Secondary Locator (RSL)');
    expect(answerText()).not.toContain('with a regional letter');
  });

  const noted = () => document.querySelector('[data-section="noted"]');
  const notedItems = () => [...(noted()?.querySelectorAll('.noted-item') ?? [])].map((item) => ({
    label: item.querySelector('.noted-label')?.textContent ?? '',
    text: item.querySelector('.noted-text')?.textContent ?? '',
  }));

  it('CallsignPage_ForARecordWithTwoThingsNoted_NamesEachInPlainWordsAsADiscrepancyNotAVerdict', async () => {
    await openPage('?c=G3UX');
    // The one about the licence is said beside the answer, which names the
    // licence; the one about the suffix is said of the suffix, under the
    // diagram. Neither is said twice, and no list is left.
    expect(licenceCaveats()).toEqual([CLASS_DIFFERS('G3', 'a Full')]);
    expect(licenceCaveats()[0]).toContain('We draw no conclusion');
    // Whether it is still listed comes first: it is about the status, which
    // the answer gives before the licence.
    expect(answerCaveats().map((t) => t.split(' ').slice(0, 3).join(' '))).toEqual(['Not in the', 'The licence recorded']);
    expect(partNotes()).toEqual([`UX: ${WITHHELD('UX')}`]);
    expect([...(anatomy()?.querySelectorAll('.anat-notes a') ?? [])].map((a) => a.getAttribute('href'))).toEqual(['withheld-suffixes.html']);
    expect(noted()).toBeNull();
    // The flag's own token is for the data, not the reader.
    const said = document.querySelector('#main')?.textContent ?? '';
    expect(said).not.toContain('class-product-mismatch');
    expect(said).not.toContain('forbidden-suffix');
  });

  it('CallsignPage_ForALicenceThatDiffersFromItsSeriesWhenTheTableOfPrefixesIsAbsent_StillSaysSoWithoutNamingAClass', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = { prefixSeries: manifest.prefixSeries };
    delete manifest.prefixSeries;
    try {
      await openPage('?c=G3UX');
      expect(licenceCaveats()).toEqual(['The licence recorded differs from the class this callsign’s series implies. We draw no conclusion from the difference: its cause is not known.']);
    } finally {
      Object.assign(manifest, kept);
    }
  });

  it('CallsignPage_ForARecordWithNoSuchDifferenceNoted_SaysNothingOfTheLicenceBesideTheAnswer', async () => {
    for (const query of ['?c=G3UO', '?c=M7TEE', '?c=G3UZ']) {
      await openPage(query);
      expect(licenceCaveats(), query).toEqual([]);
    }
  });

  it('CallsignPage_ForARecordHeldWithALetterUsedForATime_SaysOnceWhatTheLetterIsAndNeverCallsItUnknown', async () => {
    await openPage('?c=GR3UO');
    expect(page().h1s).toEqual(['GR3UO']);
    // Both things noted are about the letter, and the tile already says the
    // letter is not a geographic one: nothing is left for the list.
    expect(noted()).toBeNull();
    expect(anatomyParts().find((p) => p.chars === 'R')?.meaning).toBe(R_TILE);
    expect(partNotes()).toEqual([`R: ${LETTER_SHOWN}`]);
    expect(anatomy()?.querySelector('.anat-notes a')).toBeNull();
    expect(letterAsides('anatomy')).toEqual([R_ASIDE]);
    const said = document.querySelector('#main')?.textContent ?? '';
    expect(said).not.toContain('honest unknown');
    expect(said).not.toContain('not on our reference list');
    // The note on the letter being shown is true of any letter.
    expect(partNotes().join(' ')).not.toMatch(/regional|nation|Crown/i);
  });

  it('CallsignPage_ForAWithheldSuffixWhoseLicenceStartLooksLater_SaysBothTogetherOfTheSuffixAndDoesNotCallItOnlyAboutNewIssues', async () => {
    await openPage('?c=G3UZ');
    // The two are one observation about the suffix: split between a list
    // and the diagram, one said "not about a callsign already held" while
    // the other said its start looked later than the withholding.
    expect(partNotes()).toEqual([`UZ: ${WITHHELD_START_LATER('UZ')}`]);
    expect(partNotes().join(' ')).not.toContain('not about a callsign already held');
    expect(noted()).toBeNull();
  });

  it('CallsignPage_ForSomethingNotedAboutAPartTheDiagramDoesNotDraw_KeepsItInTheListRatherThanDroppingIt', async () => {
    await openPage('?c=X/EI8ZZ');
    expect(anatomyParts()).toEqual([]);
    expect(notedItems().map((i) => i.label)).toEqual(['The suffix is an unusual length']);
  });

  it('CallsignPage_ThingsNoted_ComeStraightAfterTheAnswerAndLeadNowhereOffThisSite', async () => {
    await openPage('?c=G3UY');
    expect(noted()?.previousElementSibling?.getAttribute('data-section')).toBe('fast-answer');
    // The wording is shared with the previous site, whose notes link to its
    // own pages; here the words are kept and the links are not.
    expect(noted()?.querySelectorAll('a')).toHaveLength(0);
  });

  it('CallsignPage_ForARecordWithNothingNoted_HasNoNotedSectionAtAll', async () => {
    await openPage('?c=G3UO');
    expect(page().h1s).toEqual(['G3UO']);
    expect(noted()).toBeNull();
  });

  it('CallsignPage_ForAFlagThisSiteHasNoWordingFor_ShowsTheFlagItselfRatherThanHidingIt', async () => {
    await openPage('?c=G3UY');
    expect(notedItems()).toEqual([{ label: 'a-flag-added-later', text: '' }]);
  });

  it('CallsignPage_ForACallsignWithNoRecordAndNothingToNoteFromItsText_HasNoNotedSection', async () => {
    await openPage('?c=G3ZZ');
    expect(noted()).toBeNull();
  });

  const MISS_LEAD = 'read from the callsign’s text and our reference tables alone';
  const FILES_LEAD = 'seen when the Ofcom files were read';

  it('CallsignPage_ForACallsignWithNoRecordWhoseSuffixIsWithheld_SaysSoOfTheSuffixUnderThePartsReadFromItsText', async () => {
    await openPage('?c=G3CFM');
    expect(answerText()).toContain('No record for G3CFM');
    expect(partNotes()).toEqual([`CFM: ${WITHHELD('CFM')}`]);
    // The parts already say they are read from the text alone, and nothing
    // was read from a file about a callsign no file lists.
    expect(anatomy()?.textContent).toContain('read from its text alone');
    expect(noted()).toBeNull();
    expect(document.querySelector('#main')?.textContent).not.toContain(FILES_LEAD);
  });

  it('CallsignPage_ForAHeldCallsignWithSomethingNoted_KeepsTheLeadAboutTheFiles', async () => {
    await openPage('?c=G3UY');
    expect(noted()?.textContent).toContain(FILES_LEAD);
    expect(noted()?.textContent).not.toContain(MISS_LEAD);
  });

  it('CallsignPage_ForACallsignWithNoRecordInASeriesNotInOurTable_NotesTheSeriesAndReadsNoClassFromIt', async () => {
    await openPage('?c=G9ZZ');
    expect(seriesNote()).toBe(SERIES_UNLISTED('G9'));
    expect(noted()).toBeNull();
    // No level is read from a series the table does not list.
    expect(anatomy()?.textContent).not.toMatch(/Foundation|Intermediate|\bFull\b|currently issuing|formerly issued/);
    expect(anatomy()?.querySelectorAll('.anat-series')).toHaveLength(1);
  });

  it('CallsignPage_ForACallsignWithNoRecordWithSeveralThingsToNote_SaysEachOnceWhereItBelongs', async () => {
    // A withheld suffix in an unlisted series; and a four-letter suffix.
    await openPage('?c=G9CFM');
    expect(partNotes()).toEqual([`CFM: ${WITHHELD('CFM')}`]);
    expect(seriesNote()).toBe(SERIES_UNLISTED('G9'));
    expect(noted()).toBeNull();
    await openPage('?c=G3ABCD');
    expect(partNotes()).toEqual([`ABCD: ${LENGTH('ABCD', 4)}`]);
    expect(noted()).toBeNull();
  });

  it('CallsignPage_ForAnUnlistedSecondLetterOnAMiss_LeavesItToThePartsAndDoesNotNoteItTwice', async () => {
    await openPage('?c=GQ3ZZ');
    expect(noted()).toBeNull();
    expect(anatomy()?.textContent).toContain('Q is not recognised by us as a geographic Regional Secondary Locator (RSL).');
  });

  it('CallsignPage_ForACallsignWithNoRecordInASeriesOurTableLists_SaysWhatTheTableSaysOfTheSeriesNotOfTheCallsign', async () => {
    await openPage('?c=G3ZZ');
    expect(anatomy()?.textContent).toContain('Our table of prefixes lists G3 as a Full series, currently issuing. That is about the series, not about G3ZZ.');
    await openPage('?c=2W0ZZ');
    expect(anatomy()?.textContent).toContain('Our table of prefixes lists 20 as an Intermediate series, formerly issued. That is about the series, not about 2W0ZZ.');
  });

  const seriesLinks = (): string[] => [...anatomy()?.querySelectorAll('a[href^="callsign-series"]') ?? []].map((a) => `${a.textContent ?? ''} -> ${a.getAttribute('href') ?? ''}`);

  it('CallsignPage_ForACallsignInASeriesOurTableLists_LinksToThatSeriesWhetherOrNotThereIsARecord', async () => {
    for (const query of ['?c=M7TEE', '?c=M7ZZZ']) {
      await openPage(query);
      expect(seriesLinks(), query).toEqual(['The M7 series, and how many callsigns are in it -> callsign-series.html#series-M7']);
    }
    // The page of series writes this one 2#0, and so does the link.
    await openPage('?c=2W0ZZ');
    expect(seriesLinks()).toEqual(['The 2#0 series, and how many callsigns are in it -> callsign-series.html#series-20']);
  });

  it('CallsignPage_ForACallsignInNoSeriesWeList_OffersNoLinkToOne', async () => {
    // A series our table does not have, a special event callsign, and a visitor's.
    for (const query of ['?c=G9ZZ', '?c=GB1ABC', '?c=M/K1ABC']) {
      await openPage(query);
      expect(seriesLinks(), query).toEqual([]);
    }
  });

  it('CallsignPage_WhenTheDataCarriesNoSeriesOrSuffixTables_NotesNothingFromThemAndSaysNothingOfTheSeries', async () => {
    const manifest = DATA['callsign/data/datasets.json'] as Record<string, unknown>;
    const kept = { prefixSeries: manifest.prefixSeries, withheldSuffixes: manifest.withheldSuffixes };
    delete manifest.prefixSeries;
    delete manifest.withheldSuffixes;
    try {
      await openPage('?c=G9CFM');
      expect(noted()).toBeNull();
      expect(partNotes()).toEqual([]);
      expect(seriesNote()).toBeNull();
      expect(anatomyParts().map((p) => p.chars)).toEqual(['G', '9', 'CFM']);
      expect(anatomy()?.textContent).not.toMatch(/series/);
    } finally {
      Object.assign(manifest, kept);
    }
  });

  it('CallsignPage_LowerCaseWithAnInnerSpace_NamesTheLookedUpKeyEverywhereNotTheRawInput', async () => {
    await openPage('?c=m7%20tee');
    const p = page();
    expect(p.title).toBe(`M7TEE · ${BASE_TITLE}`);
    expect(p.crumb).toEqual(['Home', 'Look up', 'M7TEE']);
    expect(p.h1s).toEqual(['M7TEE']);
    expect(p.status).toBe('');
    expect(document.querySelector('.lookup-input')?.textContent).toContain('You entered "m7 tee". This page looked up M7TEE.');
    // The answer still comes straight under the callsign; what was done to the
    // typed text is said after it, not between the two.
    expect(document.querySelector('.cs-answer')?.previousElementSibling?.tagName).toBe('H1');
  });

  it('CallsignPage_AbsentCallsign_NamesTheLookedUpKeyAndNoDataFile', async () => {
    await openPage('?c=g3%20zz');
    const p = page();
    expect(p.title).toBe(`G3ZZ · ${BASE_TITLE}`);
    expect(p.crumb).toEqual(['Home', 'Look up', 'G3ZZ']);
    expect(p.h1s).toEqual(['G3ZZ']);
    // The page's own answer says nothing is held; the status line names no data file.
    expect(p.status).toBe('');
    expect(document.querySelector('[data-section="fast-answer"]')?.textContent).toContain('G3ZZ');
    expect(document.querySelector('main')?.textContent).not.toContain('.json');
  });

  it('CallsignPage_StatusFromTheNewestRegisterHoldingsNames_ShowsTheAnswerAsCurrent', async () => {
    await openPage('?c=M7TEE');
    expect(document.querySelector('.cs-answer[data-current]')).not.toBeNull();
    expect(requested.some((p) => p.endsWith('/holdings.json'))).toBe(true);
  });

  it('CallsignPage_HoldingsCannotBeFetched_StillAnswersAndSaysTheCurrencyWasNotChecked', async () => {
    failing = ['holdings.json'];
    await openPage('?c=M7TEE');
    expect(page().h1s).toEqual(['M7TEE']);
    expect(document.querySelector('.cs-answer[data-current]')).toBeNull();
    expect(document.querySelector('[data-section="fast-answer"]')?.textContent).toContain('We could not check whether that is the newest Ofcom register list we hold.');
  });

  it('CallsignPage_NothingToLookUp_SaysSoInTheLiveStatusRegionAndAsksNoShard', async () => {
    await openPage('?c=%21%3F%21');
    const p = page();
    expect(p.status).toBe('Nothing to look up: no letters A to Z or digits 0 to 9 were entered.');
    expect(document.getElementById('lookup-status')?.getAttribute('role')).toBe('status');
    expect(p.h1s).toEqual(['Nothing to look up']);
    expect(p.title).toBe(`Nothing to look up · ${BASE_TITLE}`);
    expect(p.crumb).toEqual(['Home', 'Look up', 'Nothing to look up']);
    // The two lists of what is held are asked for before the page can tell.
    expect(requested.filter((r) => /\/callsign\/data\/(?!datasets|events\/meta)/.test(r))).toEqual([]);
  });

  for (const file of ['datasets.json', 'M7T.json']) {
    it(`CallsignPage_${file.replace('.json', '')}CannotBeFetched_KeepsOneHeadingAndNamesNoCallsignItDidNotResolve`, async () => {
      failing = [file];
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await openPage('?c=M7TEE');
      const p = page();
      expect(p.h1s).toEqual(['Look up a callsign']);
      expect(p.title).toBe(BASE_TITLE);
      expect(p.crumb).toEqual(['Home', 'Look up']);
      // Said once, by the alert, and without the browser's own wording.
      expect(p.status).toBe('');
      expect(p.alert).toBe('M7TEE could not be looked up, so this page cannot say whether it is held. Check your connection, then press Look up to try again.');
      expect(document.getElementById('sections')?.textContent).not.toContain('Enter a callsign above');
      expect(logged).toHaveBeenCalledOnce();
      // The entered callsign is still there to retry.
      expect((document.getElementById('csq') as HTMLInputElement).value).toBe('M7TEE');
    });
  }

  it('CallsignPage_WithNothingAskedFor_KeepsItsInstruction', async () => {
    await openPage('');
    expect(document.getElementById('sections')?.textContent).toContain('Enter a callsign above');
    expect(page().status).toBe('');
  });

  it('CallsignPage_WhoseScriptNeverRuns_SaysSoAfterAWhile', () => {
    const doc = new DOMParser().parseFromString(PAGE, 'text/html');
    const said = doc.getElementById('not-started');
    expect(said?.textContent).toBe('The look-up has not started. Part of this page may be missing or still loading. Reloading the page may help. The files themselves can still be downloaded.');
    expect([...(said?.querySelectorAll('a') ?? [])].map(a => a.getAttribute('href'))).toEqual(['ofcom-open-data.html']);
    // It shows by the stylesheet alone: no script is there to show it.
    const css = fs.readFileSync(path.join(import.meta.dirname, 'shell.css'), 'utf8').replace(/\s+/g, ' ');
    expect(css).toMatch(/#not-started\{[^}]*visibility:hidden[^}]*animation:not-started 0s 10s forwards\}/);
    expect(css).toMatch(/@keyframes not-started\{to\{[^}]*visibility:visible/);
    // With JavaScript off, the page says that instead.
    expect(doc.querySelector('head noscript style')?.textContent).toContain('#not-started { display: none }');
  });

  it('CallsignPage_OnceItsScriptRuns_DropsTheNoteThatItHasNot', async () => {
    for (const query of ['', '?c=M7TEE', '?c=TQQQ']) {
      await openPage(query);
      expect(document.getElementById('not-started'), query).toBeNull();
    }
  });

  it('CallsignPage_WithJavaScriptOff_SaysTheLookUpNeedsItAndWhereTheFilesAre', () => {
    const doc = new DOMParser().parseFromString(PAGE, 'text/html');
    const said = doc.querySelector('main noscript');
    expect(said?.textContent).toContain('needs JavaScript');
    // And it does not go on to ask for a callsign it cannot look up.
    expect(doc.querySelector('head noscript style')?.textContent).toContain('#lookup-prompt { display: none }');
    expect(doc.getElementById('lookup-prompt')?.textContent).toContain('Enter a callsign above');
    expect([...(said?.querySelectorAll('a') ?? [])].map(a => a.getAttribute('href'))).toEqual(['ofcom-open-data.html']);
  });
});

describe('Callsign page on a slow connection', { tags: ['ui'] }, () => {
  // Data files answer only when told to, so a test can look at the page while
  // it waits, and see what was asked for before anything had come back.
  let waiting: { file: string, answer: () => void }[] = [];
  beforeEach(() => {
    waiting = [];
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((url: string) => new Promise<Response>((resolve) => {
      const file = new URL(url).pathname.replace(/^\//, '');
      waiting.push({ file, answer: () => {
        resolve(file in SLOW ? new Response(JSON.stringify(SLOW[file]), { status: 200 }) : new Response('not found', { status: 404 }));
      } });
    })));
  });
  afterEach(() => { vi.useRealTimers(); });

  const SLOW: Record<string, unknown> = {
    ...DATA,
    'callsign/data/events/meta.json': { shards: ['M7T'], datasets: [], caveats: {} },
    'callsign/data/events/M7T.json': { callsigns: {} },
  };
  /** Answer everything asked for so far, let the page go on, and say what that was. */
  const answerAll = async (): Promise<string[]> => {
    const now = waiting.splice(0);
    for (const { answer } of now) answer();
    await vi.advanceTimersByTimeAsync(1);
    return now.map(({ file }) => file.replace('callsign/data/', '')).sort();
  };

  it('CallsignPage_WhileLookingUp_NamesTheCallsignAndDoesNotAskForOne', async () => {
    const opened = openPage('?c=m7tee');
    await vi.advanceTimersByTimeAsync(1);
    expect(page().status).toBe('Looking up M7TEE...');
    expect(page().h1s).toEqual(['Look up a callsign']);
    expect(document.getElementById('sections')?.textContent).not.toContain('Enter a callsign above');
    await answerAll(); await answerAll(); await answerAll();
    await opened;
    expect(page().status).toBe('');
    expect(page().h1s).toEqual(['M7TEE']);
  });

  it('CallsignPage_AfterEightSecondsWithNoAnswer_SaysItIsStillLookingUntilItAnswers', async () => {
    const opened = openPage('?c=M7TEE');
    await vi.advanceTimersByTimeAsync(7_900);
    expect(page().status).toBe('Looking up M7TEE...');
    await vi.advanceTimersByTimeAsync(200);
    expect(page().status).toBe('Still looking up M7TEE. The connection may be slow.');
    await answerAll(); await answerAll(); await answerAll();
    await opened;
    expect(page().status).toBe('');
    // And nothing speaks up once the answer is there.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(page().status).toBe('');
  });

  it('CallsignPage_LookingUpAHeldCallsign_WaitsForTwoAnswersInTurnAndNoMore', async () => {
    const opened = openPage('?c=M7TEE');
    await vi.advanceTimersByTimeAsync(1);
    expect(await answerAll()).toEqual(['datasets.json', 'events/meta.json', 'holdings.json']);
    expect(await answerAll()).toEqual(['M7T.json', 'events/M7T.json']);
    await opened;
    expect(page().h1s).toEqual(['M7TEE']);
    expect(waiting).toEqual([]);
  });
});
