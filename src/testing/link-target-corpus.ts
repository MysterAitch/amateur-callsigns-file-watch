// Link-target corpus with known answers, shared by the tests of the two URL
// guards (site/v1/safe-url.js and src/ci/render/html.ts).
//
// Each entry records, BESIDE the value, what a browser does with it as a link
// target on a page of this site - decided from the URL standard's parsing
// rules before any guard was run over it, and confirmed in two independent
// parsers by the tests that consume this file. A guard is then judged by
// DISAGREEMENT with these answers, never by inspection of its own source.
//
// The rules of the URL standard the entries exercise:
//   - leading and trailing C0 controls and spaces (U+0000 to U+0020) are
//     stripped before parsing;
//   - tab, line feed, and carriage return are removed from ANYWHERE in the
//     value; no other character is;
//   - for http and https a backslash is read as a slash;
//   - a scheme is ASCII letters, digits, plus, hyphen, and full stop up to the
//     first colon, case-insensitive; anything else before a colon means there
//     is no scheme and the value is relative.
//
// Values are written with escape sequences so that no raw control character
// sits in this file.

// The page every value is resolved against.
export const LINK_TARGET_BASE = 'https://record.example/v1/callsign.html';

// What the browser makes of the value on that page:
//   same-site       - no scheme written; resolves within the page's own origin
//   leaves-site     - no scheme written, yet resolves to ANOTHER host: the
//                     page's scheme is inherited and the reader is taken away
//   named-allowed   - writes http, https, or mailto itself
//   named-refused   - writes any other scheme (script, data, file, ...)
//   unparseable     - the parser fails; the link goes nowhere
export type LinkTargetOutcome = 'same-site' | 'leaves-site' | 'named-allowed' | 'named-refused' | 'unparseable';

export interface LinkTargetCase {
  readonly name: string;
  readonly value: string;
  // The exact URL the value resolves to against LINK_TARGET_BASE, or null
  // where parsing fails.
  readonly resolvesTo: string | null;
  readonly outcome: LinkTargetOutcome;
  // What a guard must say. 'refuse' on every outcome but same-site and
  // named-allowed; also on the few same-site entries marked as deliberately
  // stricter than the browser, each with its reason beside it.
  readonly verdict: 'allow' | 'refuse';
}

// The yardstick for strictness: the form both guards took before they judged
// the parsed result - trim, fold backslashes to slashes, test for a leading
// pair of slashes, and only then parse. It read fifteen of the leaves-site
// entries below as relative, because trim() leaves most C0 controls in place
// and removes nothing from the middle of a value. A guard may refuse more than
// this did; the tests hold it to never refusing less, and pin by name the
// entries on which the two differ.
export function trimFirstCheck(value: string): boolean {
  const raw = value.trim().replace(/\\/g, '/');
  if (raw === '') return true;
  if (raw.startsWith('//')) return false;
  let parsed: URL | null = null;
  try {
    parsed = new URL(raw);
  } catch {
    parsed = null;
  }
  if (parsed === null) return true;
  return ['http:', 'https:', 'mailto:'].includes(parsed.protocol);
}

// The entries trimFirstCheck allowed that a guard must refuse: every one a
// value with no scheme that a browser resolves to another host, plus the two
// absolute forms that fail to parse.
export const ALLOWED_BY_TRIM_FIRST_CHECK_AND_NOW_REFUSED: readonly string[] = [
  'leading NUL before two slashes',
  'leading U+0001 before two slashes',
  'leading U+0008 before two slashes',
  'leading escape character before two slashes',
  'leading U+001F before two slashes',
  'leading run of mixed controls and spaces before two slashes',
  'tab between the two slashes',
  'line feed between the two slashes',
  'carriage return between the two slashes',
  'carriage return and line feed between the two slashes',
  'leading control, then tab between the two slashes',
  'tab between two backslashes',
  'slash, line feed, backslash, then a host',
  'leading U+0001 before two backslashes',
  'leading U+001F before slash and backslash',
  'https with a space inside the host',
  'http with an unclosed bracket for a host',
];

const ELSEWHERE = 'https://elsewhere.example/x';

export const LINK_TARGET_CORPUS: readonly LinkTargetCase[] = [
  // --- No scheme, another host: the two-slash form and its plain spellings ---
  { name: 'two slashes then a host', value: '//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'three slashes then a host', value: '///elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'four slashes then a host', value: '////elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'two slashes, credentials naming this site, then a host', value: '//record.example@elsewhere.example/x', resolvesTo: 'https://record.example@elsewhere.example/x', outcome: 'leaves-site', verdict: 'refuse' },
  // The guards resolve a value with no scheme against stand-in pages on these
  // two hosts. Naming a stand-in's own host must not read as staying put.
  { name: 'two slashes then the host of the first stand-in page', value: '//page-one.invalid/x', resolvesTo: 'https://page-one.invalid/x', outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'two slashes then the host of the second stand-in page', value: '//page-two.invalid/x', resolvesTo: 'https://page-two.invalid/x', outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'slash and backslash then the host of the first stand-in page', value: '/\\page-one.invalid/x', resolvesTo: 'https://page-one.invalid/x', outcome: 'leaves-site', verdict: 'refuse' },

  // --- The same, with characters the parser strips from the front ---
  { name: 'leading tab before two slashes', value: '\t//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading line feed before two slashes', value: '\n//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading carriage return before two slashes', value: '\r//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading space before two slashes', value: ' //elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading NUL before two slashes', value: '\u0000//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading U+0001 before two slashes', value: '\u0001//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading U+0008 before two slashes', value: '\u0008//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading vertical tab before two slashes', value: '\u000B//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading form feed before two slashes', value: '\u000C//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading escape character before two slashes', value: '\u001B//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading U+001F before two slashes', value: '\u001F//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading run of mixed controls and spaces before two slashes', value: ' \u0001\t\u001F \n//elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'trailing tab after a two-slash target', value: '//elsewhere.example/x\t', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },

  // --- The same, with characters the parser removes from the middle ---
  { name: 'tab between the two slashes', value: '/\t/elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'line feed between the two slashes', value: '/\n/elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'carriage return between the two slashes', value: '/\r/elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'carriage return and line feed between the two slashes', value: '/\r\n/elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'tab after the two slashes', value: '//\telsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'tab inside the host after two slashes', value: '//else\twhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading control, then tab between the two slashes', value: '\u0001/\t/elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },

  // --- Backslashes standing in for slashes ---
  { name: 'two backslashes then a host', value: '\\\\elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'slash then backslash then a host', value: '/\\elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'backslash then slash then a host', value: '\\/elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'tab between two backslashes', value: '\\\t\\elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'slash, line feed, backslash, then a host', value: '/\n\\elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading U+0001 before two backslashes', value: '\u0001\\\\elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'leading U+001F before slash and backslash', value: '\u001F/\\elsewhere.example/x', resolvesTo: ELSEWHERE, outcome: 'leaves-site', verdict: 'refuse' },

  // --- Near misses: look like the above, but the parser keeps the character,
  //     so the value stays a path on this site ---
  { name: 'space between two slashes', value: '/ /elsewhere.example/x', resolvesTo: 'https://record.example/%20/elsewhere.example/x', outcome: 'same-site', verdict: 'allow' },
  { name: 'U+0001 between two slashes', value: '/\u0001/elsewhere.example/x', resolvesTo: 'https://record.example/%01/elsewhere.example/x', outcome: 'same-site', verdict: 'allow' },
  { name: 'percent-encoded tab between two slashes', value: '/%09/elsewhere.example/x', resolvesTo: 'https://record.example/%09/elsewhere.example/x', outcome: 'same-site', verdict: 'allow' },
  { name: 'percent-encoded slashes then a host', value: '%2F%2Felsewhere.example/x', resolvesTo: 'https://record.example/v1/%2F%2Felsewhere.example/x', outcome: 'same-site', verdict: 'allow' },
  { name: 'dot then two slashes then a host', value: './/elsewhere.example/x', resolvesTo: 'https://record.example/v1//elsewhere.example/x', outcome: 'same-site', verdict: 'allow' },
  { name: 'two slashes inside a query', value: '?next=//elsewhere.example/x', resolvesTo: 'https://record.example/v1/callsign.html?next=//elsewhere.example/x', outcome: 'same-site', verdict: 'allow' },
  { name: 'two slashes inside a fragment', value: '#//elsewhere.example/x', resolvesTo: 'https://record.example/v1/callsign.html#//elsewhere.example/x', outcome: 'same-site', verdict: 'allow' },
  { name: 'two slashes in the middle of a path', value: '/a//b', resolvesTo: 'https://record.example/a//b', outcome: 'same-site', verdict: 'allow' },
  { name: 'backslash inside a relative path', value: 'x\\y', resolvesTo: 'https://record.example/v1/x/y', outcome: 'same-site', verdict: 'allow' },

  // --- Same-site in a browser, refused all the same. JavaScript's trim()
  //     removes these leading characters and the URL parser does not, so a
  //     reader that trims first (the build's output scan, any hand-written
  //     consumer) sees the two-slash or script form. Refusing costs a link
  //     nobody would write; allowing it leaves the guards disagreeing. ---
  { name: 'leading no-break space before two slashes', value: '\u00A0//elsewhere.example/x', resolvesTo: 'https://record.example/v1/%C2%A0//elsewhere.example/x', outcome: 'same-site', verdict: 'refuse' },
  { name: 'leading byte-order mark before two slashes', value: '\uFEFF//elsewhere.example/x', resolvesTo: 'https://record.example/v1/%EF%BB%BF//elsewhere.example/x', outcome: 'same-site', verdict: 'refuse' },
  { name: 'leading line separator before two slashes', value: '\u2028//elsewhere.example/x', resolvesTo: 'https://record.example/v1/%E2%80%A8//elsewhere.example/x', outcome: 'same-site', verdict: 'refuse' },
  { name: 'leading no-break space before a script scheme', value: '\u00A0javascript:void(0)', resolvesTo: 'https://record.example/v1/%C2%A0javascript:void(0)', outcome: 'same-site', verdict: 'refuse' },
  { name: 'leading byte-order mark before a script scheme', value: '\uFEFFjavascript:void(0)', resolvesTo: 'https://record.example/v1/%EF%BB%BFjavascript:void(0)', outcome: 'same-site', verdict: 'refuse' },
  // Same-site only because the page happens to be served from the host the
  // value names: a host is written, so on any other host it leaves.
  { name: 'two slashes then the host of the page itself', value: '//record.example/x', resolvesTo: 'https://record.example/x', outcome: 'same-site', verdict: 'refuse' },

  // --- A scheme that is not allowed, plain and disguised ---
  { name: 'script scheme', value: 'javascript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'script scheme in upper case', value: 'JAVASCRIPT:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'script scheme in mixed case', value: 'JaVaScRiPt:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'tab inside the script scheme name', value: 'java\tscript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'line feed inside the script scheme name', value: 'java\nscript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'carriage return inside the script scheme name', value: 'java\rscript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'tab, line feed, and carriage return scattered through the script scheme name', value: 'j\na\tv\ra\r\nscript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'tab between the script scheme name and its colon', value: 'javascript\t:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'leading spaces before the script scheme', value: '   javascript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'leading tab and line feed before the script scheme', value: '\t\njavascript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'leading NUL before the script scheme', value: '\u0000javascript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'leading U+0001 before the script scheme', value: '\u0001javascript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'leading vertical tab before the script scheme', value: '\u000Bjavascript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'leading U+001F before the script scheme', value: '\u001Fjavascript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'leading control then a tab inside the script scheme name', value: '\u0001 java\tscript:void(0)', resolvesTo: 'javascript:void(0)', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'data scheme carrying markup', value: 'data:text/html,<p>x</p>', resolvesTo: 'data:text/html,<p>x</p>', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'data scheme in upper case', value: 'DATA:text/plain,x', resolvesTo: 'data:text/plain,x', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'tab inside the data scheme name', value: 'd\tata:text/plain,x', resolvesTo: 'data:text/plain,x', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'leading U+0001 before the data scheme', value: '\u0001data:text/plain,x', resolvesTo: 'data:text/plain,x', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'vbscript scheme', value: 'vbscript:x', resolvesTo: 'vbscript:x', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'file scheme', value: 'file:///etc/hosts', resolvesTo: 'file:///etc/hosts', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'ftp scheme', value: 'ftp://elsewhere.example/x', resolvesTo: 'ftp://elsewhere.example/x', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'an invented scheme', value: 'callsign:M7TEE', resolvesTo: 'callsign:M7TEE', outcome: 'named-refused', verdict: 'refuse' },

  // --- Refused targets that end like a page or a file. A check that accepts a
  //     target for its ending (a link pattern keyed on the extension) reads
  //     these as documents of this site ---
  { name: 'two slashes then a host and a page file', value: '//elsewhere.example/page.html', resolvesTo: 'https://elsewhere.example/page.html', outcome: 'leaves-site', verdict: 'refuse' },
  { name: 'script scheme ending in a page file name', value: 'javascript:void.html', resolvesTo: 'javascript:void.html', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'data scheme ending in a document file name', value: 'data:text/html,page.pdf', resolvesTo: 'data:text/html,page.pdf', outcome: 'named-refused', verdict: 'refuse' },
  { name: 'slash and backslash then a host and a data file', value: '/\\elsewhere.example/rows.csv', resolvesTo: 'https://elsewhere.example/rows.csv', outcome: 'leaves-site', verdict: 'refuse' },

  // --- Near misses: no scheme results, because the parser keeps a character
  //     that cannot be part of a scheme name ---
  { name: 'U+0001 inside the script scheme name', value: 'java\u0001script:void(0)', resolvesTo: 'https://record.example/v1/java%01script:void(0)', outcome: 'same-site', verdict: 'allow' },
  { name: 'vertical tab inside the script scheme name', value: 'java\u000Bscript:void(0)', resolvesTo: 'https://record.example/v1/java%0Bscript:void(0)', outcome: 'same-site', verdict: 'allow' },
  { name: 'space inside the script scheme name', value: 'java script:void(0)', resolvesTo: 'https://record.example/v1/java%20script:void(0)', outcome: 'same-site', verdict: 'allow' },
  { name: 'percent-encoded letter in the script scheme name', value: '%6Aavascript:void(0)', resolvesTo: 'https://record.example/v1/%6Aavascript:void(0)', outcome: 'same-site', verdict: 'allow' },
  { name: 'slash before the script scheme name', value: '/javascript:void(0)', resolvesTo: 'https://record.example/javascript:void(0)', outcome: 'same-site', verdict: 'allow' },

  // --- Parsing fails: the link goes nowhere ---
  { name: 'two slashes and nothing else', value: '//', resolvesTo: null, outcome: 'unparseable', verdict: 'refuse' },
  { name: 'two slashes then an unclosed bracket', value: '//[', resolvesTo: null, outcome: 'unparseable', verdict: 'refuse' },
  { name: 'https with a space inside the host', value: 'https://else where.example/x', resolvesTo: null, outcome: 'unparseable', verdict: 'refuse' },
  { name: 'http with an unclosed bracket for a host', value: 'http://[', resolvesTo: null, outcome: 'unparseable', verdict: 'refuse' },

  // --- Ordinary links, which must stay allowed ---
  { name: 'empty value', value: '', resolvesTo: 'https://record.example/v1/callsign.html', outcome: 'same-site', verdict: 'allow' },
  { name: 'fragment', value: '#section', resolvesTo: 'https://record.example/v1/callsign.html#section', outcome: 'same-site', verdict: 'allow' },
  { name: 'query', value: '?c=M7TEE', resolvesTo: 'https://record.example/v1/callsign.html?c=M7TEE', outcome: 'same-site', verdict: 'allow' },
  { name: 'sibling page with query and fragment', value: 'callsign.html?c=G4ABC#history', resolvesTo: 'https://record.example/v1/callsign.html?c=G4ABC#history', outcome: 'same-site', verdict: 'allow' },
  { name: 'parent-relative path', value: '../datasets/index.html', resolvesTo: 'https://record.example/datasets/index.html', outcome: 'same-site', verdict: 'allow' },
  { name: 'root-relative path', value: '/datasets/index.html', resolvesTo: 'https://record.example/datasets/index.html', outcome: 'same-site', verdict: 'allow' },
  { name: 'root-relative path wrapped in spaces', value: ' /datasets/index.html ', resolvesTo: 'https://record.example/datasets/index.html', outcome: 'same-site', verdict: 'allow' },
  { name: 'the site root', value: '/', resolvesTo: 'https://record.example/', outcome: 'same-site', verdict: 'allow' },
  { name: 'words that are not a URL', value: 'not a url at all', resolvesTo: 'https://record.example/v1/not%20a%20url%20at%20all', outcome: 'same-site', verdict: 'allow' },
  { name: 'page with an entity-escaped query separator', value: 'explore.html?db=x&amp;sql=y', resolvesTo: 'https://record.example/v1/explore.html?db=x&amp;sql=y', outcome: 'same-site', verdict: 'allow' },
  { name: 'https scheme with no slashes', value: 'https:datasets/index.html', resolvesTo: 'https://record.example/v1/datasets/index.html', outcome: 'named-allowed', verdict: 'allow' },
  { name: 'absolute https to this site', value: 'https://record.example/datasets/index.html', resolvesTo: 'https://record.example/datasets/index.html', outcome: 'named-allowed', verdict: 'allow' },
  { name: 'absolute https to another site', value: 'https://www.ofcom.org.uk/opendata', resolvesTo: 'https://www.ofcom.org.uk/opendata', outcome: 'named-allowed', verdict: 'allow' },
  { name: 'absolute https in upper case', value: 'HTTPS://WWW.OFCOM.ORG.UK/opendata', resolvesTo: 'https://www.ofcom.org.uk/opendata', outcome: 'named-allowed', verdict: 'allow' },
  { name: 'absolute https with a second URL in its path', value: 'https://web.archive.org/web/2020/https://ofcom.org.uk/x?a=1&b=2', resolvesTo: 'https://web.archive.org/web/2020/https://ofcom.org.uk/x?a=1&b=2', outcome: 'named-allowed', verdict: 'allow' },
  { name: 'absolute http', value: 'http://www.ofcom.org.uk/disclaimer/', resolvesTo: 'http://www.ofcom.org.uk/disclaimer/', outcome: 'named-allowed', verdict: 'allow' },
  { name: 'absolute http carrying credentials', value: 'http://user:pw@untrusted.example', resolvesTo: 'http://user:pw@untrusted.example/', outcome: 'named-allowed', verdict: 'allow' },
  { name: 'mailto', value: 'mailto:open.data@ofcom.org.uk', resolvesTo: 'mailto:open.data@ofcom.org.uk', outcome: 'named-allowed', verdict: 'allow' },
];

// ---------------------------------------------------------------------------
// Values as they meet MARKUP: the build writes pages as text, and an HTML
// parser rewrites an attribute's text before the URL parser ever sees it.
//
// The entries above say what a browser does with a value it already holds.
// These say what value the browser comes to hold when the text is written
// between the double quotes of an href with NO escaping - the answer a
// template that interpolates a value directly depends on. They are kept apart
// from LINK_TARGET_CORPUS because the same text has two readings: set through
// the DOM it is the URL itself, written into markup it is decoded first.
//
// The rules of the HTML standard the entries exercise:
//   - a numeric character reference is decoded with or without its closing
//     semicolon;
//   - a named reference is decoded when it ends in a semicolon; only the short
//     legacy list is decoded without one, and inside an attribute not even
//     those when the next character is an equals sign or alphanumeric;
//   - a double quote ends the attribute, and whatever follows is read as more
//     attributes or, after a closing angle bracket, as more elements;
//   - a carriage return becomes a line feed and a NUL becomes U+FFFD, so
//     neither can be carried by markup unchanged.
//
// A guard that judges the text as given and then writes it unescaped has
// judged one value and published another. The answers below are confirmed
// against two HTML parsers by the corpus's own test.

export interface MarkupSpeltCase {
  readonly name: string;
  // The text handed to the function that emits the link.
  readonly written: string;
  // The href the browser holds after parsing `<a href="WRITTEN">link</a>`.
  readonly unescapedHref: string;
  // Whether that markup still parses to one anchor carrying href alone, with
  // the link text as its only content - or the text ended the attribute and
  // went on to add attributes or elements of its own.
  readonly unescapedStructure: 'intact' | 'broken-out';
  // What a guard must say of unescapedHref: the value the reader is actually
  // given when nothing escapes the text.
  readonly unescapedVerdict: 'allow' | 'refuse';
  // What an emitter that guards and escapes must hand the browser: the text
  // exactly as written, held as one inert value, or the inert '#' where
  // markup cannot carry the text unchanged.
  readonly guarded: 'as-written' | 'inert';
}

const NUL = String.fromCharCode(0);
const U0001 = String.fromCharCode(1);
const CARRIAGE_RETURN = String.fromCharCode(13);
const COPYRIGHT_SIGN = String.fromCharCode(0xA9);
const REPLACEMENT_CHARACTER = String.fromCharCode(0xFFFD);

export const MARKUP_SPELT_CORPUS: readonly MarkupSpeltCase[] = [
  // --- Character references standing in for the two slashes ---
  { name: 'hexadecimal references for both slashes', written: '&#x2F;&#x2F;elsewhere.example/x', unescapedHref: '//elsewhere.example/x', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'decimal references for both slashes', written: '&#47;&#47;elsewhere.example/x', unescapedHref: '//elsewhere.example/x', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'decimal references for both slashes without their semicolons', written: '&#47&#47elsewhere.example/x', unescapedHref: '//elsewhere.example/x', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'named references for both slashes', written: '&sol;&sol;elsewhere.example/x', unescapedHref: '//elsewhere.example/x', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'named references for two backslashes', written: '&bsol;&bsol;elsewhere.example/x', unescapedHref: '\\\\elsewhere.example/x', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'one slash written and the other as a reference', written: '/&#x2F;elsewhere.example/x', unescapedHref: '//elsewhere.example/x', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'tab reference between the two slashes', written: '/&#x09;/elsewhere.example/x', unescapedHref: '/\t/elsewhere.example/x', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },

  // --- Character references completing a scheme that is not allowed ---
  { name: 'script scheme with a named reference for its colon', written: 'javascript&colon;void(0)', unescapedHref: 'javascript:void(0)', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'script scheme with a hexadecimal reference for its colon', written: 'javascript&#x3A;void(0)', unescapedHref: 'javascript:void(0)', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'script scheme with a decimal reference for its colon and no semicolon', written: 'javascript&#58void(0)', unescapedHref: 'javascript:void(0)', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'script scheme with its first letter as a reference', written: '&#106;avascript:void(0)', unescapedHref: 'javascript:void(0)', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'script scheme with its first letter as a reference and no semicolon', written: '&#106avascript:void(0)', unescapedHref: 'javascript:void(0)', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'named tab reference inside the script scheme name', written: 'java&Tab;script:void(0)', unescapedHref: 'java\tscript:void(0)', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'named line feed reference inside the script scheme name', written: 'java&NewLine;script:void(0)', unescapedHref: 'java\nscript:void(0)', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'reference to U+0001 before the script scheme', written: '&#x01;javascript:void(0)', unescapedHref: `${U0001}javascript:void(0)`, unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },
  { name: 'data scheme with a named reference for its colon', written: 'data&colon;text/plain,x', unescapedHref: 'data:text/plain,x', unescapedStructure: 'intact', unescapedVerdict: 'refuse', guarded: 'as-written' },

  // --- Near misses: references that decode to something harmless, or that do
  //     not decode at all ---
  { name: 'query separator written as a reference', written: 'callsign.html?c=M7TEE&amp;view=history', unescapedHref: 'callsign.html?c=M7TEE&view=history', unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'slash references whose ampersands are themselves references', written: '&amp;#x2F;&amp;#x2F;elsewhere.example/x', unescapedHref: '&#x2F;&#x2F;elsewhere.example/x', unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'legacy named reference followed by an equals sign', written: 'search.html?a=1&copy=2', unescapedHref: 'search.html?a=1&copy=2', unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'legacy named reference closed by a semicolon', written: 'search.html?a=1&copy;=2', unescapedHref: `search.html?a=1${COPYRIGHT_SIGN}=2`, unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'named colon reference without its semicolon', written: 'javascript&colonvoid(0)', unescapedHref: 'javascript&colonvoid(0)', unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'allowed https value containing an apostrophe', written: 'https://elsewhere.example/o\'brien', unescapedHref: 'https://elsewhere.example/o\'brien', unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'allowed https value containing angle brackets', written: 'https://elsewhere.example/x?q=<b>', unescapedHref: 'https://elsewhere.example/x?q=<b>', unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'as-written' },

  // --- A double quote ending the attribute early. The href left behind is an
  //     allowed one; the harm is in what the rest of the text becomes ---
  { name: 'allowed https value, then a double quote and an event-handler attribute', written: 'https://elsewhere.example/x" onmouseover="void(0)', unescapedHref: 'https://elsewhere.example/x', unescapedStructure: 'broken-out', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'allowed https value, then a double quote and a style attribute', written: 'https://elsewhere.example/x" style="position:fixed;inset:0', unescapedHref: 'https://elsewhere.example/x', unescapedStructure: 'broken-out', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'allowed https value, then a double quote, an angle bracket, and a second link', written: 'https://elsewhere.example/x">link</a><a href="//elsewhere.example/y', unescapedHref: 'https://elsewhere.example/x', unescapedStructure: 'broken-out', unescapedVerdict: 'allow', guarded: 'as-written' },
  { name: 'same-site path, then a double quote and an event-handler attribute', written: 'callsign.html" onfocus="void(0)" autofocus="', unescapedHref: 'callsign.html', unescapedStructure: 'broken-out', unescapedVerdict: 'allow', guarded: 'as-written' },

  // --- Characters markup cannot carry unchanged ---
  { name: 'allowed https value with a carriage return in its path', written: `https://elsewhere.example/a${CARRIAGE_RETURN}b`, unescapedHref: 'https://elsewhere.example/a\nb', unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'inert' },
  { name: 'allowed https value with a NUL in its path', written: `https://elsewhere.example/a${NUL}b`, unescapedHref: `https://elsewhere.example/a${REPLACEMENT_CHARACTER}b`, unescapedStructure: 'intact', unescapedVerdict: 'allow', guarded: 'inert' },
];
