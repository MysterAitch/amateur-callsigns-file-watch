import { describe, it, expect } from 'vitest';
import { v1CallsignAnatomyFigure } from './v1-anatomy.ts';
import { ANATOMY_PARTS } from './anatomy.ts';
import { V1_COPY } from '../../../site/v1/copy.js';

// The Anatomy page's diagram and the table of its parts (issue #931), drawn by
// the ONE shared anatomy renderer. These guard that the v1-specific glossary
// anchors are used rather than the v0 ones, that the surface stays isolated from
// the legacy tree, and — the show-the-working rule — that every part whose
// meaning is sourced carries its citation. How it reaches the page is tested in
// src/ci/build-v1-anatomy.test.ts. Test names follow Subject_Scenario_Outcome.

describe('v1 anatomy figure (issue #931)', { tags: ['unit'] }, () => {
  it('AnatomyFigure_PartsACallsignPageAlsoDescribes_AreDescribedInTheSameWords', () => {
    // A reader who follows a callsign page's link to the diagram must not meet
    // a second description of the same part.
    const figure = v1CallsignAnatomyFigure();
    const said = Object.values(V1_COPY.callsign.anatomyParts);
    expect(said).toHaveLength(3);
    for (const words of said) expect(figure).toContain(words);
    expect(figure).not.toContain('this site always means');
  });

  it('AnatomyFigure_KeyTable_NamesItsRolesSoAPhoneLayoutStaysATable', () => {
    // On a phone the page's stylesheet lays each row out as a grid, and a
    // browser may then stop treating the table as one unless it is told.
    const figure = v1CallsignAnatomyFigure();
    const count = (pattern: RegExp) => [...figure.matchAll(pattern)].length;
    expect(count(/<table role="table">/g)).toBe(1);
    expect(count(/<(?:thead|tbody) role="rowgroup">/g)).toBe(2);
    expect(count(/<tr role="row">/g)).toBe(1 + ANATOMY_PARTS.length);
    expect(count(/<th scope="col" role="columnheader">/g)).toBe(5);
    expect(count(/<th scope="row" role="rowheader">/g)).toBe(ANATOMY_PARTS.length);
    expect(count(/<td role="cell">/g)).toBe(4 * ANATOMY_PARTS.length);
    // Nothing in the table is left without one.
    expect(count(/<(?:table|thead|tbody|tr|th|td)(?![^>]*role=)[^>]*>/g)).toBe(0);
  });

  it('AnatomyFigure_GlossaryDeepLinks_UseTheV1AnchorScheme', () => {
    // The v1-specific contribution: a part's glossary link resolves to the v1
    // glossary's stable def-<kebab-key> anchor, not the v0 anchor.
    const figure = v1CallsignAnatomyFigure();
    expect(figure).toContain('glossary.html#def-rsl');
    expect(figure).toContain('glossary.html#def-suffix');
    // The v0 anchors (bare #rsl / #suffix as a glossary href) must not survive.
    expect(figure).not.toContain('glossary.html#rsl"');
    expect(figure).not.toContain('glossary.html#suffix"');
  });

  it('AnatomyFigure_NeverReferencesTheLegacyTree', () => {
    // Strict isolation: the figure embedded on the v1 page points at nothing on
    // the v0 surface (no /v0/, no callsign-structure.html).
    const figure = v1CallsignAnatomyFigure();
    expect(figure).not.toMatch(/(?<![a-z])v0/i);
    expect(figure).not.toContain('callsign-structure.html');
  });

  it('AnatomyFigure_EverySourcedPart_CarriesItsCitationLink', () => {
    // Show the working: no part's sourced meaning is stripped of its citation.
    const figure = v1CallsignAnatomyFigure();
    const citedCount = ANATOMY_PARTS.filter((p) => p.citation !== undefined).length;
    expect(citedCount).toBeGreaterThan(0);
    for (const part of ANATOMY_PARTS) {
      const citation = part.citation;
      if (citation === undefined) continue;
      // The citation is honoured only when both its link and label render — an
      // uncited fact would be a silent omission, which this catches.
      expect(figure, `part "${part.name}" is missing its citation href`).toContain(citation.href);
      expect(figure, `part "${part.name}" is missing its citation label`).toContain(`>${citation.label}</a>`);
    }
  });
});
