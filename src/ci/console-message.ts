/**
 * A browser console message as the live-site checks report it, with the address
 * it came from. "Failed to load resource ... 503" does not say which file, and a
 * deploy failed on one that had gone by the time anybody looked.
 */
export function consoleMessageText(text: string, url: string): string {
  return url === '' || text.includes(url) ? text : `${text} - ${url}`;
}
