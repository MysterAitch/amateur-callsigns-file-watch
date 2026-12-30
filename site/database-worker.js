// @ts-check
// The worker that reads the claim ledger's database: the vendored
// sql.js-httpvfs worker, with a time limit on each read and a check of each answer.
//
// That library reads with blocking requests and no time limit, so one read that
// is never answered stopped the page for good. After a deploy that happened now
// and then, with every other read answered (issue #1233). On 29 December 2026 it
// was one file: a one-byte request for it ended after 61 s, most likely with the
// status 503 in the same log, and three reads sent to the same path, two of them
// under another query, got nothing. Why the host gets stuck is not known.
//
// This is a classic worker script, because the library is one and is loaded
// with importScripts.

(() => {
  // The slowest answer seen in a check after a deploy was 14.1 s. The last
  // attempt has no limit, so a slow connection still gets its answer.
  const LIMITS_MS = [20_000, 40_000, 0];

  /**
   * The same file under another spelling of its path, with the first dots of its
   * name written as %2E. The host's cache ignores the query, so a request that
   * differs only there waits for the same fetch. It keeps each spelling of the
   * path as a file of its own, measured with files it already held. Whether a
   * fetch of its own gets past a file that is stuck has not been seen yet.
   * @param {string} url
   * @param {number} encodedDots
   */
  function addressFor(url, encodedDots) {
    const address = new URL(url, self.location.href);
    const parts = address.pathname.split('/');
    let name = parts.pop() ?? '';
    for (let done = 0; done < encodedDots; done += 1) name = name.replace('.', '%2E');
    address.pathname = [...parts, name].join('/');
    return address.href;
  }

  // How many dots were encoded in the address that last answered for a file. One
  // lookup reads a file many times, and must not wait for a stuck path each time.
  /** @type {Map<string, number>} */
  const answeredWith = new Map();

  /**
   * What is wrong with an answer that claims success, or undefined if it holds
   * the bytes asked for. The library takes the bytes of any success as those, so
   * a short answer or another part of the file would reach the reader as
   * "database disk image is malformed", or as a wrong result.
   * @param {XMLHttpRequest} request
   * @param {string | undefined} range
   */
  function wrongBytes(request, range) {
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range ?? '') ?? [];
    if (from === undefined || to === undefined || request.status < 200 || request.status > 299) return undefined;
    /** @type {unknown} */
    const response = request.response;
    const size = response instanceof ArrayBuffer ? response.byteLength : 0;
    const given = request.getResponseHeader('Content-Range');
    // The host also keeps a compressed copy of a chunk file, and gives ranges of
    // that copy to a request that allows one.
    const encoding = request.getResponseHeader('Content-Encoding');
    // The library reads ahead without stopping at the end of a chunk file. The
    // host then gives what is left of the file, and the library asks the next
    // file for the rest.
    const total = /\/(\d+)$/.exec(given ?? '')?.[1];
    const last = total === undefined ? Number(to) : Math.min(Number(to), Number(total) - 1);
    if (request.status === 206 && encoding === null && size === last - Number(from) + 1 && given?.startsWith(`bytes ${from}-${last}/`)) return undefined;
    return `Wrong bytes (status ${request.status}, ${size} bytes, ${given ?? 'no range'}${encoding === null ? '' : `, ${encoding}`}) for`;
  }

  self.XMLHttpRequest = class extends self.XMLHttpRequest {
    /** @type {{ method: string, url: string, headers: [string, string][] } | undefined} */
    #blocking;

    /**
     * @param {string} method
     * @param {string | URL} url
     * @param {boolean} [async]
     */
    open(method, url, async = true) {
      this.#blocking = async ? undefined : { method, url: String(url), headers: [] };
      super.open(method, url, async);
    }

    /**
     * @param {string} name
     * @param {string} value
     */
    setRequestHeader(name, value) {
      this.#blocking?.headers.push([name, value]);
      super.setRequestHeader(name, value);
    }

    /** @param {XMLHttpRequestBodyInit | null} [body] */
    send(body = null) {
      if (this.#blocking === undefined) {
        super.send(body);
        return;
      }
      const { method, url, headers } = this.#blocking;
      const range = headers.find(([name]) => name === 'Range')?.[1];
      const what = `${method} ${url} (${range ?? 'no range'})`;
      const first = answeredWith.get(url) ?? 0;
      for (const [index, limit] of LIMITS_MS.entries()) {
        const attempt = index + 1;
        const encodedDots = (first + index) % LIMITS_MS.length;
        if (attempt > 1 || encodedDots > 0) {
          super.open(method, addressFor(url, encodedDots), false);
          for (const [name, value] of headers) super.setRequestHeader(name, value);
        }
        this.timeout = limit;
        /** @type {string | undefined} */
        let fault = 'No answer to';
        try {
          super.send(body);
          // A 5xx is the host saying that it could not get the file this time.
          fault = this.status < 500 ? wrongBytes(this, range) : `Status ${this.status} for`;
        } catch (err) {
          if (attempt === LIMITS_MS.length) throw err;
        }
        if (fault === undefined) {
          answeredWith.set(url, encodedDots);
          return;
        }
        if (attempt === LIMITS_MS.length) {
          // The library refuses an error status itself. It cannot see wrong bytes.
          if (this.status < 500) throw new Error(`${fault} ${what}`);
          return;
        }
        console.warn(`${fault} ${what}. Asking again, attempt ${attempt + 1} of ${LIMITS_MS.length}.`);
      }
    }
  };
})();

importScripts('./vendor/sqlite.worker.js');
