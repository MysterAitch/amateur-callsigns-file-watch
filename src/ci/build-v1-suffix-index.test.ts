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
  // Four files: a list of those available, a whole list, a partial one dated
  // after every other, and the newest whole list.
  const DATASETS = [
    { vintage: '2015-02-25', classes: ['available-pool'], intendedComplete: null },
    { vintage: '2026-09-22', classes: ['register-snapshot'], intendedComplete: true },
    { vintage: '2026-12-30', classes: ['register-snapshot'], intendedComplete: false },
    { vintage: '2026-12-24', classes: ['register-snapshot'], intendedComplete: true },
  ];
  const SERIES = { M7: {}, M3: {}, G3: {}, 20: {} };
  const manifest = (shards: string[], datasets: unknown[] = DATASETS) => { fs.writeFileSync(path.join(data(), 'datasets.json'), JSON.stringify({ shards, datasets, prefixSeries: SERIES })); };
  const records = (callsigns: Record<string, unknown>) => { manifest(['a']); fs.writeFileSync(path.join(data(), 'a.json'), JSON.stringify({ shard: 'a', callsigns })); };
  const inSeries = (letter: string) => {
    const file = path.join(data(), 'suffixes', `${letter}.json`);
    return (parseJsonObject(fs.readFileSync(file, 'utf8'), file) as { inSeries: { list: number; said: Record<string, unknown>; histories: string[]; history: Record<string, Record<string, number>> } }).inSeries;
  };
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

  it('SuffixIndex_ForAThreeLetterSuffix_GivesEachSeriesItsStatusInTheNewestWholeList', () => {
    records({
      M7TQQ: { h: '.O.O', l: { d: 3, s: ['O'] } },
      '20TQQ': { h: '.O.R', l: { d: 3, s: ['R'] } },
      // Two rows in the one list, which disagree.
      G3TQQ: { h: '...!', l: { d: 3, s: ['O', 'R'] } },
      // Also in the partial list that is dated after it, which says otherwise.
      M3TQQ: { h: '.OOR', l: { d: 2, s: ['O'] } },
    });
    buildV1SuffixIndex(root);
    expect(inSeries('T')).toMatchObject({ list: 3, said: { TQQ: { M7: 'O', 20: 'R', G3: 'OR', M3: 'R' } } });
    // A letter with nothing to say still names the list it was asked of.
    expect(inSeries('Q')).toMatchObject({ list: 3, said: {} });
  });

  it('SuffixIndex_WhenTheNewestListLacksACallsign_GivesTheLastFileThatHasIt', () => {
    records({
      M7TQQ: { h: '.R..', l: { d: 1, s: ['R'] } },
      // In the partial list, which is later than the newest whole one.
      '20TQQ': { h: '.OO.', l: { d: 2, s: ['O'] } },
      // Never in a whole or partial list, only in one of those available.
      G3TQQ: { h: '?...' },
      // Listed with its status blank.
      M3TQQ: { h: '...-', l: { d: 3, s: [] } },
    });
    buildV1SuffixIndex(root);
    expect(inSeries('T').said).toEqual({ TQQ: { M7: ['R', 1], 20: ['O', 2], G3: ['?', 0], M3: '-' } });
  });

  it('SuffixIndex_ForACallsignHeldOnlyWithARegionalLetter_SaysWhichOne', () => {
    records({
      GM3TQQ: { h: '.R.O', l: { d: 3, s: ['O'] } },
      // Held both ways: the one without the letter speaks for the series.
      M7TQQ: { h: '.O.O', l: { d: 3, s: ['O'] } },
      MW7TQQ: { h: '.R..', l: { d: 1, s: ['R'] } },
    });
    buildV1SuffixIndex(root);
    expect(inSeries('T').said).toEqual({ TQQ: { G3: ['O', 3, 'GM3TQQ'], M7: 'O' } });
  });

  it('SuffixIndex_ForEachSeries_GivesItsWholeHistoryAndWritesOneThatManyShareOnce', () => {
    records({
      M7TQQ: { h: '.O.O', l: { d: 3, s: ['O'] } },
      '20TQQ': { h: '.O.O', l: { d: 3, s: ['O'] } },
      M3TQQ: { h: '.R..', l: { d: 1, s: ['R'] } },
      // Listed once with a regional letter, where the list lacks it without.
      G3TQQ: { h: 'A..O', l: { d: 3, s: ['O'] }, o: { GM3TQQ: [1] } },
      GM3TQQ: { h: '.R..', l: { d: 1, s: ['R'] }, o: { G3TQQ: [0, 3] } },
    });
    buildV1SuffixIndex(root);
    const { histories, history } = inSeries('T');
    const read = Object.fromEntries(Object.entries(history.TQQ).map(([series, i]) => [series, histories[i]]));
    expect(read).toEqual({ M7: '.O.O', 20: '.O.O', M3: '.R..', G3: 'AR.O' });
    expect(histories).toHaveLength(3);
    expect(inSeries('Q')).toMatchObject({ histories: [], history: {} });
  });

  it('SuffixIndex_ForASuffixOfAnotherLengthOrASeriesNotInTheTable_GivesItNoStatusBySeries', () => {
    records({ M7TQQQ: { h: '...O', l: { d: 3, s: ['O'] } }, G3TQ: { h: '...O', l: { d: 3, s: ['O'] } }, GB3TQQ: { h: '...O', l: { d: 3, s: ['O'] } }, M2TQQ: { h: '...R', l: { d: 3, s: ['R'] } } });
    buildV1SuffixIndex(root);
    expect(inSeries('T').said).toEqual({});
    expect(suffixes('T')).toEqual({ TQ: ['G3TQ'], TQQ: ['GB3TQQ', 'M2TQQ'], TQQQ: ['M7TQQQ'] });
  });

  it('SuffixIndex_WhenNoWholeListIsHeld_StopsTheBuild', () => {
    shard('a', ['M7TEE']);
    manifest(['a'], DATASETS.filter((d) => d.intendedComplete !== true));
    expect(() => buildV1SuffixIndex(root)).toThrow('no whole list');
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
