// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { el, serialise, REFUSED_ELEMENTS } from './el.js';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

// Guard symmetry (issue #966; ADR 0022). el() refuses some elements when asked
// to BUILD them, and serialise() refuses a tree that HOLDS one - the second
// layer exists because a node can reach a tree without passing through el().
// The two layers are only worth having if they refuse the same elements: one
// refused at construction but not at serialisation is a hole exactly where the
// defence in depth was meant to be. Both layers read one private table in
// el.js; the exported set is that table's union, read by neither layer and
// published so that these tests can hold each layer to it tag by tag - the
// property asserted rather than read off the source.
//
// What is compared is el(tag) against serialise(): the TAG el() is asked to
// build. el() does not inspect a prebuilt node handed to it as a child, so
// nothing here says the two layers agree about children. The elements made
// outside el() below carry unprefixed names.

const FOREIGN_NAMESPACES: Readonly<Record<string, string>> = {
  svg: 'http://www.w3.org/2000/svg',
  math: 'http://www.w3.org/1998/Math/MathML',
};

/** An element of this tag made WITHOUT el(), as other code could make one. */
function madeOutsideEl(tag: string): Element {
  const namespace = FOREIGN_NAMESPACES[tag];
  return namespace === undefined ? document.createElement(tag) : document.createElementNS(namespace, tag);
}

const throws = (action: () => unknown): boolean => {
  try {
    action();
    return false;
  } catch {
    return true;
  }
};

/** Where a tag is refused: by construction, and by serialisation at each depth. */
function refusedAt(tag: string): { construction: boolean; asRoot: boolean; asChild: boolean; asDescendant: boolean } {
  return {
    construction: throws(() => el(tag)),
    asRoot: throws(() => serialise(madeOutsideEl(tag))),
    asChild: throws(() => {
      const host = el('div', null, 'x');
      host.appendChild(madeOutsideEl(tag));
      serialise(host);
    }),
    asDescendant: throws(() => {
      const inner = el('div', null, 'x');
      const host = el('div', null, el('section', null, inner));
      inner.appendChild(madeOutsideEl(tag));
      serialise(host);
    }),
  };
}

const EVERYWHERE = { construction: true, asRoot: true, asChild: true, asDescendant: true };
const NOWHERE = { construction: false, asRoot: false, asChild: false, asDescendant: false };

// Ordinary elements the v1 surface builds. None may be refused by either layer.
const PERMITTED_SAMPLE = [
  'a', 'b', 'button', 'dd', 'details', 'div', 'dl', 'dt', 'figure', 'footer', 'form', 'h1', 'h2',
  'header', 'label', 'li', 'nav', 'ol', 'p', 'section', 'small', 'span', 'summary', 'table', 'tbody',
  'td', 'th', 'thead', 'tr', 'ul',
];

describe('v1 el() foundation - construction and serialisation refuse the same elements', { tags: ['ui'] }, () => {
  it('RefusedElements_AsExported_AreExactlyTheThirteenTagsRefusedEverywhere', () => {
    // Symmetry alone cannot notice a category dropped from BOTH layers at once,
    // so the membership is stated here: shrinking it has to be done on purpose.
    // It was fourteen until svg left on purpose: a drawing is no longer refused
    // everywhere, but built and checked in its own context (el.svg.test.ts),
    // where el('svg') is still refused and so is every drawing out of place.
    expect([...REFUSED_ELEMENTS].sort()).toEqual([
      'base', 'embed', 'iframe', 'math', 'noembed', 'noframes', 'noscript', 'object',
      'plaintext', 'script', 'style', 'template', 'xmp',
    ]);
  });

  it('EveryRefusedElement_WhenBuiltOrSmuggledAtAnyDepth_IsRefusedByBothLayers', () => {
    for (const tag of assertNonEmpty([...REFUSED_ELEMENTS], 'refused elements')) {
      expect(refusedAt(tag), tag).toEqual(EVERYWHERE);
    }
  });

  it('EveryRefusedElement_WhenRefused_IsNamedInTheMessageOfBothLayers', () => {
    for (const tag of assertNonEmpty([...REFUSED_ELEMENTS], 'refused elements')) {
      expect(() => el(tag), tag).toThrow(`<${tag}>`);
      expect(() => serialise(madeOutsideEl(tag)), tag).toThrow(`<${tag}>`);
    }
  });

  it('EveryRefusedElement_GivenChildrenOrAttributes_IsStillRefusedAtConstruction', () => {
    for (const tag of assertNonEmpty([...REFUSED_ELEMENTS], 'refused elements')) {
      expect(() => el(tag, null, 'text'), tag).toThrow(`<${tag}>`);
      expect(() => el(tag, { class: 'x' }, el('b', null, 'child')), tag).toThrow(`<${tag}>`);
    }
  });

  it('OrdinaryElements_WhenBuiltOrSmuggledAtAnyDepth_AreRefusedByNeitherLayer', () => {
    // The other half of the same property, and the proof that refusedAt() can
    // tell the difference: were it to report every tag as refused, this fails.
    for (const tag of assertNonEmpty(PERMITTED_SAMPLE, 'permitted sample')) {
      expect(REFUSED_ELEMENTS.has(tag), tag).toBe(false);
      expect(refusedAt(tag), tag).toEqual(NOWHERE);
    }
  });

  it('RefusedElements_SpelledInUpperCase_AreNotBuiltEither', () => {
    // An HTML document lower-cases tag names, so an upper-case spelling must not
    // be a way past a set of lower-case names.
    for (const tag of assertNonEmpty([...REFUSED_ELEMENTS], 'refused elements')) {
      expect(() => el(tag.toUpperCase()), tag).toThrow();
      const host = el('div', null, 'x');
      host.appendChild(document.createElement(tag.toUpperCase()));
      expect(() => serialise(host), tag).toThrow();
    }
  });
});

describe('v1 el() foundation - a serialisable tree holds elements and text only', { tags: ['ui'] }, () => {
  const xml = (): Document => new DOMParser().parseFromString('<r/>', 'application/xml');
  const holding = (node: Node): HTMLElement => {
    const host = el('div', null, 'x');
    host.appendChild(node);
    return host;
  };

  it('Serialise_GivenElementAndTextChildren_SerialisesThem', () => {
    expect(serialise(holding(document.createElement('span')))).toBe('<div>x<span></span></div>');
    expect(serialise(holding(document.createTextNode('<b>')))).toBe('<div>x&lt;b&gt;</div>');
    expect(serialise(holding(document.createTextNode('')))).toBe('<div>x</div>');
  });

  it('Serialise_GivenAnyOtherKindOfNode_RefusesTheTree', () => {
    const others: ReadonlyArray<[string, Node]> = [
      ['comment', document.createComment('c')],
      ['processing instruction', xml().createProcessingInstruction('x', 'y')],
      ['CDATA section', xml().createCDATASection('z')],
    ];
    for (const [kind, node] of assertNonEmpty(others, 'non-element, non-text nodes')) {
      expect(() => serialise(holding(node)), kind).toThrow(/non-element, non-text node/);
    }
  });

  it('Serialise_GivenAFragmentOfElements_TakesItsChildrenAndSerialisesThem', () => {
    // A fragment is never itself a child: appending one moves its children in.
    const fragment = document.createDocumentFragment();
    fragment.appendChild(document.createElement('span'));
    expect(serialise(holding(fragment))).toBe('<div>x<span></span></div>');
  });

  it('Serialise_GivenAFragmentCarryingAComment_RefusesTheTree', () => {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(document.createComment('c'));
    expect(() => serialise(holding(fragment))).toThrow(/non-element, non-text node/);
  });

  it('Serialise_GivenARootThatIsNotAnElement_RefusesIt', () => {
    for (const root of [document.createTextNode('x'), document.createComment('x')]) {
      expect(() => serialise(root as unknown as Element)).toThrow(/expected an el\(\)-built element/);
    }
  });
});
