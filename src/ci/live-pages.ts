/**
 * The pages console-check.ts opens in a browser after each deploy. The address it
 * is given is the older site's, under /v0/, so a page of the new site, which is
 * served one level up, is written `../`.
 */

const NEW_PAGES = [
  '../index.html',
  '../ofcom-open-data.html',
  '../ofcom-foi-responses.html',
  '../reference-tables.html',
  // A page of one file, opened as a callsign's page links to it: it loads more
  // that way than on its own. A file made on request keeps its name for good.
  '../file-foi-ofcom-2017-07-13--all-callsigns.html?c=M7TEE',
  '../callsign.html',
  '../callsign.html?c=M7TEE',
  '../on-this-day.html',
  '../timeline.html',
  '../using-the-data.html',
  '../glossary.html',
  '../anatomy.html',
  '../club-callsigns.html',
  '../contest-callsigns.html',
  '../withheld-suffixes.html',
  '../callsign-series.html',
];

// The hand-authored and generated pages that carry scripts. The data pages
// (ledger, explore, playground) exercise the sql.js-httpvfs range-request load
// path - the richest source of runtime faults.
const OLDER_PAGES = [
  'index.html',
  'statistics.html',
  'explore.html',
  'compare.html',
  'ledger.html',
  'callsign.html',
  'playground.html',
  'data-status.html',
  'glossary.html',
  'about.html',
  'callsign-structure.html',
  'invisible-characters.html',
];

export const LIVE_PAGES: readonly string[] = [...NEW_PAGES, ...OLDER_PAGES];
