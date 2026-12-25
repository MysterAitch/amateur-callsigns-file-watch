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
// be timed at two sizes. The known answer is a rate of growth and not a time:
// a renderer whose work is proportional to its input takes about
// TIMING_GROWTH times as long on TIMING_GROWTH times the input, one that is
// quadratic takes that squared, and TIMING_BUDGET sits between the two with
// room for a noisy machine. A time under TIMING_FLOOR_MS is counted as the
// floor, because below it the clock is measuring itself.
export const TIMING_GROWTH = 8;
export const TIMING_BUDGET = 32;
export const TIMING_FLOOR_MS = 1;

export interface TimingShape {
  readonly name: string;
  readonly entry: 'renderInline' | 'renderMarkdown';
  // Repeats for the small input; the large one has TIMING_GROWTH times as many.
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
