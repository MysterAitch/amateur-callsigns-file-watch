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
    template: 'Record as of {date} · {count} publications held',
    title: 'The record’s currency, stamped into this page at build time: the newest publication held is dated {date}, and {count} publications are held in total.',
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
    count: '{files} files in {releases} releases, from {first} to {last}.',
    countNoYears: '{files} files in {releases} releases.',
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
    filesTotal: '{count} files, {first} to {last}.',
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
      latestMarkLabel: 'newest register snapshot',
      kindLabels: {
        'register-snapshot': 'register snapshot',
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
      seenEarliest: 'Earliest file we hold that lists this callsign',
      seenNewest: 'Newest file we hold that lists this callsign',
      seenOnly: 'The only dated file we hold that lists this callsign',
      seenBoth: 'Earliest and newest files we hold that list this callsign',
      oneFileOfDate: '1 file of this date',
      manyFilesOfDate: '{count} files of this date',
      seenNote: 'The date of a file is when the file is dated, not when anything happened to the licence.',
      kinds: {
        'licence-issued': 'Licence issued',
        'licence-original-start': 'Licence first started',
        'licence-version-original-start': 'This version of the licence started',
        'licence-cancelled': 'Licence cancelled',
        'reserved-until': 'Reserved until',
      },
      startCaveat: 'A start date is the earliest one that survives in the file that gives it. It may not be the original.',
      pre1977: 'A start date before 1977 may be wrong. The register’s start dates from before 1977 are reported to be unreliable; we have not confirmed that with Ofcom. The date is shown as the files give it.',
      keptShowOne: 'Show the {count} record-keeping date – when the publisher’s system created or changed the record, not licensing events',
      keptShowMany: 'Show the {count} record-keeping dates – when the publisher’s system created or changed the record, not licensing events',
    },
    // The table of which held files list the callsign, and what they say.
    files: {
      heading: 'In {listed} of the {held} files we hold',
      headingAll: 'In all {held} files we hold',
      colDated: 'Files dated',
      colCount: 'Files',
      colSays: 'What they say',
      dateRange: '{from} to {to}',
      undated: 'Undated',
      markers: {
        '.': 'Not listed.',
        '?': 'Listed. The file has no status column.',
        '-': 'Listed, with no status.',
        '!': 'Listed more than once, with statuses that disagree.',
      },
      unnamedStatus: 'Listed, with a status this page has no name for: {marker}.',
      notListedIn: 'Not listed in {title}, which has {rows} rows.',
      showAll: 'Show all {listed} files, one by one',
      showOne: 'Show the file',
      fileLine: '{date} – {title}: {says}',
      fileLineRef: '{title}: {says}',
      restOne: 'The other file does not list {callsign}.',
      restMany: 'The other {others} files do not list {callsign}.',
      earliest: 'The earliest file we hold is from {month}.',
      problemLabel: 'Files',
      problem: 'The list of files that name this callsign could not be drawn: {problem}.',
    },
    // The link-out to the deeper event-time surfaces (issue #932): the same
    // event-first hierarchy, zoomed out to the whole record.
    eventTimelineMoreLead: 'Zoom out to the whole record along event time: ',
    eventTimelineMoreOnThisDay: 'the on-this-day calendar',
    eventTimelineMoreTimeline: 'the timeline',
    noted: {
      label: 'Noted about this callsign',
      lead: 'Each is something seen when the files were read, and is shown as found. None is a judgement about the callsign or its holder.',
      leadFromText: 'Each is read from the callsign’s text and our reference tables alone. No record is held, so none says anything about a licence.',
    },
    thisForm: {
      label: 'About this form',
      specialEvent: 'Callsigns beginning GB are a kind of their own, special-event stations among them, and not the letter, digit, and suffix shape drawn on this site.',
      specialLink: 'Special-event and temporary callsigns',
      contestShape: 'A single-letter suffix is the shape of a special contest callsign.',
      contestListed: ' The RSGB Contest Committee’s table, updated {date}, lists {code} as “{status}”.',
      contestUnlisted: ' The RSGB Contest Committee’s table, updated {date}, does not list {code}.',
      contestTable: ' That table is kept here for reference; it is not one of the publications searched above.',
      partsLink: 'The parts of a callsign',
      temporaryLetter: 'Letters outside our table have been used in this place for a time, to mark an occasion.',
      slashed: '{base} is the callsign here. What is written before or after a slash is added when operating, and is not part of the callsign in the files.',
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
      letterShown: 'The files usually give a callsign without the letter in this place. This callsign is listed with it.',
      suffixWithheld: '{suffix} is on our list of suffixes Ofcom has withheld from new licences. That is about new issues, not about a callsign already held.',
      suffixWithheldStartLater: '{suffix} is on our list of suffixes Ofcom has withheld from new licences. The start date recorded for this licence is later than the earliest date we have seen {suffix} withheld. We draw no conclusion from that: the date is the start of a licence, which need not be when this callsign was issued.',
      suffixLength: '{suffix} has {count} characters, outside the usual two or three.',
      suffixLengthOne: '{suffix} has {count} character, outside the usual two or three.',
      seriesUnlisted: 'Our table of prefixes does not list {series}, so no licence class is read from it.',
    },
    anatomyLabel: 'anatomy',
    anatomyFromText: 'These are the parts of {key}, read from its text alone. That says what its characters are; it says nothing about whether it was ever issued.',
    anatomyOtherForm: 'No diagram is drawn here. The diagram is of the letter, digit, and suffix shape of a UK callsign, and this callsign has another form, described under About this form, above.',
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
    recordFidelityLabel: 'record fidelity',
    extrasLabel: 'related views & provenance',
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
      legendState: 'current state - the status the newest register snapshot held records for it',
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
        title: 'Licence origin',
        equiv: '= issuance',
        coincide: 'The record’s licence-issued, original-start and version-start dates coincide. Each is listed above with the files that give it; the record reads them as one origin and adjudicates nothing.',
        // An attested interpretation of the original-start field, carried from
        // held research (issue #921): sourced to Ofcom's own field dictionary and
        // hedged, since it is confirmed for the field's DEFINITION but not for
        // every individual record. Cited, never asserted as universal fact.
        interpretationLabel: 'how the original-start date is read',
        interpretation: 'The register’s own field guidance – Ofcom’s Licence-View field dictionary, disclosed under FOI (2014/15) – defines Original Start Date as a licence-view field: the licence chain’s first-ever start, surviving revisions, rather than this callsign’s own issuance. In at least some records it pre-dates the callsign’s series, so it dates the holder’s inherited licence chain, not this callsign; whether that reading holds for every record is not confirmed.',
      },
      currentStateLabel: 'current state',
      lastRecordedStateLabel: 'last recorded',
      scrollerLabel: 'The evidence: event time and assertion time on one year axis',
      legendLastRecordedState: 'last recorded state: the latest status recorded for it in a register snapshot held, from a row other than the newest register snapshot\'s own',
      legendUncheckedState: 'last recorded state: the latest status recorded for it in a register snapshot held, not checked against the newest register snapshot held',
      readingLead: 'Reading',
      calibrationLead: 'Calibration',
      calibrationNote: 'The sightings beneath are how the event story is evidenced. A callsign can exist before any held publication records it, so the earliest event may predate the first sighting.',
      noEvidence: 'No dated event-time evidence is held for this callsign in the publications mirrored here. This is non-observation: it is not evidence the callsign was available, nor that it never existed.',
      bookkeepingOnly: 'The only dated evidence held for this callsign is record-bookkeeping – the register’s own created and last-modified stamps. These attest system presence by a date, not a licensing event.',
      disagreementLabel: 'The held vintages disagree about this record’s dates',
      disagreementGloss: 'Different vintages assert different dates for the same past event. Every camp is listed with its asserting datasets; the record adjudicates none of them – a later assertion is not automatically the truer one.',
      // The disagreement table's words + disputed link + high-density nudge (issue #921;
      // see site/v1/copy.js). Kept string-identical to the browser copy.
      disagreementSays: 'The files give {count} dates for the {kind}:',
      disagreementDate: 'Date given',
      disagreementFiles: 'Files that give it',
      disagreementEnd: 'Every date is shown. None is taken as the right one.',
      disputeLink: 'disputed – why?',
      disputeNudge: 'This record carries {count} conflicting dated claims – the instrument shows every one.',
      disputeNudgeCta: 'examine the disagreements',
    },
    carriedOrigin: {
      label: 'how licence-chain origins are read',
      ordinary: 'The held record’s licence-chain origin is dated after this callsign’s series introduction – read here as a fresh issuance, not carried history. That reading is inferred by comparing the chain origin to the series-introduction month, not a fact any single publication states; the held record names no earlier callsign, so nothing here reads as carried history.',
      carried: 'Some records carry a licence-chain origin that pre-dates the callsign’s own series – a sign the licence history was carried over from an earlier callsign. Where that happens the held record names no earlier callsign that carried it, and the record raises a prominent scope note rather than treating the two dates as a conflict.',
      coincident: 'The held record’s licence-chain origin falls in the same month as this callsign’s series introduction – too close to read confidently as a fresh issuance or as carried history. Comparing the chain origin to the series-introduction month is an inference, not a fact any single publication states, so the record makes no confident claim either way here.',
      neutral: 'How a licence chain’s origin reads depends on when the callsign’s series opened. Where the series introduction month is not recorded here, the record makes no claim either way about carried history.',
    },
    twin: {
      inversion: 'A non-standard spelling holds the active licence',
      formatSplit: 'The written forms differ in format and status',
      statusDisagree: 'Two written forms disagree on status',
      gloss: 'The latest register snapshot lists this callsign more than once, with the rows differing on status. The record classifies the disagreement and adjudicates none of it.',
      caveat: 'The file this comes from lists the callsign more than once, and the rows give different statuses: {rows}. We do not say which is right.',
      rowNoStatus: 'no status recorded',
      rowsAlike: '{count} rows',
      sameKeyRows: 'The register snapshot dated {vintage} has more than one row that cleans to this callsign: {rows}. Each row is shown as published.',
    },
    viaRenderingNote: 'This is the record for {key}. You looked up {cleaned}, which is that callsign with a regional letter; the files list it without one.',
    viaUnlistedLetterNote: 'This is the record for {key}, which is {cleaned} without its second letter. {meaning}',
    currency: {
      recordedIn: 'Status as recorded in {publication}.',
      recordedInNewest: 'Status as recorded in {publication}, the newest register snapshot held.',
      noStatusIn: '{publication} lists it with no status recorded.',
      noStatusInNewest: 'The newest register snapshot held, {publication}, lists it with no status recorded.',
      listedInNewest: 'Listed in the newest register snapshot held, dated {newest}.',
      notInNewest: 'Not in the newest register list we hold, dated {newest}.',
      statusElsewhere: 'The status above is from another file.',
      lastHeld: 'This is the last status recorded for it in a register snapshot held, not a reading of the register today.',
      absence: 'Absence from one publication is never evidence about the register.',
      newestUnknown: 'Whether that is the newest register snapshot held could not be checked.',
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
      noRecord: 'No record for {lookedUp} in any of the publications this mirror holds. Absence here is never evidence about the register – this mirror holds only what has been published or disclosed.',
    },
    answerNoStatusOrProduct: 'No status or licence type recorded.',
    answerNoStatus: 'No status recorded.',
    answerNoProduct: 'No licence type recorded, as for many allocations.',
    noStatusRecorded: '(no status recorded)',
    fidelity: {
      selfConsistent: 'Where a record’s dates and derived series rules agree, nothing is flagged. Values are kept exactly as published.',
      flaggedNotAdjudicated: 'Values are flagged where they look inconsistent with the derived rules; the record adjudicates none of them and picks no winner.',
    },
    footer: 'A projection of the archived publications. Absence here is never evidence about the register. Values as published, not independently verified.',
  },

  // The coined-vocabulary glossary (issue #921, B1) – see the browser twin
  // site/v1/copy.js for the rationale. Kept string-identical here; the mirror
  // drift-guard test holds the two registries' strings in lockstep, and the
  // claims-bar test walks these definitions for banned verdict wording.
  glossary: {
    eventTime: { term: 'Event time', def: 'When the record states a thing happened. Event time is the dial’s primary upper scale – the readings that answer “what happened, and when”.' },
    assertionTime: { term: 'Assertion time', def: 'When a publication said so. Assertion time is the dial’s lower calibration scale – the sightings that show how each reading was evidenced.' },
    sighting: { term: 'sighting', def: 'One archived publication that recorded this callsign, shown at that publication’s vintage. Each pip on the lower scale is a sighting.' },
    vintage: { term: 'vintage', def: 'The date a publication itself carries – when it was published, not when the events it lists happened.' },
    publication: { term: 'publication', def: 'One archived file the mirror holds byte-for-byte: a register snapshot, an availability list, a statistics table, and so on.' },
    bookkeeping: { term: 'record-bookkeeping', def: 'The register’s own created and last-modified stamps. They attest that a record was present in the system by a date, not that a licensing event happened.' },
    disputed: { term: 'disputed', def: 'The held publications assert competing dates for the same kind of event. Every competing claim is shown; the record adjudicates none of them.' },
    // The record's central convention as a linkable term, its wording carried from
    // the already-reviewed fidelity-page copy rather than re-authored (see
    // site/v1/copy.js for the rationale). Kept string-identical to the browser twin.
    flag: { term: 'flag, never a verdict', def: 'A recorded observation about a value as the source published it – never a correction, and never a verdict about a record or its holder. The rule is to resolve and flag: the value is kept verbatim, the derived views work from a cleaned form, and the flag says exactly what was observed, so nothing is silently transformed or dropped. Where held publications disagree with each other the same rule holds – every camp is shown and none is chosen. A report may flag a whole column or publication the same way, offering possible explanations and choosing none. The absence of a flag is not a certificate that a value is sound.' },
    series: { term: 'series', def: 'The block a callsign belongs to, opened on a date (for example the M7 series). A series-level fact that frames the record, never a claim about this callsign’s own licensing.' },
    carriedOrigin: { term: 'carried origin', def: 'A licence-chain start date that pre-dates the callsign’s own series – a sign the licence history was carried over from an earlier callsign. The record raises a scope note rather than treating the two dates as a conflict.' },
    // How the record reads a date it holds (issue #965): the three named readings
    // the dated-figure caveats lean on, each linked from the caveat that invokes
    // it, and each carrying prior reviewed reader wording where it existed. See
    // site/v1/copy.js for the rationale; kept string-identical.
    earliestSurviving: { term: 'earliest surviving', def: 'A start date read as the earliest one still surviving in the publication that asserts it, not the original. Rolling retention and reissues drop or replace older rows, so earlier starts may have existed and left no surviving trace, and a later publication can carry less early history than an earlier one. Most such dates do not change between publications; of those that do, far more move later than earlier. The date bounds how far back the held record reaches, never “the first ever”.' },
    pre1977: { term: 'pre-1977 start date', def: 'A recorded original start date before 1977, read as attested-unreliable: the OARC community wiki reports that the register’s original-start field is not reliable prior to 1977, citing an administrative glitch by the then regulator. Community tier, not yet corroborated against Ofcom – the date is shown exactly as held, carrying this limit beside it.' },
    massUpdateEpisode: { term: 'mass-update episode', def: 'A window in which tens of thousands of records carry the same date stamp. A stamp inside one largely records the episode itself – for pre-2016 records, the migration into the current system – rather than something that happened to that record, so the record reads it as bookkeeping and never as a licensing event.' },
    // Concepts the committed reports lean on and link to (issue #965). Sources are
    // in site/v1/copy.js; kept string-identical.
    policyInvariant: { term: 'policy invariant', def: 'A rule the regulator has stated on the record, listed with the statement it comes from and, once written, a check over the held data. The check counts observations: those consistent with the rule, those that are not, and those the data cannot decide. Consistency is not proof that the rule was applied, and an observation that does not fit may mean the rule has changed, a documented exception, or an artefact in the data: the check chooses none of these.' },
    clockConvention: { term: 'clock convention', def: 'Whether an export writes the dates the mirror reads as events in UTC or in UK local time. The two are an hour apart in British Summer Time, so one moment near midnight can carry two different dates. Ofcom states no timezone in any export, so each label is derived: records that two exports share, at least one giving the time of day, are compared near midnight in summer, and a label may rest on a chain of such comparisons. That only these two conventions are possible is an assumption. A label belongs to one export, not to the system behind it, and assumes both exports state the same moment; dates before 1996 are set aside, winter dates cannot tell the two apart, and an export no comparison decides is left unclassified.' },
    claimLedger: { term: 'claim ledger', def: 'The mirror reads its data publications into one ledger of claims: one for each value a row carries, kept exactly as published, with the source it came from and its place in that source. Readings are made from the claims, never by changing them, and a claim the ledger derives names the rule that produced it. Not everything held is in the ledger: some letters and sheets are kept only as files.' },
    derived: { term: 'derived', def: 'This value is computed by the mirror from the held publications, not read verbatim from any single one of them.' },
    inferred: { term: 'inferred', def: 'A reading the mirror interprets from the held values, hedged where it is not certain – not a fact asserted by any publication.' },
    context: { term: 'context', def: 'A framing fact drawn from reference data, not a claim about this record – shown to place the reading in its wider setting.' },
    // Callsign-structure vocabulary (issue #931): the domain terms the anatomy
    // page uses, arriving with that surface. Each links out to its full
    // definition on the glossary page and opens inline where the anatomy prose
    // names it. Record-scoped and non-adjudicating like every other entry.
    prefix: { term: 'prefix', def: 'The opening character or characters of a callsign, showing the country that issued it. UK amateur callsigns begin G, M or 2, allocated by the ITU.' },
    rsl: { term: 'Regional Secondary Locator', def: 'A letter inserted after the first character of a callsign to show which UK nation or Crown Dependency the station is in – for example W for Wales. Often abbreviated RSL. Club stations may instead use a letter from a club-only set (the GX/MX forms), and Ofcom may notify a temporary RSL to mark a national occasion.' },
    suffix: { term: 'suffix', def: 'The ending letters of a callsign – for example the TEE in M7TEE. Normally three letters, though some heritage callsigns carry only two, and a single letter belongs to a special contest callsign granted by Ofcom and administered by the RSGB. This is the sense of “suffix” used across the record, distinct from the optional post-slash operating suffix.' },
    operatingSuffix: { term: 'operating suffix', def: 'An optional addition after a forward slash, such as /P for portable – what Ofcom’s licence conditions call a “suffix”. The record names it the operating suffix to keep it distinct from a callsign’s ending-letter suffix.' },
    visitorPrefix: { term: 'visitor prefix', def: 'The form a visiting operator uses in the UK: a UK prefix and Regional Secondary Locator before a slash, then their home callsign – for example MW/ before a non-UK callsign. The record keeps these reciprocal forms distinct from core callsigns.' },
  },

  // The v1 glossary page (issue #930): the full-page home for the coined
  // vocabulary above. Its entries render from the SAME V1_COPY.glossary registry
  // the popovers open — one source of truth, never a second copy — and every
  // inline popover links out to the matching anchor here. Record-scoped wording,
  // walked by the claims-bar test like every other string. Kept string-identical
  // to the browser twin (site/v1/copy.js); the mirror drift-guard holds the two.
  glossaryPage: {
    title: 'Glossary',
    lede: 'Plain-language definitions of the terms this record uses – the vocabulary of the two-clock instrument, what the record holds, how the record reads a date, how each value is produced, and the parts of a callsign. Each entry is deep-linkable by its #anchor, and is the very definition the inline popovers open.',
    readingLabel: 'reading the record',
    holdingsLabel: 'what the record holds',
    datesLabel: 'how the record reads a date',
    provenanceLabel: 'how a value is produced',
    structureLabel: 'the parts of a callsign',
    popMore: 'Full definition',
    foot: 'The vocabulary here grows with the record: a term joins the glossary when a page here needs it, or one of the project reports links to it. The remaining domain vocabulary – the register’s status values and dataset classes – follows the same way.',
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
    diagramLabel: 'a callsign, taken apart',
    partsLabel: 'the parts of a callsign',
    rslLabel: 'regional secondary locators',
    classesLabel: 'licence classes and their prefixes',
    charactersLabel: 'which characters belong',
    slashesLabel: 'operating away or abroad',
    whoLabel: 'who decides what is allowed',
    sourcesLabel: 'sources',
    foot: 'An independent, unofficial mirror. Plain-English background, not official guidance – for licensing questions consult Ofcom directly.',
  },

  // The v1 history journey (issue #932): two event-first surfaces built on the
  // settled temporal hierarchy – event time leads (what the record states
  // happened), assertion time rides beneath as the evidence layer (which
  // publications state it). Kept string-identical to the browser twin
  // (site/v1/copy.js); the mirror drift-guard holds the two, and the claims-bar
  // test walks every string here.
  history: {
    onThisDay: {
      title: 'On this day',
      lede: 'For each callsign series, the earliest licence start and the earliest cancellation in the Ofcom lists held here, by the day of the year.',
      enhanceNote: 'Every dated entry is in this page as served, with no script needed to read it. The page’s script adds a note of the reader’s own calendar day and starts the calendar from that month.',
      todayLead: 'Today is {day}',
      todayEntriesLink: '{count} on this day',
      todayIn: ' in the calendar below.',
      todayNone: 'Today is {day}. No series has its earliest start or cancellation on {day}.',
      todayNext: ' The next day with an entry is ',
      leadStart: 'earliest {series} start in these lists',
      leadCancellation: 'earliest {series} cancellation in these lists',
      tie: ' – {count} callsigns share the date',
      moreCallsigns: 'and {count} more',
      sourcesFold: 'Stated in {count} {publication}',
      sourcesNotes: ', with {count} {note}',
      fieldsLine: 'Date fields: {list}.',
      carriedHistory: 'This start is earlier than the {series} series itself ({month}): it is carried licence history – the start of the holder’s licence, which a callsign issued later inherited, not the date this callsign was issued.',
      // Kept string-identical to the browser twin (site/v1/copy.js carries the
      // rationale for the three non-caveat background bullets below).
      explainerLabel: 'How to read these dates (earliest-surviving semantics, reissues, coverage)',
      explainerLead: 'Every entry is derived from what the archived publications assert. The caveats an entry can carry:',
      explainerCarriedHistory: 'Carried licence history – the start dates are the licence chain’s original start, never the callsign’s own issuance date (Ofcom’s Licence-View field dictionary, disclosed under FOI, 2014/15). A recently-introduced series inherits the holder’s existing licence history – M7 from October 2018, M8 and M9 from October 2025 – so its earliest held start can predate the series’ own introduction by decades. Where it does, the entry says so: the carried origin is the interesting fact, not a flaw in the date.',
      explainerUnparsedSeries: 'Series whose callsigns the parser reads no prefix series from – visitor M/… renderings, special-event GB… forms – have no slot here; their records remain on the per-callsign page.',
      explainerFurtherWorking: 'The full working behind these readings – the earliest-surviving inference rules, and how cross-vintage revisions are reconciled – is carried in the project’s committed reports rather than on this page.',
      countFoot: '{count} entries across {days} days of the year. A day not listed is one on which no series has its earliest start or cancellation. Other dated starts and cancellations in these lists are not shown here.',
      empty: 'No entries. These lists hold no dated start or cancellation to place on a calendar.',
      loadError: 'Could not load the on-this-day calendar. The framing and reading notes above are the complete record; the timeline offers the same event time by year.',
    },
    timeline: {
      title: 'Timeline',
      lede: 'The licences in the Ofcom lists held here, by the year each began, with the cancellation and reservation dates those lists also state.',
      enhanceNote: 'Every figure is in this page as served, with no script needed to read it: the charts and their data tables, the totals for every year up to the record’s own “as at” year, and the full readout for that year. The page’s script adds a slider that moves that readout to any of those years, and shows a year’s figures beside a chart when it is pointed at.',
      histogramsLabel: 'Events by year',
      histogramsNote: 'Each bar is a count of distinct dated events (one per callsign, kind and day; a date asserted by several vintages is one event). A year with no bar carries no held evidence for that kind – non-observation, never “nothing happened”. The charts run to the record’s own “as at” year; a stated date after it is listed beneath its chart, except a reservation’s stated end, which is drawn and marked as still to come. On a narrow screen a long chart of plain bars is split into rows of years, and its rows share one height scale. Any year with events is drawn at least a sliver high.',
      histogramTotal: '{count} dated events across the held corpus',
      histogramBeyond: 'Also dated after the record’s “as at” year ({year}), and not drawn: {list}. These are counted in the total above and listed in the data table.',
      histogramBeyondMore: 'and {count} more across {years} later years',
      histogramSummary: 'Drawn here: {count} dated events from {first} to {last}; the busiest year is {peak}, with {peakCount}.',
      histogramSummaryNone: 'No dated events fall in the drawn years.',
      histogramBefore: '{count} dated before {year} are not drawn; the data table lists them.',
      startsChartLabel: 'Licences by the year they began',
      startsChartNote: 'The start date the lists from late 2025 onward state for each callsign. It is when the holder’s licence began, which can be earlier than the callsign itself, and a licence that ended before these lists were made is not in them.',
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
      kindShort: {
        'licence-version-original-start': 'licence-version start',
        'licence-issued': 'licence issued',
        'licence-original-start': 'licence original start',
      },
      kindNotes: {
        'licence-cancelled': 'A cancellation date is recorded for few licences, so this is not a count of licences that ended.',
      },
      histogramBeyondCount: 'A further {count} are dated after {year} and not drawn.',
      histogramFiguresBelow: '(Figures are in the table below.)',
      histogramTable: 'Data table (every year with events, including any after the chart ends)',
      cumulativeLabel: 'Totals up to the end of a year',
      cumulativeTable: 'Totals for every year, as a table',
      scrubberLabel: 'Choose a year',
      scrubberAnnouncement: 'As at end of {year}: {starts} starts to date, {reservations} active reservation windows.',
      readoutAsAt: 'As at end of {year}',
      readoutStarts: '{count} {subject} a surviving licence-start dated on or before end of {year}.',
      // The bi-temporal test's own parenthetical (see site/v1/copy.js), kept
      // string-identical to the browser twin.
      readoutReservations: '{count} reservation {subject} stated to still be open at end of {year} (stated end on or after then, stating vintage proven by then) – a reading of the stated bound, never a status.',
      statStarts: 'callsigns with a licence start on record',
      statReservations: 'reservation windows still open',
      trendCaption: 'Callsigns with a licence start on record, year by year',
      trendName: '{caption}, from {first} to {last}: {count} by the end of {year}.',
      activityLabel: 'Dated in {year}, by kind',
      seriesLabel: 'Series with the most licence starts so far',
      sourcesLabel: 'What these figures count, and where they come from',
      readoutAssertedLead: 'This year’s events are asserted by ',
      readoutAssertedNone: 'No new dated event is asserted in {year} – the figures above carry forward from earlier years.',
      readoutCaveats: 'Caveats: ',
      // See site/v1/copy.js for the rationale for the three non-caveat
      // background bullets below, kept string-identical to the browser twin.
      explainerLabel: 'How to read this page',
      explainerLead: 'Every figure is derived from what the held vintages assert, and cites the datasets and their vintages that state it – the two time axes are never merged. The caveats the figures can carry:',
      explainerCarriedHistory: 'Carried licence history – a “starts to date” count includes callsigns whose earliest surviving start is the licence chain’s original start, never the callsign’s own issuance date (Ofcom’s Licence-View field dictionary, disclosed under FOI, 2014/15). A recently-introduced series inherits the holder’s existing licence history – M7 from October 2018, M8 and M9 from October 2025 – so some of its counted starts can predate the series’ own introduction by decades: the carried origin is the interesting fact, not a flaw in the count.',
      explainerUnparsedSeries: 'Series whose callsigns the parser reads no prefix series from – visitor M/… renderings, special-event GB… forms – have no slot in these per-series figures; their records remain on the per-callsign page.',
      explainerFurtherWorking: 'The full working behind these figures – the earliest-surviving inference rules, and how cross-vintage revisions are reconciled – is carried in the project’s committed reports rather than on this page.',
      empty: 'No entries. The held corpus carries no dated licensing-event evidence to place on a timeline – a statement about these holdings, not about history.',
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
