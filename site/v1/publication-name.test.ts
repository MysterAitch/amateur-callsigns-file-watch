// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { bracketedDate, citedPublication, publicationName } from './publication-name.js';
import { renderCallsignSections, RETIRED_CALLSIGN_SECTIONS } from './callsign-sections.js';
import type { CallsignModel } from './callsign-sections.js';
import { assertedByFold } from './history-common.js';
import { renderReadout } from './timeline-sections.js';
import { defaultFoiDir, listFoiEntryKeys, readFoiEntryMeta } from '../../src/shared/foi-archive.ts';
import { listArchiveKeys } from '../../src/shared/archive.ts';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

// How a publication is named beside a claim. The status line of callsign G3UO
// read "... (Ofcom __data asset, earliest register snapshot held) (2016-09-20)":
// a title ending in a bracket of its own, then a second bracket for its date.
// Every expected string below was decided before the code that produces it.
// Test names follow Subject_Scenario_Outcome.

// Two brackets in a row, or one inside another, is the fault being guarded.
const DOUBLED = /\)\s*\(|\([^()]*\(/;

const REGISTER = 'Amateur callsigns register (Ofcom FOI disclosure log, March 2025)';

describe('Naming a publication to a reader', { tags: ['unit'] }, () => {
  // title, vintage -> in a sentence, as a citation
  const KNOWN: [string, string | null, string, string][] = [
    ['Number of licences', '2014-01-28', 'Number of licences (vintage 2014-01-28)', 'Number of licences (vintage 2014-01-28)'],
    [REGISTER, '2025-03-13', 'Amateur callsigns register (Ofcom FOI disclosure log, March 2025; vintage 2025-03-13)','Amateur callsigns register (Ofcom FOI disclosure log, March 2025; vintage 2025-03-13)'],
    ['Amateur callsigns register (Ofcom FOI disclosure log, July 2024)', '2024-07', 'Amateur callsigns register (Ofcom FOI disclosure log, July 2024)', 'Amateur callsigns register (Ofcom FOI disclosure log, July 2024; vintage 2024-07)'],
    ['Ofcom open data, 2026-09-22', '2026-09-22', 'Ofcom open data, 2026-09-22', 'Ofcom open data, 2026-09-22 (vintage 2026-09-22)'],
    ['List of callsigns as at 26 March 2020 (Ofcom FOI disclosure)', '2020-03-26', 'List of callsigns as at 26 March 2020 (Ofcom FOI disclosure)', 'List of callsigns as at 26 March 2020 (Ofcom FOI disclosure; vintage 2020-03-26)'],
    ['Number of licences', null, 'Number of licences (undated)', 'Number of licences'],
    [REGISTER, null, 'Amateur callsigns register (Ofcom FOI disclosure log, March 2025; undated)', REGISTER],
    // A date inside a longer number is not that date.
    ['Register of 11 March 2020', '2020-03-01', 'Register of 11 March 2020 (vintage 2020-03-01)', 'Register of 11 March 2020 (vintage 2020-03-01)'],
    // One day of a month is not the month, in digits or in words.
    ['Register, 2024-07-15', '2024-07', 'Register, 2024-07-15 (vintage 2024-07)', 'Register, 2024-07-15 (vintage 2024-07)'],
    ['Register, 15 July 2024', '2024-07', 'Register, 15 July 2024 (vintage 2024-07)', 'Register, 15 July 2024 (vintage 2024-07)'],
    ['July 2024 register', '2024-07', 'July 2024 register', 'July 2024 register (vintage 2024-07)'],
    // A year in a title is not a statement of its date.
    ['Call signs issued since 2010 (T numbers)', '2010', 'Call signs issued since 2010 (T numbers; vintage 2010)', 'Call signs issued since 2010 (T numbers; vintage 2010)'],
    // A vintage that is not a date is shown as it is, and never read as a pattern.
    ['Register [a]', '[a]', 'Register [a] (vintage [a])', 'Register [a] (vintage [a])'],
    ['Register', '2024-13', 'Register (vintage 2024-13)', 'Register (vintage 2024-13)'],
  ];
  for (const [title, vintage, named, cited] of KNOWN) {
    it(`PublicationName_Titled${JSON.stringify(title)}Dated${String(vintage)}_CarriesTheDateInOneBracket`, () => {
      expect(publicationName({ title, vintage })).toBe(named);
      expect(citedPublication({ title, vintage })).toBe(cited);
    });
  }

  it('PublicationName_TitleClosingWithASpaceAfterItsBracket_StillSharesThatBracket', () => {
    expect(bracketedDate('A register (Ofcom) ')).toEqual({ before: 'A register (Ofcom; ', after: ')' });
  });

  it('EveryArchivedPublication_NamedInASentenceOrCited_CarriesNoDoubledBracket', () => {
    const foi = listFoiEntryKeys().map((key) => {
      const meta = readFoiEntryMeta(defaultFoiDir(), key);
      return { title: meta.title, vintage: meta.dataVintage ?? null };
    });
    const openData = listArchiveKeys().map((key) => ({ title: `Ofcom open data, ${key}`, vintage: key }));
    const all = assertNonEmpty([...foi, ...openData], 'archived publications');
    // The detector has work to do: some titles do end in a bracket.
    expect(all.filter((d) => d.title.endsWith(')')).length).toBeGreaterThan(0);
    const offenders = all.flatMap((d) => [publicationName(d), citedPublication(d)]).filter((text) => DOUBLED.test(text));
    expect(offenders).toEqual([]);
  });
});

describe('Publications as the pages name them', { tags: ['ui'] }, () => {
  const bracketed = { title: REGISTER, href: '#', vintage: '2025-03-13', key: 'k', nrows: 1 };
  const plain = { title: 'Number of licences', href: '#', vintage: '2014-01-28', key: 'k2', nrows: 3 };

  // The page as it renders, or - given another mount - one section drawn from
  // the same record.
  function callsignPage(mount: (root: HTMLElement, model: CallsignModel) => void = renderCallsignSections): HTMLElement {
    const root = document.createElement('div');
    mount(root, {
      key: 'G3UO', cleaned: 'G3UO', found: true, viaRendering: false,
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: bracketed },
      seen: null, anatomy: null, twin: null,
      carriedOrigin: 'neutral', series: null, seriesIntro: null, seriesIntroSource: null,
      currency: { known: true, asOf: '2025-03-13', newest: '2026-09-22', inNewest: false, statusFromNewest: false },
      dial: {
        events: [{ day: '1977-07-09', label: 'licence-version start', state: false, assertedBy: [bracketed, plain] }],
        sightings: [{ vintage: '2025-03-13', title: REGISTER }], findings: [], bookkeeping: [],
        disagreements: [{ kindLabel: 'licence-version start', camps: [{ day: '1977-07-09', datasets: [bracketed] }, { day: '2026-02-23', datasets: [plain] }] }],
        hasEvents: true, hasBookkeeping: false,
      },
    });
    return root;
  }

  // Every text a reader can meet: the prose and the tooltips.
  const readable = (root: HTMLElement): string => [
    root.textContent,
    ...[...root.querySelectorAll('[title],[aria-label]')].flatMap((n) => [n.getAttribute('title'), n.getAttribute('aria-label')]),
  ].join('\n');

  it('CallsignPage_StatusFromATitleEndingInABracket_NamesItWithoutASecondBracket', () => {
    const root = callsignPage();
    expect(root.querySelector('.status-currency')?.textContent).toContain('Status as recorded in Amateur callsigns register (Ofcom FOI disclosure log, March 2025; vintage 2025-03-13).');
  });

  it('CallsignPage_EventFoldsDisagreementsAndTooltips_CiteTheVintageInTheTitlesOwnBracket', () => {
    // Each surface on its own: over one blob of text, any one of them being
    // right would hide the others being wrong.
    const root = callsignPage();
    const cited = 'Amateur callsigns register (Ofcom FOI disclosure log, March 2025; vintage 2025-03-13)';
    expect([...root.querySelectorAll('.dates-line .evt-assert li')].map((li) => li.textContent)).toContain(cited);
    expect([...root.querySelectorAll('[data-section="event-timeline"] .evt-assert li')].map((li) => li.textContent)).toContain('Number of licences (vintage 2014-01-28), 3 rows');
    // These files have no page here, so each is named in plain words.
    const disputing = [...root.querySelectorAll('.dial-disagree .dd-files li')].map((li) => li.textContent);
    expect(disputing).toContain(cited);
    expect(disputing).toContain('Number of licences (vintage 2014-01-28)');
    // The retired year-axis dial, from the same record: its status marker's tooltip.
    const dial = callsignPage((host, model) => RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(host, model));
    expect(dial.querySelector('.scale .ev.state')?.getAttribute('title')).toContain(cited);
    expect(readable(root)).not.toMatch(/\)\s*\(/);
  });

  it('OnThisDayFold_PublicationTitledWithABracket_KeepsTheVintageDefinitionInsideIt', () => {
    const fold = assertedByFold([{ ...bracketed, vintage: '2025-03-13' }, { ...plain, vintage: '' }], 'asserted by {count} {publication}');
    const items = [...fold.querySelectorAll('li')];
    expect(items).toHaveLength(2);
    expect(items[0].firstChild?.textContent).toBe('Amateur callsigns register (Ofcom FOI disclosure log, March 2025; vintage ');
    expect(items[0].querySelector('details.term > summary')?.textContent).toBe('2025-03-13');
    expect(items[0].lastChild?.textContent).toBe(')');
    expect(items[1].textContent).toBe('Number of licences');
  });

  it('TimelineReadout_YearAssertedByATitleEndingInABracket_CitesItInOneBracket', () => {
    const host = document.createElement('div');
    renderReadout(host, { year: '2025', perKind: {}, startsToDate: 1, activeReservations: 0, topSeries: [], datasetIdxs: [0, 1], caveatIds: [] }, {
      asAt: '2025-03-13', kinds: [], caveats: [], buckets: [],
      datasets: [{ key: 'k', vintage: '2025-03-13', title: REGISTER }, { key: 'k2', vintage: '', title: 'Number of licences' }],
    });
    const line = host.querySelector('[data-slot="assert"]');
    const nodes = [...(line?.childNodes ?? [])].map((n) => (n instanceof HTMLDetailsElement ? n.querySelector('summary')?.textContent : n.textContent));
    expect(nodes.slice(1).join('')).toBe('Amateur callsigns register (Ofcom FOI disclosure log, March 2025; vintage 2025-03-13); Number of licences.');
    // The archive key still rides on the title as a tooltip.
    expect(line?.querySelector('span[title="k"]')?.textContent).toContain('Amateur callsigns register');
  });

  it('V1Scripts_BracketingAVintageAfterATitle_DoItOnlyThroughTheSharedNaming', () => {
    // The shapes that were scattered through the surface: a title interpolated
    // straight into a bracket, and a bare bracketed "vintage" appended to one.
    const JOIN = /title\} \(|\.title\} \(vintage|' \(vintage|title \+ ' \(/;
    for (const seen of ['`${a.title} (vintage ${a.vintage})`', '`${dataset.title} (${dataset.vintage})`', "assert.push(' (vintage ');"]) expect(seen).toMatch(JOIN);
    const scripts = assertNonEmpty(fs.readdirSync('site/v1').filter((f) => f.endsWith('.js') && f !== 'publication-name.js'), 'v1 scripts');
    const offenders = scripts.filter((f) => JOIN.test(fs.readFileSync(path.join('site/v1', f), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
