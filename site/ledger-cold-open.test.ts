// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { openLedgerQuery, primeLedgerChunks } from './ledger-query.js';

// A reader's first lookup touches nearly every chunk file of the claim ledger,
// and the worker reads them strictly one after another. The CDN fetches a whole
// file before it answers the first read of it, so on a cold edge those waits add
// up (issue #1233). The page asks for every file at once so the waits overlap.
describe('claim ledger cold open (issue #1233)', { tags: ['ui'] }, () => {
  // Four files: three full ones of 40 bytes and a final one of 5.
  const manifest = { databaseLengthBytes: 125, serverChunkSize: 40, suffixLength: 3 };
  const everyFile = ['000', '001', '002', '003'].map(n => `https://host/db.${n}?cb=sha7`);

  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as { fetch?: unknown }).fetch;
    delete (window as { createDbWorker?: unknown }).createDbWorker;
  });

  function stubFetch(respond: (url: string) => Promise<unknown>) {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    // The stub answers only what this module reads off a Response, so it is
    // bridged through unknown rather than modelling fetch's full signature.
    globalThis.fetch = vi.fn((url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return respond(String(url));
    }) as unknown as typeof fetch;
    return calls;
  }

  // The version and the manifest are answered, and no database file ever is.
  const stubManifest = (served: object) => stubFetch((url) => {
    if (url.includes('version.txt')) return Promise.resolve({ ok: true, text: () => Promise.resolve('sha7') });
    if (url.includes('chunks.json')) return Promise.resolve({ ok: true, json: () => Promise.resolve(served) });
    return new Promise(() => {});
  });

  it('ColdOpen_WhenNoFileHasAnsweredYet_EveryFileIsAlreadyRequested', () => {
    const calls = stubFetch(() => new Promise(() => {}));

    void primeLedgerChunks(manifest, 'https://host/db.', 'sha7');

    expect(calls.map(c => c.url)).toEqual(everyFile);
    for (const { init } of calls) {
      expect(new Headers(init?.headers).get('Range')).toBe('bytes=0-0');
      // Kept out of the browser's own cache, where a pending entry for a file
      // would hold up the worker's read of the same file.
      expect(init?.cache).toBe('no-store');
    }
  });

  it('ColdOpen_WhenServerIgnoresTheRange_WholeFileIsNotDownloaded', async () => {
    const cancel = vi.fn(() => Promise.resolve());
    stubFetch(() => Promise.resolve({ status: 200, body: { cancel } }));

    await primeLedgerChunks(manifest, 'https://host/db.', 'sha7');

    expect(cancel).toHaveBeenCalledTimes(everyFile.length);
  });

  it('ColdOpen_WhenSomeFilesFail_TheRestAreStillRequestedAndNothingIsThrown', async () => {
    const calls = stubFetch(url => (url.includes('.001')
      ? Promise.reject(new Error('network'))
      : Promise.resolve({ status: 206, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) })));

    await expect(primeLedgerChunks(manifest, 'https://host/db.', 'sha7')).resolves.toBeUndefined();
    expect(calls).toHaveLength(everyFile.length);
  });

  it('ColdOpen_WhenManifestIsMalformed_NothingIsRequested', async () => {
    const calls = stubFetch(() => Promise.resolve({ status: 206 }));

    await primeLedgerChunks({ ...manifest, serverChunkSize: 0 }, 'https://host/db.', 'sha7');
    await primeLedgerChunks({ ...manifest, databaseLengthBytes: Number.NaN }, 'https://host/db.', 'sha7');

    expect(calls).toEqual([]);
  });

  it('LedgerPage_WhenChunkFilesAreSlowToAnswer_DatabaseOpensWithoutWaitingForThem', async () => {
    const calls = stubManifest({ ...manifest, fileName: 'claim-ledger-abc123.sqlite.png' });
    let requestedBeforeOpen = 0;
    const chunkCalls = () => calls.filter(c => c.url.includes('.sqlite.png.'));
    (window as { createDbWorker?: unknown }).createDbWorker = () => {
      requestedBeforeOpen = chunkCalls().length;
      return Promise.resolve({ db: { query: () => Promise.resolve([{ ok: 1 }]) } });
    };

    const query = await openLedgerQuery();

    expect(await query('SELECT 1 AS ok')).toEqual([{ ok: 1 }]);
    expect(requestedBeforeOpen).toBe(everyFile.length);
  });

  // Each build's files have names of their own, so one page cannot put pieces of
  // two builds together, whatever a cache between it and the host still holds.
  it('LedgerPage_WhenTheManifestNamesABuildsFiles_OnlyThatBuildsFilesAreRead', async () => {
    const calls = stubManifest({ ...manifest, fileName: 'claim-ledger-abc123.sqlite.png' });
    let prefix: unknown;
    (window as { createDbWorker?: unknown }).createDbWorker = ([{ config }]: { config: { urlPrefix: string } }[]) => {
      prefix = config.urlPrefix;
      return Promise.resolve({ db: { query: () => Promise.resolve([]) } });
    };

    await openLedgerQuery();

    expect(prefix).toBe(new URL('./data/claim-ledger-abc123.sqlite.png.', document.baseURI).toString());
    const files = calls.map(c => new URL(c.url).pathname).filter(p => p.includes('.sqlite.'));
    expect(files.length).toBeGreaterThanOrEqual(everyFile.length);
    for (const file of files) expect(file).toContain('/data/claim-ledger-abc123.sqlite.png.');
  });

  it('LedgerPage_WhenTheManifestNamesNoFile_FailsBeforeOpeningAnything', async () => {
    const calls = stubManifest(manifest);
    const open = vi.fn();
    (window as { createDbWorker?: unknown }).createDbWorker = open;

    await expect(openLedgerQuery()).rejects.toThrow('claim-ledger chunk manifest names no file');
    expect(open).not.toHaveBeenCalled();
    expect(calls.filter(c => c.url.includes('.sqlite.'))).toEqual([]);
  });
});
