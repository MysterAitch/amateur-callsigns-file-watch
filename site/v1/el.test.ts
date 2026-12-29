// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { el, serialise } from './el.js';

// A comment whose data begins with the comment-terminator sequence, so a naive
// serialiser that emits the data raw between the delimiters would close the
// comment early and re-introduce a live element carrying an event handler on
// reparse. Held in this test file as executable verification of the refusal.
const COMMENT_TERMINATOR_BREAKOUT = '--><img src=x onerror=alert(1)>';

// An event-handler attribute name and a script-scheme URL: the two values
// construction refuses outright (the on* refusal and the safe-url scheme
// allowlist). Held here as executable verification that serialisation refuses
// them too, on a node construction never saw.
const HANDLER_ATTRIBUTE_NAME = 'onerror';
const HANDLER_ATTRIBUTE_VALUE = 'alert(1)';
const SCRIPT_SCHEME_URL = 'javascript:alert(1)';

// The el() DOM-construction foundation (issue #966, ADR 0022): construction
// semantics, the fail-loud residual guards (attribute-name allowlist, URL
// scheme routing, rawtext refusal, void-element correctness), and the
// platform serialiser. The hostile-string corpus sweep lives in
// el.corpus.test.ts; the Node build backend in el.build-backend.test.ts.
// Test names follow Subject_Scenario_Outcome.

describe('v1 el() foundation — construction', { tags: ['ui'] }, () => {
  it('El_TagAttrsAndTextChild_BuildsRealDomWithTheTextEncodedAsText', () => {
    const node = el('span', { class: 'x' }, 'a < b & "c"');
    expect(node.tagName).toBe('SPAN');
    expect(node.getAttribute('class')).toBe('x');
    // The hostile-looking text is a single text node — never parsed as markup.
    expect(node.childNodes.length).toBe(1);
    expect(node.textContent).toBe('a < b & "c"');
  });

  it('El_NestedElChildren_ComposeByPlainFunctionComposition', () => {
    const node = el('p', null, 'before ', el('b', null, 'bold'), ' after');
    expect(node.textContent).toBe('before bold after');
    expect(node.querySelector('b')?.textContent).toBe('bold');
  });

  it('El_NullOrUndefinedChild_SuppressedWithoutRenderingAnything', () => {
    const node = el('p', null, 'a', null, undefined, 'b');
    expect(node.childNodes.length).toBe(2);
    expect(node.textContent).toBe('ab');
  });

  it('El_ArrayChildren_FlattenedInOrderSoMappedListsDropIn', () => {
    const node = el('ul', null, ['x', 'y'].map(t => el('li', null, t)));
    expect([...node.querySelectorAll('li')].map(li => li.textContent)).toEqual(['x', 'y']);
  });

  it('El_NumberChild_RenderedAsItsDecimalText', () => {
    expect(el('span', null, 65).textContent).toBe('65');
  });

  it('El_AttrsOmittedEntirely_RendersTheBareElement', () => {
    expect(el('em').tagName).toBe('EM');
  });

  it('El_BooleanAttrValue_TrueSetsTheBooleanAttribute_FalseOmitsIt', () => {
    expect(el('p', { hidden: true }).hasAttribute('hidden')).toBe(true);
    expect(el('p', { hidden: false }).hasAttribute('hidden')).toBe(false);
  });

  it('El_NullOrUndefinedAttrValue_OmitsTheAttributeForConditionalAttrs', () => {
    const node = el('a', { href: 'x.html', 'aria-current': null, title: undefined });
    expect(node.hasAttribute('aria-current')).toBe(false);
    expect(node.hasAttribute('title')).toBe(false);
    expect(node.getAttribute('href')).toBe('x.html');
  });
});

describe('v1 el() foundation — fail-loud guards', { tags: ['ui'] }, () => {
  it('El_EventHandlerAttributeName_AnyCase_ThrowsRatherThanWiringScript', () => {
    for (const name of ['onclick', 'onerror', 'ONLOAD', 'OnMouseOver', 'onfocusin']) {
      expect(() => el('img', { [name]: 'alert(1)' }), name).toThrow(/event-handler/);
    }
  });

  it('El_UnknownAttributeName_ThrowsSoTheAllowlistGrowsDeliberately', () => {
    for (const name of ['srcdoc', 'formaction', 'background', 'ping']) {
      expect(() => el('div', { [name]: 'x' }), name).toThrow(/allowlist/);
    }
  });

  it('El_AttributeNameDerivedFromHostileData_ThrowsAtTheAllowlist', () => {
    // An attribute NAME must never come from data; a breakout-shaped name is
    // refused before it reaches setAttribute.
    expect(() => el('div', { '"><img src=x onerror=alert(1)>': 'x' })).toThrow(/allowlist/);
  });

  it('El_DataAndAriaPrefixedNames_PassByPattern_ButOnlyLowercaseHyphenated', () => {
    const node = el('div', { 'data-component': 'chip', 'aria-label': 'Journeys' });
    expect(node.getAttribute('data-component')).toBe('chip');
    expect(node.getAttribute('aria-label')).toBe('Journeys');
    expect(() => el('div', { 'data-': 'x' })).toThrow(/allowlist/);
    expect(() => el('div', { 'aria-LABEL': 'x' })).toThrow(/allowlist/);
  });

  it('El_RawtextElements_RefusedOutrightBecauseTheirTextSerialisesUnescaped', () => {
    for (const tag of ['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext', 'noscript']) {
      expect(() => el(tag), tag).toThrow(/rawtext/);
    }
  });

  it('El_ForeignContent_SvgAndMath_AreNeverBuiltThroughTheHtmlPath', () => {
    // A drawing has its own builder (svgEl, el.svg.test.ts); MathML has none.
    expect(() => el('svg')).toThrow(/foreign content/);
    expect(() => el('rect')).toThrow(/foreign content/);
    expect(() => el('math')).toThrow(/foreign content/);
  });

  it('El_ContextHazardElements_BaseEmbedObject_Refused', () => {
    for (const tag of ['base', 'embed', 'object']) {
      expect(() => el(tag), tag).toThrow(/context/);
    }
  });

  it('El_TemplateElement_Refused_BecauseItsContentFragmentSerialisesApartFromItsChildren', () => {
    // <template> keeps its children in a separate content fragment the serialiser
    // emits, so children appended the ordinary way land in the child-node list
    // and are SILENTLY DROPPED from the output. Refused, so "children vanished"
    // can never happen unnoticed.
    expect(() => el('template')).toThrow(/content fragment|silently dropped/);
    expect(() => el('template', null, el('b', null, 'x'))).toThrow(/content fragment|silently dropped/);
  });

  it('El_InvalidOrNonLowercaseTagName_Throws', () => {
    for (const tag of ['DIV', 'di v', 'a b', '', 'my-widget', '<p>']) {
      expect(() => el(tag), JSON.stringify(tag)).toThrow(/tag name/);
    }
  });

  it('El_VoidElementGivenChildren_Throws', () => {
    expect(() => el('br', null, 'x')).toThrow(/void element/);
    expect(() => el('img', { alt: '' }, el('b', null, 'x'))).toThrow(/void element/);
  });

  it('El_NonNodeObjectOrBooleanChild_ThrowsRatherThanStringifying', () => {
    expect(() => el('p', null, {} as unknown as string)).toThrow(/child/);
    // A `cond && el(...)` slip yields false — refused loudly, never "false" text.
    expect(() => el('p', null, false as unknown as string)).toThrow(/child/);
  });

  it('El_AttrsGivenAsAString_ThrowsRatherThanGuessingItWasAChild', () => {
    expect(() => el('span', 'text' as unknown as null)).toThrow(/attrs/);
  });
});

// A page built in the browser is never serialised, so what construction lets in
// is what a reader gets (issue #1204).
describe('v1 el() foundation — a child built elsewhere is held to the same rules', { tags: ['ui'] }, () => {
  /** An ordinary element that el() did not build, holding one given node. */
  function madeElsewhere(held: Node): HTMLElement {
    const outer = document.createElement('div');
    outer.appendChild(document.createElement('span')).appendChild(held);
    return outer;
  }

  it('El_ChildBuiltElsewhereFromARefusedCategory_ThrowsAtAnyDepth', () => {
    for (const tag of ['script', 'style', 'base', 'object', 'template']) {
      const refused = document.createElement(tag);
      expect(() => el('div', null, refused), tag).toThrow(new RegExp(`<${tag}>`));
      expect(() => el('div', null, madeElsewhere(document.createElement(tag))), `${tag}, two deep`).toThrow(new RegExp(`<${tag}>`));
    }
  });

  it('El_ChildBuiltElsewhereCarryingAHandlerOrAScriptAddress_Throws', () => {
    const image = document.createElement('img');
    image.setAttribute(HANDLER_ATTRIBUTE_NAME, HANDLER_ATTRIBUTE_VALUE);
    expect(() => el('div', null, madeElsewhere(image))).toThrow(/event-handler/);
    const link = document.createElement('a');
    link.setAttribute('href', SCRIPT_SCHEME_URL);
    expect(() => el('div', null, madeElsewhere(link))).toThrow(/scheme/);
  });

  it('El_CommentOrFragmentAsAChild_ThrowsBecauseAChildIsTextOrAnElement', () => {
    const fragment = document.createDocumentFragment();
    fragment.appendChild(document.createElement('script'));
    for (const child of [document.createComment(COMMENT_TERMINATOR_BREAKOUT), fragment]) {
      expect(() => el('div', null, child as unknown as Element), child.nodeName).toThrow(/text or an element/);
    }
    expect(() => el('div', null, madeElsewhere(document.createComment('x')))).toThrow(/comment/);
  });

  it('El_RefusedChild_LeavesNothingHalfBuilt', () => {
    const before = document.createElement('b');
    expect(() => el('div', null, before, document.createElement('script'))).toThrow('<script>');
    expect(before.parentNode).toBeNull();
  });

  it('El_OrdinaryChildBuiltElsewhere_IsStillTaken', () => {
    const plain = madeElsewhere(document.createTextNode('a figure'));
    expect(el('div', null, plain, document.createTextNode('!')).textContent).toBe('a figure!');
  });

  it('El_ElementInsideATextOnlyElement_ThrowsAndIsRefusedWhenSerialisedToo', () => {
    // A parser reads everything inside these as text, so the element would come
    // back to the reader as its own markup.
    for (const tag of ['textarea', 'title']) {
      expect(() => el(tag, null, el('b', null, 'x')), tag).toThrow(/holds text only/);
      const host = el('div', null, el(tag, null, 'plain text'));
      expect(serialise(host), tag).toBe(`<div><${tag}>plain text</${tag}></div>`);
      host.firstElementChild?.appendChild(document.createElement('b'));
      expect(() => serialise(host), tag).toThrow(/holds text only/);
    }
  });
});

describe('v1 el() foundation — URL-valued attributes route through the scheme allowlist', { tags: ['ui'] }, () => {
  it('El_HrefWithJavascriptScheme_NeutralisedToTheInertHash', () => {
    expect(el('a', { href: 'javascript:alert(1)' }, 'x').getAttribute('href')).toBe('#');
  });

  it('El_HrefWithObfuscatedJavascriptScheme_TabsNewlinesMixedCase_Neutralised', () => {
    for (const url of ['JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', ' javascript:alert(1)', '\u0001javascript:alert(1)']) {
      expect(el('a', { href: url }, 'x').getAttribute('href'), JSON.stringify(url)).toBe('#');
    }
  });

  it('El_HrefOrSrcWithDataOrVbscriptScheme_Neutralised', () => {
    expect(el('a', { href: 'data:text/html,<script>alert(1)</script>' }, 'x').getAttribute('href')).toBe('#');
    expect(el('a', { href: 'vbscript:msgbox(1)' }, 'x').getAttribute('href')).toBe('#');
    expect(el('img', { src: 'data:image/svg+xml,<svg onload=alert(1)/>', alt: '' }).getAttribute('src')).toBe('#');
  });

  it('El_HrefProtocolRelativeOrBackslashDisguised_Neutralised', () => {
    for (const url of ['//evil.example/x', '/\\evil.example/x', '\\\\evil.example\\x']) {
      expect(el('a', { href: url }, 'x').getAttribute('href'), JSON.stringify(url)).toBe('#');
    }
  });

  it('El_HrefRelativeHttpsAndMailto_PassThroughUnchanged', () => {
    for (const url of ['callsign.html', '#anchor', '?q=M7TEE', 'https://example.test/x', 'mailto:open.data@ofcom.org.uk']) {
      expect(el('a', { href: url }, 'x').getAttribute('href'), url).toBe(url);
    }
  });

  it('El_CiteAttribute_IsUrlValuedAndGuardedToo', () => {
    expect(el('blockquote', { cite: 'javascript:alert(1)' }, 'q').getAttribute('cite')).toBe('#');
  });

  it('El_FormAction_IsUrlValuedAndGuardedTooAtBothLayers', () => {
    // The look-up form in the header is written at deploy, so a form's address
    // is serialised, and is held to the rule every other address is.
    expect(el('form', { action: 'callsign.html' }).getAttribute('action')).toBe('callsign.html');
    expect(el('form', { action: SCRIPT_SCHEME_URL }).getAttribute('action')).toBe('#');
    const form = el('form', { action: 'callsign.html' });
    form.setAttribute('action', SCRIPT_SCHEME_URL);
    expect(() => serialise(form)).toThrow(/action whose scheme/);
  });
});

describe('v1 el() foundation — the platform serialiser', { tags: ['ui'] }, () => {
  it('Serialise_VoidElements_EmitNoClosingTag', () => {
    expect(serialise(el('br'))).toBe('<br>');
    expect(serialise(el('hr'))).toBe('<hr>');
    expect(serialise(el('img', { src: 'x.png', alt: '' }))).toBe('<img src="x.png" alt="">');
  });

  it('Serialise_TextChildren_EntityEncodedSoMarkupNeverEscapes', () => {
    expect(serialise(el('span', null, '</span><b>&'))).toBe('<span>&lt;/span&gt;&lt;b&gt;&amp;</span>');
  });

  it('Serialise_AttributeValues_QuoteAmpersandAndAngleBracketsEncoded', () => {
    // The HTML fragment serialisation algorithm escapes `<` and `>` in attribute
    // values as well as `"` and `&`.
    // A serialiser that leaves them raw (jsdom before 31) is an older reading of the spec,
    // and its output differs from a browser's for the same tree.
    expect(serialise(el('span', { title: '"quoted" & <tagged>' }))).toBe('<span title="&quot;quoted&quot; &amp; &lt;tagged&gt;"></span>');
  });

  it('Serialise_SmuggledRawtextNodeInTheTree_RefusedAsDefenceInDepth', () => {
    // Impossible via el() (construction refuses rawtext), but a hand-created
    // node could be appended by other code; serialisation must still refuse.
    const host = el('div', null, 'x');
    host.appendChild(document.createElement('script'));
    expect(() => serialise(host)).toThrow(/rawtext/);
    expect(() => serialise(document.createElement('style'))).toThrow(/rawtext/);
  });

  it('Serialise_SmuggledCommentNodeClosingTheCommentEarly_RefusedBeforeItRevivesAHandler', () => {
    // Impossible via el() (a comment is never a child it builds), but appendChild
    // could smuggle one in. The re-check must walk the WHOLE tree and refuse any
    // node that is not an element or text, so a comment can never reach the
    // serialiser — whose raw emission of comment data would revive live markup.
    const host = el('div', null, 'x');
    host.appendChild(document.createComment(COMMENT_TERMINATOR_BREAKOUT));
    // The danger is real: the raw platform serialisation of this very node, when
    // reparsed the way a browser meeting the static page would, revives an
    // element carrying an on* handler — asserted on the PARSED DOM.
    const leaked = new DOMParser().parseFromString(host.outerHTML, 'text/html');
    const handlerSurvived = [...leaked.querySelectorAll('*')]
      .some(node => [...node.attributes].some(attr => attr.name.toLowerCase().startsWith('on')));
    expect(handlerSurvived, 'the raw serialisation would revive a handler').toBe(true);
    // serialise() refuses the tree, so that markup never ships.
    expect(() => serialise(host)).toThrow(/comment|non-element/);
  });

  it('Serialise_SmuggledCommentAtArbitraryDepth_RefusedAnywhereInTheTree', () => {
    // A smuggle at depth is the same hazard as one at the root, so the walk must
    // reach every descendant, not only the root's direct children.
    const host = el('div', null, el('section', null, el('p', null, 'x')));
    host.querySelector('p')?.appendChild(document.createComment(COMMENT_TERMINATOR_BREAKOUT));
    expect(() => serialise(host)).toThrow(/comment|non-element/);
  });

  it('Serialise_SmuggledContextHazardBaseNode_RefusedSymmetricallyWithConstruction', () => {
    // Construction refuses <base>; the serialise re-check must refuse it too. A
    // smuggled <base href> hijacks page-wide relative-URL resolution — invisible
    // to the per-attribute URL guard — so a rawtext-only re-check let it pass.
    const host = el('div', null, el('p', null, 'x'));
    const base = document.createElement('base');
    base.setAttribute('href', 'https://example.test/hijack/');
    host.appendChild(base);
    expect(() => serialise(host)).toThrow(/context-hazard|base/);
  });

  it('Serialise_SmuggledForeignContentMathNode_RefusedSymmetricallyWithConstruction', () => {
    // Construction refuses foreign content with no context here (math); the
    // serialise re-check refuses it from the SAME source, so the two layers can
    // never diverge. What serialise makes of a smuggled drawing is in
    // el.svg.test.ts.
    const host = el('div', null, 'x');
    host.appendChild(document.createElementNS('http://www.w3.org/1998/Math/MathML', 'math'));
    expect(() => serialise(host)).toThrow(/foreign content|math/);
  });

  it('Serialise_SmuggledTemplateNode_RefusedSoItsChildrenCannotBeSilentlyDropped', () => {
    const host = el('div', null, 'x');
    host.appendChild(document.createElement('template'));
    expect(() => serialise(host)).toThrow(/structural-hazard|template|content fragment/);
  });

  it('Serialise_SmuggledElementCarryingAnEventHandler_RefusedSymmetricallyWithConstruction', () => {
    // Construction refuses on* attribute names outright; the serialise re-check
    // must refuse them too, or the guard that stops the classic injection has no
    // serialisation-time counterpart while the element categories do.
    const host = el('div', null, el('p', null, 'x'));
    const smuggled = document.createElement('img');
    smuggled.setAttribute('src', 'x');
    smuggled.setAttribute(HANDLER_ATTRIBUTE_NAME, HANDLER_ATTRIBUTE_VALUE);
    host.appendChild(smuggled);
    // The danger is real: raw platform serialisation of this tree, reparsed the
    // way a browser meeting the static page would, yields a live handler —
    // asserted on the PARSED DOM, not on the markup string.
    const leaked = new DOMParser().parseFromString(host.outerHTML, 'text/html');
    const handlerSurvived = [...leaked.querySelectorAll('*')]
      .some(node => [...node.attributes].some(attr => attr.name.toLowerCase().startsWith('on')));
    expect(handlerSurvived, 'the raw serialisation would ship a live handler').toBe(true);
    expect(() => serialise(host)).toThrow(/event-handler|attribute/);
  });

  it('Serialise_SmuggledElementWithAScriptSchemeUrl_RefusedSymmetricallyWithConstruction', () => {
    // Construction routes href/src/cite through the scheme allowlist; a node
    // that never passed through construction carries its URL verbatim, so the
    // re-check must re-apply the same allowlist rather than trust the tree.
    const host = el('div', null, 'x');
    const smuggled = document.createElement('a');
    smuggled.setAttribute('href', SCRIPT_SCHEME_URL);
    smuggled.textContent = 'click';
    host.appendChild(smuggled);
    const leaked = new DOMParser().parseFromString(host.outerHTML, 'text/html');
    expect(leaked.querySelector('a')?.getAttribute('href'), 'the raw serialisation would ship the script-scheme URL').toBe(SCRIPT_SCHEME_URL);
    expect(() => serialise(host)).toThrow(/scheme|href|attribute/);
  });

  it('Serialise_ElBuiltNodeMutatedAfterConstruction_RefusedBecauseTheCheckReadsTheTreeNotItsHistory', () => {
    // Construction-time guards alone are insufficient: a node el() built and
    // approved can be mutated before it reaches the serialiser, so "this tree
    // came from el()" is never the property being relied on — the re-check reads
    // the tree as it stands.
    const link = el('a', { href: '/ok' }, 'link');
    link.setAttribute('href', SCRIPT_SCHEME_URL);
    expect(() => serialise(el('p', null, link))).toThrow(/scheme|href|attribute/);
  });

  it('Serialise_SmuggledElementWithANonAllowlistedAttributeName_RefusedLikeConstructionDoes', () => {
    // The attribute-NAME allowlist is a construction guard; symmetry means a
    // name construction would have refused cannot arrive by another route.
    const host = el('div', null, 'x');
    const smuggled = document.createElement('span');
    smuggled.setAttribute('srcdoc', '<p>x</p>');
    host.appendChild(smuggled);
    expect(() => serialise(host)).toThrow(/allowlist|attribute/);
  });

  it('Serialise_LegitimateElAndTextTree_StillSerialisesUnaffectedByTheWholeTreeCheck', () => {
    // The whole-tree walk must not disturb an ordinary el() tree of elements and
    // text: it serialises exactly as before.
    const node = el('div', { class: 'x' }, 'a ', el('b', null, '1'), ' z');
    expect(serialise(node)).toBe('<div class="x">a <b>1</b> z</div>');
  });

  it('Serialise_AttributeValueContainingQuotes_IsAlwaysDoubleQuotedAndEscaped', () => {
    // Pins the invariant that makes the retired apostrophe-escaping inert by
    // construction: an attribute value is ALWAYS wrapped in double quotes with
    // the double-quote, ampersand and angle brackets entity-encoded, so a value
    // carrying quotes or an apostrophe cannot break out of its quoting. A future
    // serialiser change must not silently invalidate this.
    const value = `he said "hi" — it's fine & <ok>`;
    const html = serialise(el('span', { title: value }));
    expect(html).toBe(`<span title="he said &quot;hi&quot; — it's fine &amp; &lt;ok&gt;"></span>`);
    // Parsed-DOM proof: one element, one attribute, value round-trips intact —
    // no attribute broke out of the double-quoted value.
    const reparsed = new DOMParser().parseFromString(html, 'text/html').body.firstElementChild;
    expect(reparsed?.attributes.length).toBe(1);
    expect(reparsed?.getAttribute('title')).toBe(value);
  });

  it('Serialise_NonElementInput_Throws', () => {
    expect(() => serialise({} as unknown as Element)).toThrow(/element/);
    expect(() => serialise(document.createTextNode('x') as unknown as Element)).toThrow(/element/);
  });

  it('Serialise_ThenReparse_YieldsTheIdenticalTreeShape', () => {
    // Render-backend fidelity (ADR 0022): the serialised form re-parses to the
    // same structure — asserted on the parsed DOM, not string equality.
    const built = el('p', { class: 'note', 'data-component': 'x' }, 'a ', el('b', null, '1'), ' z');
    const reparsed = new DOMParser().parseFromString(serialise(built), 'text/html').body.firstElementChild;
    expect(reparsed?.tagName).toBe(built.tagName);
    expect(reparsed?.getAttribute('class')).toBe('note');
    expect(reparsed?.getAttribute('data-component')).toBe('x');
    expect(reparsed?.textContent).toBe(built.textContent);
    expect(reparsed?.querySelector('b')?.textContent).toBe('1');
  });
});

describe('v1 el() foundation — markup that would reparse into a different tree', { tags: ['ui'] }, () => {
  it('Paragraph_GivenAnElementThatEndsItInTheParser_IsRefusedAtConstruction', () => {
    // A browser-only render never meets this: the DOM it builds IS what renders.
    // A build-time render serialises, and the reader's parser ends the paragraph
    // at such a start tag — silently restructuring the page.
    for (const tag of ['details', 'div', 'ul', 'table', 'p', 'section', 'h3']) {
      expect(() => el('p', null, 'text ', el(tag)), tag).toThrow(/reparse|ends the paragraph|SIBLINGS/);
    }
  });

  it('Paragraph_GivenInlineChildren_IsStillPerfectlyOrdinary', () => {
    expect(serialise(el('p', { class: 'note' }, 'a ', el('b', null, '1'), ' ', el('span', null, 'z'))))
      .toBe('<p class="note">a <b>1</b> <span>z</span></p>');
  });

  it('Paragraph_GivenSuchAChildByAppendChild_IsRefusedAtSerialisation', () => {
    // Defence in depth: a tree assembled outside el() must not slip the guard.
    const p = el('p', null, 'text');
    p.appendChild(document.createElement('details'));
    expect(() => serialise(p)).toThrow(/reparse|ends the paragraph|SIBLINGS/);
  });

  it('Paragraph_WhenTheGuardPasses_TheSerialisedFormReparsesToTheSameTree', () => {
    // The property the guard exists to protect, asserted directly.
    const built = el('div', null,
      el('p', { class: 'note' }, 'lede ', el('span', null, 'inline')),
      el('details', null, el('summary', null, 'more'), el('p', null, 'body')));
    const shape = (root: Element): string[] => {
      const out: string[] = [];
      const walk = (node: Element, depth: number): void => {
        out.push(`${depth}:${node.nodeName.toLowerCase()}`);
        for (const child of node.children) walk(child, depth + 1);
      };
      walk(root, 0);
      return out;
    };
    const reparsed = new DOMParser().parseFromString(serialise(built), 'text/html').body.firstElementChild;
    expect(reparsed).not.toBeNull();
    expect(shape(reparsed as Element)).toEqual(shape(built));
  });
});

describe('v1 el() foundation — the style attribute carries geometry only', { tags: ['ui'] }, () => {
  it('Style_APlainGeometryDeclaration_IsSetAndSerialisedAsGiven', () => {
    // A chart bar's height is the reason the attribute is on the allowlist at
    // all: geometry the shared stylesheet cannot express per datum.
    expect(serialise(el('div', { style: 'height:42%' }))).toBe('<div style="height:42%"></div>');
    expect(el('div', { style: '--sd-down: 16px' }).getAttribute('style')).toBe('--sd-down: 16px');
  });

  it('Style_AValueCarryingAFunctionOrAtRule_IsRefusedAtConstruction', () => {
    // The value is the one attribute value the browser itself parses as a
    // language, so it is confined rather than merely encoded.
    expect(() => el('div', { style: 'background:url(https://example.invalid/x)' })).toThrow(/plain-declaration/);
    expect(() => el('div', { style: 'width:expression(alert(1))' })).toThrow(/plain-declaration/);
    expect(() => el('div', { style: '}@import "x";' })).toThrow(/plain-declaration/);
  });

  it('Style_SetThroughTheCssomRatherThanConstruction_IsRefusedAtSerialisation', () => {
    // Defence in depth: an el() node mutated after construction, or a node built
    // elsewhere, never bypasses the guard on its way into static HTML.
    const node = el('div');
    node.setAttribute('style', 'background:url(https://example.invalid/x)');
    expect(() => serialise(node)).toThrow(/plain-declaration/);
  });

  it('Style_SetThroughTheCssomWithPlainGeometry_StillSerialises', () => {
    // The path the histogram bars actually take: `.style.height = '42%'`.
    const node = el('div');
    node.style.height = '42%';
    expect(serialise(node)).toContain('height: 42%');
  });
});
