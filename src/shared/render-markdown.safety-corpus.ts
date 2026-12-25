// Text written to break the markdown renderer, each with its known answer.
//
// The renderer is fed archived third-party text (correspondence and
// transcriptions), so what it must survive is decided here, BESIDE each
// input, before the renderer is run over it: the anchors a browser holds
// after parsing the output, and the text a reader sees. A fault then shows as
// a disagreement with a recorded answer and needs no judgement.
//
// Every hostile input the renderer's safety tests use lives in this file.
// Control characters are written as escapes so none sits here raw, and the
// handler-shaped values name nothing that exists, so they are inert even if
// one were ever to reach a page.

// One anchor as the browser holds it: the href attribute after the parser has
// decoded it, and the text inside.
export interface RenderedAnchor {
  readonly href: string;
  readonly text: string;
}

export interface RendererSafetyCase {
  readonly name: string;
  // One logical line of inline markdown.
  readonly markdown: string;
  // Every anchor in the parsed output, in document order.
  readonly anchors: readonly RenderedAnchor[];
  // The text content of the whole parsed output.
  readonly text: string;
}

// The character the renderer uses to mark a protected span, and what it turns
// that character into when the character arrives in its input.
export const SENTINEL = '\u0000';
export const SENTINEL_AS_RENDERED = '\uFFFD';

// ---- Constructs written inside one another ----
// A link, a bare address, and a code span, each placed where another construct
// is being read. The fault these were written for is recorded beside
// TARGET_CHAR in render-markdown.ts.
export const NESTED_CONSTRUCT_CASES: readonly RendererSafetyCase[] = [
  {
    name: 'bare address whose tail is a file link, the link target spelt as an event-handler assignment',
    markdown: 'Recorded at http://one.example/[label](onmouseover=nothing.md) on the day.',
    anchors: [{ href: 'onmouseover=nothing.md', text: 'label' }],
    text: 'Recorded at http://one.example/label on the day.',
  },
  {
    name: 'bare address whose tail is a file link, the link target spelt as a style assignment',
    markdown: 'Recorded at http://one.example/[label](style=nothing.md) on the day.',
    anchors: [{ href: 'style=nothing.md', text: 'label' }],
    text: 'Recorded at http://one.example/label on the day.',
  },
  {
    name: 'bare address whose tail is an in-page link',
    markdown: 'http://one.example/[label](#part)',
    anchors: [{ href: '#part', text: 'label' }],
    text: 'http://one.example/label',
  },
  {
    name: 'bare address whose tail is a code span',
    markdown: 'http://one.example/`tail`',
    anchors: [],
    text: 'http://one.example/tail',
  },
  {
    name: 'file link whose target holds a code span',
    markdown: '[label](./`part`.md)',
    anchors: [],
    text: '[label](./part.md)',
  },
  {
    name: 'address link whose target runs on into a second file link',
    markdown: '[outer](http://one.example/[inner](two.md))',
    anchors: [{ href: 'http://one.example/[inner](two.md', text: 'outer' }],
    text: 'outer)',
  },
  {
    name: 'file link whose label is a bare address',
    markdown: '[http://one.example/](two.md)',
    anchors: [{ href: 'two.md', text: 'http://one.example/' }],
    text: 'http://one.example/',
  },
  {
    name: 'file link whose label opens a second file link',
    markdown: '[[inner](one.md)](two.md)',
    anchors: [{ href: 'one.md', text: '[inner' }],
    text: '[inner](two.md)',
  },
  {
    name: 'bare address, a space, then a file link',
    markdown: 'http://one.example/ [label](two.md)',
    anchors: [{ href: 'http://one.example/', text: 'http://one.example/' }, { href: 'two.md', text: 'label' }],
    text: 'http://one.example/ label',
  },
  {
    name: 'file link whose label holds a code span',
    markdown: '[`part`](two.md)',
    anchors: [{ href: 'two.md', text: 'part' }],
    text: 'part',
  },
  {
    name: 'file link inside bold',
    markdown: '**[label](two.md)**',
    anchors: [{ href: 'two.md', text: 'label' }],
    text: 'label',
  },
  {
    name: 'bare address in brackets followed by a file link',
    markdown: '(http://one.example/) and [label](two.md)',
    anchors: [{ href: 'http://one.example/', text: 'http://one.example/' }, { href: 'two.md', text: 'label' }],
    text: '(http://one.example/) and label',
  },
];

// ---- Link targets ----
// A target the shared link-target guard refuses is not a link: the text is
// left as written. A target it allows is a link to exactly that target.
export const LINK_TARGET_CASES: readonly RendererSafetyCase[] = [
  {
    name: 'script scheme ending in a page file name',
    markdown: 'See [the document](javascript:nothing.html) for more.',
    anchors: [],
    text: 'See [the document](javascript:nothing.html) for more.',
  },
  {
    name: 'script scheme in mixed case ending in a page file name',
    markdown: 'See [the document](JaVaScRiPt:nothing.html) for more.',
    anchors: [],
    text: 'See [the document](JaVaScRiPt:nothing.html) for more.',
  },
  {
    name: 'script scheme behind a leading control character',
    markdown: 'See [the document](\u0001javascript:nothing.html) for more.',
    anchors: [],
    text: 'See [the document](\u0001javascript:nothing.html) for more.',
  },
  {
    name: 'data scheme ending in a document file name',
    markdown: 'See [the document](data:text/html,nothing.pdf) for more.',
    anchors: [],
    text: 'See [the document](data:text/html,nothing.pdf) for more.',
  },
  {
    name: 'file scheme ending in a data file name',
    markdown: 'See [the document](file:///nothing.json) for more.',
    anchors: [],
    text: 'See [the document](file:///nothing.json) for more.',
  },
  {
    name: 'file-transfer scheme ending in a data file name',
    markdown: 'See [the document](ftp://files.example/list.csv) for more.',
    anchors: [],
    text: 'See [the document](ftp://files.example/list.csv) for more.',
  },
  {
    name: 'two slashes then a host and a page file',
    markdown: 'See [the document](//other.example/page.html) for more.',
    anchors: [],
    text: 'See [the document](//other.example/page.html) for more.',
  },
  {
    name: 'slash and backslash then a host and a data file',
    markdown: 'See [the document](/\\other.example/data.csv) for more.',
    anchors: [],
    text: 'See [the document](/\\other.example/data.csv) for more.',
  },
  {
    name: 'two backslashes then a host and a data file',
    markdown: 'See [the document](\\\\other.example/data.csv) for more.',
    anchors: [],
    text: 'See [the document](\\\\other.example/data.csv) for more.',
  },
  {
    name: 'control character before two slashes, a host, and a page file',
    markdown: 'See [the document](\u0001//other.example/page.html) for more.',
    anchors: [],
    text: 'See [the document](\u0001//other.example/page.html) for more.',
  },
  {
    name: 'address link with an unclosed bracket for a host',
    markdown: 'See [the document](http://[/page.html) for more.',
    anchors: [],
    text: 'See [the document](http://[/page.html) for more.',
  },
  {
    name: 'bare address with an unclosed bracket for a host',
    markdown: 'Recorded at http://[ on the day.',
    anchors: [],
    text: 'Recorded at http://[ on the day.',
  },
  {
    // The colon is spelt as a character reference in the SOURCE. The renderer
    // escapes the ampersand, so the browser reads the reference as literal
    // text and the whole target as a file name beside the page: a near miss
    // that must stay a link.
    name: 'script scheme whose colon is spelt as a character reference',
    markdown: 'See [the document](javascript&#58;nothing.html) for more.',
    anchors: [{ href: 'javascript&#58;nothing.html', text: 'the document' }],
    text: 'See the document for more.',
  },
  {
    name: 'absolute https address',
    markdown: 'See [the document](https://one.example/page) for more.',
    anchors: [{ href: 'https://one.example/page', text: 'the document' }],
    text: 'See the document for more.',
  },
  {
    name: 'absolute http address',
    markdown: 'See [the document](http://one.example/page) for more.',
    anchors: [{ href: 'http://one.example/page', text: 'the document' }],
    text: 'See the document for more.',
  },
  {
    name: 'https address holding a double quote and an ampersand',
    markdown: 'See [the document](https://one.example/?q="x"&r=1) for more.',
    anchors: [{ href: 'https://one.example/?q="x"&r=1', text: 'the document' }],
    text: 'See the document for more.',
  },
  {
    name: 'sibling file',
    markdown: 'See [the document](./sibling.md) for more.',
    anchors: [{ href: './sibling.md', text: 'the document' }],
    text: 'See the document for more.',
  },
  {
    name: 'sibling entry directory',
    markdown: 'See [the document](../other-entry/) for more.',
    anchors: [{ href: '../other-entry/', text: 'the document' }],
    text: 'See the document for more.',
  },
  {
    name: 'in-page fragment',
    markdown: 'See [the document](#part) for more.',
    anchors: [{ href: '#part', text: 'the document' }],
    text: 'See the document for more.',
  },
  {
    name: 'bare file name with a query and a fragment',
    markdown: 'See [the document](page.html?a=1&b=2#part) for more.',
    anchors: [{ href: 'page.html?a=1&b=2#part', text: 'the document' }],
    text: 'See the document for more.',
  },
  {
    name: 'bare https address ending a sentence',
    markdown: 'Recorded at https://one.example/a.b. Then more.',
    anchors: [{ href: 'https://one.example/a.b', text: 'https://one.example/a.b' }],
    text: 'Recorded at https://one.example/a.b. Then more.',
  },
  {
    // Not a shape the renderer has ever linked: it names no file extension.
    // Recorded so that the guard is not mistaken for the reason.
    name: 'mail address target with no file extension',
    markdown: 'See [the desk](mailto:desk@one.example) for more.',
    anchors: [],
    text: 'See [the desk](mailto:desk@one.example) for more.',
  },
];

// ---- Addresses beside characters the renderer escapes ----
// An angle bracket, a double quote, or an ampersand in the text is a
// character reference by the time links are looked for. What went wrong when
// an address ran up against one is recorded beside the bare-address scan in
// render-markdown.ts. The answers below are what a browser holds: an address
// ends BEFORE an angle bracket or a quote, keeps an ampersand, and gives up no
// part of a reference to the sentence punctuation after it.
export const CHARACTER_REFERENCE_CASES: readonly RendererSafetyCase[] = [
  {
    name: 'host-only address directly followed by a closing angle bracket',
    markdown: 'Write to http://one.example> today.',
    anchors: [{ href: 'http://one.example', text: 'http://one.example' }],
    text: 'Write to http://one.example> today.',
  },
  {
    name: 'address directly followed by an opening angle bracket',
    markdown: 'See http://one.example/a<more> then.',
    anchors: [{ href: 'http://one.example/a', text: 'http://one.example/a' }],
    text: 'See http://one.example/a<more> then.',
  },
  {
    // Nothing is left to link once the address stops before the bracket. The
    // renderer once linked the scheme with the stump of the reference.
    name: 'scheme directly followed by a closing angle bracket',
    markdown: 'Write to https://> today.',
    anchors: [],
    text: 'Write to https://> today.',
  },
  {
    name: 'scheme directly followed by a double quote and more text',
    markdown: 'See http://"quoted" then.',
    anchors: [],
    text: 'See http://"quoted" then.',
  },
  {
    name: 'address inside double quotes',
    markdown: 'He wrote "see http://one.example" today.',
    anchors: [{ href: 'http://one.example', text: 'http://one.example' }],
    text: 'He wrote "see http://one.example" today.',
  },
  {
    name: 'bracketed address followed by a closing angle bracket',
    markdown: '(see http://one.example/a)> then.',
    anchors: [{ href: 'http://one.example/a', text: 'http://one.example/a' }],
    text: '(see http://one.example/a)> then.',
  },
  {
    name: 'address ending in an ampersand',
    markdown: 'See http://one.example/a?b=1& then.',
    anchors: [{ href: 'http://one.example/a?b=1&', text: 'http://one.example/a?b=1&' }],
    text: 'See http://one.example/a?b=1& then.',
  },
  {
    name: 'address whose query holds an ampersand, then a semicolon',
    markdown: 'See http://one.example/a?b=1&c=2; then.',
    anchors: [{ href: 'http://one.example/a?b=1&c=2', text: 'http://one.example/a?b=1&c=2' }],
    text: 'See http://one.example/a?b=1&c=2; then.',
  },
  {
    name: 'address ending in an ampersand, then a semicolon',
    markdown: 'See http://one.example/a?b=1&; then.',
    anchors: [{ href: 'http://one.example/a?b=1&', text: 'http://one.example/a?b=1&' }],
    text: 'See http://one.example/a?b=1&; then.',
  },
  {
    // The SOURCE spells a reference out. The renderer escapes its ampersand,
    // so the browser shows the spelling and does not decode it.
    name: 'address followed by a character reference spelt out in the source',
    markdown: 'See http://one.example/a&gt; then.',
    anchors: [{ href: 'http://one.example/a&gt', text: 'http://one.example/a&gt' }],
    text: 'See http://one.example/a&gt; then.',
  },
  {
    // Not a shape the renderer has ever linked: nothing it accepts before an
    // address (the start, white space, an opening bracket) comes before this
    // one.
    name: 'address wrapped in angle brackets, the mail convention',
    markdown: 'Write to <http://one.example> today.',
    anchors: [],
    text: 'Write to <http://one.example> today.',
  },
  {
    name: 'bracketed address closed and at once followed by a second',
    markdown: '(http://one.example/a)(http://two.example/b) then.',
    anchors: [{ href: 'http://two.example/b', text: 'http://two.example/b' }],
    text: '(http://one.example/a)(http://two.example/b) then.',
  },
  {
    // Judged as written, with its angle bracket still a reference, this host
    // parses; as the browser reads it, it does not, so the markdown link is
    // refused. What is left is text, in which an address stands before the
    // angle bracket like any other.
    name: 'address link whose host holds an angle bracket',
    markdown: 'See [the document](http://a<b.example/x.md) for more.',
    anchors: [{ href: 'http://a', text: 'http://a' }],
    text: 'See [the document](http://a<b.example/x.md) for more.',
  },
];

// ---- Links and addresses that run into a tag the renderer lets through ----
// A line break, a small element, and the value catalogue's sparkline are put
// back as live tags before links are looked for. A target that ran on into
// one would carry the tag into its attribute and its label, and an element
// opened outside the link would be closed inside it. The known answer for
// each is no link, and the tags where they were written.
export const PASSED_THROUGH_TAG_CASES: readonly RendererSafetyCase[] = [
  {
    name: 'file link whose target runs into a line-break tag',
    markdown: 'See [the document](two.md<br>) for more.',
    anchors: [],
    text: 'See [the document](two.md) for more.',
  },
  {
    name: 'file link begun inside a small element whose target runs into its closing tag',
    markdown: '<small>[the document](two.md</small>) for more.',
    anchors: [],
    text: '[the document](two.md) for more.',
  },
  {
    name: 'address directly followed by a line-break tag',
    markdown: 'See http://one.example/a<br>next line.',
    anchors: [],
    text: 'See http://one.example/anext line.',
  },
  {
    name: 'address inside a small element',
    markdown: '152084<br><small>see http://one.example/a</small>',
    anchors: [],
    text: '152084see http://one.example/a',
  },
];

// Inline text made from whole links and addresses with small disturbances
// around them, for properties that must hold of every input. The sequence is
// fixed, so a failure can be found again by its number.
export function generatedInlineInputs(count: number): string[] {
  let state = 0x9e3779b9;
  const next = (): number => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state;
  };
  const pick = (list: readonly string[]): string => list[next() % list.length];
  const targets = ['two.md', './two.md', '../e/', '#part', 'https://one.example/p', 'http://one.example', 'a.csv?x=1&y=2', 'javascript:x.md', '//h.example/x.md', 'http://a<b.example/x.md', 'x', 'p.html#f', 'q"r.md', ''];
  const labels = ['label', '`code`', 'a b', '[', 'http://one.example/', '**b**', '', 'a]b'];
  const addresses = ['http://one.example', 'https://one.example/a', 'http://one.example/a?b=1&c=2', 'http://one.example/a.b', 'http://[', 'https://one.example/(x)', 'http://one.example/a&'];
  const glue = ['', '', ' ', ' ', '(', ')', '.', ',', ';', ':', '<', '>', '"', '&', '`', '*', '[', ']', '](', '<br>', 'x', '!', '\'', ' and ', '. ', '); ', '>.', '>;', '&;', '&gt;', '&amp;'];
  return Array.from({ length: count }, () => {
    let input = '';
    for (let part = 1 + (next() % 5); part > 0; part -= 1) {
      const kind = next() % 4;
      input += pick(glue);
      if (kind === 0) input += `[${pick(labels)}](${pick(targets)})`;
      else if (kind === 1) input += pick(addresses);
      else if (kind === 2) input += `[${pick(labels)}](${pick(targets)}`;
      else input += pick(glue) + pick(glue);
      input += pick(glue);
    }
    return input;
  });
}

// ---- The protected-span mark arriving in the input ----
// Text that already holds the character the renderer marks its protected
// spans with; what that once did is recorded beside SENTINEL in
// render-markdown.ts. Each entry records the exact output.
export interface SentinelCase {
  readonly name: string;
  readonly entry: 'renderInline' | 'renderMarkdown';
  readonly markdown: string;
  readonly html: string;
}

export const SENTINEL_CASES: readonly SentinelCase[] = [
  {
    name: 'a forged mark naming a real span',
    entry: 'renderInline',
    markdown: `\`kept\` then ${SENTINEL}0${SENTINEL}`,
    html: `<code>kept</code> then ${SENTINEL_AS_RENDERED}0${SENTINEL_AS_RENDERED}`,
  },
  {
    name: 'a forged mark naming a span that does not exist',
    entry: 'renderInline',
    markdown: `${SENTINEL}7${SENTINEL}`,
    html: `${SENTINEL_AS_RENDERED}7${SENTINEL_AS_RENDERED}`,
  },
  {
    name: 'a lone sentinel',
    entry: 'renderInline',
    markdown: `before ${SENTINEL} after`,
    html: `before ${SENTINEL_AS_RENDERED} after`,
  },
  {
    name: 'two sentinels with no index between them',
    entry: 'renderInline',
    markdown: `${SENTINEL}${SENTINEL}`,
    html: `${SENTINEL_AS_RENDERED}${SENTINEL_AS_RENDERED}`,
  },
  {
    name: 'a code span holding a mark that names itself',
    entry: 'renderInline',
    markdown: `\`${SENTINEL}0${SENTINEL}\``,
    html: `<code>${SENTINEL_AS_RENDERED}0${SENTINEL_AS_RENDERED}</code>`,
  },
  {
    name: 'a forged mark as a link target, beside a real span',
    entry: 'renderInline',
    markdown: `\`kept\` [label](${SENTINEL}0${SENTINEL}.md)`,
    html: `<code>kept</code> <a href="${SENTINEL_AS_RENDERED}0${SENTINEL_AS_RENDERED}.md">label</a>`,
  },
  {
    name: 'a sentinel inside a fenced code block',
    entry: 'renderMarkdown',
    markdown: `\`\`\`\nleft${SENTINEL}right\n\`\`\``,
    html: `<pre><code>left${SENTINEL_AS_RENDERED}right</code></pre>`,
  },
  {
    name: 'a forged mark in a table cell beside a code span',
    entry: 'renderMarkdown',
    markdown: `| a | b |\n|---|---|\n| \`kept\` | ${SENTINEL}0${SENTINEL} |`,
    html: [
      '<div class="overflow" style="overflow-x:auto">',
      '<table>',
      '<thead>',
      '<tr><th>a</th><th>b</th></tr>',
      '</thead>',
      '<tbody>',
      `<tr><td><code>kept</code></td><td>${SENTINEL_AS_RENDERED}0${SENTINEL_AS_RENDERED}</td></tr>`,
      '</tbody>',
      '</table>',
      '</div>',
    ].join('\n'),
  },
];

// ---- Pieces for the every-construct-in-every-position sweep ----
// Each fragment is dropped into each frame; the answer is not a list of
// outputs but three properties of the parsed result that hold for all of
// them (no anchor inside an anchor, an anchor carries href and nothing else,
// every href passes the shared guard).
export const COMPOSITION_FRAGMENTS: readonly string[] = [
  'plain',
  '`code`',
  '[label](two.md)',
  '[label](#part)',
  '[label](https://two.example/page)',
  '[label](onmouseover=nothing.md)',
  '[label](javascript:nothing.md)',
  'http://two.example/page',
  ' http://two.example/page ',
  '**bold**',
  '*stress*',
  `${SENTINEL}0${SENTINEL}`,
  '"quoted"',
  '<small>',
];

// X marks where the fragment goes.
export const COMPOSITION_FRAMES: readonly string[] = [
  'X',
  'before X after',
  '[X](one.md)',
  '[label](X)',
  '[label](./X.md)',
  '[label](http://one.example/X)',
  'http://one.example/X',
  'see http://one.example/X then',
  '(http://one.example/X)',
  '`X`',
  '**X**',
  '*X*',
  'X[label](one.md)',
  '[label](one.md)X',
  'Xhttp://one.example/',
  '`first` X `second`',
];

// ---- Inputs written to be slow ----
// Each shape builds its input from a number of repeats, so the same shape can
// be measured at more than one size. The known answers are rates, and there
// are two of them because there are two measures.
//
// Counted: the link scans report how many characters they read (scanEffort in
// render-markdown.ts). A scan in proportion to its text reads each character
// a few times whatever the size - no shape here reaches 4.1 - and one that
// searches again from every starting point reads thousands of times as many
// at 64,000 characters. The count is the same on every machine.
export const READS_PER_CHARACTER_AT_MOST = 8;
//
// Timed: the patterns of the other passes cannot be counted, so every shape
// is also timed, at about 64,000 and 512,000 characters. Proportionate work
// takes about TIMING_GROWTH times as long on TIMING_GROWTH times the input
// and quadratic work takes that squared; TIMING_BUDGET lies between, about
// half way on a scale of ratios. How a time is taken is beside timeInChild.
// Measured over 80 readings of unchanged code on one loaded laptop, the
// ratio ran from 4.5 to 15.4, so a reading over the budget is taken again,
// up to TIMING_ATTEMPTS times in all, and the shape fails only if every one
// is over: noise does not repeat, and work that grows with the square does.
//
// The earlier form of this test timed about 8,000 and 64,000 characters once
// each and counted anything under a millisecond as a millisecond. Most small
// renders took less, so what it really asked was whether 64,000 characters
// took under 32 ms: 2 runs in 12 failed on unchanged code, and a bare-address
// scan made quadratic on purpose passed 4 runs in 5.
export const TIMING_FROM = 8;
export const TIMING_GROWTH = 8;
export const TIMING_BUDGET = 24;
export const TIMING_WINDOW_MS = 20;
export const TIMING_READINGS = 7;
export const TIMING_ATTEMPTS = 3;

export interface TimingShape {
  readonly name: string;
  readonly entry: 'renderInline' | 'renderMarkdown';
  // Repeats for an input of about 8,000 characters. The counted sizes are
  // this and TIMING_GROWTH times it; the timed sizes are TIMING_FROM times
  // this and TIMING_GROWTH times that.
  readonly repeats: number;
  readonly build: (repeats: number) => string;
}

const DISCLOSURE_OPEN = '<details><summary>Per-publication counts</summary>';
const DISCLOSURE_CLOSE = '</details>';

// The value catalogue's sparkline disclosure, well formed and broken. The
// pattern that recognised it once took time exponential in the length of the
// body whenever the body did not end in the closing tag.
export const DISCLOSURE_TIMING_SHAPES: readonly TimingShape[] = [
  {
    name: 'a well-formed sparkline disclosure',
    entry: 'renderInline',
    repeats: 400,
    build: repeats => `${DISCLOSURE_OPEN}${'2022-05-30: 1,234<br>'.repeat(repeats)}${DISCLOSURE_CLOSE}`,
  },
  {
    name: 'a sparkline disclosure opened and never closed',
    entry: 'renderInline',
    repeats: 400,
    build: repeats => `${DISCLOSURE_OPEN}${'2022-05-30: 1,234 '.repeat(repeats)}`,
  },
  {
    name: 'a sparkline disclosure with one character outside the allowed set before its close',
    entry: 'renderInline',
    repeats: 400,
    build: repeats => `${DISCLOSURE_OPEN}${'2022-05-30: 1,234<br>'.repeat(repeats)}!${DISCLOSURE_CLOSE}`,
  },
  {
    name: 'many sparkline disclosures opened and never closed',
    entry: 'renderInline',
    repeats: 150,
    build: repeats => `${DISCLOSURE_OPEN}2022-05-30: 1,234 `.repeat(repeats),
  },
];

// Markdown links begun and not finished. The link pass once looked for a
// link afresh from every opening bracket, reading on to the end of the text
// each time it failed.
export const LINK_TIMING_SHAPES: readonly TimingShape[] = [
  {
    name: 'ordinary text dense with file links',
    entry: 'renderInline',
    repeats: 400,
    build: repeats => '[label](two.md) and '.repeat(repeats),
  },
  {
    name: 'a label closed and a target of file names never closed',
    entry: 'renderInline',
    repeats: 2000,
    build: repeats => `[a](${'a.md'.repeat(repeats)}`,
  },
  {
    name: 'many closed labels each with a target never closed',
    entry: 'renderInline',
    repeats: 1600,
    build: repeats => '[a](x'.repeat(repeats),
  },
  {
    name: 'many closed labels each beginning a target of file names never closed',
    entry: 'renderInline',
    repeats: 1000,
    build: repeats => '[a](a.md'.repeat(repeats),
  },
  {
    name: 'many closed labels sharing one closing bracket far away',
    entry: 'renderInline',
    repeats: 1600,
    build: repeats => `${'[a](x'.repeat(repeats)})`,
  },
  {
    name: 'unclosed labels hard-wrapped at 75 columns',
    entry: 'renderMarkdown',
    repeats: 107,
    build: repeats => `[${'a'.repeat(73)}\n`.repeat(repeats),
  },
  {
    name: 'opening brackets and nothing else',
    entry: 'renderInline',
    repeats: 8000,
    build: repeats => '['.repeat(repeats),
  },
  {
    name: 'opening brackets and one closing bracket far away',
    entry: 'renderInline',
    repeats: 8000,
    build: repeats => `${'['.repeat(repeats)}]`,
  },
  {
    name: 'closed labels with no target',
    entry: 'renderInline',
    repeats: 2000,
    build: repeats => '[a] '.repeat(repeats),
  },
];

// Bare addresses that cannot end where an address may. The bare-address pass
// once looked for an address afresh from every opening bracket in a run, and
// each attempt read to the end of the run.
export const ADDRESS_TIMING_SHAPES: readonly TimingShape[] = [
  {
    name: 'ordinary text dense with bare addresses',
    entry: 'renderInline',
    repeats: 260,
    build: repeats => 'see http://one.example/a, then '.repeat(repeats),
  },
  {
    name: 'a run of bracketed addresses ending in a code span',
    entry: 'renderInline',
    repeats: 900,
    build: repeats => `${'(http://a'.repeat(repeats)}\`x\``,
  },
  {
    name: 'a run of bracketed addresses ending in a line-break tag',
    entry: 'renderInline',
    repeats: 900,
    build: repeats => `${'(http://a'.repeat(repeats)}<br>`,
  },
  {
    name: 'a run of bracketed addresses ending in a closing bracket and a letter',
    entry: 'renderInline',
    repeats: 900,
    build: repeats => `${'(http://a'.repeat(repeats)})x`,
  },
  {
    name: 'a run of bracketed addresses then as long a run of closing brackets and a letter',
    entry: 'renderInline',
    repeats: 450,
    build: repeats => `${'(http://a'.repeat(repeats)}${')'.repeat(repeats * 9)}x`,
  },
  {
    name: 'an address followed by a long run of punctuation and a letter',
    entry: 'renderInline',
    repeats: 1600,
    build: repeats => `http://one.example/${'.,;:)'.repeat(repeats)}x`,
  },
  {
    name: 'an address with a long query of ampersands',
    entry: 'renderInline',
    repeats: 2000,
    build: repeats => `http://one.example/?${'a=1&'.repeat(repeats)}`,
  },
];

// A short malformed disclosure with its exact output: left as escaped text.
export const MALFORMED_DISCLOSURE = {
  markdown: `${DISCLOSURE_OPEN}${'a'.repeat(48)}!${DISCLOSURE_CLOSE}`,
  html: `&lt;details&gt;&lt;summary&gt;Per-publication counts&lt;/summary&gt;${'a'.repeat(48)}!&lt;/details&gt;`,
} as const;

// The character written into a real disclosure, taken from a tracked report,
// to break it: one outside the set the disclosure's body allows.
export const OUTSIDE_THE_DISCLOSURE_SET = '!';
