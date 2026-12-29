// @ts-check
// The worker that reads the claim ledger's database: the vendored
// sql.js-httpvfs worker, with a time limit on each read.
//
// That library reads with blocking requests and no time limit, so one read that
// is never answered stopped the page for good. After a deploy that happened now
// and then, with every other read answered (issue #1233). What makes the server
// or the browser drop one is not known. A probe of ten files straight after a
// deploy, with a HEAD beside the first read of each, had every answer in 2.2 s.
//
// This is a classic worker script, because the library is one and is loaded
// with importScripts.

(() => {
  // The slowest answer seen in a check after a deploy was 14.1 s. The last
  // attempt has no limit, so a slow connection still gets its answer.
  const LIMITS_MS = [20_000, 40_000, 0];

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
      for (const [index, limit] of LIMITS_MS.entries()) {
        const attempt = index + 1;
        if (attempt > 1) {
          // An address of its own, so that the browser does not hold this
          // attempt behind the one that was not answered.
          const again = new URL(url, self.location.href);
          again.searchParams.set('attempt', String(attempt));
          super.open(method, again.href, false);
          for (const [name, value] of headers) super.setRequestHeader(name, value);
        }
        this.timeout = limit;
        try {
          super.send(body);
          return;
        } catch (err) {
          if (attempt === LIMITS_MS.length) throw err;
          const range = headers.find(([name]) => name === 'Range')?.[1] ?? 'no range';
          console.warn(`No answer to ${method} ${url} (${range}). Asking again, attempt ${attempt + 1} of ${LIMITS_MS.length}.`);
        }
      }
    }
  };
})();

importScripts('./vendor/sqlite.worker.js');
