/**
 * What a page asked of the split database files, for the log of a failed check.
 *
 * A read that never gets an answer and a slow query look the same from the page:
 * both are a result region that stays empty. The post-deploy check failed on 13
 * of 59 runs without recording which it was (issue #1233, December 2026).
 */

// A read that is sent again spells the dots of its path as %2E: see
// site/database-worker.js.
const DATABASE_FILE = /\/([^/?]+(?:\.|%2E)sqlite(?:(?:\.|%2E)[a-z]+)?\.\d+)(?:\?|$)/;
const WAITING_LISTED = 5;

// The warning site/database-worker.js gives when it sends a read again. A check
// prints it and does not fail for it: whether the page then worked is what the
// rest of the check asks.
export const READ_SENT_AGAIN = /^(?:No answer to|Status 5\d\d for|Wrong bytes \([^)]*\) for) [A-Z]+ \S+ \([^)]*\)\. Asking again, attempt \d of \d\.$/;

export const isDatabaseFile = (url: string): boolean => DATABASE_FILE.test(url);

// Which of the host's servers gave an error, and whether it was passing on an
// answer it held: these tell a fault in its cache from one behind it.
const CACHE_HEADERS = ['x-served-by', 'x-cache', 'x-proxy-cache', 'age', 'x-github-request-id'];

/** What to log for an error status on a database file, or undefined for anything else. */
export function refusedRead(url: string, status: number, headers: Record<string, string>): string | undefined {
  const file = DATABASE_FILE.exec(url)?.[1];
  if (file === undefined || status < 400) return undefined;
  const named = CACHE_HEADERS.filter(name => name in headers).map(name => `${name}: ${headers[name]}`);
  return `status ${status} for ${file} (${named.length === 0 ? 'no cache headers' : named.join(', ')})`;
}

interface Read { name: string; startedAt: number }
interface EndedRead { name: string; tookMs: number; outcome: string }

const seconds = (ms: number): string => `${(ms / 1_000).toFixed(1)} s`;

export class DatabaseReads {
  private readonly waiting = new Map<object, Read>();
  private readonly done: EndedRead[] = [];
  private lastEndedAt = 0;

  // `key` identifies one request from its start to its end.
  started(key: object, url: string, range: string | undefined, now: number, method = 'GET'): void {
    const file = DATABASE_FILE.exec(url)?.[1];
    if (file === undefined) return;
    const what = method === 'GET' ? range ?? 'whole file' : `${method} only`;
    this.waiting.set(key, { name: `${file} ${what}`, startedAt: now });
  }

  ended(key: object, outcome: string, now: number): void {
    const read = this.waiting.get(key);
    if (read === undefined) return;
    this.waiting.delete(key);
    this.done.push({ name: read.name, tookMs: now - read.startedAt, outcome });
    this.lastEndedAt = now;
  }

  report(now: number): string[] {
    if (this.waiting.size === 0 && this.done.length === 0) return ['the page asked for no database file'];
    const answered = this.done.filter(read => read.outcome === 'answered');
    const lines = [`${answered.length} database read${answered.length === 1 ? '' : 's'} answered`];
    if (answered.length > 0) {
      const slowest = answered.reduce((a, b) => (b.tookMs > a.tookMs ? b : a));
      lines[0] += `, the slowest in ${seconds(slowest.tookMs)} (${slowest.name})`;
    }
    for (const read of this.done) {
      if (read.outcome !== 'answered') lines.push(`failed after ${seconds(read.tookMs)}: ${read.name} (${read.outcome})`);
    }
    const waiting = [...this.waiting.values()].sort((a, b) => a.startedAt - b.startedAt);
    if (waiting.length === 0) lines.push(`none was waiting for an answer; the last one ended ${seconds(now - this.lastEndedAt)} before`);
    for (const read of waiting.slice(0, WAITING_LISTED)) lines.push(`no answer after ${seconds(now - read.startedAt)}: ${read.name}`);
    if (waiting.length > WAITING_LISTED) lines.push(`and ${waiting.length - WAITING_LISTED} more waiting for an answer`);
    return lines;
  }
}
