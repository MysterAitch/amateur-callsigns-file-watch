// v1 COPY REGISTRY – TypeScript twin (issue #921).
//
// The identical string values to site/v1/copy.js: this side is the source of
// truth for any build-time / server-rendered use of the v1 wording, and the
// two are guarded against drift by the claims-bar tests on both sides. The
// owner's wording rules are binding and machine-checked here as well as in the
// browser twin: the two bitemporal glosses appear verbatim, no banned verdict
// phrasing appears in any string, carried-origin wording stays record-scoped,
// and the dated-fact chip says "Record as of" and never "current".

// The two bitemporal glosses, verbatim (see site/v1/copy.js for the rationale).
export const EVENT_TIME_GLOSS = 'Event time — when things happened, as the record states it.';
export const ASSERTION_TIME_GLOSS = 'Assertion time — when each publication said so.';

export const V1_COPY = {
  brand: {
    name: 'UK amateur radio callsigns',
    id: 'callsign-record',
    tagline: 'uk amateur register mirror',
  },

  chip: {
    template: '{count} Ofcom files, up to {date}',
    title: 'We hold {count} Ofcom files. The newest file is dated {date}.',
  },

  journeys: {
    home: 'Home',
    files: 'Files',
    lookup: 'Look up',
    onThisDay: 'On this day',
    timeline: 'Timeline',
    raw: 'Get the raw data',
    glossary: 'Glossary',
    anatomy: 'Anatomy',
  },

  footer: {
    line: 'An independent archive. Not run by Ofcom, and not endorsed by it. Values are shown as published and have not been checked.',
  },

  barLookup: {
    name: 'Look up a callsign',
    label: 'Callsign',
    button: 'Look up',
  },

  notFound: {
    title: 'This address isn’t part of the site',
    lede: 'The record is being migrated to a new home, and this part of it has not moved here yet. Start from one of the pages that has:',
  },

  fileRef: {
    published: 'Ofcom open data',
    onRequest: 'FOI',
    noDate: 'date not known',
    about: 'About this file',
    dated: '{kind}, dated {date}.',
    undated: '{kind}.',
    incomplete: 'Known to be incomplete',
    open: 'Open this file’s page',
  },

  filesPage: {
    title: 'Files',
    pending: 'The list of files is added when the site is built.',
    count: '{files} Ofcom files in {releases} releases, from {first} to {last}.',
    countNoYears: '{files} Ofcom files in {releases} releases.',
    undatedOne: '1 more has no date.',
    undatedMany: '{undated} more have no date.',
    publishedLabel: 'Ofcom’s published lists',
    onRequestLabel: 'Released on request (Freedom of Information)',
    release: 'Release',
    callsigns: 'Callsigns',
    notes: 'Notes',
    released: 'What Ofcom released',
    fileCount: 'Files',
    latest: ' (latest)',
    foiPrefix: 'FOI / ',
    noDate: 'date not known',
    notePartial: 'Incomplete: published as a partial list.',
    noteOmits: 'Incomplete: leaves out records it should hold.',
    more: 'and {count} more',
    none: 'None held.',
    sourceLabel: 'Where these come from',
    source: 'Ofcom publishes a list of callsigns and replaces it from time to time. Each one is kept here. The rest were released by Ofcom when people asked.',
    usingLabel: 'Using the files',
    howToGet: 'How to get the files',
    independent: 'An independent archive. Not run by Ofcom.',
    contestLabel: 'Contest callsigns',
    contest: 'The RSGB Contest Committee’s table of special contest callsigns, as it stood on different dates. ',
    contestLink: 'See the contest callsign tables',
    withheldLabel: 'Withheld suffixes',
    withheld: 'Suffixes Ofcom withholds from new callsigns, from the lists it has released. ',
    withheldLink: 'See the withheld suffixes',
  },
  withheldPage: {
    title: 'Withheld suffixes',
    count: '{count} suffixes, from {lists} lists dated {first} to {last}.',
    all: 'Get every suffix in one file (CSV, {size})',
    listsLabel: 'The lists',
    dated: 'List dated',
    originalColumn: 'Original',
    fileColumn: 'Our reading',
    originals: { request: 'FOI request', archived: 'Archived copy', ofcom: 'Ofcom' },
    csv: 'CSV',
    named: '{label}, list dated {date}',
    holds: '{count} suffixes.',
    noChange: 'The same as the list before.',
    added: 'Added: {suffixes}.',
    removed: 'Left out: {suffixes}.',
    kindsLabel: 'Suffixes on any of the lists',
    qCodes: 'Q codes ({count})',
    qRange: 'Every suffix from QAA to QZZ.',
    qWhy: 'Q codes are three-letter codes with a set meaning, such as QSL. Ofcom’s letter says its licensing system does not allow them as suffixes.',
    signalWhy: 'Ofcom’s letter gives this as an example of a signal that callsigns must not be confused with, under the Radio Regulations.',
    abbreviations: 'Operating abbreviations ({count})',
    abbreviationsLead: 'These are also listed as abbreviations in ',
    ituLink: 'the ITU document Ofcom’s letter points to',
    ituHref: 'https://www.itu.int/dms_pubrec/itu-r/rec/m/R-REC-M.1172-0-199510-I!!PDF-E.pdf',
    abbreviationsRest: '. The letter does not name them: the match is ours.',
    others: 'All others ({count})',
    othersWhy: 'Ofcom gives no reason for any one of these.',
    othersShow: 'Show all {count} (includes offensive words)',
    aboutLabel: 'What these are',
    about: 'The letters at the end of a callsign are its suffix. Ofcom’s files call these ones “forbidden”. Some callsigns in the Ofcom files do end in one of them. A suffix that is not listed here is not necessarily available.',
    sourceLabel: 'Where these come from',
    source: 'Ofcom released each list under freedom of information. The two of 2019 come from one response. A letter of 29 September 2016 came with the earliest. It says Ofcom has no formal policy, but by convention does not issue callsigns that might spell offensive words or lead to bullying on the air, and that the list changes over time.',
    datesLabel: 'Reading the files',
    dates: 'Each list’s CSV has every suffix once. The one file of every suffix says which lists each is in, and the earliest date we have for it. For most, that is when Ofcom’s entry for it was last changed, as the list of December 2024 gives it. For the others, it is the date of the earliest list they are in. Neither tells us when Ofcom first withheld it.',
  },
  contestTablesPage: {
    title: 'Contest callsign tables',
    crumb: 'Contest callsigns',
    count: '{count} copies of the table, from {first} to {last}.',
    all: 'Get every table in one file (CSV, {size})',
    updated: 'Table updated',
    originalColumn: 'Original',
    fileColumn: 'Our reading',
    original: 'Archived copy',
    noOriginal: 'None found',
    csv: 'CSV',
    named: '{label}, table of {date}',
    fetchedDay: 'the day we fetched it',
    sourceLabel: 'Where these come from',
    sourceLead: 'The RSGB Contest Committee publishes ',
    sourceLink: 'a table of special contest callsigns',
    sourceRest: ' and replaces it from time to time. We began keeping copies in July 2026. The older ones were saved by the Internet Archive.',
    readingLabel: 'Reading the files',
    heldOnlyDay: 'the day it was saved',
    reading: 'Each CSV has the contest callsign, the licensee or club callsign beside it, and the status, spelt as the table spells them. Up to 2017, where a callsign is held, the tables say “Individual” or name the club or group instead of a status. That is in the last column, and the status is blank.',
    heldOnlyLabel: 'The list of January 2013',
    heldOnly: 'The oldest copy lists only the callsigns that were held, and does not say when it was updated. A callsign missing from it may have been available or withdrawn. It has a regional letter in brackets after some callsigns, as in “G0B (M)”, which our CSV leaves out.',
  },
  filePage: {
    title: '{heading} · Files · UK amateur radio callsigns',
    templateTitle: 'A file · Files · UK amateur radio callsigns',
    pending: 'This page is filled in when the site is built.',
    callsigns: '{count} callsigns.',
    latest: 'The latest.',
    released: 'Released by Ofcom on request, dated {date}.',
    releasedUndated: 'Released by Ofcom on request; its date is not known.',
    filesOne: '1 file is listed from it.',
    filesMany: '{count} files are listed from it.',
    getOne: 'Get the file ({format}, {size})',
    getNamed: 'Get {name} ({format}, {size})',
    held: 'The file is kept byte for byte as it was released. The link leads to our copy on GitHub.',
    sizeBytes: '{n} bytes',
    sizeKilobytes: '{n} kB',
    sizeMegabytes: '{n} MB',
    previous: 'Previous: {label}',
    next: 'Next: {label}',
    entryHeading: 'What this release records for {callsign}',
    entryLine: '{title}: {says}',
    entryInferred: 'The file has a date in its place, “{form}”, which we read as this callsign.',
    entryReading: 'This is how this site reads the release. It is not a line copied from a file.',
    entryBack: 'Everything held for {callsign}',
    entryUnchecked: 'What this release records for {callsign} could not be checked.',
  },

  home: {
    title: 'Every UK amateur radio callsign Ofcom has published',
    lede: 'Ofcom’s lists since 2013, kept as they were published. Look up a callsign, or take the files.',
    lookupLabel: 'Look up a callsign',
    placeholder: 'e.g. M7TEE',
    lookupButton: 'Look up',
    independent: 'An independent archive. Not run by Ofcom.',
    filesLabel: 'The files',
    filesKind: 'Kind',
    filesHeld: 'Held',
    filesYears: 'Years',
    filesLanePublished: 'Ofcom’s published lists',
    filesLaneFoi: 'Released on request (Freedom of Information)',
    filesYearSpan: '{first} to {last}',
    filesNoYears: 'none',
    filesTotal: '{count} Ofcom files, {first} to {last}.',
    filesNewest: 'Newest list: {date}, with {records} callsigns.',
    filesAll: 'See all {count} files',
    lookupHint: 'Resolved in-browser from a single small fetch – latest register state, parsed anatomy, and every sighting across the archive.',
    trust: 'Every value is a projection of an archived publication – copied straight from one dated file, never merged or reinterpreted; every claim traces to the source byte that asserts it. Nothing is independently verified – and disagreeing sources are both kept, unresolved.',
    waysInLabel: 'ways in',
    atAGlanceLabel: 'the record at a glance',
    // The compact archive-span dial inside "the record at a glance" (see the
    // browser twin site/v1/copy.js for the full note). Wording only; the
    // centralised, report-cited numbers are interpolated at mount. Record-
    // scoped, no verdict words; the readout row carries the identical facts as
    // text.
    span: {
      label: 'holdings across time',
      historyCap: 'earliest dated licence history',
      heldCap: '{count} publications, byte-for-byte',
      needleLabel: 'as of {asOf} · {count} held',
      footReading: 'read as of',
      footHeld: 'publications held',
      footRun: 'byte-for-byte',
      footHistory: 'dated history to',
      ariaWithHistory: 'Holdings across time: {count} publications held byte-for-byte across the dense run {heldStart} to {latest}, and dated licence history reaching back to {historyStart}. Most recent held as of {asOf}.',
      ariaHeldOnly: 'Holdings across time: {count} publications held byte-for-byte, {heldStart} to {latest}. Most recent held as of {asOf}.',
      // The bi-temporal enhancement (issue #921) – see site/v1/copy.js for the
      // full note. Down-markers (publications, assertion time) and up-markers
      // (register-history milestones, event time) are progressive enhancement
      // over the no-JS baseline; all wording record-scoped, no verdict words.
      ariaPublicationsClause: ' {count} held publications are marked along the run, {heldStart} to {latest}.',
      ariaMilestonesClause: ' Register milestones marked: {list}.',
      enhanceNote: 'Individual publication marks and register milestones appear when the page’s script runs.',
      legendLabel: 'held publications by kind',
      latestMarkLabel: 'newest register list',
      kindLabels: {
        'register-snapshot': 'register list',
        'available-pool': 'available-callsign list',
        'issuance-events': 'issuance events',
        'forbidden-list': 'forbidden-suffix list',
        'statistics-aggregate': 'statistics',
        'attribute-addendum': 'attribute addendum',
        'reference-context': 'reference context',
      },
      allPublicationsSummary: 'list all {count} held publications',
      publicationLine: '{title} – {vintage} · {rows} rows',
      publicationLineNoRows: '{title} – {vintage}',
      milestonesLabel: 'register milestones',
      milestonePrev: 'Previous milestone',
      milestoneNext: 'Next milestone',
      milestonePosition: '{i} of {n}',
      milestoneSourceLabel: 'source',
    },
    fromTheRecordLabel: 'from the record',
    fromTheRecordFoot: 'Selection rotates as the record grows – a different notable detail leads when the newest publication changes, not on every rebuild.',
    scopeDisclaimerLabel: 'scope & disclaimer',
    scopeDisclaimer: 'Proof-of-concept mirror; not affiliated with or endorsed by Ofcom, and not authoritative – Ofcom’s own register is. The value here is continuity: a decade of snapshots Ofcom does not itself publish as a series. Presence in an availability list means offered, not licensed. Absence is read scope-aware: missing from a partial publication is not evidence. The record flags what looks inconsistent and adjudicates nothing.',
    cards: {
      lookup: {
        name: 'Look up a callsign',
        say: 'One callsign, resolved from a single small fetch: latest register state, parsed anatomy, and every sighting across the archive.',
      },
      rawData: {
        name: 'Get the raw data',
        say: 'Every archived publication is preserved byte-for-byte in the open repository, with provenance carried to the byte. See where to find the files, and how the databases are built from them.',
      },
    },
  },

  callsign: {
    fastAnswerLabel: 'fast answer',
    evidenceLabel: 'the evidence',
    evidenceLead: 'One shared year axis. The event readings are the primary scale, above; the publication sightings are the calibration beneath – how the reading was taken. Highlight one clock to read it alone.',
    eventTimelineLabel: 'Dates',
    dates: {
      oneFileSays: '1 file says so',
      manyFilesSay: '{count} files say so',
      noFile: 'No file named',
      gap: '{years} years',
      gapAbout: 'about {years} years',
      seenEarliest: 'Earliest Ofcom file we hold that lists this callsign',
      seenNewest: 'Newest Ofcom file we hold that lists this callsign',
      seenOnly: 'The only dated Ofcom file we hold that lists this callsign',
      seenBoth: 'Earliest and newest Ofcom files we hold that list this callsign',
      oneFileOfDate: '1 file of this date',
      manyFilesOfDate: '{count} files of this date',
      seenNote: 'The date of an Ofcom file is when the file is dated, not when anything happened to the licence.',
      kinds: {
        'licence-issued': 'Licence issued',
        'licence-original-start': 'Original start date (licence)',
        'licence-version-original-start': 'Original start date (licence version)',
        'licence-cancelled': 'Licence cancelled',
        'reserved-until': 'Reserved until',
      },
      startCaveat: 'A start date is the earliest one that survives in the file that gives it. It may not be the original.',
      pre1977: 'A start date before 1977 may be wrong. The register’s start dates from before 1977 are reported to be unreliable; we have not confirmed that with Ofcom. The date is shown as the files give it.',
      beforeSeries: 'A start date here is before this callsign’s series: our table of prefixes has {series} opening in {month}. It may be carried over from an earlier callsign. The Ofcom files do not name one.',
      keptShowOne: 'Show the {count} record-keeping date – when Ofcom’s system created or changed the record, not licensing events',
      keptShowMany: 'Show the {count} record-keeping dates – when Ofcom’s system created or changed the record, not licensing events',
    },
    // The answer for a contest callsign the published table lists.
    contestAnswer: {
      answer: 'Listed as “{status}”. Special contest callsign.',
      rendering: 'The table lists {code}. You looked up {lookedUp}, which is that callsign with a second letter added.',
      source: 'From the RSGB Contest Committee’s table, updated {date}.',
      against: ' The table gives {callsign} as the licensee or club.',
      notInFiles: ' The Ofcom files we hold do not list {code}.',
    },
    // The dates of a special contest callsign, from the copies held of the
    // published table.
    contestDates: {
      earliest: 'Earliest contest table we hold.',
      firstListed: 'The first contest table we hold that lists {code}.',
      changed: 'The table we hold before this one ({date}) has “{before}”.',
      changedFromHeld: 'The table we hold before this one ({date}) lists it as held.',
      otherCallsign: 'Now against a different callsign from the table we hold before this one ({date}).',
      otherCallsignAndHolder: 'Now against a different callsign. The table we hold before this one ({date}) has “{before}”.',
      callsignGiven: 'Now listed against a callsign.',
      callsignDropped: 'No longer listed against a callsign.',
      relisted: 'Listed again.',
      held: 'Held',
      heldBy: 'By {holder}. ',
      individual: 'an individual',
      club: '“{club}”',
      heldOnly: 'Earliest contest list we hold, of held callsigns only. It has no date, so this is the day the Internet Archive saved it.',
      earliestFull: 'Earliest full contest table we hold. An older list of held callsigns, saved on {date}, does not have {code}.',
      heldOnlyNote: 'The contest list saved on {date} may already have been out of date. A change shown in the table after it may have been made before that day.',
      heldNote: 'Up to 2017 the tables we hold never say “Issued”. Where a callsign is held they say “Individual”, or name the club or group; “Held” is our word for both. We do not list a move from that to “Issued” as a change.',
      archivedLink: 'Archived copy',
      archivedNote: ' Each archived copy was saved by the Internet Archive.',
      tablesLink: 'See and download every contest table we hold',
      gone: 'No longer listed.',
      newest: 'Newest contest table we hold.',
      newestDoesNot: 'Newest contest table we hold. It does not list {code}.',
      against: ' This table gives {callsign} as the licensee or club.',
      contestPill: 'Contest callsign',
      licenseeOf: '{code}: the contest table gives this callsign as the licensee or club.',
      licenseeOfAs: '{code}: the contest table gives this callsign as the licensee or club, as {written}.',
      licenseeNoLonger: '{code}: the contest table no longer gives this callsign as the licensee or club.',
      licenseeStill: ' So does the newest contest table we hold.',
      licenseeInNewest: ' This is the newest contest table we hold.',
      licenseeNoteLead: 'The contest callsign dates are from copies of ',
      licenseeNote: '. Each is the first copy we hold that says so, not the day a callsign was issued or given up. ',
      fetchedDay: ' This is the day we fetched the table, as its own date is no later than the day we give for the one before it.',
      note: 'Each date is the day the table says it was updated, not the day a callsign was issued or withdrawn. A change may have been made on any day since the table before it.',
      sourceLead: 'The dates are from copies of ',
      sourceLink: 'the RSGB Contest Committee’s table',
      sourceHref: 'https://www.rsgbcc.org/hf/information/scc.shtml',
    },
    // The table of which held files list the callsign, and what they say.
    files: {
      heading: 'In {listed} of the {held} Ofcom files we hold',
      headingAll: 'In all {held} Ofcom files we hold',
      alsoContest: 'We also check the {count} copies we hold of {table}.',
      alsoContestTable: 'the RSGB Contest Committee’s table of special contest callsigns',
      alsoContestGiven: ' This callsign is given there as the licensee or club of {codes}.',
      alsoContestNot: ' None gives this callsign as the licensee or club.',
      colDated: 'Files dated',
      colCount: 'Files',
      colSays: 'What they say',
      dateRange: '{from} to {to}',
      undated: 'Undated',
      markers: {
        '.': 'Not listed.',
        '?': 'Listed. The file has no status column.',
        '-': 'Listed, with no status.',
        '!': 'Listed more than once, and the rows do not give the same status.',
      },
      unnamedStatus: 'Listed, with a status this page has no name for: {marker}.',
      notListedIn: 'Not listed. The file has {rows} rows: {title}',
      showAll: 'Show all {listed} files, one by one',
      showOne: 'Show the file',
      fileLine: '{date} – {title}: {says}',
      fileLineRef: '{title}: {says}',
      restOne: 'The other file does not list {callsign}.',
      restMany: 'The other {others} files do not list {callsign}.',
      earliest: 'The earliest Ofcom file we hold is from {month}.',
      problemLabel: 'Files',
      problem: 'The list of files that name this callsign could not be drawn: {problem}.',
    },
    // The link-out to the deeper event-time surfaces (issue #932): the same
    // event-first hierarchy, zoomed out to the whole record.
    eventTimelineMoreLead: 'See dates across every callsign: ',
    eventTimelineMoreOnThisDay: 'the on-this-day calendar',
    eventTimelineMoreTimeline: 'the timeline',
    noted: {
      label: 'Noted about this callsign',
      lead: 'Each is something seen when the Ofcom files were read. None is a judgement about the callsign or its holder.',
      leadFromText: 'Each is read from the callsign’s text and our reference tables alone. No record is held, so none says anything about a licence.',
      writtenLabel: 'Written differently in the Ofcom files',
      written: 'We read {forms} in at least one file, where this page says {key}.',
      writing: {
        'encoding-failure': { label: 'A character we could not read', text: 'At least one file has a character here that we could not read. We show it as \uFFFD.' },
        'excel-date-shape': { label: 'A date where a callsign should be', text: 'At least one file has a date here. A spreadsheet can turn a callsign that ends in the letters of a month into a date. We read it as {key}, and say so beside the file.' },
        'hash-in-register': { label: 'A “#” after the slash', text: 'At least one file has a “#” just after the slash. We read it as a gap to be filled in, not as part of the callsign, and leave it out.' },
        lowercase: { label: 'Lower-case letters', text: 'At least one file has lower-case letters here. We read them as capitals.' },
        whitespace: { label: 'A space or unseen character', text: 'At least one file has a space, or a character that cannot be seen, in this entry. We leave it out.' },
      },
    },
    damaged: {
      mark: 'Not a callsign',
      date: 'This is a date, not a callsign. A spreadsheet can turn a callsign that ends in the letters of a month into a date. The file shows only the day and month, and we write the date in full.',
      errorCode: 'This is not a callsign. At least one file has {forms} here, which a spreadsheet shows when a formula breaks.',
      joined: ' We read it as {callsign}, whose page counts this entry too, with any dates it gives.',
      unknown: ' We do not know which callsign was here.',
    },
    inferred: 'inferred from “{form}”',
    thisForm: {
      label: 'About this callsign format',
      specialEvent: 'Callsigns beginning GB are a kind of their own, special-event stations among them, and not the letter, digit, and suffix shape drawn on this site.',
      specialLink: 'Special-event and temporary callsigns',
      contestShape: 'A single-letter suffix is the shape of a special contest callsign.',
      contestShapeOf: '{base} has a single-letter suffix, the shape of a special contest callsign.',
      contestListed: ' The RSGB Contest Committee’s table of those lists {code}.',
      contestUnlisted: 'The RSGB Contest Committee’s table of special contest callsigns, updated {date}, does not list {code}.',
      contestTable: 'A single-letter suffix is the shape of those callsigns. We keep that table for reference; it is not one of the Ofcom files searched above.',
      partsLink: 'The parts of a callsign',
      temporaryLetter: 'Letters outside our table have been used in this place for a time, to mark an occasion.',
      temporaryLetterOf: 'The {letter} in {base} is not in our table of regional letters. Letters outside that table have been used in that place for a time, to mark an occasion.',
      slashed: '{base} is the callsign here. What is written before or after a slash is added when operating, and is not part of the callsign in the Ofcom files.',
      prefixHolder: ' In the international table of call-sign series, every series beginning {covered} is allocated to {holder}.',
      whoLink: 'Who decides what is allowed',
      visitor: 'This has the form of a visitor’s callsign: a UK prefix, a slash, and then a home callsign, here {home}.',
      visitorUnusual: 'This has the form of a visitor’s callsign: a UK prefix and a slash. What follows the slash here is {rest}, which does not have the shape of a callsign.',
      lookUp: 'Look up {base}',
      slashesLink: 'Operating away or abroad',
    },
    series: {
      listed: 'Our table of prefixes lists {series} as {level} series, {status}. That is about the series, not about {key}.',
      levels: { Foundation: 'a Foundation', Intermediate: 'an Intermediate', Full: 'a Full' },
      statuses: { 'currently-issuing': 'currently issuing', 'formerly-issued': 'formerly issued' },
    },
    answerCaveats: {
      classDiffers: 'The licence recorded differs from the class of the series: our table of prefixes lists {series} as {level} series. We draw no conclusion from the difference: its cause is not known, and the table is our own reading.',
      classDiffersUnnamed: 'The licence recorded differs from the class this callsign’s series implies. We draw no conclusion from the difference: its cause is not known.',
    },
    partNotes: {
      letterShown: 'The Ofcom files usually give a callsign without the letter in this place. This callsign is listed with it.',
      suffixWithheld: '{suffix} is on our list of suffixes Ofcom has withheld from new licences. That is about new issues, not about a callsign already held.',
      suffixWithheldStartLater: '{suffix} is on our list of suffixes Ofcom has withheld from new licences. The start date recorded for this licence is later than the earliest date we have for {suffix} as a withheld suffix. We draw no conclusion from that: the date is the start of a licence, which need not be when this callsign was issued.',
      suffixWithheldMore: 'See the withheld suffixes',
      suffixLength: '{suffix} has {count} characters, outside the usual two or three.',
      suffixLengthOne: '{suffix} has {count} character, outside the usual two or three.',
      seriesUnlisted: 'Our table of prefixes does not list {series}, so no licence class is read from it.',
    },
    anatomyLabel: 'The parts of this callsign',
    anatomyParts: {
      prefix: 'UK callsigns begin with G, M, or 2, which the ITU allocates to the UK.',
      digit: 'A single number.',
      suffix: 'The letters at the end.',
    },
    anatomyUnsplit: 'No diagram is drawn. We could not split this into the parts of a standard UK callsign, and we do not guess.',
    anatomyFromText: 'These are the parts of {key}, read from its text alone. That says what its characters are; it says nothing about whether it was ever issued.',
    anatomyOtherForm: 'No diagram is drawn here. The diagram is of the letter, digit, and suffix shape of a UK callsign, and this callsign has another format, described under About this callsign format, above.',
    regionalLetter: {
      all: '{letter} is the regional letter for {region}.',
      club: '{letter} is the regional letter for {region}, for club callsigns under a Full licence.',
      unlisted: '{letter} is not recognised by us as a geographic Regional Secondary Locator (RSL).',
      usedForATimeMore: 'Temporary RSLs, and where they are documented',
      unlistedButUsedForATime:'{letter} is not recognised by us as a geographic Regional Secondary Locator (RSL), but is recognised as a special or temporary RSL.',
      usedForATimeLead:'{letter} has been a non-geographic RSL, used for a time to mark an occasion, not to stand for a place.',
      usedForATimeLeadScoped: '{letter} has been a temporary RSL, used for a time to mark an occasion.',
      usedForATime: '{recordedBy} records that it could be used in callsigns{scope} in {period}, for {occasion}{notice}.',
      usedForATimeNotice: {
        required: ', with a Notice of Variation',
        'not-required': ', without a Notice of Variation',
        'not-stated': '',
      },
      usedForATimeNotThisCallsign: 'That is about the letter, not about this callsign, and our table may not hold every occasion.',
      plainName: 'Second letter',
      unknown: 'The letter between the country letter and the digit.',
    },
    // The link-out from the terse per-callsign anatomy grid to the full
    // structure-reference page (issue #931): the grid answers "what are this
    // callsign's parts", the page answers "what the parts mean, sourced".
    anatomyLinkOut: 'The parts of a UK callsign, explained – the labelled diagram and the sourced facts',
    recordFidelityLabel: 'More than one row for this callsign',
    extrasLabel: 'Where this comes from',
    rawDataLead: 'shows where the archived publications are kept, and the code that builds the databases from them.',
    dial: {
      eventLabel: 'Event time',
      assertLabel: 'Assertion time',
      eventGloss: EVENT_TIME_GLOSS,
      assertGloss: ASSERTION_TIME_GLOSS,
      showBoth: 'Show both',
      eventOnly: 'Event only',
      assertOnly: 'Assertion only',
      // The instrument legend, worked micro-example, kind-tint names and marker
      // tooltip templates (issue #921, A2). Kept string-identical to the browser
      // copy (site/v1/copy.js carries the rationale); the mirror drift-guard test
      // holds the two registries' strings in lockstep.
      legendLabel: 'how to read it',
      legendEvent: 'an event – when something happened, as the record states it',
      legendSighting: 'a sighting – a publication that recorded this callsign, at its vintage',
      legendState: 'current state - the status the newest Ofcom register list we hold records for it',
      legendDisputed: 'disputed – held publications assert competing dates for a kind; every one is shown',
      microExample: 'Worked example: a diamond above the axis at 2018 says the record states that happened in 2018; a pip below at 2021 is a publication that recorded this callsign in 2021 – an event can predate the first sighting.',
      kindLegend: {
        'licence-issued': 'licence issued',
        'licence-original-start': 'licence original start',
        'licence-version-original-start': 'licence-version start',
        'licence-cancelled': 'licence cancelled',
        'reserved-until': 'reserved until',
      },
      tooltipEvent: '{label} · {day}',
      tooltipSighting: 'Sighting: recorded by {title} · {vintage}',
      tooltipSightingNoTitle: 'Sighting · {vintage}',
      tooltipState: '{label} · as of {day}',
      tooltipStateAssertedBy: '{label} · as of {day}, asserted by {source}',
      // The dial's series-introduction context marker (see site/v1/copy.js).
      seriesIntro: '{series} series opened {month}',
      // The agreeing-origin semantic row and the current-state terminus suffix
      // (see site/v1/copy.js for the rationale). Kept string-identical to the
      // browser copy so the drift-guard parity test holds.
      originSemantic: {
        interpretationLabel: 'What “original start date” means',
        interpretation: 'We have found one explanation from Ofcom, in a letter of 22 December 2017. It came with a list of re-issued callsigns and their dates of re-issue, and says that the date “refers to the start date of the licence under which the call sign was re-issued”. We read it as the start of a licence in the other lists too, and as a date that is kept when the licence is revised. Both are our reading, not Ofcom’s. It is not always the day the callsign was issued: some callsigns have one from before their series opened.',
      },
      currentStateLabel: 'current state',
      lastRecordedStateLabel: 'last recorded',
      scrollerLabel: 'The evidence: event time and assertion time on one year axis',
      legendLastRecordedState: 'last recorded state: the latest status recorded for it in an Ofcom register list we hold, from a row other than the newest register list\'s own',
      legendUncheckedState: 'last recorded state: the latest status recorded for it in an Ofcom register list we hold, not checked against the newest Ofcom register list we hold',
      readingLead: 'Reading',
      calibrationLead: 'Calibration',
      calibrationNote: 'The sightings beneath are how the event story is evidenced. A callsign can exist before any held publication records it, so the earliest event may predate the first sighting.',
      noEvidence: 'The Ofcom files give no licensing dates for this callsign. That is not evidence that it was available, nor that it never existed.',
      bookkeepingOnly: 'The only dates the Ofcom files give for this callsign are record-keeping ones: when Ofcom’s system created or changed the record. They are not licensing events.',
      disagreementLabel: 'The Ofcom files disagree about this callsign’s dates',
      disagreementGloss: 'They give different dates for the same event. Each date is listed with the files that give it. A later file is not automatically the truer one.',
      // The disagreement table's words + disputed link + high-density nudge (issue #921;
      // see site/v1/copy.js). Kept string-identical to the browser copy.
      disagreementSays: 'The files give {count} dates for “{kind}”:',
      disagreementDate: 'Date given',
      disagreementFiles: 'Files that give it',
      disagreementEnd: 'Every date is shown. None is taken as the right one.',
      disputeLink: 'disputed – why?',
      disputeNudge: 'This record carries {count} conflicting dated claims – the instrument shows every one.',
      disputeNudgeCta: 'examine the disagreements',
    },
    carriedOrigin: {
      label: 'Whether the start date is this callsign’s own',
      ordinary: 'The start date is after the month this callsign’s series opened, so we read it as a new licence and not one carried over from an earlier callsign. That is our reading from the two dates: no file says so.',
      coincident: 'The start date is in the month this callsign’s series opened. That is too close to tell whether the licence was new or was carried over from an earlier callsign.',
    },
    twin: {
      inversion: 'A non-standard spelling holds the active licence',
      formatSplit: 'The written forms differ in format and status',
      statusDisagree: 'Two written forms disagree on status',
      gloss: 'One file lists this callsign more than once, and the rows differ on status. We do not say which is right.',
      caveat: 'The file this comes from lists the callsign more than once, and the rows give different statuses: {rows}. We do not say which is right.',
      rowNoStatus: 'no status recorded',
      rowsAlike: '{count} rows',
      sameKeyRows: 'The file {dated} has more than one row for this callsign: {rows}. Each row is shown as published.',
    },
    viaRenderingNote: 'This is the record for {key}. You looked up {cleaned}, which is that callsign with a regional letter; the Ofcom files list it without one.',
    viaUnlistedLetterNote: 'This is the record for {key}, which is {cleaned} without its second letter. {meaning}',
    currency: {
      recordedIn: 'Status as recorded in {publication}.',
      recordedInNewest: 'Status as recorded in {publication}, the newest Ofcom register list we hold.',
      noStatusIn: '{publication} lists it with no status recorded.',
      noStatusInNewest: 'The newest Ofcom register list we hold, {publication}, lists it with no status recorded.',
      listedInNewest: 'It is in the newest Ofcom register list we hold, dated {newest}.',
      notInNewest: 'Not in the newest Ofcom register list we hold, dated {newest}.',
      statusElsewhere: 'The status above is from another Ofcom file.',
      lastHeld: 'This is the last status recorded for it in an Ofcom register list we hold, not a reading of the register today.',
      absence: 'Being missing from one list does not show that a callsign is not on Ofcom’s register.',
      newestUnknown: 'We could not check whether that is the newest Ofcom register list we hold.',
    },
    lookup: {
      entered: 'You entered "{entered}". This page looked up {lookedUp}.',
      spacesIgnored: 'Spaces are ignored.',
      changed: 'Read as plain capitals: {pairs}.',
      changedPair: '{from} as {to}',
      leftOut: 'Left out: {chars}, because a lookup matches only the letters A to Z, the digits 0 to 9, and /.',
      truncated: '({length} characters; the first {shown} are shown.)',
      nothingToLookUp: '"{entered}" has no letters A to Z or digits 0 to 9 in it, so there is nothing to look up. A callsign is made of the letters A to Z, the digits 0 to 9, and sometimes /.',
      statusLookingUp: 'Looking up...',
      headingNothingToLookUp: 'Nothing to look up',
      statusNothingToLookUp: 'Nothing to look up: no letters A to Z or digits 0 to 9 were entered.',
      statusCouldNotLookUp: 'Could not look this up.',
      unrecognisedShape: '{lookedUp} is not shaped like a callsign this page recognises: a callsign combines letters with at least one digit, as in M7TEE.',
      operatingSuffix: '{lookedUp} ends in what looks like an operating suffix (/{suffix}). ',
      operatingSuffixTry: 'Look up {base} instead',
      suffixUsedForATime: '{lookedUp} ends in /{suffix}. ',
      suffixUse: '{recordedBy} records that /{suffix} could be added to a callsign in {period}, {reason}{notice}. ',
      suffixNotThisCallsign: 'That is about the suffix, not about this callsign, and our table may not hold every occasion.',
      suffixUsedForATimeMore: 'Suffixes used for a time, and where they are documented',
      goodToKnow: 'Good to know',
      noRecord: 'No record for {lookedUp} in any of the Ofcom files we hold. That does not show that it is not on Ofcom’s register: the files are what Ofcom has published, or released when people asked, and not the register itself.',
    },
    answerNoStatusOrProduct: 'No status or licence type recorded.',
    answerNoStatus: 'No status recorded.',
    answerNoProduct: 'No licence type recorded, as for many allocations.',
    noStatusRecorded: '(no status recorded)',
    footer: 'Values are shown as published, and are not independently verified. A callsign missing from the Ofcom files we hold may still be on Ofcom’s register.',
  },

  // The coined-vocabulary glossary (issue #921, B1) – see the browser twin
  // site/v1/copy.js for the rationale. Kept string-identical here; the mirror
  // drift-guard test holds the two registries' strings in lockstep, and the
  // claims-bar test walks these definitions for banned verdict wording.
  glossary: {
    eventTime: { term: 'Event time', def: 'When something happened, as a publication states it – the day a licence started, for example. The publication that states it may be dated years later.' },
    assertionTime: { term: 'Assertion time', def: 'When a publication said so: the date we give that publication, not the date of what it describes.' },
    sighting: { term: 'Sighting', def: 'One publication that lists a callsign, shown at the date we give that publication.' },
    vintage: { term: 'Vintage', def: 'The date we give a publication. It is the date the file carries, or Ofcom’s own date for it, where there is one. Where there is not, it is our best estimate, such as the latest date in the file or the day it was downloaded. It may be only a month, can differ from the day the file was published, and is not the date of the events it lists.' },
    publication: { term: 'Publication', def: 'One archived file, held here byte for byte: a register list, an availability list, a statistics table, and so on.' },
    bookkeeping: { term: 'Record-bookkeeping', def: 'The register’s own created and last-modified stamps. They show that a record was in the system by a date, not that a licensing event happened.' },
    disputed: { term: 'Disputed', def: 'The Ofcom files we hold give different dates for the same kind of event. Every date is shown, and none is taken as the right one.' },
    // The record's central convention as a linkable term (see site/v1/copy.js for
    // the rationale). It says in plain words what the v0 fidelity page calls
    // "resolve and flag" (src/ci/build-fidelity-page.ts): a change to the rule
    // belongs in both. Kept string-identical to the browser twin.
    flag: { term: 'Flag, never a verdict', def: 'A note about a value as the source published it – never a correction, and never a verdict about a record or its holder. The value is kept exactly as published. Where a page works from a tidied form of it, a flag is there to say what was found. Where the files disagree about a callsign, its page shows every version and chooses none. A report may flag a whole column or file in the same way, giving possible explanations and choosing none. A value with no flag has not been shown to be right.' },
    series: { term: 'Series', def: 'A block of callsigns opened on a date, such as the M7 series. That date says when the block opened, not when any one callsign in it was licensed.' },
    carriedOrigin: { term: 'Carried origin', def: 'A licence start date earlier than the callsign’s own series. The licence history may have been carried over from an earlier callsign. Where we hold the month the series opened, the callsign’s page says so above its dates.' },
    // How the record reads a date it holds (issue #965): the three named readings
    // the dated-figure caveats lean on, each linked from the caveat that invokes
    // it. See site/v1/copy.js for the rationale; kept string-identical.
    earliestSurviving: { term: 'Earliest surviving', def: 'The earliest start date still given for a callsign, which may not be its first. On the timeline and on-this-day pages, that means in any Ofcom file we hold. In a report, it can mean in one file, or in the files up to a given date. Rows drop out of Ofcom’s lists, or are replaced when a callsign is re-issued, so an earlier start may have been there once and left no trace, and a later list can go back less far than an earlier one. Most start dates stay the same from one file to the next. Of those that change, far more move later than earlier. The date shows how far back those files go for the callsign, not that nothing came before it.' },
    pre1977: { term: 'Pre-1977 start date', def: 'An original start date before 1977, as recorded in the register. The OARC community wiki reports that the register’s original-start field is not reliable before 1977, citing an administrative glitch by the regulator of the time. That is a community source, not yet confirmed by one from Ofcom. The date is shown exactly as held, with this limit beside it. Where such a date is called “attested-unreliable” on this site or in its reports, this is what is meant.' },
    massUpdateEpisode: { term: 'Mass-update episode', def: 'A period in which tens of thousands of records carry the same date stamp. A stamp from one largely records the episode itself – for records from before 2016, the move into the current system – rather than something that happened to that record, so we read it as record-keeping and never as a licensing event.' },
    // Concepts the committed reports lean on and link to (issue #965). Sources are
    // in site/v1/copy.js; kept string-identical.
    policyInvariant: { term: 'Policy invariant', def: 'A rule the regulator has stated on the record, listed with the statement it comes from and, once written, a check over the held data. The check counts observations: those consistent with the rule, those that are not, and those the data cannot decide. Consistency is not proof that the rule was applied, and an observation that does not fit may mean the rule has changed, a documented exception, or an artefact in the data: the check chooses none of these.' },
    clockConvention: { term: 'Clock convention', def: 'Whether an export writes the dates we read as events in UTC or in UK local time. The two are an hour apart in British Summer Time, so one moment near midnight can carry two different dates. Ofcom states no timezone in any export, so each label is derived: records that two exports share, at least one giving the time of day, are compared near midnight in summer, and a label may rest on a chain of such comparisons. That only these two conventions are possible is an assumption. A label belongs to one export, not to the system behind it, and assumes both exports state the same moment; dates before 1996 are set aside, winter dates cannot tell the two apart, and an export no comparison decides is left unclassified.' },
    claimLedger: { term: 'Claim ledger', def: 'We read the data publications held here into one ledger of claims: one for each value a row carries, kept exactly as published, with the source it came from and its place in that source. Readings are made from the claims, never by changing them, and a claim the ledger derives names the rule that produced it. Not everything held is in the ledger: some letters and sheets are kept only as files.' },
    derived: { term: 'Derived', def: 'A value we worked out from the Ofcom files we hold, not copied from any one of them.' },
    inferred: { term: 'Inferred', def: 'Our reading of the values held here, hedged where it is not certain – not something any publication states.' },
    context: { term: 'Context', def: 'Background from reference data, shown to place a record in its wider setting – not a claim about the record itself.' },
    // Callsign-structure vocabulary (issue #931): the domain terms the anatomy
    // page uses, arriving with that surface. Each links out to its full
    // definition on the glossary page and opens inline where the anatomy prose
    // names it. Record-scoped and non-adjudicating like every other entry.
    prefix: { term: 'Prefix', def: 'The opening character or characters of a callsign, showing the country that issued it. UK amateur callsigns begin G, M, or 2, allocated by the ITU.' },
    rsl: { term: 'Regional Secondary Locator', def: 'A letter inserted after the first character of a callsign to show which UK nation or Crown Dependency the station is in – for example W for Wales. Often abbreviated RSL. Club stations may instead use a letter from a club-only set (the GX/MX forms), and Ofcom may notify a temporary RSL to mark a national occasion.' },
    suffix: { term: 'Suffix', def: 'The ending letters of a callsign – for example the TEE in M7TEE. Normally three letters, though some heritage callsigns carry only two, and a single letter belongs to a special contest callsign granted by Ofcom and administered by the RSGB. This is the sense of “suffix” used across the record, distinct from the optional post-slash operating suffix.' },
    operatingSuffix: { term: 'Operating suffix', def: 'An optional addition after a forward slash, such as /P for portable – what Ofcom’s licence conditions call a “suffix”. The record names it the operating suffix to keep it distinct from a callsign’s ending-letter suffix.' },
    visitorPrefix: { term: 'Visitor prefix', def: 'The form a visiting operator uses in the UK: a UK prefix and Regional Secondary Locator before a slash, then their home callsign – for example MW/ before a non-UK callsign. The record keeps these reciprocal forms distinct from core callsigns.' },
  },

  // The v1 glossary page (issue #930): the full-page home for the coined
  // vocabulary above. Its entries render from the SAME V1_COPY.glossary registry
  // the popovers open — one source of truth, never a second copy — and every
  // inline popover links out to the matching anchor here. Record-scoped wording,
  // walked by the claims-bar test like every other string. Kept string-identical
  // to the browser twin (site/v1/copy.js); the mirror drift-guard holds the two.
  glossaryPage: {
    title: 'Glossary',
    lede: 'What some of the words on this site mean.',
    readingLabel: 'Reading the record',
    holdingsLabel: 'What the record holds',
    datesLabel: 'How the record reads a date',
    provenanceLabel: 'How a value is produced',
    structureLabel: 'The parts of a callsign',
    popMore: 'Full definition',
    foot: 'A term is added when a page here needs it, or when one of the project’s reports links to it. The register’s status values and the kinds of file are not here yet.',
  },

  // The v1 anatomy / structure-reference page (issue #931): the full-page home
  // for the callsign-structure explainer migrated from the previous surface. The
  // labelled diagram and the sourced facts tables are authored in the static
  // baseline (site/v1/anatomy.html); these strings are its framing copy, walked
  // by the claims-bar test and held against the page by a parity test.
  // Record-scoped, plain-English, no verdict words. Kept string-identical to the
  // browser twin (site/v1/copy.js); the mirror drift-guard holds the two.
  anatomyPage: {
    title: 'Anatomy',
    lede: 'The parts of a UK amateur callsign, which characters belong in one, and who decides what is allowed – background for the notes shown across the record. This is not official guidance; for that, see Ofcom. Each fact below carries its source and how confident the reading is.',
    howToReadSources: 'How to read the sources – authoritative means stated in an Ofcom-published document; best available means a reputable secondary source where the primary is silent; institutional knowledge means widely known but not sourced here.',
    diagramLabel: 'A callsign, taken apart',
    partsLabel: 'The parts of a callsign',
    rslLabel: 'Regional Secondary Locators',
    classesLabel: 'Licence classes and their prefixes',
    charactersLabel: 'Which characters belong',
    slashesLabel: 'Operating away or abroad',
    whoLabel: 'Who decides what is allowed',
    sourcesLabel: 'Sources',
    foot: 'An independent, unofficial mirror. Plain-English background, not official guidance – for licensing questions consult Ofcom directly.',
  },

  // The v1 history journey (issue #932): two event-first surfaces built on the
  // settled temporal hierarchy – event time leads (what the record states
  // happened), assertion time rides beneath as the evidence layer (which
  // publications state it). Kept string-identical to the browser twin
  // (site/v1/copy.js); the mirror drift-guard holds the two, and the claims-bar
  // test walks every string here.
  history: {
    // By caveat id; see the browser twin for why these are not the engine's words.
    caveats: {
      'earliest-surviving': { label: 'earliest start date in the Ofcom files we hold', gloss: 'rows drop out of Ofcom’s lists, or are replaced when a callsign is re-issued. An earlier start may have been there once and left no trace, so do not read this as “the first ever”.' },
      'pre-1977': { label: 'start dates before 1977 may be wrong', gloss: 'the OARC community wiki reports that the register’s original start date is not reliable before 1977, citing an administrative glitch by the regulator of the time. We have nothing from Ofcom that confirms it.' },
      'availability-trap': { label: 'a missing date is not evidence', gloss: 'where these files give no date, that does not show that nothing happened, or that a callsign was available or did not exist. They can show only what they record.' },
      'cancellation-sparsity': { label: 'few files give cancellation dates', gloss: 'a licence with no cancellation date here may still have been cancelled.' },
      'reserved-cohort-ambiguity': { label: 'a reservation’s end date can mean different things', gloss: 'beside a callsign shown as reserved, it looks like a planned end. Beside one shown as available, it is most often in the past, and may be the day a reservation ended, but some are years ahead. The figures use only the date, and take no status from it.' },
      'window-restated': { label: 'more than one reservation end date', gloss: 'the files give more than one reservation end date for this callsign. Few callsigns have this, and it can be ordinary record-keeping. Every date is shown.' },
      'mass-episode-window': { label: 'from a period when tens of thousands of records were created or changed', gloss: 'a date from such a period largely records one change to the whole system, not something that happened to this record.' },
      'month-precision-vintage': { label: 'some files are dated only to a month', gloss: 'we know the month such a file is from, but not the day. Where the day would matter, we count the file from the end of its month.' },
      'vintages-disagree': { label: 'the files disagree', gloss: 'they give different dates for the same thing, such as a callsign’s earliest start. Every date is shown, and none is taken as the right one.' },
    },
    onThisDay: {
      title: 'On this day',
      lede: 'For each callsign series, the earliest licence start and the earliest cancellation in the Ofcom lists held here, by the day of the year.',
      enhanceNote: 'Every entry is in this page as served, with no script needed to read it. The page’s script adds a line about today’s date, by your device’s clock, and starts the calendar from this month.',
      todayLead: 'Today is {day}',
      todayEntriesLink: '{count} on this day',
      todayIn: ' in the calendar below.',
      todayNone: 'Today is {day}. No series has its earliest start or cancellation on {day}.',
      todayNext: ' The next day with an entry is ',
      leadStart: 'earliest {series} start in these lists',
      leadCancellation: 'earliest {series} cancellation in these lists',
      tie: ' – {count} callsigns share the date',
      moreCallsigns: 'and {count} more',
      sourcesFold: 'Given in {count} {files}',
      sourcesNotes: ', with {count} {note}',
      fieldsLine: 'Date fields: {list}.',
      carriedHistory: 'This start is earlier than the {series} series itself ({month}), so it is not the day this callsign was issued. We read it as the start of an earlier licence, carried over (carried licence history).',
      // Kept string-identical to the browser twin (site/v1/copy.js carries the
      // rationale for the three non-caveat background bullets below).
      explainerLabel: 'How to read these dates',
      explainerLead: 'Every entry is worked out from the dates in the Ofcom files we hold, and names those files. What to bear in mind:',
      explainerCarriedHistory: 'Carried licence history – an original start date is not always the day the callsign was issued. A letter of 22 December 2017 from Ofcom says of one list of re-issued callsigns that it is the start date of the licence each was re-issued under. We hold an opening month for three series – M7 from October 2018, M8 and M9 from October 2025 – and each has some callsigns with a date before it. Other series may have them too. Where the earliest start in one of those three is such a date, the entry says so.',
      explainerUnparsedSeries: 'A visitor’s M/… form has no series that we can read from it. Special event callsigns (GB…) have no licence start or cancellation date in these files. Neither has a place on this calendar, but each still has its own page. A few entries that we cannot read as a callsign are left out too.',
      explainerFurtherWorking: 'The full working is in the project’s reports, not on this page: how a start is read from the dates, and where the files give different ones.',
      countFoot: '{count} entries across {days} days of the year. A day not listed is one on which no series has its earliest start or cancellation. Other dated starts and cancellations in these lists are not shown here.',
      empty: 'No entries. These lists hold no dated start or cancellation to place on a calendar.',
      loadError: 'Could not load the on-this-day calendar. The framing and reading notes above are the complete record; the timeline offers the same event time by year.',
    },
    timeline: {
      title: 'Timeline',
      lede: 'The original start dates in the Ofcom lists held here, by year, with the cancellation and reservation dates those lists also state.',
      enhanceNote: 'Every figure is in this page as served, with no script needed to read it: the charts and their data tables, the totals for every year up to the year of the newest Ofcom file, and that year’s figures in full. The page’s script adds a slider that shows the same figures for any of those years, and shows a year’s figures beside most of the charts when you point at them.',
      histogramsLabel: 'Events by year',
      histogramsNote: 'Each bar counts dates, not licences: one for each callsign and day in that date field, however many files give it. A year with no bar is one we hold no such date for. That does not show that nothing happened in it. The charts run to the year of the newest Ofcom file. A later date is listed beneath its chart, except the end of a reservation, which is drawn and marked as still to come unless it is many years ahead. On a narrow screen a long chart of plain bars is split into rows of years, and its rows share one height scale. Any year with events is drawn at least a sliver high.',
      histogramTotal: '{count} dated events in the Ofcom files we hold',
      histogramBeyond: 'Also dated after {year}, the year of the newest Ofcom file, and not drawn: {list}. These are counted in the total above and listed in the data table.',
      histogramBeyondMore: 'and {count} more across {years} later years',
      histogramSummary: 'Drawn here: {count} dated events from {first} to {last}; the busiest year is {peak}, with {peakCount}.',
      histogramSummaryNone: 'No dated events fall in the drawn years.',
      histogramBefore: '{count} dated before {year} are not drawn; the data table lists them.',
      startsChartLabel: 'Original start dates in the lists, by year',
      startsChartNote: 'The original start date given for a callsign in two full lists from 2021, and in Ofcom’s open data from November 2025 onward. We read it as the start of a licence, which can be before the callsign’s series opened. A callsign with no date in these lists is not counted, and one with several dates is counted once for each.',
      notableLabel: '{year}: {count}',
      notablePeak: 'the most of any year',
      notablePeakBefore: 'the most before {year}',
      notablePeakAfter: 'the most after {year}',
      notableJump: '{factor} times {year}',
      notableCaveat: 'see the note on dates before {year}',
      compareLabel: 'The same years in the record’s other start-date fields',
      compareNote: 'The bars are the chart above. Each line is another date field, taken from other lists, so where a line leaves the bars the lists differ, and where it ends that field has no later dates.',
      compareStops: '{label} – no dates after {year}',
      compareOutside: '{count} dated outside {first} to {last} are not drawn; the data table lists them.',
      pointNone: 'no dates',
      rowPick: 'Show {year} on the chart',
      rowPickTotals: 'Show the totals up to the end of {year}',
      compareName: '{label}, from {first} to {last}.',
      compareTable: 'Data table (all of these fields, every year with events)',
      rowsToCome: '{year} (to come)',
      rowsLater: 'Also stated, further ahead: {list}.',
      kindTitles: {
        'licence-cancelled': 'Licences by the year they were cancelled',
        'reserved-until': 'Reservation end dates in the lists, by year',
      },
      kindNotes: {
        'licence-cancelled': 'A cancellation date is recorded for few licences, so this is not a count of licences that ended.',
        'reserved-until': 'The lists give this date for some callsigns they show as available, as well as for those they show as reserved. A few callsigns have more than one.',
      },
      histogramBeyondCount: 'A further {count} are dated after {year} and not drawn.',
      histogramFiguresBelow: '(Figures are in the table below.)',
      histogramTable: 'Data table (every year with events, including any after the chart ends)',
      histogramTableYear: 'Year',
      cumulativeLabel: 'Totals up to the end of a year',
      cumulativeTable: 'Totals for every year, as a table',
      scrubberLabel: 'Choose a year',
      scrubberAnnouncement: 'As at end of {year}: {starts} callsigns with a licence start on record, {reservations} with a reservation end date still to come.',
      tableYear: 'Year end',
      tableStarts: 'Callsigns with a licence start on record',
      tableReservations: 'Callsigns with a reservation end date still to come',
      readoutAsAt: 'As at end of {year}',
      readoutStarts: '{count} {subject} a licence start or issue date on or before the last day of {year}. Each is counted once, at its earliest.',
      readoutReservations: '{count} {subject} a reservation end date on or after the last day of {year}, in a file from no later than that day. This goes by the date alone, and is not a status.',
      statStarts: 'callsigns with a licence start on record',
      statReservations: 'callsigns with a reservation end date still to come',
      trendCaption: 'Callsigns with a licence start on record, year by year',
      trendName: '{caption}, from {first} to {last}: {count} by the end of {year}.',
      activityLabel: 'Dated in {year}, by kind',
      seriesLabel: 'Series with the most licence starts so far',
      sourcesLabel: 'What these figures count, and where they come from',
      readoutAssertedLead: 'Dates in this year come from: ',
      readoutAssertedNone: 'No Ofcom file we hold gives a licence or reservation date in {year}. The figures above carry over from earlier years.',
      readoutCaveats: 'Caveats: ',
      // See site/v1/copy.js for the rationale for the three non-caveat
      // background bullets below, kept string-identical to the browser twin.
      explainerLabel: 'How to read this page',
      explainerLead: 'Every figure is worked out from the dates in the Ofcom files we hold, and the figures for a chosen year name the files that its dates come from. The date of a file is kept apart from the dates in it. What to bear in mind:',
      explainerCarriedHistory: 'Carried licence history – an original start date is not always the day the callsign was issued. A letter of 22 December 2017 from Ofcom says of one list of re-issued callsigns that it is the start date of the licence each was re-issued under. We hold an opening month for three series – M7 from October 2018, M8 and M9 from October 2025 – and each has some callsigns with a date before it. Other series may have them too. The counts of callsigns with a licence start include them.',
      explainerUnparsedSeries: 'A visitor’s M/… form has no series that we can read from it. Special event callsigns (GB…) have no licence start or cancellation date in these files. Neither has a place in the figures by series, but each still has its own page. A few entries that we cannot read as a callsign are left out too.',
      explainerFurtherWorking: 'The full working is in the project’s reports, not on this page: how a start is read from the dates, and where the files give different ones.',
      empty: 'No entries. The Ofcom files we hold give no dated licensing events to place on a timeline – a statement about these holdings, not about history.',
      loadError: 'Could not load the timeline data. The framing and reading notes above are the complete record; the on-this-day calendar offers the same event time by calendar day.',
    },
  },
} as const;

// Where a caveat's fuller explanation lives (issue #965) – see site/v1/copy.js
// for the rationale. Kept identical to the browser twin, and drift-guarded in
// src/ci/render/v1-sections.test.ts against both the engine's caveat vocabulary
// and the glossary registry.
export const CAVEAT_GLOSSARY_TERMS: Readonly<Record<string, keyof typeof V1_COPY.glossary>> = {
  'earliest-surviving': 'earliestSurviving',
  'pre-1977': 'pre1977',
  'mass-episode-window': 'massUpdateEpisode',
  'vintages-disagree': 'flag',
};

// Every string value in the registry, flattened – the surface the claims-bar
// test walks.
export function collectCopyStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(collectCopyStrings);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(collectCopyStrings);
  return [];
}

export const V1_COPY_STRINGS: string[] = [EVENT_TIME_GLOSS, ASSERTION_TIME_GLOSS, ...collectCopyStrings(V1_COPY)];
