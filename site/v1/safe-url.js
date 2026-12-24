// @ts-check
// v1 URL SCHEME ALLOWLIST (issue #969): the copy the pages ship of
// passesSchemeAllowlist / neutraliseDisallowedScheme in src/ci/render/html.ts.
// The two copies are held to each other over the link-target corpus
// (src/testing/link-target-corpus.ts) by src/ci/render/html.test.ts.
//
// A URL-typed value reaching an href/src is judged by what the URL PARSER
// MAKES OF IT - the parser the browser itself applies - and never by the look
// of its text. A value passes in exactly two cases:
//
//   - it writes its own scheme, and that scheme is http, https, or mailto
//     (none can execute script), so javascript:/data:/vbscript: and every
//     other scheme is refused however it is cased or padded;
//   - it writes no scheme, and resolves within the origin of the page that
//     carries it: a path, query, or fragment on this site.
//
// Everything else is refused and becomes the inert '#': a value that writes no
// scheme yet resolves to another host (the `//host` form and each of its
// spellings, which borrow the page's scheme to leave the site), and a value
// the parser cannot read at all.
//
// The text is not inspected because the parser rewrites it first: it strips
// leading and trailing C0 controls and spaces, deletes tab, line feed, and
// carriage return from anywhere, and reads a backslash as a slash. A test for
// a leading pair of slashes, run on the trimmed text, was passed by fifteen
// spellings in the link-target corpus that a browser resolves to another host
// - a tab between the slashes, a U+0001 in front of them - because trim() and
// the parser remove different characters (issue #1204). Any check on the text
// has to reproduce that rewriting exactly; asking the parser for its answer
// cannot disagree with it.
//
// WHAT THIS ESTABLISHES, AND WHAT IT DOES NOT (issue #990). These functions are
// named for their MECHANISM — a scheme allowlist — and not for a verdict about
// the URL, because the property they establish is narrower than "safe":
//
//   - the SCHEME is cleared, the DESTINATION is not. An allowlisted scheme says
//     nothing about where the URL points: `https://<hostile-host>/…` passes, as
//     does an authority carrying credentials. Anything needing a trusted
//     destination — an outbound redirect target, say — needs its own host check
//     ON TOP of this one; this is not that check.
//   - a value with no scheme is cleared as far as the ORIGIN, and no further.
//     It stays on this site; which page of the site it reaches, and whether
//     that page exists, is not looked at.
//
// So a `true` result means "this value will not execute script by virtue of its
// scheme, and leaves the site only if it names where it is going" — no more.
// Callers must not read it as a general safety verdict.

const ALLOWED_URL_SCHEMES = new Set(['http:', 'https:', 'mailto:']);

// Stand-ins for the page that carries the value: two, on different hosts and
// under both schemes the site is served on. A value with no scheme must land
// on the origin of EACH. One stand-in would be passed by a value that names
// that stand-in's own host, which is still a value that names a host.
const STAND_IN_PAGES = ['https://page-one.invalid/section/page.html', 'http://page-two.invalid/section/page.html'];

/**
 * @param {string} value
 * @param {string} [base]
 * @returns {URL | null} null where the parser refuses the value
 */
function parseOrNull(value, base) {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

/**
 * @param {string} value
 * @returns {boolean}
 */
function parsesToAnAllowedSchemeOrThePageOrigin(value) {
  const withOwnScheme = parseOrNull(value);
  if (withOwnScheme !== null) return ALLOWED_URL_SCHEMES.has(withOwnScheme.protocol);
  return STAND_IN_PAGES.every((page) => {
    const resolved = parseOrNull(value, page);
    return resolved !== null && resolved.origin === new URL(page).origin;
  });
}

/**
 * Whether the value names an allowed scheme or, naming none, stays on the
 * origin of its page. NOT a judgement that the URL is safe (see the note at
 * the top).
 * @param {string} url
 * @returns {boolean}
 */
export function passesSchemeAllowlist(url) {
  const value = String(url);
  // The value as given is the one the attribute stores and the browser
  // parses. Its trimmed form is judged as well because trim() also removes
  // characters the parser keeps (no-break space, byte-order mark, line
  // separator), and a reader that trims first - the build's scan of its own
  // output does - would otherwise meet a `//host` or a script scheme in a
  // value this guard had passed.
  return parsesToAnAllowedSchemeOrThePageOrigin(value) && parsesToAnAllowedSchemeOrThePageOrigin(value.trim());
}

/**
 * Returns the url unchanged when its scheme is on the allowlist, or the inert
 * '#' when it is not. Neutralises the SCHEME only — it does not vet the
 * destination (see the note at the top of this module).
 * @param {string} url
 * @returns {string}
 */
export function neutraliseDisallowedScheme(url) {
  return passesSchemeAllowlist(url) ? url : '#';
}
