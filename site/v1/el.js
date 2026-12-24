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
//   - SVG / MathML foreign content needs its own namespace context
//     (createElementNS + different serialisation rules) and is refused until
//     that context exists.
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

// Foreign-content roots: they need createElementNS and namespace-aware
// serialisation (ADR 0022: "SVG / foreign content handled in its own
// context"). Refused until that context exists, so an SVG built through the
// HTML path can never serialise under the wrong rules.
const FOREIGN_CONTENT_ROOTS = new Set(['svg', 'math']);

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
    why: 'foreign content (svg/math) needing namespace-aware serialisation',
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
const URL_VALUED_ATTRIBUTES = new Set(['href', 'src', 'cite']);

// Event-handler attribute names (onclick, onerror, ONLOAD, …): checked first
// and named in their own error, because a handler smuggled through markup is
// the classic evasion the allowlist exists to stop.
const EVENT_HANDLER_NAME = /^on/i;

// Tag names: lowercase ASCII only. Custom-element names (hyphenated) are
// deliberately outside the pattern — ADR 0022 reserves custom elements for a
// component that genuinely needs per-instance lifecycle, which none does yet.
const TAG_NAME_PATTERN = /^[a-z][a-z0-9]*$/;

// ---------------------------------------------------------------------------
// The render document: the browser's own `document` when one exists (browser,
// jsdom test environment), otherwise the injected build backend. The build
// (src/ci/build-v1-chip.ts and successors) supplies a jsdom document once at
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
    if (typeof child !== 'string' && child.nodeType === ELEMENT_NODE) {
      const refusal = paragraphNestingRefusal(tag, child.nodeName.toLowerCase());
      if (refusal !== null) throw new Error(`el(): refusing ${refusal}`);
    }
  }
  for (const child of flat) node.append(child);
  return node;
}

/**
 * Serialise an el()-built element to static HTML for build-time emission,
 * using the platform's HTML fragment serialisation (the outerHTML getter —
 * jsdom's serialiser at build time, the browser's in a page). Never a
 * hand-rolled escaper (ADR 0022 rejected that as the highest-risk code to get
 * subtly wrong).
 *
 * The only layer that inspects what a tree HOLDS. el() checks the tag it is
 * asked to build, but takes any prebuilt DOM node as a child without looking
 * inside it - an element made elsewhere, a comment, a fragment carrying
 * either - and appendChild reaches a tree without passing through el() at all.
 * So a tree returned by el() can carry both hazards below, and nothing but
 * this walk refuses them: the whole tree is asserted to contain ONLY elements
 * and text nodes, and no element from any construction-refused category. A
 * tree that is mounted in a page and never serialised is not checked.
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
  /** @type {Element[]} */
  const stack = [root];
  while (stack.length > 0) {
    const current = /** @type {Element} */ (stack.pop());
    const currentTag = current.nodeName.toLowerCase();
    const refused = refusedCategoryOf(currentTag);
    if (refused !== null) {
      throw new Error(`serialise(): refusing a tree containing <${currentTag}> — ${refused.why}`);
    }
    assertAttributesGuarded(current);
    for (const child of current.childNodes) {
      if (!PERMITTED_NODE_TYPES.has(child.nodeType)) {
        throw new Error('serialise(): refusing a tree containing a non-element, non-text node (comment/processing-instruction/CDATA) — its data would serialise with no markup escaping, so a smuggled comment could re-introduce live markup on reparse');
      }
      if (child.nodeType === TEXT_NODE) continue; // text is entity-escaped by the serialiser
      const refusal = paragraphNestingRefusal(currentTag, child.nodeName.toLowerCase());
      if (refusal !== null) {
        throw new Error(`serialise(): refusing a tree with ${refusal}`);
      }
      stack.push(/** @type {Element} */ (child));
    }
  }
}
