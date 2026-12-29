// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { el, svgEl, serialise, SVG_ELEMENTS } from './el.js';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

// The drawing context of the v1 render primitive (ADR 0022, "SVG / foreign
// content handled in its own context"). A drawing is GEOMETRY ONLY: a short
// list of shape elements, a short list of attributes whose values are numbers
// or path data, and one text-bearing element. Every input below is built to
// break that, with its expected outcome stated beside it. Where a drawing is
// accepted it is serialised, RE-PARSED and compared as a tree, never as a
// string, because a drawing that survives construction but reparses into
// something else is the hazard a build-time render carries; where it is
// refused, the test names the layer that must refuse it.

const SVG_NS = 'http://www.w3.org/2000/svg';
const HTML_NS = 'http://www.w3.org/1999/xhtml';

/** Serialise, parse back as a browser would, and return the reparsed root. */
function roundTrip(node: Element): Element {
  const root = new DOMParser().parseFromString(serialise(node), 'text/html').body.firstElementChild;
  if (root === null) throw new Error('the serialised drawing parsed to nothing');
  return root;
}

/**
 * A tree as nested [namespace, localName, attributes, children | text]. Runs of
 * text are joined: two text nodes built side by side parse back as one, which
 * is the same content.
 */
function shape(node: Element): unknown {
  const children: unknown[] = [];
  for (const child of node.childNodes) {
    const last = children[children.length - 1];
    if (child.nodeType !== 3) children.push(shape(child as Element));
    else if (typeof last === 'string') children[children.length - 1] = last + (child.textContent ?? '');
    else children.push(child.textContent ?? '');
  }
  return [node.namespaceURI, node.localName, [...node.attributes].map((a) => [a.name, a.value]).sort(), children];
}

const chart = (): Element => el('div', { class: 'plot' },
  svgEl('svg', { viewBox: '0 0 100 40', preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Three years' },
    svgEl('g', { class: 'bars' },
      svgEl('rect', { x: 0, y: 10, width: 9.5, height: 30, class: 'bar' }),
      svgEl('rect', { x: 10, y: 0, width: 9.5, height: 40, class: 'bar key' })),
    svgEl('line', { x1: 0, y1: 40, x2: 100, y2: 40 }),
    svgEl('polyline', { points: '0,10 10,0 20,5.25' }),
    svgEl('path', { d: 'M0,10L10,0L20,5.25' }),
    svgEl('circle', { cx: 20, cy: 5.25, r: 1.5 }),
    svgEl('text', { x: 20, y: 5, 'text-anchor': 'end' }, '2020: ', 4449)));

describe('v1 el() foundation - drawings', { tags: ['ui'] }, () => {
  it('SvgEl_ForADrawingElement_BuildsItInTheSvgNamespaceWithItsAttributesAsWritten', () => {
    const svg = svgEl('svg', { viewBox: '0 0 10 10', preserveAspectRatio: 'none' });
    expect(svg.namespaceURI).toBe(SVG_NS);
    expect(svg.localName).toBe('svg');
    // Case matters in a drawing: viewbox is not viewBox.
    expect(svg.getAttribute('viewBox')).toBe('0 0 10 10');
    expect(svg.getAttribute('preserveAspectRatio')).toBe('none');
  });

  it('Drawing_SerialisedAndParsedBack_IsTheTreeThatWasBuilt', () => {
    const built = chart();
    expect(shape(roundTrip(built))).toEqual(shape(built));
  });

  it('Drawing_InsideAnHtmlElement_SerialisesWhereTheHtmlPathAloneStillRefusesEveryDrawingName', () => {
    expect(() => serialise(chart())).not.toThrow();
    for (const tag of assertNonEmpty([...SVG_ELEMENTS], 'drawing elements')) {
      expect(() => el(tag), tag).toThrow(/^el\(\): .*svgEl/);
    }
    expect(() => el('math')).toThrow(/foreign content/);
  });

  it('Drawing_WithNegativeAndFractionalGeometry_SerialisesAndParsesBackUnchanged', () => {
    const built = el('div', null, svgEl('svg', { viewBox: '-10 -5.5 100 40' },
      svgEl('line', { x1: -10, y1: -0.25, x2: 90, y2: 34.5 }),
      svgEl('path', { d: 'M-10,-5.5 L0,0 A5,5 0 0 1 10,10 Z' })));
    expect(shape(roundTrip(built))).toEqual(shape(built));
  });

  it('Drawing_AsTheWholeTreeHandedToSerialise_IsAccepted', () => {
    expect(() => serialise(svgEl('svg', { viewBox: '0 0 1 1' }, svgEl('rect', { x: 0 })))).not.toThrow();
  });

  it('SvgEl_ForANumberJavaScriptWritesInExponentForm_RefusesSoTheCallerMustRound', () => {
    // The residue of ordinary arithmetic: 0.1 * 3 - 0.3 is written 5.55e-17.
    expect(String(0.1 * 3 - 0.3)).toContain('e-');
    expect(() => svgEl('rect', { x: 0.1 * 3 - 0.3 })).toThrow(/^svgEl\(\)/);
    expect(() => svgEl('rect', { x: 1e21 })).toThrow(/^svgEl\(\)/);
    expect(() => svgEl('polyline', { points: `0,0 1,${String(1e-7)}` })).toThrow(/^svgEl\(\)/);
    expect(() => svgEl('rect', { x: Number((0.1 * 3 - 0.3).toFixed(3)) })).not.toThrow();
  });

  it('SvgEl_ForAValueWithALineBreakOrControlCharacterAtEitherEnd_Refuses', () => {
    const edges = ['\n', '\r', '\u2028', '\u0000'];
    for (const edge of edges) {
      for (const [tag, name, value] of [['rect', 'x', '1'], ['svg', 'viewBox', '0 0 1 1'], ['path', 'd', 'M0,0'], ['g', 'class', 'bars'], ['svg', 'role', 'img']] as const) {
        expect(() => svgEl(tag, { [name]: `${value}${edge}` }), `${name} + trailing ${JSON.stringify(edge)}`).toThrow(/^svgEl\(\)/);
        expect(() => svgEl(tag, { [name]: `${edge}${value}` }), `${name} + leading ${JSON.stringify(edge)}`).toThrow(/^svgEl\(\)/);
      }
    }
  });

  it('SvgEl_ForAClassThatIsNotPlainLowercaseNames_Refuses', () => {
    for (const value of ['Bars', 'a_b', 'a  b', ' a', 'a;b', '1a', 'a:b']) {
      expect(() => svgEl('g', { class: value }), value).toThrow(/^svgEl\(\)/);
    }
    expect(() => svgEl('g', { class: 'hx-col key' })).not.toThrow();
  });

  it('SvgElements_AsExported_AreExactlyTheEightGeometryElements', () => {
    // Stated here so that widening the list is done on purpose: nothing that
    // runs script, loads a resource, links, animates or holds HTML is on it.
    expect([...SVG_ELEMENTS].sort()).toEqual(['circle', 'g', 'line', 'path', 'polyline', 'rect', 'svg', 'text']);
  });

  it('SvgEl_ForAnElementOffTheList_Refuses', () => {
    const refused = ['script', 'style', 'a', 'use', 'image', 'foreignObject', 'foreignobject', 'animate', 'set',
      'title', 'desc', 'defs', 'pattern', 'filter', 'mask', 'clipPath', 'marker', 'symbol', 'tspan', 'textPath', 'div', 'SVG'];
    for (const tag of assertNonEmpty(refused, 'refused drawing elements')) {
      expect(() => svgEl(tag), tag).toThrow(/svgEl\(\)/);
    }
  });

  it('SvgEl_ForAnAttributeOffTheList_Refuses', () => {
    const refused = ['href', 'xlink:href', 'onload', 'onclick', 'ONLOAD', 'style', 'transform', 'fill', 'stroke', 'filter',
      'mask', 'clip-path', 'marker-end', 'src', 'id', 'viewbox', 'xmlns', 'xmlns:xlink', 'data-x', 'tabindex'];
    for (const name of assertNonEmpty(refused, 'refused drawing attributes')) {
      expect(() => svgEl('rect', { [name]: '1' }), name).toThrow(/svgEl\(\)/);
    }
  });

  it('SvgEl_ForAGeometryValueThatIsNotANumberOrPathData_Refuses', () => {
    const hostile: [string, string, string][] = [
      ['rect', 'width', 'url(#x)'],
      ['rect', 'x', 'javascript:alert(1)'],
      ['rect', 'height', '10" onload="alert(1)'],
      ['path', 'd', 'M0,0 url(http://example.test/)'],
      ['path', 'd', 'M0,0<script>'],
      ['polyline', 'points', '0,0 &#106;'],
      ['svg', 'viewBox', '0 0 10 10;'],
      ['svg', 'preserveAspectRatio', 'none" onload="x'],
      ['text', 'text-anchor', 'end;x'],
      ['svg', 'role', 'img" onload="x'],
      ['g', 'class', 'a"><script>'],
    ];
    for (const [tag, name, value] of assertNonEmpty(hostile, 'hostile geometry values')) {
      expect(() => svgEl(tag, { [name]: value }), `${tag} ${name}=${value}`).toThrow(/svgEl\(\)/);
    }
  });

  it('SvgEl_ForANumberThatIsNotFinite_RefusesRatherThanWritingNaNIntoTheDrawing', () => {
    expect(() => svgEl('rect', { height: Number.NaN })).toThrow(/svgEl\(\)/);
    expect(() => svgEl('rect', { height: Number.POSITIVE_INFINITY })).toThrow(/svgEl\(\)/);
  });

  it('SvgEl_GivenTextOutsideATextElement_Refuses', () => {
    expect(() => svgEl('g', null, 'loose text')).toThrow(/svgEl\(\)/);
    expect(() => svgEl('svg', null, 'loose text')).toThrow(/svgEl\(\)/);
    expect(() => svgEl('rect', null, 'x')).toThrow(/svgEl\(\)/);
  });

  it('SvgEl_GivenAnElementInsideATextElement_Refuses', () => {
    expect(() => svgEl('text', null, svgEl('g'))).toThrow(/svgEl\(\)/);
    expect(() => svgEl('text', null, el('b', null, 'x'))).toThrow(/svgEl\(\)/);
  });

  it('SvgEl_GivenAnHtmlElementAsAChild_Refuses', () => {
    // An HTML start tag inside a drawing makes the parser LEAVE the drawing on
    // reparse, so the element and everything after it land outside it.
    expect(() => svgEl('g', null, el('div', null, 'x'))).toThrow(/svgEl\(\)/);
    expect(() => svgEl('svg', null, el('p', null, 'x'))).toThrow(/svgEl\(\)/);
  });

  it('SvgEl_GivenANestedDrawingRoot_Refuses', () => {
    expect(() => svgEl('g', null, svgEl('svg'))).toThrow(/svgEl\(\)/);
  });

  it('El_GivenADrawingPartThatIsNotTheRoot_Refuses', () => {
    // A <rect> directly inside HTML reparses as an unknown HTML element.
    const part = svgEl('rect', { x: 0 });
    expect(() => el('div', null, part)).toThrow(/^el\(\): refusing the drawing part <rect>/);
    expect(() => el('div', null, svgEl('svg'))).not.toThrow();
  });

  it('El_GivenAnElementFromNoNamespaceOrAnotherOne_Refuses', () => {
    expect(() => el('div', null, document.createElementNS(null, 'div'))).toThrow(/^el\(\): refusing/);
    expect(() => el('div', null, document.createElementNS('http://www.w3.org/1998/Math/MathML', 'mi'))).toThrow(/^el\(\): refusing/);
  });

  it('El_GivenADrawingInsideAParagraph_AcceptsItBecauseItDoesNotEndTheParagraph', () => {
    const p = el('p', null, 'before ', svgEl('svg', { viewBox: '0 0 1 1' }), ' after');
    expect(shape(roundTrip(p))).toEqual(shape(p));
  });
});

describe('v1 el() foundation - a drawing reached without the builder', { tags: ['ui'] }, () => {
  const smuggle = (mutate: (svg: Element) => void): Element => {
    const svg = svgEl('svg', { viewBox: '0 0 10 10' }, svgEl('g', null, svgEl('rect', { x: 1 })));
    mutate(svg);
    return el('div', null, svg);
  };

  it('Serialise_HtmlNamespaceElementNamedSvg_Refused', () => {
    const host = el('div', null, 'x');
    host.appendChild(document.createElement('svg'));
    expect(() => serialise(host)).toThrow(/serialise\(\)/);
  });

  it('Serialise_HtmlNamespaceElementNamedLikeADrawingPart_Refused', () => {
    for (const tag of ['path', 'rect', 'g', 'circle']) {
      const host = el('div', null, 'x');
      host.appendChild(document.createElement(tag));
      expect(() => serialise(host), tag).toThrow(/serialise\(\)/);
    }
  });

  it('Serialise_DrawingPartOutsideADrawing_Refused', () => {
    const host = el('div', null, 'x');
    host.appendChild(document.createElementNS(SVG_NS, 'rect'));
    expect(() => serialise(host)).toThrow(/serialise\(\)/);
  });

  it('Serialise_HtmlElementInsideADrawing_Refused', () => {
    expect(() => serialise(smuggle((svg) => { svg.querySelector('g')?.appendChild(document.createElement('div')); }))).toThrow(/serialise\(\)/);
    expect(() => serialise(smuggle((svg) => { svg.appendChild(document.createElementNS(HTML_NS, 'b')); }))).toThrow(/serialise\(\)/);
  });

  it('Serialise_DrawingElementOffTheList_Refused', () => {
    for (const tag of ['script', 'style', 'a', 'use', 'image', 'foreignObject', 'animate', 'set', 'title']) {
      expect(() => serialise(smuggle((svg) => { svg.appendChild(document.createElementNS(SVG_NS, tag)); })), tag).toThrow(/serialise\(\)/);
    }
  });

  it('Serialise_DrawingAttributeOffTheList_Refused', () => {
    const cases: [string, (node: Element) => void][] = [
      ['event handler', (n) => n.setAttribute('onload', 'alert(1)')],
      ['link', (n) => n.setAttribute('href', 'https://example.test/')],
      ['namespaced link', (n) => n.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', 'javascript:alert(1)')],
      ['inline style', (n) => n.setAttribute('style', 'fill:red')],
      ['wrong-case name', (n) => n.setAttribute('viewbox', '0 0 1 1')],
      ['paint', (n) => n.setAttribute('fill', 'url(#x)')],
    ];
    for (const [name, mutate] of assertNonEmpty(cases, 'smuggled drawing attributes')) {
      expect(() => serialise(smuggle((svg) => { mutate(svg.querySelector('rect') ?? svg); })), name).toThrow(/serialise\(\)/);
    }
  });

  it('Serialise_PermittedAttributeNamePlacedInANamespace_Refused', () => {
    // The name is on the list; only its namespace is wrong.
    expect(() => serialise(smuggle((svg) => { svg.querySelector('rect')?.setAttributeNS('urn:example', 'x', '1'); }))).toThrow(/in a namespace/);
  });

  it('Serialise_ElementWhosePrefixedNameHidesAPermittedLocalName_Refused', () => {
    // A serialiser writes the qualified name, which parses back as an element
    // that is not on any list: a prefixed rect in a drawing, a prefixed svg
    // root in HTML, and prefixed HTML elements whose local names are refused
    // or would end a paragraph.
    expect(() => serialise(smuggle((svg) => { svg.querySelector('g')?.appendChild(document.createElementNS(SVG_NS, 'x:rect')); }))).toThrow(/prefixed name/);
    const drawingRoot = el('div', null, 'x');
    drawingRoot.appendChild(document.createElementNS(SVG_NS, 'x:svg'));
    expect(() => serialise(drawingRoot)).toThrow(/prefixed name/);
    for (const local of ['script', 'base', 'template', 'svg', 'div']) {
      const host = el('p', null, 'x');
      host.appendChild(document.createElementNS(HTML_NS, `x:${local}`));
      expect(() => serialise(host), local).toThrow(/prefixed name/);
    }
    expect(() => serialise(document.createElementNS(HTML_NS, 'x:div'))).toThrow(/prefixed name/);
  });

  it('Serialise_ElementMadeAsACustomisedBuiltIn_RefusedThoughItCarriesNoAttributeToCheck', () => {
    // Made with the "is" creation option, an element has NO attributes, and is
    // still written out with one: the walk reads the attribute list, and the
    // attribute is not on it.
    const html = document.createElement('div', { is: 'x-probe' });
    expect(html.attributes.length).toBe(0);
    const host = el('div', null, 'x');
    host.appendChild(html);
    expect(() => serialise(host)).toThrow(/customised built-in/);
    expect(() => serialise(html)).toThrow(/customised built-in/);
    expect(() => serialise(smuggle((svg) => {
      svg.querySelector('g')?.appendChild(document.createElementNS(SVG_NS, 'rect', { is: 'x-probe' }));
    }))).toThrow(/customised built-in/);
  });

  it('Serialise_OrdinaryTreeWhoseTextMentionsThatAttribute_IsNotMistakenForOne', () => {
    expect(() => serialise(el('p', { class: 'note' }, 'this is="quoted" text'))).not.toThrow();
    expect(() => serialise(chart())).not.toThrow();
  });

  it('El_GivenAPrefixedElementAsAChild_Refuses', () => {
    expect(() => el('div', null, document.createElementNS(HTML_NS, 'x:script'))).toThrow(/^el\(\): refusing .*prefixed name/);
    expect(() => svgEl('g', null, document.createElementNS(SVG_NS, 'x:rect'))).toThrow(/^svgEl\(\): refusing .*prefixed name/);
  });

  it('Serialise_ElementInsideADrawingsTextOrInsideAShape_Refused', () => {
    expect(() => serialise(smuggle((svg) => {
      const text = svg.appendChild(document.createElementNS(SVG_NS, 'text'));
      text.appendChild(document.createElementNS(SVG_NS, 'g'));
    }))).toThrow(/holds text only/);
    expect(() => serialise(smuggle((svg) => { svg.querySelector('rect')?.appendChild(document.createElementNS(SVG_NS, 'rect')); }))).toThrow(/a shape holds nothing/);
  });

  it('Serialise_DrawingPartAsTheWholeTree_Refused', () => {
    expect(() => serialise(document.createElementNS(SVG_NS, 'rect'))).toThrow(/outside a drawing/);
  });

  it('SvgEl_GivenAPrebuiltChildWithRefusedContents_IsRefusedWhenTheDrawingEntersThePage', () => {
    // svgEl() looks at the child it is handed, not inside it. el() walks the
    // whole drawing, and so does serialise() where one is written out alone.
    const handMade = document.createElementNS(SVG_NS, 'g');
    handMade.setAttribute('onload', 'x');
    const svg = svgEl('svg', null, handMade);
    expect(() => el('div', null, svg)).toThrow(/^el\(\): .*"onload"/);
    expect(() => serialise(svg)).toThrow(/^serialise\(\)/);
  });

  it('Serialise_DrawingAttributeValueChangedAfterConstruction_Refused', () => {
    expect(() => serialise(smuggle((svg) => { svg.querySelector('rect')?.setAttribute('x', 'url(#x)'); }))).toThrow(/serialise\(\)/);
    expect(() => serialise(smuggle((svg) => { svg.setAttribute('viewBox', '0 0 1 1" onload="x'); }))).toThrow(/serialise\(\)/);
  });

  it('Serialise_TextLooseInsideADrawing_Refused', () => {
    expect(() => serialise(smuggle((svg) => { svg.querySelector('g')?.append('loose'); }))).toThrow(/serialise\(\)/);
  });

  it('Serialise_NestedDrawingRoot_Refused', () => {
    expect(() => serialise(smuggle((svg) => { svg.querySelector('g')?.appendChild(document.createElementNS(SVG_NS, 'svg')); }))).toThrow(/serialise\(\)/);
  });

  it('Serialise_CommentInsideADrawing_Refused', () => {
    expect(() => serialise(smuggle((svg) => { svg.appendChild(document.createComment('--><script>')); }))).toThrow(/serialise\(\)/);
  });

  it('Serialise_ElementFromAnyOtherNamespace_Refused', () => {
    const host = el('div', null, 'x');
    host.appendChild(document.createElementNS('http://www.w3.org/1998/Math/MathML', 'mi'));
    expect(() => serialise(host)).toThrow(/serialise\(\)/);
    const other = el('div', null, 'x');
    other.appendChild(document.createElementNS('urn:example', 'div'));
    expect(() => serialise(other)).toThrow(/serialise\(\)/);
  });
});
