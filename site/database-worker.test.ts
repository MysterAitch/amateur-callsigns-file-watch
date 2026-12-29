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

type Answer = 'answers' | 'no answer';
interface Sent { method: string; url: string; headers: Record<string, string>; timeout: number; blocking: boolean }
interface Request {
  open: (method: string, url: string, async?: boolean) => void;
  setRequestHeader: (name: string, value: string) => void;
  send: (body?: null) => void;
}

function openWorker(answers: Answer[]) {
  const sent: Sent[] = [];
  const loaded: string[] = [];
  const warnings: string[] = [];
  class StandInRequest {
    timeout = 0;
    private current = { method: '', url: '', blocking: false };
    private headers: Record<string, string> = {};
    open(method: string, url: string, async = true): void {
      this.current = { method, url, blocking: !async };
      // As in a browser, opening again forgets the headers.
      this.headers = {};
    }

    setRequestHeader(name: string, value: string): void { this.headers[name] = value; }

    send(): void {
      sent.push({ ...this.current, headers: this.headers, timeout: this.timeout });
      if (answers.shift() === 'no answer') throw new Error('timed out');
    }
  }
  const scope: Record<string, unknown> = {
    XMLHttpRequest: StandInRequest,
    URL,
    location: { href: 'https://host/database-worker.js' },
    console: { warn: (message: string) => warnings.push(message) },
    importScripts: (url: string) => loaded.push(url),
  };
  scope.self = scope;
  vm.runInNewContext(script, scope);
  const read = (async = false): void => {
    const request = new (scope.XMLHttpRequest as new () => Request)();
    request.open('GET', 'https://host/data/db.000?cb=sha7', async);
    request.setRequestHeader('Range', 'bytes=0-4095');
    request.send(null);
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
      method: 'GET', url: 'https://host/data/db.000?cb=sha7', headers: { Range: 'bytes=0-4095' }, timeout: 20_000, blocking: true,
    }]);
    expect(worker.warnings).toEqual([]);
  });

  it('DatabaseRead_WhenNotAnswered_IsSentAgainForTheSameBytesUnderAnAddressTheBrowserIsNotWaitingOn', () => {
    const worker = openWorker(['no answer', 'answers']);
    worker.read();
    expect(worker.sent).toHaveLength(2);
    expect(worker.sent[1]).toMatchObject({
      method: 'GET', url: 'https://host/data/db.000?cb=sha7&attempt=2', headers: { Range: 'bytes=0-4095' }, blocking: true,
    });
    expect(worker.warnings).toEqual(['No answer to GET https://host/data/db.000?cb=sha7 (bytes=0-4095). Asking again, attempt 2 of 3.']);
    // The checks after a deploy know this warning by its wording.
    expect(worker.warnings[0]).toMatch(READ_SENT_AGAIN);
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

  it('OtherRequest_WhenItDoesNotBlock_IsLeftAlone', () => {
    const worker = openWorker(['no answer', 'answers']);
    expect(() => { worker.read(true); }).toThrow('timed out');
    expect(worker.sent).toHaveLength(1);
    expect(worker.sent[0].timeout).toBe(0);
  });
});
