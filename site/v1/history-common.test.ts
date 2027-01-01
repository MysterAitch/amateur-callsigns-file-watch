// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  calmNote,
  ledeWithCue,
  assertedByFold,
  caveatLinks,
  explainer,
} from './history-common.js';
import { V1_COPY } from './copy.js';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// The helpers the two history journeys share. Every one of them places
// manifest-derived text - dataset titles, archive keys, caveat labels and
// glosses - into the page, so what they emit is pinned byte for byte: the
// history pages are stamped into served HTML at build time, where a changed
// byte is a changed page.

const DATASETS = [
  { key: 'ofcom-2024-06-23', vintage: '2024-06-23', title: 'Amateur register (23 June 2024)' },
  { key: 'wdtk-498906', vintage: '', title: 'FOI 498906 - reciprocal licences' },
  { key: '', vintage: '', title: 'A source with no archive key' },
];

const CAVEATS = [
  { id: 'earliest-surviving', label: 'earliest surviving date', gloss: 'The earliest start surviving in the asserting vintage.' },
  { id: 'availability-trap', label: 'absence of evidence is non-observation', gloss: 'A quiet day is non-observation.' },
];

describe('v1 history - shared helpers as served', { tags: ['ui'] }, () => {
  it('CalmNote_GivenText_IsOneNoteParagraph', () => {
    expectPinnedMarkup('history-calm-note', calmNote('The record could not be loaded.').outerHTML);
  });

  it('CalmNote_GivenEmptyText_IsAnEmptyNoteParagraph', () => {
    expect(calmNote('').outerHTML).toBe('<p class="note hx-note"></p>');
  });

  it('LedeWithCue_GivenLedeText_CarriesTheEventTimeDefinitionInsideTheLede', () => {
    const lede = ledeWithCue('What the record states happened, by date.');
    expect(lede.querySelector('details')).not.toBeNull();
    expectPinnedMarkup('history-lede-with-cue', lede.outerHTML);
  });

  it('AssertedByFold_GivenDatedUndatedAndKeylessSources_ListsEachWithItsOwnTooltipRule', () => {
    const fold = assertedByFold(DATASETS, 'given in {count} {files}');
    const items = [...fold.querySelectorAll('li')];
    expect(items.map(li => li.getAttribute('title'))).toEqual(['ofcom-2024-06-23', 'wdtk-498906', null]);
    expectPinnedMarkup('history-asserted-by-fold', fold.outerHTML);
  });

  it('AssertedByFold_GivenOneSource_SaysFileInTheSingular', () => {
    const fold = assertedByFold(DATASETS.slice(1, 2), 'given in {count} {files}');
    expect(fold.querySelector('summary')?.textContent).toBe('given in 1 Ofcom publication');
  });

  it('AssertedByFold_GivenNoSources_IsAnEmptyListRatherThanAbsent', () => {
    expect(assertedByFold([], '{count} {files}').outerHTML)
      .toBe('<details class="evt-assert"><summary>0 Ofcom publications</summary><ul></ul></details>');
  });

  it('CaveatLinks_GivenAKnownAndAnUnknownCaveat_LinksBothAndFlagsTheGap', () => {
    const legend = new Map(CAVEATS.map(c => [c.id, c]));
    const span = caveatLinks(['earliest-surviving', 'not-in-legend'], legend, '#reading-these-dates', 'Caveats: ');
    if (span === null) throw new Error('two caveat ids rendered no caveat links');
    expect([...span.querySelectorAll('a')].map(a => a.textContent)).toEqual(['earliest surviving date', 'not in legend']);
    // A caveat the page explains leads to its own note. One it does not explain
    // has no note to lead to, so it leads to the fold the notes are in.
    expect([...span.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['#reading-these-dates-earliest-surviving', '#reading-these-dates']);
    expectPinnedMarkup('history-caveat-links', span.outerHTML);
  });

  it('CaveatLinks_GivenNoCaveats_RendersNothing', () => {
    expect(caveatLinks([], new Map(), '#reading-these-dates', 'Caveats: ')).toBeNull();
  });

  it('Explainer_GivenCaveatsAndBackground_ListsEachCaveatUnderItsOwnAnchorThenTheBackground', () => {
    const fold = explainer('reading-these-dates', 'Reading these dates', 'Each date is a claim.', CAVEATS, ['Background that no caveat covers.']);
    expect([...fold.querySelectorAll('li')].map(li => li.id)).toEqual(['reading-these-dates-earliest-surviving', 'reading-these-dates-availability-trap', '']);
    expectPinnedMarkup('history-explainer', fold.outerHTML);
  });

  it('Explainer_WhereACaveatNamesItsSource_LinksToTheSourceInTheSentence', () => {
    // The words are the site's own, so this holds of what a reader is shown.
    const caveat = { id: 'pre-1977', ...V1_COPY.history.caveats['pre-1977'] };
    const note = explainer('reading-these-dates', 'Reading these dates', 'Each date is a claim.', [caveat]).querySelector('#reading-these-dates-pre-1977');
    const [source] = note?.querySelectorAll(':scope > a') ?? [];
    expect(source?.textContent).toBe('OARC community wiki');
    expect(source?.getAttribute('href')).toBe('https://wiki.oarc.uk/uk-callsigns');
    expect(note?.textContent).toContain(caveat.gloss);
  });

  it('Explainer_GivenNoCaveatsAndNoBackground_KeepsItsLeadAndAnEmptyList', () => {
    expect(explainer('x', 'Label', 'Lead.', []).outerHTML)
      .toBe('<details class="hx-explainer" id="x"><summary>Label</summary><div class="b"><p class="note">Lead.</p><ul></ul></div></details>');
  });
});
