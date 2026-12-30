import { JSDOM } from 'jsdom';
import { linkTargetAttribute } from './html.ts';

/**
 * Link each `<code>word</code>` of a rendered document to the page it names, as
 * `hrefOf` gives it, unless it is inside a link already.
 *
 * The document is parsed to find where the words stand, and written back only
 * there, so the rest of it is untouched.
 */
export function linkCodeWords(html: string, hrefOf: (word: string) => string | undefined): string {
  const dom = new JSDOM(html, { includeNodeLocations: true });
  let linked = '';
  let done = 0;
  for (const code of dom.window.document.querySelectorAll('code')) {
    const href = code.closest('a') === null ? hrefOf(code.textContent) : undefined;
    const at = dom.nodeLocation(code);
    if (href === undefined || at === null || at === undefined) continue;
    linked += `${html.slice(done, at.startOffset)}<a href="${linkTargetAttribute(href)}">${html.slice(at.startOffset, at.endOffset)}</a>`;
    done = at.endOffset;
  }
  return linked + html.slice(done);
}
