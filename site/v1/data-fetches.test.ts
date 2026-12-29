import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// The host lets a browser use a data file for ten minutes without asking
// whether it has changed. Just after a deploy a new script was so handed the
// file an older one was written for (issue #1236). `no-cache` keeps the copy and
// asks first, which usually costs one short answer where nothing has changed.
describe('data files read by the pages (issue #1236)', { tags: ['ui'] }, () => {
  it('EveryDataFile_WhenAPageReadsIt_IsAskedForAfresh', () => {
    const calls = fs.readdirSync(import.meta.dirname)
      .filter(name => name.endsWith('.js'))
      .flatMap(name => fs.readFileSync(path.join(import.meta.dirname, name), 'utf8').split('\n')
        .filter(line => /\bfetch\(/.test(line) && !/^\s*(?:\*|\/\/|\/\*)/.test(line))
        .map(line => ({ name, line: line.trim() })));
    // The callsign page has two. A call written over several lines is not
    // understood here and fails, which is the safe way round.
    expect(calls.length).toBeGreaterThanOrEqual(5);
    expect(calls.filter(call => !call.line.endsWith(", { cache: 'no-cache' });"))).toEqual([]);
  });
});
