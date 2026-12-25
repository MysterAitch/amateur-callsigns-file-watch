// Text written to break the markdown renderer, each with its known answer.
//
// The renderer is fed archived third-party text (correspondence and
// transcriptions), so what it must survive is decided here, BESIDE each
// input, before the renderer is run over it. A fault then shows as a
// disagreement with a recorded answer and needs no judgement.
//
// Every hostile input the renderer's safety tests use lives in this file.
// Control characters are written as escapes so none sits here raw.

// The character the renderer uses to mark a protected span, and what it turns
// that character into when the character arrives in its input.
export const SENTINEL = '\u0000';
export const SENTINEL_AS_RENDERED = '\uFFFD';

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
