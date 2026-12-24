/**
 * The lowest-level shared HTML helpers every other render module builds on:
 * the repository URL, HTML escaping, and the leave-the-site external-link
 * affordance. Kept dependency-free so any sibling render module can import
 * these without a cycle.
 *
 * No behaviour of its own - these are the same helpers the dataset-pages build
 * has always emitted, so the generated HTML is byte-for-byte unchanged.
 */

export const REPO_URL = 'https://github.com/MysterAitch/amateur-callsigns-file-watch';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // The apostrophe is escaped too (issue #966): an attribute the escaper's
    // contract assumes is double-quoted stays safe even if a caller ever emits
    // a single-quoted one, closing the one HTML metacharacter the set omitted.
    .replace(/'/g, '&#x27;');
}

// ---- URL scheme allowlist (issue #969) ----
// URL-typed, witness- and meta-derived values are UNTRUSTED and reach href/src
// sinks. This is the build's copy of the guard the pages ship as
// site/v1/safe-url.js; the rule, why it judges the parser's result and not the
// text, and what a pass does and does not establish (issue #990) are stated
// there, once. The two copies are held to each other over the link-target
// corpus by html.test.ts.
//
// http is on the allowlist because the archived FOI correspondence carries
// legitimate historical http:// links, rendered verbatim - a safe (if
// insecure-transport) scheme, never an XSS vector.
const ALLOWED_URL_SCHEMES = new Set(['http:', 'https:', 'mailto:']);

// Stand-ins for the page that carries the value; why there are two is stated
// beside their twins in site/v1/safe-url.js.
const STAND_IN_PAGES = ['https://page-one.invalid/section/page.html', 'http://page-two.invalid/section/page.html'];

// null where the parser refuses the value.
function parseOrNull(value: string, base?: string): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

function parsesToAnAllowedSchemeOrThePageOrigin(value: string): boolean {
  const withOwnScheme = parseOrNull(value);
  if (withOwnScheme !== null) return ALLOWED_URL_SCHEMES.has(withOwnScheme.protocol);
  return STAND_IN_PAGES.every((page) => {
    const resolved = parseOrNull(value, page);
    return resolved !== null && resolved.origin === new URL(page).origin;
  });
}

// Whether the value names an allowed scheme or, naming none, stays on the
// origin of its page. NOT a judgement that the URL is safe. The value is
// judged as given and again trimmed, for the reason given in
// site/v1/safe-url.js.
export function passesSchemeAllowlist(url: string): boolean {
  return parsesToAnAllowedSchemeOrThePageOrigin(url) && parsesToAnAllowedSchemeOrThePageOrigin(url.trim());
}

// Returns the url unchanged when its scheme is on the allowlist, or the inert
// '#' when it is not - so a neutralised link lands nowhere rather than firing a
// javascript:/data:/vbscript: payload. Neutralises the SCHEME only; it does not
// vet the destination (see the note above).
export function neutraliseDisallowedScheme(url: string): string {
  return passesSchemeAllowlist(url) ? url : '#';
}

// ---- Writing a link target into markup (issue #1204) ----
// The text to put between the double quotes of an href or src, for a link
// target handed over as a URL. The value is judged and then escaped, in that
// order and in this one place, so that the value the guard judged and the
// value the browser decodes are the same value.
//
// The argument is the URL ITSELF, never markup: a caller must not escape it
// first. externalLink once took "pre-built (already entity-safe)" text, judged
// it as given, and wrote it unescaped. Over the markup-spelt half of the
// link-target corpus that handed the browser a refused target for sixteen of
// twenty-nine values (two slashes or a script scheme's colon spelt as
// character references pass a guard that reads them as text and are decoded by
// the page), and let four more end the attribute with a double quote and add
// attributes or elements of their own. Escaping after judging removes the
// difference; escaping text that is already escaped only yields a link that is
// visibly wrong, never one that was not judged.
//
// A carriage return and a NUL are the two characters markup cannot carry
// unchanged (an HTML parser turns them into a line feed and U+FFFD), so a
// value holding either cannot be published as the value that was judged and
// becomes the inert '#'.
const CARRIAGE_RETURN = String.fromCharCode(13);
const NUL = String.fromCharCode(0);

export function linkTargetAttribute(url: string): string {
  if (url.includes(CARRIAGE_RETURN) || url.includes(NUL)) return '#';
  return escapeHtml(neutraliseDisallowedScheme(url));
}

// ---- Shared affordances (issue #310) ----
// One definition each, reused across sections, so a given kind of link or
// value looks and behaves the same site-wide. Static, no JS: they emit plain
// HTML + the shared CSS, so the affordance works with JavaScript disabled.

// A link that LEAVES the site (or otherwise opens in a new browser tab): a
// trailing ↗ marker (decorative, so hidden from assistive tech) plus a
// visually-hidden "(opens in a new tab)" that announces the behaviour to a
// screen-reader, and rel="noopener" for the isolation a new tab needs. Only
// for links that leave the site's own pages - internal navigation stays a
// plain <a> so the two are visually and behaviourally distinguishable. This
// generalises the one-off series-nav ↗ into a single reusable convention.
export function externalLink(href: string, text: string, options: { escapeText?: boolean } = {}): string {
  const label = options.escapeText === false ? text : escapeHtml(text);
  return `<a href="${linkTargetAttribute(href)}" target="_blank" rel="noopener">${label} <span class="ext-marker" aria-hidden="true">↗</span><span class="visually-hidden"> (opens in a new tab)</span></a>`;
}

// A deep link into the interactive Explore SQL console (site/explore.js),
// pre-filled with a specific database and query (issue #333). When a report
// sentence describes a SPECIFIC filtered view, it should send the reader to
// exactly that pre-filtered query rather than the empty tool they must
// re-filter; the console reads ?db= and ?sql= on load, pre-fills its controls,
// announces the pre-filled state and auto-runs a well-formed query. `relToRoot`
// places explore.html at the caller's relative depth (e.g. '../../../' from a
// dataset entry page). The query is percent-encoded and the two params are
// joined with the &amp; entity so the href is valid inside a double-quoted
// attribute — the same convention the hand-authored explore.html?…sql= links
// use. With JavaScript off the link still lands on the console with the query
// visible and editable, so the no-JS fallback stays meaningful.
export function exploreDeepLink(relToRoot: string, db: string, sql: string): string {
  return `${relToRoot}explore.html?db=${encodeURIComponent(db)}&amp;sql=${encodeURIComponent(sql)}`;
}
