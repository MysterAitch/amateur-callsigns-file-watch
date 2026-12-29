import { describe, it, expect } from 'vitest';
import { DatabaseReads, refusedRead } from './database-reads.ts';

// When the ledger or playground check fails after a deploy, its log has to say
// what the page was waiting for: a read that never got an answer looks the same
// from the page as a slow query (issue #1233).
describe('database reads of a failed check (issue #1233)', { tags: ['unit'] }, () => {
  const file = (n: string): string => `https://host/data/claim-ledger.sqlite.png.${n}?cb=sha7`;

  it('FailedCheck_WhenAReadWasNeverAnswered_NamesTheFileTheBytesAndTheWait', () => {
    const reads = new DatabaseReads();
    const first = {};
    reads.started(first, file('000'), 'bytes=0-4095', 1_000);
    reads.ended(first, 'answered', 1_020);
    reads.started({}, file('012'), 'bytes=8192-12287', 2_000);

    expect(reads.report(62_500)).toEqual([
      '1 database read answered, the slowest in 0.0 s (claim-ledger.sqlite.png.000 bytes=0-4095)',
      'no answer after 60.5 s: claim-ledger.sqlite.png.012 bytes=8192-12287',
    ]);
  });

  it('FailedCheck_WhenEveryReadWasAnswered_SaysNoneWasWaitingAndHowLongAgoTheLastEnded', () => {
    const reads = new DatabaseReads();
    const [a, b] = [{}, {}];
    reads.started(a, file('000'), 'bytes=0-4095', 0);
    reads.ended(a, 'answered', 11_500);
    reads.started(b, file('001'), 'bytes=0-4095', 11_500);
    reads.ended(b, 'answered', 11_520);

    expect(reads.report(31_520)).toEqual([
      '2 database reads answered, the slowest in 11.5 s (claim-ledger.sqlite.png.000 bytes=0-4095)',
      'none was waiting for an answer; the last one ended 20.0 s before',
    ]);
  });

  it('FailedCheck_WhenAReadFailed_ListsItApartFromTheAnswered', () => {
    const reads = new DatabaseReads();
    const read = {};
    reads.started(read, file('003'), undefined, 0);
    reads.ended(read, 'net::ERR_CONNECTION_RESET', 4_000);

    expect(reads.report(5_000)).toEqual([
      '0 database reads answered',
      'failed after 4.0 s: claim-ledger.sqlite.png.003 whole file (net::ERR_CONNECTION_RESET)',
      'none was waiting for an answer; the last one ended 1.0 s before',
    ]);
  });

  it('FailedCheck_WhenTheLibrarysSizeCheckWasNeverAnswered_DoesNotCallItAReadOfTheWholeFile', () => {
    const reads = new DatabaseReads();
    reads.started({}, file('000'), undefined, 0, 'HEAD');
    expect(reads.report(60_000)).toEqual([
      '0 database reads answered',
      'no answer after 60.0 s: claim-ledger.sqlite.png.000 HEAD only',
    ]);
  });

  it('FailedCheck_WhenAReadWasSentAgainUnderAnotherSpellingOfItsPath_StillListsItAsSent', () => {
    const reads = new DatabaseReads();
    reads.started({}, 'https://host/data/claim-ledger%2Esqlite%2Epng.003?cb=sha7', 'bytes=0-4095', 0);
    expect(reads.report(9_000)).toEqual([
      '0 database reads answered',
      'no answer after 9.0 s: claim-ledger%2Esqlite%2Epng.003 bytes=0-4095',
    ]);
  });

  it('RefusedRead_WhenADatabaseFile_SaysWhichServerRefusedItAndWhetherTheAnswerWasHeld', () => {
    expect(refusedRead(file('003'), 503, { 'x-served-by': 'cache-abc', 'x-cache': 'MISS', 'x-github-request-id': 'A:1', server: 'x' }))
      .toBe('status 503 for claim-ledger.sqlite.png.003 (x-served-by: cache-abc, x-cache: MISS, x-github-request-id: A:1)');
    expect(refusedRead(file('003'), 503, {})).toBe('status 503 for claim-ledger.sqlite.png.003 (no cache headers)');
  });

  it('RefusedRead_WhenAnsweredOrNotADatabaseFile_IsNothing', () => {
    expect(refusedRead(file('003'), 206, {})).toBeUndefined();
    expect(refusedRead('https://host/ledger.js', 503, {})).toBeUndefined();
  });

  it('FailedCheck_WhenThePageReadNoDatabase_SaysSo', () => {
    const reads = new DatabaseReads();
    reads.started({}, 'https://host/ledger.js', undefined, 0);
    expect(reads.report(9_000)).toEqual(['the page asked for no database file']);
  });

  it('FailedCheck_WhenManyReadsAreWaiting_ListsTheLongestWaitsAndCountsTheRest', () => {
    const reads = new DatabaseReads();
    for (let n = 0; n < 21; n++) reads.started({}, file(String(n).padStart(3, '0')), 'bytes=0-0', n * 1_000);

    const report = reads.report(30_000);
    expect(report).toHaveLength(7);
    expect(report[1]).toBe('no answer after 30.0 s: claim-ledger.sqlite.png.000 bytes=0-0');
    expect(report[6]).toBe('and 16 more waiting for an answer');
  });

  it('FailedCheck_WhenAnUnknownRequestEnds_IgnoresIt', () => {
    const reads = new DatabaseReads();
    reads.ended({}, 'answered', 10);
    expect(reads.report(20)).toEqual(['the page asked for no database file']);
  });
});
