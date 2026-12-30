import { JSDOM } from 'jsdom';
import { linkTargetAttribute } from './html.ts';

// Changes to a document that is already markup. Each parses it to find where a
// thing stands, and writes back only there, so the rest is untouched: writing
// the whole document out again from the parser would change how all of it is
// spelled.

type Where = { startOffset: number; endOffset: number } | null | undefined;

function replaceEach(html: string, found: readonly (readonly [at: Where, replacement: string])[]): string {
  let out = '';
  let done = 0;
  for (const [at, replacement] of found) {
    if (at === null || at === undefined || at.startOffset < done) continue;
    out += html.slice(done, at.startOffset) + replacement;
    done = at.endOffset;
  }
  return out + html.slice(done);
}

/** Replace each element the selector finds with what `change` gives for it, and leave it when that is nothing. */
export function replaceElements(html: string, selector: string, change: (element: Element, written: string) => string | undefined): string {
  const dom = new JSDOM(html, { includeNodeLocations: true });
  return replaceEach(html, [...dom.window.document.querySelectorAll(selector)].flatMap(element => {
    const at = dom.nodeLocation(element);
    if (at === null || at === undefined) return [];
    const changed = change(element, html.slice(at.startOffset, at.endOffset));
    return changed === undefined ? [] : [[at, changed] as const];
  }));
}

/** Link each `<code>word</code>` to the page it names, as `hrefOf` gives it, unless it is inside a link already. */
export function linkCodeWords(html: string, hrefOf: (word: string) => string | undefined): string {
  return replaceElements(html, 'code', (code, written) => {
    const href = code.closest('a') === null ? hrefOf(code.textContent) : undefined;
    return href === undefined ? undefined : `<a href="${linkTargetAttribute(href)}">${written}</a>`;
  });
}

/** Send each link to where `elsewhere` says its address has gone, and leave it when that is nowhere. */
export function relink(html: string, elsewhere: (href: string) => string | undefined): string {
  const dom = new JSDOM(html, { includeNodeLocations: true });
  return replaceEach(html, [...dom.window.document.querySelectorAll('a[href]')].flatMap(link => {
    const href = elsewhere(link.getAttribute('href') ?? '');
    // The parser places each attribute too, which jsdom's types leave out.
    const at: { startOffset: number; attrs?: Record<string, Where> } | null | undefined = dom.nodeLocation(link);
    return href === undefined ? [] : [[at?.attrs?.href, `href="${linkTargetAttribute(href)}"`] as const];
  }));
}
