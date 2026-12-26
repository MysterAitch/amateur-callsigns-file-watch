/**
 * The words of a piece of a page as they read before anything is opened:
 * its text with every fold and popover left out, marker included. A sentence
 * that holds a reference with a "?" beside it is then the sentence a reader
 * sees, not the sentence run together with what the "?" would open.
 */
export function readingText(node: Element | null | undefined): string {
  if (node == null) return '';
  const copy = node.cloneNode(true);
  if (!(copy instanceof Element)) return '';
  for (const fold of copy.querySelectorAll('details')) fold.remove();
  return copy.textContent ?? '';
}
