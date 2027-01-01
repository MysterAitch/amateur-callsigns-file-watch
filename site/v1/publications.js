// @ts-check
// WHAT COUNTS AS ONE PUBLICATION, for every count this site states.
//
// A publication is one thing Ofcom published, or one release made on request.
// It can have several files, and a file can be split into several datasets when
// it is read: a workbook of three sheets becomes three here. That split is this
// site's own choice, so no count a reader sees may depend on it.

/**
 * @typedef {object} Publication
 * @property {number[]} at  the positions of its datasets in the list of datasets held
 */

/**
 * The publications that a list of datasets came from, each where its first
 * dataset is. A dataset that does not name its entry is a publication alone:
 * nothing shows that it belongs with another.
 * @param {ReadonlyArray<{ lane?: unknown, entry?: unknown }>} datasets
 * @returns {Publication[]}
 */
export function publicationsOf(datasets) {
  /** @type {Publication[]} */
  const publications = [];
  /** @type {Map<string, Publication>} */
  const byName = new Map();
  datasets.forEach(({ lane, entry }, i) => {
    const name = typeof entry === 'string' && entry !== '' ? JSON.stringify([lane, entry]) : null;
    const seen = name === null ? undefined : byName.get(name);
    if (seen !== undefined) {
      seen.at.push(i);
      return;
    }
    const publication = { at: [i] };
    publications.push(publication);
    if (name !== null) byName.set(name, publication);
  });
  return publications;
}
