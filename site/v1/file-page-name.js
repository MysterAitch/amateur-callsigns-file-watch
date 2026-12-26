// @ts-check
// WHERE A RELEASE'S PAGE LIVES is decided here and nowhere else: filePageName.
// The build that writes the pages and every page that links to one name it
// through this module, so a link and its page cannot be spelled apart.
//
// The list of files held carries an address of its own for each file, and
// those lead to the previous site: nothing on this site may follow them. A
// reference to a file is resolved to its release in that list, and the page
// is named from the release.

// A release's name becomes part of a page's file name, so it must already be
// one: lower-case letters, digits, and hyphens. Anything else is refused, not
// rewritten, because two releases rewritten to one name would share a page.
const PLAIN_NAME = /^[a-z0-9]+(?:-+[a-z0-9]+)*$/;

/**
 * The page of one release, as a file name at the site root.
 * @param {string} lane   'open-data' or 'foi'
 * @param {string} entry  the release's name in the archive
 * @returns {string}
 */
export function filePageName(lane, entry) {
  if (!PLAIN_NAME.test(lane) || !PLAIN_NAME.test(entry)) {
    throw new Error(`filePageName: "${lane}" / "${entry}" would not make a plain file name - a release's page is named after it, unchanged`);
  }
  return `file-${lane}-${entry}.html`;
}

/**
 * The page of a release as the list of files held names it, or null where
 * its lane and entry would not make a page name. A page in a visitor's
 * browser names the file in plain words then, and does not fail: the build
 * is where such a release is refused.
 * @param {{ lane?: unknown, entry?: unknown }} release
 * @returns {string | null}
 */
export function releasePage(release) {
  const { lane, entry } = release;
  if (typeof lane !== 'string' || typeof entry !== 'string') return null;
  if (!PLAIN_NAME.test(lane) || !PLAIN_NAME.test(entry)) return null;
  return filePageName(lane, entry);
}

/** @param {string} lane @returns {string} */
const withoutHyphens = (lane) => lane.replace(/-/g, '');

/**
 * Finds the page of a file as the event data names it. The event data has
 * its own word for a lane ('opendata' where the list of files held says
 * 'open-data'), so its words never name a page: the release is looked up in
 * the list, lanes compared with their hyphens left out, and the page named
 * from the list's own words. A file the list does not hold, or one that
 * matches releases with different pages, has no page.
 * @param {readonly { lane?: unknown, entry?: unknown }[]} held  the list of files held
 * @returns {(file: { lane?: unknown, key?: unknown }) => string | null}
 */
export function releasePageFinder(held) {
  return (file) => {
    const { lane, key } = file;
    if (typeof lane !== 'string' || typeof key !== 'string') return null;
    /** @type {Set<string>} */
    const pages = new Set();
    for (const release of held) {
      if (release.entry !== key || typeof release.lane !== 'string' || withoutHyphens(release.lane) !== withoutHyphens(lane)) continue;
      const page = releasePage(release);
      if (page === null) return null;
      pages.add(page);
    }
    if (pages.size !== 1) return null;
    return [...pages][0];
  };
}
