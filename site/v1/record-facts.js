// @ts-check
// v1 DATED FACTS (issues #965, #966): how many Ofcom files are held, and the
// newest date among them. The committed figures are defaults, right on the day
// they were written, which the header (site/v1/shell.js) and home-sections.js
// use where they are given no others. What a reader sees comes from the holdings
// manifest: src/ci/build-v1-shell.ts writes its figures into every page, and
// into the deployed copy of this file.

/** @typedef {{ date: string, count: number }} RecordFacts */

/** @type {RecordFacts} */
export const RECORD_FACTS = { date: '23 June 2026', count: 65 };
