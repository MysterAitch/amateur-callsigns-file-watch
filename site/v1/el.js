// @ts-check
// v1 DOM-CONSTRUCTION FOUNDATION (issue #966; ADR 0022): the single render
// primitive every v1 component builds on. `el(tag, attrs, ...children)` builds
// REAL DOM — createElement / setAttribute / textContent — never markup strings,
// so value encoding is delegated to the platform and is safe by construction:
// a child is text unless it is an el() node, and an attribute value is encoded
// by setAttribute. There is ONE codebase across both render contexts: in the
// browser the native DOM, in the Node build a jsdom document supplied via
// setBuildDocument() (the build backend of ADR 0012's amendment — jsdom never
// ships to the published site; this module imports nothing but sibling v1
// modules).
//
// The residual guards the DOM APIs do NOT provide live here, once, and are the
// actual security work (ADR 0022 "Residual security guards", OWASP-codified):
//
//   - attribute NAMES are never data-derived: an allowlist plus the data-/aria-
//     patterns; event-handler (`on*`) names and unknown names fail loud so the
//     allowlist grows deliberately, never silently;
//   - URL-valued attributes (href/src/cite) are routed through the WHATWG-
//     parsing scheme allowlist in site/v1/safe-url.js — a javascript:/data:/
//     protocol-relative value is neutralised to the inert '#';
//   - `style` is the one attribute whose VALUE is itself a language the browser
//     parses, so it is confined to plain declarations (geometry: a chart bar's
//     height, a dial mark's offset) with no functions, at-rules or escapes;
//   - rawtext elements (script, style, iframe, …), whose children the HTML
//     serialiser emits UNESCAPED (a `</script>` in an FOI title would break
//     out), are refused at construction AND re-checked at serialisation;
//   - every guard above is re-applied at serialisation to the tree AS IT
//     STANDS — element categories, attribute names and URL schemes alike —
//     because "this tree came from el()" is not a property serialise() can
//     rely on: a node can be appended by other code, or an el() node mutated
//     after construction. Both layers read the same sources, so they cannot
//     drift apart;
//   - a <p> refuses an element whose start tag would implicitly END it, because
//     such a tree renders correctly in a browser but REPARSES into a different
//     tree — the hazard a build-time render carries that a browser-only one
//     never meets;
//   - void elements refuse children, and the serialiser — the platform's own
//     HTML fragment serialisation via the outerHTML getter, never a hand-rolled
//     escaper — emits them per spec (`<br>`, no closing tag);
//   - a DRAWING (SVG) is built in its own context by svgEl(), never by el():
//     see "The drawing context" below, the one place its rules are stated.
//     MathML has no context and stays refused.
//
// innerHTML / insertAdjacentHTML / outerHTML-as-a-sink / document.write are
// never used anywhere in the v1 surface; reading outerHTML below is the
// serialisation SOURCE (spec: HTML fragment serialisation algorithm), not a
// sink.

import { passesSchemeAllowlist, neutraliseDisallowedScheme } from './safe-url.js';

/**
 * A child of el(): text (string/number), a DOM node, null/undefined for "not
 * applicable — suppress" (ADR 0022's content-vs-command protocol), or an array
 * of the same, so a mapped list drops straight in. Arrays flatten recursively
 * at runtime; the TYPE admits one level of nesting because a JSDoc type alias
 * cannot reference itself (TS2456).
 * @typedef {Element | Text | string | number | null | undefined} ElChildLeaf
 * @typedef {ElChildLeaf | ReadonlyArray<ElChildLeaf>} ElChild
 */

/**
 * An attribute value: string/number are set as given (encoded by setAttribute);
 * boolean true sets the empty-valued boolean attribute, false/null/undefined
 * omit it (so a conditional attribute needs no surrounding if).
 * @typedef {string | number | boolean | null | undefined} ElAttrValue
 */

// Elements whose children the HTML serialisation algorithm emits as RAW TEXT
// (no entity escaping): hostile text placed inside one would survive
// serialisation as live markup. Refused outright — the v1 surface has no use
// for any of them (behaviour is wired by enhance(), styling by the shared
// stylesheet), so "strictly guarded" is simply "never built".
const RAWTEXT_ELEMENTS = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext', 'noscript']);

// Foreign content with no context of its own here: MathML needs createElementNS
// and namespace-aware rules, and nothing on the v1 surface uses it. Refused, so
// it can never be built through the HTML path and serialise under the wrong
// rules. (SVG has its own context: "The drawing context" below.)
const FOREIGN_CONTENT_ROOTS = new Set(['math']);

// Elements that redefine the page's trust context: <base> rewrites every
// relative URL on the page (an href-resolution hijack the URL guard cannot
// see), <embed>/<object> are plugin/active content. None has a legitimate v1
// use; refused.
const CONTEXT_HAZARD_ELEMENTS = new Set(['base', 'embed', 'object']);

// Elements whose serialised form does NOT come from their child-node list:
// <template> holds its children in a separate `content` DocumentFragment that
// the serialiser emits, so children appended the ordinary way land in the
// child-node list and are SILENTLY DROPPED from the output. No v1 surface uses
// a template; refused, so "children vanished" can never happen unnoticed.
const CONTENT_FRAGMENT_ELEMENTS = new Set(['template']);

/**
 * One refused category: the tags in it, why a tree holding one is refused at
 * serialisation, and what construction says when asked to build one.
 * @typedef {object} RefusedElementCategory
 * @property {ReadonlySet<string>} tags
 * @property {string} why  completes "refusing a tree containing <tag> — "
 * @property {(tag: string) => string} refusal  completes "el(): "
 */

// THE refusal table: every category of element this module will neither build
// nor serialise, each beside the reason it exists. Construction, the
// serialise-time re-check and the exported union below are all derived from
// this one array, so a new category is ONE entry here and is refused at both
// layers with its own wording — there is no second list, and no chain of
// per-category tests, for it to be left out of. A tag belongs to the first
// category that lists it.
/** @type {ReadonlyArray<RefusedElementCategory>} */
const REFUSED_ELEMENT_CATEGORIES = [
  {
    tags: RAWTEXT_ELEMENTS,
    why: 'a rawtext element (script/style/…) whose text serialises unescaped',
    refusal: (tag) => `refusing rawtext element <${tag}> — its children serialise unescaped, so hostile text would become live markup`,
  },
  {
    tags: FOREIGN_CONTENT_ROOTS,
    why: 'foreign content (math) with no namespace context of its own here',
    refusal: (tag) => `<${tag}> is foreign content and needs its own namespace context (createElementNS); not supported by the HTML path`,
  },
  {
    tags: CONTEXT_HAZARD_ELEMENTS,
    why: 'a context-hazard element (base/embed/object) that redefines the page trust context',
    refusal: (tag) => `refusing <${tag}> — it redefines the page's URL or active-content context and has no v1 use`,
  },
  {
    tags: CONTENT_FRAGMENT_ELEMENTS,
    why: 'a structural-hazard element (template) whose content fragment serialises apart from its child-node list',
    refusal: (tag) => `refusing <${tag}> — its children live in a separate content fragment that serialises apart from the child-node list, so appended children would be silently dropped`,
  },
];

/**
 * Every tag this module refuses: the union of the table above. Exported so that
 * "construction and serialisation refuse the same elements" is a property a
 * test asserts against this one set, rather than one held by reading both
 * layers and finding them alike.
 * @type {ReadonlySet<string>}
 */
export const REFUSED_ELEMENTS = new Set(REFUSED_ELEMENT_CATEGORIES.flatMap((category) => [...category.tags]));

/**
 * The category a tag is refused under, or null when it is not refused. The one
 * lookup both layers make.
 * @param {string} tag  lowercase tag name
 * @returns {RefusedElementCategory | null}
 */
function refusedCategoryOf(tag) {
  return REFUSED_ELEMENT_CATEGORIES.find((category) => category.tags.has(tag)) ?? null;
}

// The HTML void elements: no children, and serialised with no closing tag.
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

// Elements whose content a parser reads as text, never as elements.
const TEXT_ONLY_ELEMENTS = new Set(['textarea', 'title']);

// Elements whose START TAG implicitly ENDS an open <p> (the HTML parser's
// "close a p element in button scope" rule). A DOM tree can hold any of them
// inside a <p>, and in the browser that tree renders as built — but the moment
// it is serialised into static HTML and PARSED BACK, the <p> ends early and
// every following child becomes a SIBLING of the paragraph rather than part of
// it. The tree the reader gets is then not the tree the render built.
//
// This is invisible in a browser-only render and invisible in a jsdom unit test
// that never round-trips, which is exactly why it is guarded here: build-time
// serialisation is the one place the tree must survive a reparse intact.
const P_IMPLIED_END_TAG_ELEMENTS = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hgroup', 'hr', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'search',
  'section', 'table', 'ul',
]);

/**
 * Why a child cannot live inside a <p>, or null when it may. Read by BOTH
 * construction and the serialise-time re-check, so the two layers cannot drift.
 * @param {string} parentTag  lowercase
 * @param {string} childTag   lowercase
 * @returns {string | null}
 */
function paragraphNestingRefusal(parentTag, childTag) {
  if (parentTag !== 'p' || !P_IMPLIED_END_TAG_ELEMENTS.has(childTag)) return null;
  return `<${childTag}> inside a <p> — an HTML parser ends the paragraph at that start tag, so the serialised markup would reparse with <${childTag}> and everything after it as SIBLINGS of the paragraph rather than its children; wrap the content in a <div> instead`;
}

// The attribute-NAME allowlist (ADR 0022: attribute names are never
// data-derived). Deliberately small — covering the chrome, tables, links and
// a11y the v1 surface actually renders — and grown one deliberate line at a
// time: an unknown name fails loud below rather than passing silently.
const ATTRIBUTE_NAME_ALLOWLIST = new Set([
  'alt', 'cite', 'class', 'colspan', 'datetime', 'dir', 'for', 'headers',
  'hidden', 'href', 'id', 'lang', 'open', 'rel', 'role', 'rowspan', 'scope',
  'src', 'style', 'tabindex', 'title', 'type', 'value',
  // The look-up forms in the header and on the home page, which are written at
  // deploy. `action` is an address (URL_VALUED_ATTRIBUTES).
  'action', 'autocomplete', 'method', 'name', 'placeholder', 'spellcheck',
]);

// `style` carries GEOMETRY the stylesheet cannot express — a chart bar's height
// as a percentage of its column, a dial mark's offset — so it is on the
// allowlist. Unlike every other attribute, its value is itself a small language
// the browser parses, so the value is confined to plain declarations: property
// names, and values built only from digits, letters, spaces and the punctuation
// a length/colour/keyword needs. No parentheses (so `url(…)` and the legacy
// `expression(…)` cannot be written), no braces, no at-rules, no escapes.
const STYLE_VALUE_PATTERN = /^(?:\s*-{0,2}[a-z][a-z0-9-]*\s*:[a-z0-9 .,%#/+-]+;?\s*)+$/i;

/**
 * Whether a `style` attribute value is confined to the plain declarations
 * above. Read by BOTH construction and the serialise-time re-check, so a style
 * that never passed construction is not trusted at serialisation either.
 * @param {string} value
 * @returns {boolean}
 */
function passesStylePattern(value) {
  return value.trim() === '' || STYLE_VALUE_PATTERN.test(value);
}

// data-* / aria-* names pass by pattern (lowercase, hyphenated), so component
// roots (`data-component`) and a11y wiring need no per-name registration.
const ATTRIBUTE_NAME_PATTERN = /^(?:data|aria)-[a-z0-9-]+$/;

// Attributes whose value the browser treats as a URL; their values route
// through the scheme allowlist (safe-url.js) rather than landing verbatim.
const URL_VALUED_ATTRIBUTES = new Set(['href', 'src', 'cite', 'action']);

// Event-handler attribute names (onclick, onerror, ONLOAD, …): checked first
// and named in their own error, because a handler smuggled through markup is
// the classic evasion the allowlist exists to stop.
const EVENT_HANDLER_NAME = /^on/i;

// ---------------------------------------------------------------------------
// The drawing context (ADR 0022: "SVG / foreign content handled in its own
// context"). A drawing is GEOMETRY ONLY, which is what keeps it as safe as the
// HTML path without that path's machinery:
//
//   - elements: the eight below. Nothing that runs script, loads or links to a
//     resource, animates, holds HTML, or defines something another element
//     points at by URL (script, style, a, use, image, foreignObject, animate,
//     set, title, desc, defs, pattern, filter, mask, clipPath, marker);
//   - attributes: the table below, each with the grammar its value must match.
//     Coordinates and sizes are plain numbers, `d` and `points` are path data,
//     and the few keyword attributes list their keywords. Paint (fill, stroke,
//     dashes) is NOT here: it belongs to the shared stylesheet by class, which
//     keeps `url(...)` out of a drawing exactly as STYLE_VALUE_PATTERN keeps it
//     out of a style attribute. No href, no style, no transform, no id, no
//     event handler, and no name in any namespace;
//   - text: only inside <text>, and <text> holds text only. Everything else
//     holds drawing elements only, and the shapes hold nothing;
//   - placement: <svg> is the one drawing element HTML may hold, and it holds
//     no <svg> and no HTML. Many HTML start tags inside a drawing make an HTML
//     parser LEAVE the drawing, and the rest become unknown drawing elements;
//     either way the tree the reader gets would not be the tree the render
//     built.
//
// Numbers are plain decimals: no exponent, unit, sign prefix or bare point.
// JavaScript writes a very small number in exponent form (the residue of
// 0.1 * 3 - 0.3 is one), so a caller rounds a computed coordinate before
// passing it; an unrounded one fails loud here rather than drawing wrongly.
//
// Names here are case-sensitive (viewBox is not viewbox), so this context never
// lowercases a name before comparing it.
//
// As with el(), there are two layers of different depth. svgEl() checks what it
// is GIVEN: its tag, its attributes, and each direct child's kind and place. It
// does not look inside a prebuilt child. The whole drawing is walked, from the
// same rules, when el() takes it as a child, and again by serialise(), which
// reads the tree as it STANDS by then.

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const SVG_ROOT = 'svg';
const SVG_TEXT = 'text';
// The drawing elements that hold other drawing elements; the rest are shapes.
const SVG_CONTAINERS = new Set([SVG_ROOT, 'g']);

/**
 * Every element a drawing may hold. Exported so a test states the membership:
 * widening it has to be done on purpose.
 * @type {ReadonlySet<string>}
 */
export const SVG_ELEMENTS = new Set([SVG_ROOT, 'g', 'rect', 'line', 'path', 'polyline', 'circle', SVG_TEXT]);

const SVG_NUMBER = /^-?\d+(?:\.\d+)?$/;
const SVG_KEYWORDS = (/** @type {string[]} */ ...words) => new RegExp(`^(?:${words.join('|')})$`);

// Attribute name -> the grammar its value must match; null admits any text,
// which setAttribute encodes (an accessible name is prose, not geometry).
/** @type {ReadonlyMap<string, RegExp | null>} */
const SVG_ATTRIBUTES = new Map(/** @type {[string, RegExp | null][]} */ ([
  ...['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'width', 'height'].map((name) => [name, SVG_NUMBER]),
  ['viewBox', /^-?\d+(?:\.\d+)?(?: -?\d+(?:\.\d+)?){3}$/],
  ['preserveAspectRatio', /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?: (?:meet|slice))?)$/],
  ['points', /^-?\d+(?:\.\d+)?(?:[ ,]-?\d+(?:\.\d+)?)*$/],
  ['d', /^[MLHVCSQTAZmlhvcsqtaz0-9 ,.-]+$/],
  ['class', /^[a-z][a-z0-9-]*(?: [a-z][a-z0-9-]*)*$/],
  ['role', SVG_KEYWORDS('img', 'presentation', 'none')],
  ['text-anchor', SVG_KEYWORDS('start', 'middle', 'end')],
  ['aria-hidden', SVG_KEYWORDS('true', 'false')],
  ['aria-label', null],
]));

/**
 * Why a drawing attribute is refused, or null when it may stand. Read by both
 * construction and the serialise-time re-check.
 * @param {string} name   exactly as written; never lowercased
 * @param {string} value
 * @returns {string | null}
 */
function svgAttributeRefusal(name, value) {
  if (!SVG_ATTRIBUTES.has(name)) {
    return `attribute "${name}" is not one a drawing may carry (site/v1/el.js, "The drawing context") — geometry only; paint belongs to the stylesheet by class`;
  }
  const grammar = SVG_ATTRIBUTES.get(name) ?? null;
  if (grammar !== null && !grammar.test(value)) {
    return `${name}=${JSON.stringify(value)} is outside the grammar that attribute takes in a drawing (site/v1/el.js, "The drawing context")`;
  }
  return null;
}

/**
 * Why a node cannot be a child of a drawing element, or null when it may. Read
 * by both construction and the serialise-time re-check.
 * @param {string} parentTag  a member of SVG_ELEMENTS
 * @param {string | Node} child
 * @returns {string | null}
 */
function svgChildRefusal(parentTag, child) {
  const isText = typeof child === 'string' || child.nodeType === TEXT_NODE;
  if (parentTag === SVG_TEXT) {
    return isText ? null : '<text> given an element — it holds text only';
  }
  if (isText) return `text directly inside <${parentTag}> — in a drawing, text lives only in <text>`;
  if (!SVG_CONTAINERS.has(parentTag)) return `<${parentTag}> given a child — a shape holds nothing`;
  const element = /** @type {Element} */ (child);
  if (element.nodeType !== ELEMENT_NODE) return `a non-element, non-text node inside <${parentTag}>`;
  if (element.namespaceURI !== SVG_NAMESPACE) {
    return `<${element.nodeName.toLowerCase()}> inside <${parentTag}> is not a drawing element — HTML inside a drawing reparses as a different tree`;
  }
  const named = qualifiedNameRefusal(element);
  if (named !== null) return named;
  if (!SVG_ELEMENTS.has(element.localName)) return `<${element.localName}> is not an element a drawing may hold`;
  if (element.localName === SVG_ROOT) return `<svg> inside <${parentTag}> — a drawing holds no drawing`;
  return null;
}

/**
 * Why an element's NAME is refused, or null when it may stand. Every check in
 * this module reads an element's name; an element made elsewhere can carry a
 * prefix, and then the name the checks read and the name a serialiser writes
 * are different names. A prefixed element that passed as its local name was
 * written out under its qualified name and parsed back as something else, so no
 * element with a prefix is admitted anywhere.
 * @param {Element} element
 * @returns {string | null}
 */
function qualifiedNameRefusal(element) {
  if (element.prefix === null) return null;
  return `<${element.nodeName.toLowerCase()}> carries a prefixed name — it would be written out under a different name from the one checked`;
}

/**
 * Whether this element will be written out with an `is` attribute it does not
 * carry. An element made elsewhere with the customised-built-in creation option
 * has an empty attribute list and is still serialised with that attribute, and
 * the DOM offers no way to ask for the value - so the element's own start tag
 * is written and read. A quote inside any attribute value is escaped when
 * written, so the pattern can match an attribute and nothing else; both
 * builders refuse a real `is` attribute by name before this is reached.
 * @param {Element} element
 * @returns {boolean}
 */
function carriesUnlistedIsValue(element) {
  if (element.hasAttribute('is')) return false;
  const startTag = /** @type {Element} */ (element.cloneNode(false)).outerHTML;
  return /^<[^>]*\sis="/.test(startTag);
}

/**
 * Why HTML cannot hold this element, or null when it may. A drawing enters HTML
 * through its <svg> root and nothing else; an element from any other namespace
 * does not enter at all.
 * @param {Element} element
 * @returns {string | null}
 */
function foreignChildRefusal(element) {
  const named = qualifiedNameRefusal(element);
  if (named !== null) return named;
  if (element.namespaceURI === HTML_NAMESPACE) return null;
  if (element.namespaceURI !== SVG_NAMESPACE) return `<${element.nodeName.toLowerCase()}> from a namespace with no context here`;
  if (element.localName !== SVG_ROOT) return `the drawing part <${element.localName}> outside a drawing — only <svg> may sit in HTML`;
  return null;
}

/**
 * Build a real SVG element for a drawing: the drawing context's counterpart to
 * el(), with the rules stated above ("The drawing context"). Hand the <svg> it
 * returns to el() as a child.
 * @param {string} tag
 * @param {Record<string, string | number | null | undefined> | null} [attrs]
 * @param {...ElChild} children
 * @returns {SVGElement}
 */
export function svgEl(tag, attrs = null, ...children) {
  if (typeof tag !== 'string' || !SVG_ELEMENTS.has(tag)) {
    throw new Error(`svgEl(): refusing ${JSON.stringify(tag)} — not an element a drawing may hold (site/v1/el.js, "The drawing context")`);
  }
  if (attrs !== null && (typeof attrs !== 'object' || Array.isArray(attrs) || isDomNode(attrs))) {
    throw new Error(`svgEl(): <${tag}> attrs must be a plain object or null`);
  }
  const node = resolveDocument().createElementNS(SVG_NAMESPACE, tag);
  if (attrs !== null) {
    for (const [name, value] of Object.entries(attrs)) {
      if (value === null || value === undefined) continue; // omit
      if (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value))) {
        throw new Error(`svgEl(): refusing <${tag}> ${name} — a drawing attribute is text or a finite number, got ${String(value)}`);
      }
      const str = String(value);
      const refusal = svgAttributeRefusal(name, str);
      if (refusal !== null) throw new Error(`svgEl(): refusing <${tag}> — ${refusal}`);
      node.setAttribute(name, str);
    }
  }
  const flat = flattenChildren(tag, children, []);
  for (const child of flat) {
    const refusal = svgChildRefusal(tag, child);
    if (refusal !== null) throw new Error(`svgEl(): refusing ${refusal}`);
  }
  for (const child of flat) node.append(child);
  // Only a whole drawing enters HTML, and svgEl() does not look inside a
  // prebuilt child, so a drawing is not added to BUILT_HERE: el() walks it.
  return node;
}

// Tag names: lowercase ASCII only. Custom-element names (hyphenated) are
// deliberately outside the pattern — ADR 0022 reserves custom elements for a
// component that genuinely needs per-instance lifecycle, which none does yet.
const TAG_NAME_PATTERN = /^[a-z][a-z0-9]*$/;

// ---------------------------------------------------------------------------
// The render document: the browser's own `document` when one exists (browser,
// jsdom test environment), otherwise the injected build backend. The build
// (src/ci/build-v1-shell.ts and others) supplies a jsdom document once at
// startup; this module itself never imports jsdom, because this file ships to
// the browser verbatim (repo file = runtime file, ADR 0022).

/** @type {Document | null} */
let buildDocument = null;

/**
 * Supply the Node build backend's document (jsdom). Used only where no global
 * `document` exists; in the browser the native document always wins, so a
 * build-side import of this module can never re-point a live page's DOM.
 * @param {Document} doc
 * @returns {void}
 */
export function setBuildDocument(doc) {
  buildDocument = doc;
}

/** @returns {Document} */
function resolveDocument() {
  if (typeof document !== 'undefined') return document;
  if (buildDocument !== null) return buildDocument;
  throw new Error('el(): no DOM available — in a Node build call setBuildDocument(new JSDOM().window.document) before rendering');
}

/**
 * The document the render is building into — the browser's own where one
 * exists, otherwise the injected build backend. Exported so the v1 modules that
 * still carry their own small construction helpers resolve the SAME document
 * this foundation does, and therefore run unchanged in the Node build. (Those
 * helpers fold into el() under issue #966; until then this is the one place the
 * render document is decided, so there is no second resolution rule to drift.)
 * @returns {Document}
 */
export function renderDocument() {
  return resolveDocument();
}

/**
 * Cross-realm-safe "is this a DOM node": a jsdom-built node and a browser-built
 * node come from different constructors, so duck-type on the DOM's own
 * invariants rather than instanceof.
 * @param {unknown} value
 * @returns {value is Node}
 */
function isDomNode(value) {
  return typeof value === 'object' && value !== null
    && typeof (/** @type {{ nodeType?: unknown }} */ (value).nodeType) === 'number'
    && typeof (/** @type {{ nodeName?: unknown }} */ (value).nodeName) === 'string';
}

/**
 * @param {string} tag  for the error message only
 * @param {ReadonlyArray<ElChild>} children
 * @param {(string | Node)[]} out
 * @returns {(string | Node)[]}
 */
function flattenChildren(tag, children, out) {
  for (const child of children) {
    if (child === null || child === undefined) continue; // suppress: not applicable
    if (Array.isArray(child)) { flattenChildren(tag, child, out); continue; }
    if (typeof child === 'string') { out.push(child); continue; }
    if (typeof child === 'number') { out.push(String(child)); continue; }
    if (isDomNode(child)) { out.push(child); continue; }
    throw new Error(`el(): <${tag}> given a child of type ${typeof child} — a child is text or an el() node, never anything else (markup arrives as DOM, not strings)`);
  }
  return out;
}

/**
 * Why an attribute NAME is refused, or null when it is permitted. The single
 * source both layers read: construction refuses the name outright, and the
 * serialise-time re-check refuses a node carrying it — so, exactly as with
 * the refused-element table (REFUSED_ELEMENT_CATEGORIES), there is no second
 * list to keep in step.
 * @param {string} name
 * @returns {string | null}
 */
function attributeNameRefusal(name) {
  if (EVENT_HANDLER_NAME.test(name)) {
    return `event-handler attribute "${name}" — behaviour is wired by enhance(), never by a markup attribute`;
  }
  if (!ATTRIBUTE_NAME_ALLOWLIST.has(name) && !ATTRIBUTE_NAME_PATTERN.test(name)) {
    return `attribute name "${name}" is not on the allowlist (site/v1/el.js) — attribute names are never data-derived; add a genuinely needed name there deliberately`;
  }
  return null;
}

/**
 * @param {HTMLElement} node
 * @param {string} name
 * @param {ElAttrValue} value
 * @returns {void}
 */
function setGuardedAttribute(node, name, value) {
  const refusal = attributeNameRefusal(name);
  if (refusal !== null) throw new Error(`el(): refusing ${refusal}`);
  if (value === null || value === undefined || value === false) return; // omit
  const str = value === true ? '' : String(value);
  if (name === 'style' && !passesStylePattern(str)) {
    throw new Error(`el(): refusing a style value outside the plain-declaration grammar (site/v1/el.js) — style carries geometry only, never functions, at-rules or escapes: ${str}`);
  }
  node.setAttribute(name, URL_VALUED_ATTRIBUTES.has(name) ? neutraliseDisallowedScheme(str) : str);
}

/**
 * Build a real DOM element. Children are TEXT unless they are DOM nodes;
 * null/undefined children and false/null/undefined attribute values are
 * omitted (the suppress command of ADR 0022's return protocol, applied to
 * arguments). All the residual guards documented at the top of this file run
 * here, fail-loud.
 * @param {string} tag
 * @param {Record<string, ElAttrValue> | null} [attrs]
 * @param {...ElChild} children
 * @returns {HTMLElement}
 */
export function el(tag, attrs = null, ...children) {
  if (typeof tag !== 'string' || !TAG_NAME_PATTERN.test(tag)) {
    throw new Error(`el(): invalid tag name ${JSON.stringify(tag)} — lowercase HTML element names only`);
  }
  const refused = refusedCategoryOf(tag);
  if (refused !== null) throw new Error(`el(): ${refused.refusal(tag)}`);
  // None of the drawing names is an HTML element: built here, one would be an
  // unknown HTML element that draws nothing.
  if (SVG_ELEMENTS.has(tag)) {
    throw new Error(`el(): <${tag}> is foreign content — build a drawing with svgEl(), which makes it in its own namespace`);
  }
  if (attrs !== null && (typeof attrs !== 'object' || Array.isArray(attrs) || isDomNode(attrs))) {
    throw new Error(`el(): <${tag}> attrs must be a plain object or null — got ${typeof attrs}; pass null when the element has attributes to skip`);
  }
  const node = resolveDocument().createElement(tag);
  if (attrs !== null) {
    for (const [name, value] of Object.entries(attrs)) setGuardedAttribute(node, name, value);
  }
  const flat = flattenChildren(tag, children, []);
  if (VOID_ELEMENTS.has(tag) && flat.length > 0) {
    throw new Error(`el(): void element <${tag}> cannot take children`);
  }
  for (const child of flat) {
    if (typeof child === 'string') continue;
    if (!PERMITTED_NODE_TYPES.has(child.nodeType)) {
      throw new Error(`el(): refusing ${child.nodeName} inside <${tag}> — a child is text or an element, so a comment or a fragment is never taken`);
    }
    const refusal = htmlChildRefusal(node, child);
    if (refusal !== null) throw new Error(`el(): refusing ${refusal}`);
    if (child.nodeType === ELEMENT_NODE) assertBuiltHereOrGuarded(tag, /** @type {Element} */ (child));
  }
  for (const child of flat) node.append(child);
  BUILT_HERE.add(node);
  return node;
}

// The elements el() has returned. Their parts were checked as they were built,
// so only a child missing from here is walked, and a page is not walked again
// at every level it is nested.
/** @type {WeakSet<Node>} */
const BUILT_HERE = new WeakSet();

/**
 * Hold a child built elsewhere to the whole-tree rules serialise() applies. A
 * page built in the browser is never serialised, so this is the only check such
 * a child meets (issue #1204). It does not see what is appended to an el()
 * element after it was built; serialise() does.
 * @param {string} tag  the parent, for the message
 * @param {Element} child
 * @returns {void}
 */
function assertBuiltHereOrGuarded(tag, child) {
  if (BUILT_HERE.has(child)) return;
  try {
    assertSerialisableTree(child);
  } catch (error) {
    throw new Error(`el(): refusing a child of <${tag}> that was built elsewhere — ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/**
 * Serialise an el()-built element to static HTML for build-time emission,
 * using the platform's HTML fragment serialisation (the outerHTML getter —
 * jsdom's serialiser at build time, the browser's in a page). Never a
 * hand-rolled escaper (ADR 0022 rejected that as the highest-risk code to get
 * subtly wrong).
 *
 * The only layer that inspects a tree as it STANDS. el() walks a child it did
 * not build itself, but appendChild and setAttribute reach a tree afterwards
 * without passing through el() at all. So a tree returned by el() can come to
 * carry both hazards below, and nothing but this walk refuses them then: the
 * whole tree is asserted to contain ONLY elements and text nodes, and no
 * element from any construction-refused category. What is added to a tree after
 * it was built, in a page that is never serialised, is not checked.
 * The two hazards:
 *   - a comment / processing-instruction / CDATA node, whose data the serialiser
 *     emits between its delimiters with NO markup escaping — a comment crafted to
 *     close early would re-introduce a live element (and an event handler) on
 *     browser reparse; refused because only elements and text are permitted;
 *   - a construction-refused element (rawtext, foreign-content, context-hazard
 *     such as <base>, content-fragment such as <template>) — refused through
 *     the SAME refusal table construction reads, so serialise can never fall
 *     behind what construction rejects.
 * @param {Element} node
 * @returns {string}
 */
export function serialise(node) {
  if (!isDomNode(node) || node.nodeType !== 1) {
    throw new Error('serialise(): expected an el()-built element');
  }
  const element = /** @type {Element} */ (node);
  assertSerialisableTree(element);
  return element.outerHTML;
}

// Node-type constants (the DOM's own numbering), named so the whole-tree check
// reads as intent rather than magic numbers.
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

// The node types a serialisable tree may hold: an allowlist of two. Anything
// else - a comment, a processing instruction, a CDATA section, or a type this
// list has never heard of - is refused because it is not on it, never because
// somebody remembered to name it.
const PERMITTED_NODE_TYPES = new Set([ELEMENT_NODE, TEXT_NODE]);

/**
 * Re-apply the construction-time attribute guards to an element as it actually
 * stands. Construction guards the attributes it is GIVEN; this reads the ones
 * the node CARRIES, so neither a node built outside el() nor an el() node
 * mutated after construction can carry an event handler or a script-scheme URL
 * into the output. Both checks read the same sources construction does
 * (attributeNameRefusal, the URL-valued set, safe-url's scheme allowlist).
 * @param {Element} element
 * @returns {void}
 */
function assertAttributesGuarded(element) {
  const tag = element.nodeName.toLowerCase();
  for (const attribute of element.attributes) {
    const name = attribute.name.toLowerCase();
    const refusal = attributeNameRefusal(name);
    if (refusal !== null) {
      throw new Error(`serialise(): refusing a tree whose <${tag}> carries ${refusal}`);
    }
    if (URL_VALUED_ATTRIBUTES.has(name) && !passesSchemeAllowlist(attribute.value)) {
      throw new Error(`serialise(): refusing a tree whose <${tag}> carries a ${name} whose scheme is not on the allowlist (site/v1/safe-url.js) — a URL that never passed through construction is not trusted at serialisation either`);
    }
    if (name === 'style' && !passesStylePattern(attribute.value)) {
      throw new Error(`serialise(): refusing a tree whose <${tag}> carries a style value outside the plain-declaration grammar (site/v1/el.js) — a style set through the CSSOM rather than through construction is not trusted at serialisation either: ${attribute.value}`);
    }
  }
}

/**
 * Walk the whole tree and refuse anything the platform serialiser would emit
 * unsafely: any node that is not an element or a text node (comment / PI /
 * CDATA), and any element from a construction-refused category. The two checks
 * together mean the serialised output can only contain el()-shaped, escaped
 * content — the property the whole foundation rests on.
 * @param {Element} root
 * @returns {void}
 */
function assertSerialisableTree(root) {
  // The root has no parent to vouch for it, so it is held to the same rule as
  // a child of HTML: an HTML element, or a whole drawing.
  const rootRefusal = foreignChildRefusal(root);
  if (rootRefusal !== null && refusedCategoryOf(root.nodeName.toLowerCase()) === null) {
    throw new Error(`serialise(): refusing a tree with ${rootRefusal}`);
  }
  /** @type {Element[]} */
  const stack = [root];
  while (stack.length > 0) {
    const current = /** @type {Element} */ (stack.pop());
    const named = qualifiedNameRefusal(current);
    if (named !== null) throw new Error(`serialise(): refusing a tree in which ${named}`);
    if (carriesUnlistedIsValue(current)) {
      throw new Error(`serialise(): refusing a tree in which <${current.nodeName.toLowerCase()}> was made as a customised built-in — it is written out with an attribute that is not among those it carries, so no check here has seen it`);
    }
    const inDrawing = current.namespaceURI === SVG_NAMESPACE;
    if (inDrawing) {
      assertDrawingElementGuarded(current);
    } else {
      assertHtmlElementGuarded(current);
    }
    for (const child of current.childNodes) {
      if (!PERMITTED_NODE_TYPES.has(child.nodeType)) {
        throw new Error('serialise(): refusing a tree containing a non-element, non-text node (comment/processing-instruction/CDATA) — its data would serialise with no markup escaping, so a smuggled comment could re-introduce live markup on reparse');
      }
      const refusal = inDrawing
        ? svgChildRefusal(current.localName, child)
        : htmlChildRefusal(current, child);
      if (refusal !== null) throw new Error(`serialise(): refusing a tree with ${refusal}`);
      if (child.nodeType === ELEMENT_NODE) stack.push(/** @type {Element} */ (child));
    }
  }
}

/**
 * The serialise-time checks on one HTML element: not from a refused category,
 * not a drawing name in the wrong namespace, and its attributes as guarded as
 * construction would have left them.
 * @param {Element} element
 * @returns {void}
 */
function assertHtmlElementGuarded(element) {
  const tag = element.nodeName.toLowerCase();
  const refused = refusedCategoryOf(tag);
  if (refused !== null) {
    throw new Error(`serialise(): refusing a tree containing <${tag}> — ${refused.why}`);
  }
  if (element.namespaceURI !== HTML_NAMESPACE) {
    throw new Error(`serialise(): refusing a tree containing <${tag}> from a namespace with no context here`);
  }
  if (SVG_ELEMENTS.has(tag)) {
    throw new Error(`serialise(): refusing a tree containing an HTML-namespace <${tag}> — a drawing element made outside svgEl() is an unknown HTML element, not a drawing`);
  }
  assertAttributesGuarded(element);
}

/**
 * Why HTML cannot hold this child, or null when it may; text is always
 * permitted, being entity-escaped by the serialiser.
 * @param {Element} parent
 * @param {Node} child
 * @returns {string | null}
 */
function htmlChildRefusal(parent, child) {
  if (child.nodeType === TEXT_NODE) return null;
  const parentTag = parent.nodeName.toLowerCase();
  if (TEXT_ONLY_ELEMENTS.has(parentTag)) {
    return `<${child.nodeName.toLowerCase()}> inside <${parentTag}>, which holds text only — a parser would read the element back as text`;
  }
  return paragraphNestingRefusal(parentTag, child.nodeName.toLowerCase())
    ?? foreignChildRefusal(/** @type {Element} */ (child));
}

/**
 * The serialise-time checks on one drawing element: on the list, and carrying
 * only attributes the drawing context admits, in no namespace, each within its
 * grammar. Names are compared as written.
 * @param {Element} element
 * @returns {void}
 */
function assertDrawingElementGuarded(element) {
  if (!SVG_ELEMENTS.has(element.localName)) {
    throw new Error(`serialise(): refusing a tree containing the drawing element <${element.localName}> — not one a drawing may hold`);
  }
  for (const attribute of element.attributes) {
    const refusal = attribute.namespaceURI !== null
      ? `attribute "${attribute.name}" in a namespace — a drawing carries none`
      : svgAttributeRefusal(attribute.name, attribute.value);
    if (refusal !== null) {
      throw new Error(`serialise(): refusing a tree whose <${element.localName}> carries ${refusal}`);
    }
  }
}
