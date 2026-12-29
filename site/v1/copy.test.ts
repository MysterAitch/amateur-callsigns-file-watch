import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import {
  V1_COPY,
  V1_COPY_STRINGS,
  EVENT_TIME_GLOSS,
  ASSERTION_TIME_GLOSS,
  collectCopyStrings,
} from './copy.js';
import { pageWords } from '../../src/testing/page-words.ts';

// The binding claims-bar wording gate (issue #921), over the one registry that
// the browser and the build both import. Test names follow
// Subject_Scenario_Outcome.

const BANNED_PHRASES = [
  'this is an ordinary issuance',
  'no earlier callsign carried it',
  'definitely',
  'proves',
  'confirmed-as-fact',
];

describe('v1 copy — claims bar', { tags: ['unit'] }, () => {
  it('BitemporalGlosses_WhereverTheyRender_AppearVerbatim', () => {
    expect(V1_COPY_STRINGS).toContain(EVENT_TIME_GLOSS);
    expect(V1_COPY_STRINGS).toContain(ASSERTION_TIME_GLOSS);
    expect(EVENT_TIME_GLOSS).toBe('Event time — when things happened, as the record states it.');
    expect(ASSERTION_TIME_GLOSS).toBe('Assertion time — when each publication said so.');
    expect(V1_COPY.callsign.dial.eventGloss).toBe(EVENT_TIME_GLOSS);
    expect(V1_COPY.callsign.dial.assertGloss).toBe(ASSERTION_TIME_GLOSS);
  });

  // A reader who meets two names for one thing looks for the difference.
  it('CopyStrings_WhereTheyNameAWholeRegisterFile_AllCallItARegisterList', () => {
    expect(V1_COPY_STRINGS.filter((s) => /register snapshot/i.test(s))).toEqual([]);
    expect(V1_COPY_STRINGS.filter((s) => /register list/i.test(s)).length).toBeGreaterThan(5);
    for (const page of fs.readdirSync('site/v1').filter((f) => f.endsWith('.html'))) {
      expect(fs.readFileSync(`site/v1/${page}`, 'utf8'), page).not.toMatch(/register snapshot/i);
    }
  });

  it('CopyStringsAndPages_BannedPhrasings_NeverAppear', () => {
    const said = [...V1_COPY_STRINGS, ...pageWords().map(([, words]) => words)];
    expect(said.length).toBeGreaterThan(V1_COPY_STRINGS.length + 100);
    for (const s of said) {
      const lower = s.toLowerCase();
      for (const banned of BANNED_PHRASES) {
        expect(lower.includes(banned), `banned phrasing "${banned}" found in: ${s}`).toBe(false);
      }
    }
  });

  it('PageProse_WhereAPageStatesItItself_IsNotInTheCopyRegistryToo', () => {
    // One place for each sentence: a page's own prose in the page, and what is
    // said in more than one place here. Short labels, such as a page's name in
    // the header and at its head, are the same word used twice, not a copy.
    const own = pageWords().filter(([, words]) => words.length > 60);
    expect(own.length).toBeGreaterThan(50);
    expect(own.filter(([, words]) => V1_COPY_STRINGS.includes(words))).toEqual([]);
  });

  it('NotFoundPage_ForAnAddressThatWasMistyped_DoesNotSayThePageIsOnItsWay', () => {
    // The page is served for any address that is not there, most of which never
    // were. Until 29 December 2026 it said that this part of the record "has
    // not moved here yet".
    const said = pageWords().filter(([where]) => where.startsWith('404.html')).map(([, words]) => words).join('\n');
    expect(said).toContain('may have been mistyped');
    expect(said).not.toMatch(/migrat|not moved here|yet/i);
    expect(said).not.toMatch(/in-browser|fetch|event time|scrub|surface/i);
  });

  it('CarriedOriginCopy_WhenRendered_UsesOnlyRecordScopedWording', () => {
    const ordinary = V1_COPY.callsign.carriedOrigin.ordinary.toLowerCase();
    const coincident = V1_COPY.callsign.carriedOrigin.coincident.toLowerCase();
    // The 'fresh' reading is attested AS an inference (issue #965), never a bald
    // fact, and drops the "post-dates" boundary language the equal-month case broke.
    expect(ordinary).toContain('no file says so');
    expect(ordinary).not.toContain('post-dates');
    // The equal-month case makes no confident fresh/carried claim.
    expect(coincident).toContain('in the month this callsign’s series opened');
    expect(coincident).toContain('too close to tell');
  });

  it('DatedFactChip_Template_NamesOfcomsFilesAndTheirNewestDateAndNeverSaysCurrent', () => {
    expect(V1_COPY.chip.template).toContain('Ofcom files, up to {date}');
    expect(V1_COPY.chip.template.toLowerCase()).not.toContain('current');
  });

  it('FromTheRecordFoot_Copy_DescribesPublicationScopedRotationNeverPerRebuild', () => {
    // Issue #965 follow-up: the rotation seed is the newest held publication
    // date, which moves only when a new publication lands — an ordinary
    // rebuild (same newest date) shows the same lead, so the footer must not
    // claim rotation "on each rebuild".
    const foot = V1_COPY.home.fromTheRecordFoot;
    expect(foot).toContain('newest publication changes');
    expect(foot).toContain('not on every rebuild');
    expect(foot.toLowerCase()).not.toContain('leads on each rebuild');
  });

  it('CoinedVocabulary_ProjectionAndFold_AreGlossedOrPlainAtFirstUse', () => {
    // D1: a non-specialist meets "projection" with an inline first-use gloss, and
    // the outward-facing ways-in card drops the internal "folded" metaphor for a
    // plain word.
    expect(V1_COPY.home.trust).toContain('copied straight from one dated file');
    expect(V1_COPY.home.cards.rawData.say).not.toContain('folded');
    expect(V1_COPY.home.cards.rawData.say).toContain('built from them');
  });

  it('WaysInRawDataCard_PromisesOnlyWhatTheRawDataPageDelivers', () => {
    // The raw-data page links the archived files and the code that builds the
    // databases; it does not link a download of any built database yet. The
    // card must not send readers there for one. The card is on no page now;
    // the files page's link to that page is held to the same promise.
    expect(V1_COPY.home.cards.rawData.say.toLowerCase()).not.toContain('download');
    expect(V1_COPY.filesPage.howToGet.toLowerCase()).not.toContain('download');
  });

  it('GlossaryRegistry_RslAndSuffix_AcknowledgeTheirVariants', () => {
    // Issue #959: the RSL entry admits the club and temporary-event variants, and
    // the suffix entry admits its length variation — the record's structure
    // reference is no longer silent on them.
    expect(V1_COPY.glossary.rsl.def).toContain('club-only set');
    expect(V1_COPY.glossary.rsl.def).toContain('temporary RSL');
    expect(V1_COPY.glossary.suffix.def).toContain('three letters');
    expect(V1_COPY.glossary.suffix.def).toContain('only two');
  });

  it('GlossaryRegistry_Suffix_NamesTheSingleLetterSpecialContestRoute', () => {
    // The single-letter suffix form belongs to a special contest callsign, an
    // Ofcom grant administered by the RSGB — not an unexplained exception to
    // "normally three letters".
    expect(V1_COPY.glossary.suffix.def).toContain('special contest callsign');
    expect(V1_COPY.glossary.suffix.def).toContain('granted by Ofcom');
    expect(V1_COPY.glossary.suffix.def).toContain('administered by the RSGB');
  });

  it('GlossaryRegistry_VisitorPrefix_IsDefinedAsAReciprocalForm', () => {
    // Issue #959: the visitor/reciprocal prefix construction earns its own term.
    expect(V1_COPY.glossary.visitorPrefix.term).toBe('Visitor prefix');
    expect(V1_COPY.glossary.visitorPrefix.def).toContain('before a slash');
    expect(V1_COPY.glossary.visitorPrefix.def).toContain('reciprocal');
  });

  it('OriginalStartDate_WhereverTheSiteExplainsIt_CitesTheLetterThatExplainsItAndNotAListOfHeadings', () => {
    // Ofcom explained the date once in the files held here, in a letter of
    // 22 December 2017. The site once cited a "field dictionary" that "defines"
    // it: that sheet is a list of column headings, with no meanings.
    const all = JSON.stringify(V1_COPY);
    expect(all).not.toMatch(/dictionary/i);
    expect(all).not.toMatch(/Ofcom[^.]*\bdefines\b/);
    for (const text of [
      V1_COPY.callsign.dial.originSemantic.interpretation,
      V1_COPY.history.onThisDay.explainerCarriedHistory,
      V1_COPY.history.timeline.explainerCarriedHistory,
    ]) {
      expect(text).toContain('letter of 22 December 2017');
      expect(text).toContain('not always the day the callsign was issued');
    }
    // The quotation is Ofcom's, about one list, which it sent as callsigns and
    // their dates of re-issue. What the date is in other lists, and that it is
    // kept on revision, is not Ofcom's.
    const text = V1_COPY.callsign.dial.originSemantic.interpretation;
    expect(text).toContain('“refers to the start date of the licence under which the call sign was re-issued”');
    expect(text).toContain('a list of re-issued callsigns and their dates of re-issue');
    expect(text).toContain('Both are our reading, not Ofcom’s');
    for (const short of [V1_COPY.history.onThisDay.explainerCarriedHistory, V1_COPY.history.timeline.explainerCarriedHistory]) {
      expect(short).toContain('says of one list of re-issued callsigns that it is the start date of the licence each was re-issued under');
    }
  });

  it('OnThisDayEntry_ForAStartBeforeItsSeries_GivesTheCarriedLicenceAsAReading', () => {
    expect(V1_COPY.history.onThisDay.carriedHistory).toContain('so it is not the day this callsign was issued');
    expect(V1_COPY.history.onThisDay.carriedHistory).toContain('We read it as');
  });

  it('HistoryExplainers_CarriedLicenceHistoryBackground_NamesTheNewerSeriesOnBothPages', () => {
    for (const page of [V1_COPY.history.onThisDay, V1_COPY.history.timeline]) {
      expect(page.explainerCarriedHistory).toContain('October 2018');
      expect(page.explainerCarriedHistory).toContain('October 2025');
    }
  });

  it('HistoryExplainers_FurtherWorkingBullet_CarriesSubstanceWithNoOffSurfaceLink', () => {
    // The v0 explainer linked out to the committed reports; those reports are
    // not a v1 surface, so the substance is carried inline (issue #921
    // self-containment) rather than dropped.
    for (const page of [V1_COPY.history.onThisDay, V1_COPY.history.timeline]) {
      expect(page.explainerFurtherWorking).toContain('the project’s reports');
      expect(page.explainerFurtherWorking.toLowerCase()).not.toContain('http');
      expect(page.explainerFurtherWorking).not.toContain('v0');
    }
  });

  it('TimelineReadoutReservations_Wording_GivesBothTestsAndCountsCallsignsNotWindows', () => {
    // The count takes a callsign once a year however many windows it has
    // (computeTimeline), where the window ends on or after the year's last day
    // and the file stating it is from no later than that day.
    const copy = V1_COPY.history.timeline;
    expect(copy.readoutReservations).toContain('a reservation end date on or after the last day of {year}');
    expect(copy.readoutReservations).toContain('in a file from no later than that day');
    for (const said of [copy.readoutReservations, copy.statReservations, copy.scrubberAnnouncement, copy.tableReservations]) {
      expect(said).not.toContain('window');
    }
    expect(copy.statReservations).toContain('callsigns');
    expect(copy.tableReservations.toLowerCase()).toContain('callsigns');
    // Many of those callsigns are not reserved now, so each short label says
    // it is the end DATE that is still to come, not a reservation in force.
    for (const said of [copy.statReservations, copy.scrubberAnnouncement, copy.tableReservations]) {
      expect(said).toContain('reservation end date still to come');
    }
  });

  it('TimelineHistogramsNote_YearWithNoBar_IsNotSaidToShowThatSomethingOrNothingHappened', () => {
    // An empty year shows only that no date is held for it: neither that
    // nothing happened, nor (as this once read) that something did.
    const note = V1_COPY.history.timeline.histogramsNote;
    expect(note).toContain('That does not show that nothing happened in it.');
    expect(note).not.toContain('never one in which nothing happened');
  });

  it('HistoryPages_ExplanationsAndReadout_AreFreeOfTheProjectsShorthand', () => {
    const { onThisDay, timeline, caveats } = V1_COPY.history;
    const said = collectCopyStrings([
      caveats,
      ...[onThisDay, timeline].map((page) => [page.explainerLabel, page.explainerLead, page.explainerCarriedHistory, page.explainerUnparsedSeries, page.explainerFurtherWorking, page.enhanceNote]),
      timeline.histogramsNote, timeline.histogramBeyond, timeline.readoutStarts, timeline.readoutReservations,
      timeline.readoutAssertedLead, timeline.readoutAssertedNone, timeline.scrubberAnnouncement,
      timeline.tableYear, timeline.tableStarts, timeline.tableReservations,
    ]);
    expect(said.length).toBeGreaterThan(30);
    for (const s of said) expect(s).not.toMatch(/vintage|attest|assert|cohort|surviving|non-observation|month-keyed|“as at”|parser|the engine|semantics|episode/i);
  });

  it('GlossaryDates_FileWithNoDateOfItsOwnOrOneThatIsNotItsPublicationDay_AreSaidToBeTheDateWeGiveIt', () => {
    // Ofcom's "October 2025" spreadsheet is dated 11 September 2025 in the file.
    // Others carry no date at all: the 2022-05-30 list is dated by its download,
    // and the January 2021 list by the latest start date in it.
    const { vintage, assertionTime, sighting } = V1_COPY.glossary;
    expect(vintage.def).toContain('our best estimate');
    expect(vintage.def).toContain('can differ from the day the file was published');
    for (const { def } of [vintage, assertionTime, sighting]) {
      expect(def).toMatch(/the date we give (a|that) publication/i);
      expect(def).not.toMatch(/when it was published|the date of the publication|own date\.|publication (itself )?carries/);
    }
  });

  it('GlossaryCarriedOrigin_StartBeforeTheSeriesOpened_IsHedgedAsTheCallsignPageHedgesIt', () => {
    expect(V1_COPY.glossary.carriedOrigin.def).toContain('may have been carried over from an earlier callsign');
    expect(V1_COPY.glossary.carriedOrigin.def).not.toContain('a sign that');
  });

  it('GlossaryEarliestSurvivingAndFlag_Definitions_AreFreeOfTheProjectsShorthand', () => {
    for (const { def } of [V1_COPY.glossary.earliestSurviving, V1_COPY.glossary.flag]) {
      expect(def).not.toMatch(/assert|surviving|rolling retention|the held record|resolve and flag|verbatim|derived views|\bcamp\b|certificate/i);
    }
  });

  it('GlossaryRegistry_EveryCoinedTerm_HasATermAndADefinition', () => {
    // B1: the popover registry pairs each coined term with a plain definition;
    // the temporal glosses, the assertion-time "sighting", and the provenance
    // chips are all present so every wired popover resolves.
    for (const key of ['eventTime', 'assertionTime', 'sighting', 'vintage', 'publication', 'bookkeeping', 'disputed', 'series', 'carriedOrigin', 'derived', 'inferred', 'context', 'prefix', 'rsl', 'suffix', 'operatingSuffix'] as const) {
      expect(V1_COPY.glossary[key].term.length).toBeGreaterThan(0);
      expect(V1_COPY.glossary[key].def.length).toBeGreaterThan(20);
    }
  });
});
