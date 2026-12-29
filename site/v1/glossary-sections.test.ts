// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import {
  GLOSSARY_SECTION_ORDER,
  GLOSSARY_SECTION_REGISTRY,
  GLOSSARY_REGISTRY_KEYS,
  GLOSSARY_GROUPED_KEYS,
  renderGlossarySections,
} from './glossary-sections.js';
import { inlineTerm, glossaryAnchorId } from './glossary.js';
import { V1_COPY } from './copy.js';
import { glossaryPage } from '../../src/ci/build-v1-glossary.ts';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// The v1 glossary page (issue #930): the full-page home for the coined
// vocabulary, rendered from the SINGLE V1_COPY.glossary registry the inline
// popovers also open. These exercise the config-array section registry, the
// registry↔page completeness invariant, and — the load-bearing contract — that
// every popover link-out resolves to a real anchor on this page (and that no
// anchor is orphaned). Test names follow Subject_Scenario_Outcome, and cover the
// non-happy paths: an unregistered section id fails loudly, and a term with no
// page anchor (or an anchor with no term) is caught by the parity guard.

type GlossaryKey = keyof typeof V1_COPY.glossary;

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

// Extract each rendered definition, keyed by its anchor id, from a sections
// container.
function extractGlossaryEntries(scope: ParentNode): Record<string, { term: string; def: string }> {
  const out: Record<string, { term: string; def: string }> = {};
  for (const dt of scope.querySelectorAll('dl.gloss dt')) {
    const id = dt.getAttribute('id') ?? '';
    const dd = dt.nextElementSibling;
    out[id] = { term: norm(dt.textContent), def: norm(dd?.textContent) };
  }
  return out;
}

function renderIntoSections(): HTMLElement {
  const root = document.createElement('div');
  renderGlossarySections(root);
  return root;
}

// The whole page with its definitions written in, as the deploy writes them.
function servedPage(): Document {
  return new DOMParser().parseFromString(glossaryPage(fs.readFileSync('site/v1/glossary.html', 'utf8'), 'the glossary page'), 'text/html');
}

describe('v1 glossary page sections', { tags: ['ui'] }, () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('GlossaryPage_EachGroupLabel_IsAHeadingOneLevelBelowThePageTitle', () => {
    // A heading-list reader gets an outline of the groups.
    const labels = [...servedPage().querySelectorAll('#sections .lbl')];
    expect(labels.length).toBe(GLOSSARY_SECTION_ORDER.length);
    expect(labels.map((l) => l.tagName)).toEqual(labels.map(() => 'H2'));
  });

  it('GlossaryPage_EveryTerm_StartsWithACapital', () => {
    // Each term heads its own entry, so it is written as a heading is.
    const terms = Object.values(extractGlossaryEntries(renderIntoSections())).map((e) => e.term);
    expect(terms.length).toBeGreaterThan(20);
    expect(terms.filter((t) => !/^\p{Lu}/u.test(t))).toEqual([]);
  });

  it('GlossaryPage_NowThatNoPageDrawsTheDial_ExplainsItsTermsWithoutIt', () => {
    // The terms for the two kinds of date outlived the year-axis dial they were
    // first written for, and went on pointing readers at its scales and pips.
    const doc = servedPage();
    expect(doc.querySelectorAll('main dd').length).toBeGreaterThan(20);
    const description = doc.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';
    const words = `${description} ${doc.querySelector('main')?.textContent ?? ''}`;
    expect(words.match(/\b(dials?|pips?|scales?|two[- ]clocks?|instruments?|popovers?|#anchor)\b/gi) ?? []).toEqual([]);
  });

  it('GlossaryPage_EveryDefinition_ExplainsATermWithoutTheProjectsPrivateWords', () => {
    // A definition written in the project's own shorthand sends a reader off to
    // look up a second word that no entry defines.
    const privateWords = /\b(the mirror|licence-chain|community tier|framing fact|series-level|corroborated)\b/i;
    const using = Object.values(V1_COPY.glossary).filter((entry) => privateWords.test(entry.def)).map((entry) => entry.term);
    expect(using).toEqual([]);
  });

  it('GlossarySectionOrder_EveryId_HasARegistryEntryAndViceVersa', () => {
    expect(Object.keys(GLOSSARY_SECTION_REGISTRY).sort()).toEqual([...GLOSSARY_SECTION_ORDER].sort());
  });

  it('GlossaryGroups_CoverTheCoinedRegistry_ExactlyOnce', () => {
    // Completeness invariant: every coined term is placed on the page exactly
    // once, and no group lists a term absent from the registry. A term added to
    // V1_COPY.glossary with no group would fail here rather than silently miss.
    expect([...GLOSSARY_GROUPED_KEYS].sort()).toEqual([...GLOSSARY_REGISTRY_KEYS].sort());
    expect(new Set(GLOSSARY_GROUPED_KEYS).size).toBe(GLOSSARY_GROUPED_KEYS.length);
    expect(GLOSSARY_REGISTRY_KEYS.sort()).toEqual((Object.keys(V1_COPY.glossary) as GlossaryKey[]).sort());
  });

  it('RenderGlossarySections_InOrder_MountsOneDataSectionPerEntry', () => {
    const root = renderIntoSections();
    const sections = [...root.querySelectorAll('section[data-section]')];
    expect(sections.map(s => s.getAttribute('data-section'))).toEqual([...GLOSSARY_SECTION_ORDER]);
  });

  it('RenderGlossarySections_UnregisteredId_ThrowsRatherThanEmitAGap', () => {
    const root = document.createElement('div');
    expect(() => renderGlossarySections(root, ['not-a-section'])).toThrow(/no registered section/);
  });

  it('RenderGlossarySections_EveryBodySection_SitsOnALegibilityPanel', () => {
    // The round-3 backing-surface rule: no body content sits bare on the ground.
    const root = renderIntoSections();
    const sections = [...root.querySelectorAll('section[data-section]')];
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      expect(section.querySelector('.surface'), `section "${section.getAttribute('data-section')}" must sit on a panel`).not.toBeNull();
    }
  });

  it('RenderGlossarySections_EveryCoinedTerm_RendersUnderItsStableAnchorWithItsRegistryDefinition', () => {
    const entries = extractGlossaryEntries(renderIntoSections());
    for (const key of GLOSSARY_REGISTRY_KEYS) {
      const anchor = glossaryAnchorId(key);
      expect(entries[anchor], `term "${key}" is missing its anchor #${anchor} on the page`).toBeDefined();
      expect(entries[anchor].term).toBe(V1_COPY.glossary[key].term);
      expect(entries[anchor].def).toBe(norm(V1_COPY.glossary[key].def));
    }
  });
});

describe('v1 glossary - the sources of a definition', { tags: ['ui'] }, () => {
  // What the served page has under a term, up to the next one.
  const under = (key: GlossaryKey): Element[] => {
    const found: Element[] = [];
    let next = servedPage().querySelector(`#${glossaryAnchorId(key)}`)?.nextElementSibling ?? null;
    for (; next?.tagName === 'DD'; next = next.nextElementSibling) found.push(next);
    return found;
  };
  const sourcesOf = (key: GlossaryKey) => under(key).filter((dd) => dd.matches('.gloss-sources'))
    .flatMap((dd) => [...dd.querySelectorAll('li a')].map((a) => [a.textContent, a.getAttribute('href')]));

  it('GlossaryPage_ADefinitionWithMoreToSay_SaysItThereAndNotInThePopover', () => {
    const { def, more } = V1_COPY.glossary.statusReserved;
    expect(under('statusReserved').slice(0, 2).map((dd) => dd.textContent)).toEqual([def, more]);
    expect(inlineTerm('statusReserved').textContent).toContain(def);
    expect(inlineTerm('statusReserved').textContent).not.toContain(more);
  });

  it('GlossaryPage_ADefinitionThatRestsOnASource_LinksToItUnderTheDefinition', () => {
    expect(sourcesOf('statusReserved')).toEqual([
      ['Ofcom’s reply of 6 September 2019', 'https://www.whatdotheyknow.com/request/issued_and_available_uk_amateur'],
      ['Ofcom’s reply of 5 December 2023', 'https://www.whatdotheyknow.com/request/callsign_allocation_data'],
      ['Ofcom’s amateur radio guidance, 14 October 2025, sections 5.4.2 and 5.6', 'https://www.ofcom.org.uk/siteassets/resources/documents/manage-your-licence/amateur/amateur_radio_licence_guidance_for_licensees.pdf'],
    ]);
  });

  it('GlossaryPage_TheEntriesThatStateSomethingAboutTheRegister_LinkToWhereItComesFrom', () => {
    expect(sourcesOf('carriedOrigin')).toEqual([
      ['Ofcom’s letter of 22 December 2017 on re-issued callsigns', 'https://webarchive.nationalarchives.gov.uk/ukgwa/20200410122042id_/https://www.ofcom.org.uk/__data/assets/pdf_file/0019/109027/foi-re-issue-amateur-radio-call-signs.pdf'],
    ]);
    expect(sourcesOf('pre1977')).toEqual([['The OARC wiki’s page on UK callsigns', 'https://wiki.oarc.uk/uk-callsigns']]);
  });

  it('GlossaryMassUpdate_TheEpisodesItSpeaksOf_AreThoseTheReportFinds', () => {
    // The report is regenerated from every list held and compared byte for
    // byte, so what it finds is current. Each episode is told by one list.
    const report = fs.readFileSync('reports/event-time-coherency.md', 'utf8');
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const row = (kind: string, list: string) => new RegExp(`\\| \`${kind}\` \\| opendata \\| \`${list}\` .*→ \\S+ \\| ([\\d,]+) \\| ([\\d,]+) \\|`).exec(report)?.slice(1);
    const { more } = V1_COPY.glossary.massUpdateEpisode;

    const episodes = [...report.matchAll(/^### Episode \d+: (\S+) → (\S+)$/gm)].map(([, from, to]) => [day(String(from)), day(String(to))]);
    expect(episodes).toEqual([['23 July 2016', '12 August 2016'], ['11 October 2025', '30 October 2025']]);
    expect(more).toContain('We have found two');
    expect(more).toContain('from 23 July to 12 August 2016');
    expect(more).toContain('from 11 to 30 October 2025');

    const [created, ofCreated] = row('record-created', '2025-04-08') ?? [];
    expect(more).toContain(`In Ofcom’s list of 8 April 2025, ${created} of the ${ofCreated} records with a creation date`);
    const [changed, ofChanged] = row('licence-version-last-modified', '2025-11-11') ?? [];
    expect(more).toContain(`In its list of 11 November 2025, ${changed} of the ${ofChanged} records with a date for when the licence version was last changed`);
  });

  it('GlossaryPage_ADefinitionThatOnlySaysWhatAWordMeansHere_HasNoSources', () => {
    expect(sourcesOf('sighting')).toEqual([]);
  });
});

describe('v1 glossary popover link-outs resolve (issue #930)', { tags: ['ui'] }, () => {
  it('GlossaryAnchorId_ForACamelCaseKey_IsAStableKebabAnchor', () => {
    expect(glossaryAnchorId('eventTime')).toBe('def-event-time');
    expect(glossaryAnchorId('carriedOrigin')).toBe('def-carried-origin');
    expect(glossaryAnchorId('sighting')).toBe('def-sighting');
  });

  it('EveryPopover_ForEveryTerm_LinksToTheTermsFullDefinitionOnTheGlossaryPage', () => {
    // The load-bearing contract: the popover carries the definition inline AND a
    // link out to its permanent anchor, using the copy-registry label — never a
    // dead end that stops short.
    for (const key of GLOSSARY_REGISTRY_KEYS) {
      const more = inlineTerm(key).querySelector('.pop-more');
      expect(more, `popover for "${key}" has no link-out`).not.toBeNull();
      expect(more?.textContent).toBe(V1_COPY.glossaryPage.popMore);
      expect(more?.getAttribute('href')).toBe(`glossary.html#${glossaryAnchorId(key)}`);
    }
  });

  it('PopoverLinkOuts_AndPageAnchors_AreInExactCorrespondence', () => {
    // Both non-happy directions at once: a popover term with no page anchor, and a
    // page anchor no popover points at, each fail. The two sets must be identical.
    const pageAnchors = new Set(Object.keys(extractGlossaryEntries(renderIntoSections())));
    const popoverTargets = new Set(
      GLOSSARY_REGISTRY_KEYS.map((key) => {
        const href = inlineTerm(key).querySelector('.pop-more')?.getAttribute('href') ?? '';
        return href.replace('glossary.html#', '');
      }),
    );
    expect([...popoverTargets].sort()).toEqual([...pageAnchors].sort());
    // No empty/blank anchor ever ships (an unnamed term would be unreachable).
    expect(pageAnchors.has('')).toBe(false);
  });
});

describe('v1 glossary page - the markup of a group', { tags: ['ui'] }, () => {
  it('GlossaryGroup_AsRendered_IsByteForByteItsPinnedMarkup', () => {
    // One group stands for the page: every group is built by the same mount,
    // and pinning all of them would tie this file to every definition's wording.
    const root = document.createElement('div');
    renderGlossarySections(root, ['what-the-record-holds']);
    expectPinnedMarkup('glossary-page-group', root.innerHTML);
  });
});
