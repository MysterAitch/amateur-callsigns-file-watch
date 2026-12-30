/**
 * A browser console message as the live-site checks report it, with the address
 * it came from. "Failed to load resource ... 503" does not say which file, and a
 * deploy failed on one that had gone by the time anybody looked.
 */
export function consoleMessageText(text: string, url: string): string {
  return url === '' || text.includes(url) ? text : `${text} - ${url}`;
}

/**
 * Whether a page's messages show the host failing to send a file (a 5xx). It does
 * so now and then, once, and the next request is answered: a deploy went red for
 * one script of an unchanged page. Such a page is worth opening once more. A
 * missing file (404) is not: asking again does not bring it.
 */
export function hostFailed(messages: readonly string[]): boolean {
  return messages.some(text => /^Failed to load resource: .* status of 5\d\d/.test(text));
}
