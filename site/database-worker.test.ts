import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { READ_SENT_AGAIN } from '../src/ci/database-reads.ts';

// The database library reads with blocking requests and sets no time limit, so
// a read that is never answered used to stop the page for good (issue #1233).
// The worker script is run here as the browser runs it, in a scope of its own,
// over a stand-in for the browser's request object that knows its answers.
const script = fs.readFileSync(path.resolve(import.meta.dirname, 'database-worker.js'), 'utf8');

interface Part { status: number; bytes: number; range: string | null; encoding?: string }
type Answer = 'answers' | 'no answer' | 503 | 404 | Part;
interface Sent { method: string; url: string; headers: Record<string, string>; timeout: number; blocking: boolean }
interface Request {
  status: number;
  open: (method: string, url: string, async?: boolean) => void;
  setRequestHeader: (name: string, value: string) => void;
  send: (body?: null) => void;
}

function openWorker(answers: Answer[] | ((sent: Sent) => Answer)) {
  const answerTo = typeof answers === 'function' ? answers : () => answers.shift() ?? 'answers';
  const sent: Sent[] = [];
  const loaded: string[] = [];
  const warnings: string[] = [];
  class StandInRequest {
    timeout = 0;
    status = 0;
    response: ArrayBuffer | null = null;
    private range: string | null = null;
    private encoding: string | null = null;
    private current = { method: '', url: '', blocking: false };
    private headers: Record<string, string> = {};
    open(method: string, url: string, async = true): void {
      this.current = { method, url, blocking: !async };
      // As in a browser, opening again forgets the headers.
      this.headers = {};
    }

    setRequestHeader(name: string, value: string): void { this.headers[name] = value; }

    send(): void {
      const request = { ...this.current, headers: this.headers, timeout: this.timeout };
      sent.push(request);
      const answer = answerTo(request);
      if (answer === 'no answer') throw new Error('timed out');
      const part = answer === 'answers' ? { status: 206, bytes: 4096, range: 'bytes 0-4095/125000' } : answer;
      this.status = typeof part === 'number' ? part : part.status;
      this.response = typeof part === 'number' ? null : new ArrayBuffer(part.bytes);
      this.range = typeof part === 'number' ? null : part.range;
      this.encoding = typeof part === 'number' ? null : part.encoding ?? null;
    }

    getResponseHeader(name: string): string | null {
      return new Map([['Content-Range', this.range], ['Content-Encoding', this.encoding]]).get(name) ?? null;
    }
  }
  const scope: Record<string, unknown> = {
    XMLHttpRequest: StandInRequest,
    URL,
    ArrayBuffer,
    location: { href: 'https://host/database-worker.js' },
    console: { warn: (message: string) => warnings.push(message) },
    importScripts: (url: string) => loaded.push(url),
  };
  scope.self = scope;
  vm.runInNewContext(script, scope);
  const read = (async = false): number => {
    const request = new (scope.XMLHttpRequest as new () => Request)();
    request.open('GET', 'https://host/data/db.sqlite.png.000?cb=sha7', async);
    request.setRequestHeader('Range', 'bytes=0-4095');
    request.send(null);
    return request.status;
  };
  return { sent, loaded, warnings, read };
}

describe('reading a database that sometimes does not answer (issue #1233)', { tags: ['ui'] }, () => {
  it('DatabaseWorker_WhenStarted_LoadsTheLibrary', () => {
    expect(openWorker([]).loaded).toEqual(['./vendor/sqlite.worker.js']);
  });

  it('DatabaseRead_WhenAnswered_IsSentOnceAndUnchangedButForATimeLimit', () => {
    const worker = openWorker(['answers']);
    worker.read();
    expect(worker.sent).toEqual([{
      method: 'GET', url: 'https://host/data/db.sqlite.png.000?cb=sha7', headers: { Range: 'bytes=0-4095' }, timeout: 20_000, blocking: true,
    }]);
    expect(worker.warnings).toEqual([]);
  });

  it('DatabaseRead_WhenNotAnswered_IsSentAgainForTheSameBytes', () => {
    const worker = openWorker(['no answer', 'answers']);
    worker.read();
    expect(worker.sent).toHaveLength(2);
    expect(worker.sent[1]).toMatchObject({ method: 'GET', headers: { Range: 'bytes=0-4095' }, blocking: true });
    expect(worker.warnings).toEqual(['No answer to GET https://host/data/db.sqlite.png.000?cb=sha7 (bytes=0-4095). Asking again, attempt 2 of 3.']);
    // The checks after a deploy know this warning by its wording.
    expect(worker.warnings[0]).toMatch(READ_SENT_AGAIN);
  });

  // The host's cache knows a file by its path as written and ignores the query,
  // so everything sent to the path that is stuck waits with it.
  it('DatabaseRead_WhenThePathItselfIsStuck_IsAnsweredThroughAnotherSpellingOfThePath', () => {
    const stuck = '/data/db.sqlite.png.000';
    const worker = openWorker(({ url }) => (new URL(url).pathname === stuck ? 'no answer' : 'answers'));
    expect(worker.read()).toBe(206);
    expect(worker.sent).toHaveLength(2);
  });

  it('DatabaseRead_WhenThePathStaysStuck_LaterReadsOfTheFileDoNotWaitForItAgain', () => {
    const worker = openWorker(({ url }) => (new URL(url).pathname === '/data/db.sqlite.png.000' ? 'no answer' : 'answers'));
    worker.read();
    expect(worker.read()).toBe(206);
    expect(worker.sent).toHaveLength(3);
    expect(worker.sent[2]).toMatchObject({ url: worker.sent[1].url, headers: { Range: 'bytes=0-4095' }, timeout: 20_000 });
    expect(worker.warnings).toHaveLength(1);
  });

  it('DatabaseRead_WhenTheSpellingThatAnsweredGetsStuckLater_TheOthersAreTried', () => {
    const worker = openWorker(['no answer', 'answers', 'no answer', 'no answer', 'answers']);
    worker.read();
    expect(worker.read()).toBe(206);
    expect(new Set(worker.sent.slice(2).map(request => request.url)).size).toBe(3);
  });

  it('DatabaseRead_WhenSentThreeTimes_EachHasAPathOfItsOwnThatNamesTheSameFile', () => {
    const worker = openWorker(['no answer', 'no answer', 'answers']);
    worker.read();
    const urls = worker.sent.map(request => new URL(request.url));
    expect(new Set(urls.map(url => url.pathname)).size).toBe(3);
    for (const url of urls) {
      expect(decodeURIComponent(url.pathname)).toBe('/data/db.sqlite.png.000');
      expect(url.search).toBe('?cb=sha7');
    }
  });

  it('DatabaseRead_WhenTheServerSaysItCannotAnswerNow_IsSentAgain', () => {
    const worker = openWorker([503, 'answers']);
    expect(worker.read()).toBe(206);
    expect(worker.warnings).toEqual(['Status 503 for GET https://host/data/db.sqlite.png.000?cb=sha7 (bytes=0-4095). Asking again, attempt 2 of 3.']);
    expect(worker.warnings[0]).toMatch(READ_SENT_AGAIN);
  });

  it('DatabaseRead_WhenTheServerNeverRecovers_TheLibraryIsGivenTheLastStatus', () => {
    const worker = openWorker([503, 503, 503, 'answers']);
    expect(worker.read()).toBe(503);
    expect(worker.sent).toHaveLength(3);
  });

  it('DatabaseRead_WhenTheFileIsNotThere_IsNotSentAgain', () => {
    const worker = openWorker([404, 'answers']);
    expect(worker.read()).toBe(404);
    expect(worker.sent).toHaveLength(1);
  });

  it('DatabaseRead_WhenTheReaderIsOnASlowConnection_TheLastAttemptHasNoTimeLimit', () => {
    const worker = openWorker(['no answer', 'no answer', 'answers']);
    worker.read();
    expect(worker.sent.map(request => request.timeout)).toEqual([20_000, 40_000, 0]);
  });

  it('DatabaseRead_WhenNoAttemptIsAnswered_Fails', () => {
    const worker = openWorker(['no answer', 'no answer', 'no answer', 'answers']);
    expect(() => { worker.read(); }).toThrow('timed out');
    expect(worker.sent).toHaveLength(3);
  });

  // The library takes the bytes of any success as the ones it asked for. Wrong
  // ones reached the reader as "database disk image is malformed".
  const wrongAnswers: [string, Part, string][] = [
    ['IsCutShort', { status: 206, bytes: 512, range: 'bytes 0-4095/125000' }, 'status 206, 512 bytes, bytes 0-4095/125000'],
    ['IsTheWholeFile', { status: 200, bytes: 125_000, range: null }, 'status 200, 125000 bytes, no range'],
    ['IsAnotherPartOfTheFile', { status: 206, bytes: 4096, range: 'bytes 4096-8191/125000' }, 'status 206, 4096 bytes, bytes 4096-8191/125000'],
    // The host keeps a compressed copy of each file, and gives ranges of that copy.
    ['IsPartOfACompressedCopy', { status: 206, bytes: 4096, range: 'bytes 0-4095/29614', encoding: 'gzip' }, 'status 206, 4096 bytes, bytes 0-4095/29614, gzip'],
    ['HasTheRightLengthButNoRange', { status: 200, bytes: 4096, range: null }, 'status 200, 4096 bytes, no range'],
  ];
  it.each(wrongAnswers)('DatabaseRead_WhenTheAnswer%s_IsSentAgain', (_, wrong, described) => {
    const worker = openWorker([wrong, 'answers']);
    expect(worker.read()).toBe(206);
    expect(worker.sent).toHaveLength(2);
    expect(worker.warnings).toEqual([`Wrong bytes (${described}) for GET https://host/data/db.sqlite.png.000?cb=sha7 (bytes=0-4095). Asking again, attempt 2 of 3.`]);
    expect(worker.warnings[0]).toMatch(READ_SENT_AGAIN);
  });

  // The library asks for several pages at once, and does not stop at the end of
  // a chunk file. The host then gives what is left of that file, and the library
  // asks the next file for the rest.
  it('DatabaseRead_WhenItRunsPastTheEndOfTheFile_TakesWhatIsLeftOfTheFile', () => {
    const worker = openWorker([{ status: 206, bytes: 1024, range: 'bytes 0-1023/1024' }]);
    expect(worker.read()).toBe(206);
    expect(worker.sent).toHaveLength(1);
    expect(worker.warnings).toEqual([]);
  });

  const notTheRestOfTheFile: [string, Part][] = [
    ['StopsBeforeTheEndOfTheFile', { status: 206, bytes: 1024, range: 'bytes 0-1023/1025' }],
    ['HasFewerBytesThanItSays', { status: 206, bytes: 1000, range: 'bytes 0-1023/1024' }],
    ['StartsLaterThanAsked', { status: 206, bytes: 1024, range: 'bytes 1024-2047/2048' }],
    ['IsOfACompressedCopy', { status: 206, bytes: 1024, range: 'bytes 0-1023/1024', encoding: 'gzip' }],
  ];
  it.each(notTheRestOfTheFile)('DatabaseRead_WhenAShortAnswer%s_IsSentAgain', (_, wrong) => {
    const worker = openWorker([wrong, 'answers']);
    expect(worker.read()).toBe(206);
    expect(worker.sent).toHaveLength(2);
  });

  it('DatabaseRead_WhenEveryAnswerIsWrong_FailsInsteadOfHandingThemOver', () => {
    const cutShort: Part = { status: 206, bytes: 512, range: 'bytes 0-4095/125000' };
    const worker = openWorker([cutShort, cutShort, cutShort, 'answers']);
    expect(() => { worker.read(); }).toThrow('Wrong bytes (status 206, 512 bytes, bytes 0-4095/125000) for GET https://host/data/db.sqlite.png.000?cb=sha7 (bytes=0-4095)');
    expect(worker.sent).toHaveLength(3);
  });

  it('OtherRequest_WhenItDoesNotBlock_IsLeftAlone', () => {
    const worker = openWorker(['no answer', 'answers']);
    expect(() => { worker.read(true); }).toThrow('timed out');
    expect(worker.sent).toHaveLength(1);
    expect(worker.sent[0].timeout).toBe(0);
  });
});
