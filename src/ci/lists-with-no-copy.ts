/**
 * Lists of callsigns that Ofcom is known to have published or released, and of
 * which no copy has been found. The pages of files list each in its place by
 * date, with a link to what shows that it existed. None is counted as held.
 *
 * A LIST IS ADDED ONLY ONCE WHAT SHOWS IT HAS BEEN READ, and its date is the one
 * that source gives. When a copy is found, the list goes in the archive and its
 * entry here is taken out: the builder refuses one that has the same date as a
 * list held in the same place.
 */

export interface ListWithNoCopy {
  lane: 'open-data' | 'foi';
  date: string;
  /** What was asked for; for a list Ofcom gave to somebody. */
  title?: string;
  /** What shows that it existed. */
  evidence: { kind: 'letter' | 'archivedPage'; href: string };
}

export const LISTS_WITH_NO_COPY: readonly ListWithNoCopy[] = [
  {
    // The page as saved on 5 May 2026: the list's link, its size, and this date
    // under "Last updated". The file itself was not saved.
    lane: 'open-data',
    date: '2026-03-25',
    evidence: { kind: 'archivedPage', href: 'https://webarchive.nationalarchives.gov.uk/ukgwa/20260505135835/https://www.ofcom.org.uk/about-ofcom/our-research/opendata' },
  },
  {
    // A reply of March 2026 points to the list "published on 20 February 2026".
    lane: 'open-data',
    date: '2026-02-20',
    evidence: { kind: 'letter', href: 'https://www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2026/march/an-up-to-date-callsign-list-february-2026.pdf?v=413393' },
  },
  {
    // The letter of 19 June 2025 says a list "as of 9 June 2025" is attached,
    // with each callsign's status. The file Ofcom now has beside that letter is
    // of September 2025, and is held as ofcom-2025-09-11.
    lane: 'foi',
    date: '2025-06-09',
    title: 'Updated amateur radio callsigns spreadsheet',
    evidence: { kind: 'letter', href: 'https://www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2025/june/an-updated-amateur-radio-callsigns-spreadsheet-june-2025.pdf?v=399019' },
  },
];
