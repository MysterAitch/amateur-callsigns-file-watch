import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseJsonObject } from '../shared/json-shape.ts';
import { buildV1SuffixIndex } from './build-v1-suffix-index.ts';

// The files a look-up reads when it is given a suffix and nothing else. Built
// from the same records the callsign pages read, so it offers only pages that
// have something on them.

describe('build-v1-suffix-index - the callsigns with each suffix', { tags: ['unit'] }, () => {
  let root: string;
  const data = () => path.join(root, 'callsign', 'data');
  const shard = (name: string, callsigns: string[]) => {
    fs.writeFileSync(path.join(data(), `${name}.json`), JSON.stringify({ shard: name, callsigns: Object.fromEntries(callsigns.map((c) => [c, { h: 'O' }])) }));
  };
  const manifest = (shards: string[]) => { fs.writeFileSync(path.join(data(), 'datasets.json'), JSON.stringify({ shards })); };
  const suffixes = (letter: string) => {
    const file = path.join(data(), 'suffixes', `${letter}.json`);
    return (parseJsonObject(fs.readFileSync(file, 'utf8'), file) as { suffixes: Record<string, string[]> }).suffixes;
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'suffix-index-'));
    fs.mkdirSync(data(), { recursive: true });
  });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('SuffixIndex_ForASuffixInSeveralSeries_ListsEveryCallsignHeldWithIt', () => {
    manifest(['M7T', 'G3', '20T']);
    shard('M7T', ['M7TQQQ', 'M7TEE']);
    shard('G3', ['G3TQQQ', 'G3AQQQ']);
    shard('20T', ['20TQQQ']);
    expect(buildV1SuffixIndex(root)).toEqual({ suffixes: 3, callsigns: 5 });
    expect(suffixes('T')).toEqual({ TEE: ['M7TEE'], TQQQ: ['20TQQQ', 'G3TQQQ', 'M7TQQQ'] });
    expect(suffixes('A')).toEqual({ AQQQ: ['G3AQQQ'] });
  });

  it('SuffixIndex_ForACallsignHeldWithAndWithoutARegionalLetter_ListsItOnce', () => {
    // GR3TQQQ is held only with its letter, so it is listed as it is held.
    manifest(['a']);
    shard('a', ['MW7TQQQ', 'M7TQQQ', 'GR3TQQQ']);
    buildV1SuffixIndex(root);
    expect(suffixes('T')).toEqual({ TQQQ: ['GR3TQQQ', 'M7TQQQ'] });
  });

  it('SuffixIndex_ForAnEntryWithNoSuffixOfTwoToFourLetters_LeavesItOut', () => {
    manifest(['a']);
    shard('a', ['G0A', 'M7TEE', 'M7TEE/P', 'REF', '20230420', 'G3ABCDE', 'GB3TQQQ']);
    expect(buildV1SuffixIndex(root)).toEqual({ suffixes: 2, callsigns: 2 });
    expect(suffixes('T')).toEqual({ TEE: ['M7TEE'], TQQQ: ['GB3TQQQ'] });
  });

  it('SuffixIndex_ForALetterThatNoSuffixBeginsWith_StillHasAFile', () => {
    // A look-up can then tell "none held" from "could not be read".
    manifest(['a']);
    shard('a', ['M7TEE']);
    buildV1SuffixIndex(root);
    expect(fs.readdirSync(path.join(data(), 'suffixes'))).toHaveLength(26);
    expect(suffixes('Q')).toEqual({});
  });

  it('SuffixIndex_WhenThereIsNothingToIndex_StopsTheBuild', () => {
    manifest([]);
    expect(() => buildV1SuffixIndex(root)).toThrow('names no files of callsigns');
    manifest(['a']);
    shard('a', ['G0A']);
    expect(() => buildV1SuffixIndex(root)).toThrow('no callsign with a suffix');
    manifest(['a', 'missing']);
    expect(() => buildV1SuffixIndex(root)).toThrow('missing.json');
  });
});
