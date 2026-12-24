// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { inlineTerm, termCue, provenanceChip, wireTermPopovers } from './glossary.js';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// Glossary popovers dismissed from the keyboard must leave the reader where
// they were. A popover closed with Escape while focus was inside it hides the
// focused element, and the browser then drops focus to the document body, so
// the next Tab restarts from the top of the page. Test names follow
// Subject_Scenario_Outcome.

function mountParagraph(): { term: HTMLDetailsElement, other: HTMLDetailsElement, after: HTMLButtonElement } {
  const p = document.createElement('p');
  const term = termCue('eventTime');
  const other = inlineTerm('vintage');
  const after = document.createElement('button');
  after.textContent = 'next control';
  p.append('Event time', term, ' and a ', other, '.');
  document.body.replaceChildren(p, after);
  wireTermPopovers(document.body);
  return { term, other, after };
}

const pressEscape = (): void => {
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
};

// The three popover forms are built into both the browser pages and the static
// HTML the build stamps, so their serialised form is pinned byte for byte.
describe('glossary popovers - the markup of each form', { tags: ['ui'] }, () => {
  it('InlineTerm_WithItsOwnLabel_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('glossary-inline-term', inlineTerm('vintage', '2024-06-23').outerHTML);
  });

  it('InlineTerm_WithNoLabel_ShowsTheRegistryTermAsItsWord', () => {
    const term = inlineTerm('vintage');
    expect(term.querySelector('summary')?.textContent).toBe(term.querySelector('.pl')?.textContent);
  });

  it('TermCue_ForATermAlreadyWrittenOut_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('glossary-term-cue', termCue('eventTime').outerHTML);
  });

  it('ProvenanceChip_ForADerivedValue_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('glossary-provenance-chip', provenanceChip('derived').outerHTML);
  });
});

describe('glossary popovers - dismissing from the keyboard', { tags: ['ui'] }, () => {
  beforeEach(() => { document.body.replaceChildren(); });

  it('GlossaryPopover_WhenEscapeIsPressedOnItsFullDefinitionLink_ClosesAndReturnsFocusToItsTrigger', () => {
    const { term } = mountParagraph();
    term.open = true;
    const more = term.querySelector<HTMLAnchorElement>('.pop-more');
    more?.focus();
    expect(document.activeElement).toBe(more);
    pressEscape();
    expect(term.open).toBe(false);
    expect(document.activeElement).toBe(term.querySelector('summary'));
  });

  it('GlossaryPopover_WhenEscapeIsPressedOnItsTrigger_ClosesAndKeepsFocusThere', () => {
    const { term } = mountParagraph();
    term.open = true;
    const summary = term.querySelector<HTMLElement>('summary');
    summary?.focus();
    pressEscape();
    expect(term.open).toBe(false);
    expect(document.activeElement).toBe(summary);
  });

  it('GlossaryPopover_WhenEscapeIsPressedWhileFocusIsElsewhere_ClosesWithoutMovingFocus', () => {
    // An open popover the reader has tabbed past: Escape tidies it away but must
    // not pull focus back from wherever the reader now is.
    const { term, after } = mountParagraph();
    term.open = true;
    after.focus();
    pressEscape();
    expect(term.open).toBe(false);
    expect(document.activeElement).toBe(after);
  });

  it('GlossaryPopover_WhenAnotherKeyIsPressed_StaysOpen', () => {
    const { term } = mountParagraph();
    term.open = true;
    term.querySelector<HTMLElement>('summary')?.focus();
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(term.open).toBe(true);
  });
});

// A definition the reader cannot see is not an answer. Measured on the live
// pages at 375 wide: the timeline's and the calendar's first cue opened with
// 178px of its 307px definition off the LEFT of the screen (unscrollable, so
// unreadable), and every citation in a scrubbed readout opened off the right.
// jsdom does no layout, so each case states the rectangles a browser would
// report; the pull request that added this measured the result in browsers.
describe('glossary popovers - staying inside the viewport', { tags: ['ui'] }, () => {
  beforeEach(() => { document.body.replaceChildren(); });
  const setWidth = (vw: number): void => { Object.defineProperty(document.documentElement, 'clientWidth', { value: vw, configurable: true }); };
  afterEach(() => { Reflect.deleteProperty(document.documentElement, 'clientWidth'); });

  // A term at `left` in a viewport `vw` wide, whose popover is `width` wide and
  // hangs from the term's left edge, moved by whatever margin the page gives it.
  function openAt(term: HTMLDetailsElement, left: number, width: number, vw: number): { left: number, right: number } {
    const pop = term.querySelector<HTMLElement>('.pop');
    if (pop === null) throw new Error('the term has no popover');
    setWidth(vw);
    pop.getBoundingClientRect = () => {
      const at = left + (Number.parseFloat(pop.style.marginLeft) || 0);
      return new DOMRect(at, 0, width, 100);
    };
    term.open = true;
    term.dispatchEvent(new Event('toggle'));
    const { left: l, right: r } = pop.getBoundingClientRect();
    return { left: l, right: r };
  }

  // left, width, viewport -> where the popover must end up
  const KNOWN: [string, number, number, number, number][] = [
    ['RoomToTheRight_IsNotMoved', 40, 300, 375, 40],
    ['SpillingRight_IsMovedBackToTheEdge', 120, 307, 375, 60],
    ['SpillingRightOnAWideScreen_IsMovedBackToTheEdge', 955, 352, 1280, 920],
    ['WiderThanTheScreen_KeepsItsStartOnScreen', 120, 400, 375, 8],
    ['HangingOffTheLeft_IsMovedOnScreen', -20, 300, 375, 8],
  ];
  for (const [name, left, width, vw, expected] of KNOWN) {
    it(`GlossaryPopover_${name}`, () => {
      const { term } = mountParagraph();
      expect(openAt(term, left, width, vw).left).toBe(expected);
    });
  }

  it('GlossaryPopover_ReopenedAfterTheScreenWidens_IsMeasuredAfresh', () => {
    const { term } = mountParagraph();
    expect(openAt(term, 120, 307, 375).left).toBe(60);
    term.open = false;
    expect(openAt(term, 120, 307, 1280).left).toBe(120);
  });

  it('GlossaryPopover_OpenWhileTheScreenIsTurned_IsMeasuredAgainWithoutReopening', () => {
    // A margin worked out for the wide screen would hold on the narrow one, and
    // pushed an open definition 181px off the left of a turned phone.
    const { term } = mountParagraph();
    expect(openAt(term, 600, 352, 844).left).toBe(484);
    const pop = term.querySelector<HTMLElement>('.pop');
    if (pop === null) throw new Error('the term has no popover');
    setWidth(390);
    pop.getBoundingClientRect = () => new DOMRect(21 + (Number.parseFloat(pop.style.marginLeft) || 0), 0, 336, 100);
    window.dispatchEvent(new Event('resize'));
    expect(pop.getBoundingClientRect().left).toBe(21);
    expect(term.open).toBe(true);
  });

  it('GlossaryPopover_MovedBack_IsLaidOutAfreshAndLeftShowing', () => {
    // The relayout is what stops WebKit counting the first position as page
    // content; nothing else would notice it going.
    const { term } = mountParagraph();
    const pop = term.querySelector<HTMLElement>('.pop');
    if (pop === null) throw new Error('the term has no popover');
    const displays: string[] = [];
    setWidth(375);
    pop.getBoundingClientRect = () => { displays.push(pop.style.display); return new DOMRect(120, 0, 307, 100); };
    term.open = true;
    term.dispatchEvent(new Event('toggle'));
    expect(displays).toEqual(['', 'none']);
    expect(pop.style.display).toBe('');
  });

  it('GlossaryPopover_WhereLayoutIsUnavailable_OpensWithoutThrowingOrMoving', () => {
    const { term } = mountParagraph();
    setWidth(0);
    term.open = true;
    term.dispatchEvent(new Event('toggle'));
    expect(term.querySelector<HTMLElement>('.pop')?.style.marginLeft).toBe('');
  });

  it('GlossaryPopover_AddedAfterThePageWasWired_IsAsWellMannered', () => {
    // The timeline rebuilds its citations at every scrub, long after wiring.
    const { term, after } = mountParagraph();
    const late = inlineTerm('vintage', '2026-01-14');
    after.before(late);
    term.open = true;
    expect(openAt(late, 245, 308, 375).left).toBe(59);
    expect(term.open).toBe(false);
  });

  it('GlossaryPopover_ATermTheReaderCloses_LeavesTheOthersAlone', () => {
    const { term, other } = mountParagraph();
    other.open = true;
    term.dispatchEvent(new Event('toggle'));
    expect(other.open).toBe(true);
  });

  it('GlossaryPopover_AnUnrelatedDisclosureOpening_LeavesAnOpenDefinitionAlone', () => {
    const { term, after } = mountParagraph();
    const fold = document.createElement('details');
    after.before(fold);
    term.open = true;
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    expect(term.open).toBe(true);
  });
});
