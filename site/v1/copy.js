// @ts-check
// v1 COPY REGISTRY (issue #921) – the single home for every wording-sensitive
// string that a script or the build writes into a page. What a page says in its
// own prose is written in that page and not here.
// The wording rules are binding and machine-checked, over these strings and the
// pages' own words: see site/v1/copy.test.ts.
//
// The build imports this file too: there is no second copy to keep in step.

// The two bitemporal glosses, verbatim. These are the calibration the whole
// record rests on: an event-time reading is what the record states happened; an
// assertion-time reading is when a publication said so. Rendered wherever the
// dial's two tracks are labelled.
export const EVENT_TIME_GLOSS = 'Event time — when things happened, as the record states it.';
export const ASSERTION_TIME_GLOSS = 'Assertion time — when each publication said so.';

const OARC_WIKI = 'https://wiki.oarc.uk/uk-callsigns';

// Ofcom's guidance for licensees, which gives each series its level of licence.
export const OFCOM_GUIDANCE = 'https://www.ofcom.org.uk/siteassets/resources/documents/manage-your-licence/amateur/amateur_radio_licence_guidance_for_licensees.pdf';

// Ofcom's own list of its responses under freedom of information, since 2022.
export const OFCOM_RESPONSES = 'https://www.ofcom.org.uk/about-ofcom/freedom-of-information/foi-responses';

// The form for telling this project of a mistake, or of a file it lacks.
export const REPORT_FORM = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/new?template=data-report.yml';

// Ofcom's letters that the wording rests on. `named` is how a sentence that
// cites one names it, and is the part of the sentence that becomes the link.
export const OFCOM_LETTERS = {
  reissued: {
    named: 'letter of 22 December 2017',
    href: 'https://webarchive.nationalarchives.gov.uk/ukgwa/20200410122042id_/https://www.ofcom.org.uk/__data/assets/pdf_file/0019/109027/foi-re-issue-amateur-radio-call-signs.pdf',
  },
  // A ZIP: the letter was published only inside it, beside the list.
  withheld: {
    named: 'letter of 29 September 2016',
    href: 'https://webarchive.nationalarchives.gov.uk/ukgwa/20200410122042id_/https://www.ofcom.org.uk/__data/assets/file/0019/91324/337399-FOI-All-Call-Signs.zip',
  },
};

// Why a start date later than the withholding of a suffix settles nothing. The
// sentence is finished by whichever callsign it is about.
const START_IS_OF_A_LICENCE = 'We draw no conclusion from that: the date is the start of a licence, which need not be when';

export const V1_COPY = {
  brand: {
    // The site's name as the header shows it, linked to the front page.
    name: 'UK amateur radio callsigns',
    id: 'callsign-record',
    tagline: 'uk amateur register mirror',
  },

  // The dated-fact chip: a build-stamped fact ("as of <newest held date>,
  // <n> publications held"), NEVER a self-assessed "current" freshness claim.
  chip: {
    // Placeholders filled at build time; {date} is the newest held publication
    // date, {count} the number of publications held.
    template: '{count} Ofcom publications, up to {date}',
    title: 'We hold {count} Ofcom publications. The newest is dated {date}.',
  },

  // The words of the menu: its sections, and the pages in each (shell.js has
  // which is in which). Only migrated pages appear here: an unmigrated journey
  // is simply absent rather than pointing anywhere off the v1 surface – the
  // honest state for something not here yet.
  journeys: {
    home: 'Home',
    callsigns: 'Callsigns',
    anatomy: 'Anatomy',
    contest: 'Contest',
    withheld: 'Withheld suffixes',
    glossary: 'Glossary',
    data: 'Data',
    openData: 'Ofcom open data',
    foi: 'Ofcom FOI responses',
    reference: 'Reference tables',
    using: 'Using the data',
    summaries: 'Summaries',
    series: 'Series',
    clubs: 'Clubs',
    timeline: 'Timeline',
    onThisDay: 'On this day',
    lookup: 'Look up',
  },

  footer: {
    line: 'An independent archive. Not run by Ofcom, and not endorsed by it. Values are shown as published and have not been checked. For a licensing decision, ask Ofcom.',
    owner: 'Ofcom’s files are © Ofcom.',
    reuse: 'Who owns the data, and how you may use it',
    report: 'Report a mistake on GitHub',
  },

  // The honest 404 for an address the v1 surface does not serve. Record-scoped:
  // it states that the record is being migrated and this part has not moved
  // yet, and offers only the pages that DO exist. No verdict wording.
  // The lookup form in the header of every page that has no lookup of its own.
  barLookup: {
    name: 'Look up a callsign',
    label: 'Callsign',
    button: 'Look up',
  },

  // A reference to one file held, wherever a page names it: a tag of the kind
  // of file, a release on request's title, and the file's date.
  fileRef: {
    published: 'Ofcom open data',
    onRequest: 'FOI',
    onRequestInFull: 'Ofcom FOI response',
    noDate: 'date not known',
    about: 'About this file',
    dated: '{kind}, dated {date}.',
    undated: '{kind}.',
    incomplete: 'Known to be incomplete',
    open: 'Open this file’s page',
  },

  // The lists Ofcom publishes as open data, and what both lists of files say.
  // Dates stay as the release carries them, to the precision it has.
  filesPage: {
    title: 'Ofcom open data',
    count: '{count} lists, from {first} to {last}.',
    release: 'Publication',
    callsigns: 'Callsigns',
    notes: 'Notes',
    getFile: 'Get the file',
    file: '{format}, {size}',
    // A file with people's names and addresses in it: we have its callsigns only.
    callsignsOnly: 'Its callsigns only ({format}, {size})',
    latest: ' (latest)',
    noDate: 'date not known',
    notePartial: 'Incomplete: published as a partial list.',
    noteReleasedPartial: 'Incomplete: released as a partial list.',
    // {what} is the list's own phrase (scopeNotes in its meta.json).
    noteReleasedPart: 'Incomplete: {what}.',
    noteOmits: 'Incomplete: leaves out records it should hold.',
    // {what} is the list's own phrase (leavesOut in its meta.json).
    noteLeavesOut: 'Incomplete: leaves out {what}.',
    more: 'and {count} more',
    none: 'None held.',
    sourceLabel: 'Where these come from',
    source: 'Ofcom publishes a list of callsigns and replaces it from time to time. We keep each one we have found.',
    othersLabel: 'Lists given to people who asked',
    others: 'These are with the ',
    usingLabel: 'Using the files',
    using: 'Who owns them, and how you may use them',
    // A list that something else shows Ofcom gave out.
    noCopy: 'We know of this, but have not found a copy.',
    archivedPage: 'Archived page',
    noCopyLabel: 'Lists we have no copy of',
    noCopyAsk: 'Ofcom’s letters and saved pages mention lists we have not found. We show each by the date they give, with a link to what mentions it, and leave it out of our count. If you have a copy, please ',
    noCopyLink: 'tell us on GitHub',
  },
  // Ofcom's responses to Freedom of Information requests, under what each gives.
  foiPage: {
    title: 'Ofcom FOI responses',
    count: '{count} responses, from {first} to {last}. The look-up uses {used} of them.',
    groups: {
      'with-status': 'Responses which give callsigns and their status',
      'without-status': 'Responses which give callsigns without a status',
      'forbidden-suffixes': 'Forbidden suffixes',
      counts: 'Counts of licences and applications',
      'other-replies': 'Other replies',
    },
    date: 'Date',
    released: 'What was asked for or released',
    links: 'File and request',
    request: 'FOI request',
    letter: 'Ofcom’s letter',
    notHeld: 'Ofcom said it does not hold this.',
    suffixes: 'Some of the responses above have a list like this too. They are all on the page of ',
    suffixesLink: 'withheld suffixes',
    source: 'Anyone can ask Ofcom for information it holds, under the Freedom of Information Act. These are the responses about callsigns that we hold so far. There are more in ',
    sourceLink: 'Ofcom’s own list of its responses since 2022',
    datesLabel: 'The dates',
    dates: 'The date is that of the information, where we know it. For the rest, it is the day Ofcom replied.',
  },
  // The small tables the site uses to read callsigns and the lists of them.
  referencePage: {
    lede: 'The small tables this site uses to read callsigns and Ofcom’s lists.',
    table: 'Table',
    rows: 'Rows',
    from: 'From',
    tables: {
      prefixes: { name: 'Prefixes', says: 'The level of licence each is for', from: 'Ofcom' },
      'regional-letters': { name: 'Regional letters', says: 'The place each letter stands for, and who may use it', from: 'Ofcom' },
      'temporary-letters': { name: 'Letters used for a time', says: 'Such as Q, for the Golden Jubilee in June 2002', from: 'The RSGB, Ofcom, and others' },
      'temporary-suffixes': { name: 'Suffixes used for a time', says: 'Such as /2K, for the Millennium', from: 'The RSGB, Ofcom, and others' },
      'licence-types': { name: 'Names of licence types', says: 'Ofcom’s lists name one type in several ways', from: 'This project' },
      countries: { name: 'Callsigns by country', says: 'The country or organisation each series belongs to', from: 'The International Telecommunication Union' },
      'damaged-entries': { name: 'Damaged entries', says: 'Which callsign each was, where a spreadsheet turned it into a date or an error', from: 'This project' },
    },
    ownPageLabel: 'Tables with a page of their own',
    contest: 'Contest callsigns',
    madeLabel: 'How they are made',
    made: 'Nearly all by hand, from the sources named. There are notes on each one ',
    notesLink: 'with the files on GitHub',
  },
  // The page of what the lists say of club callsigns, and what they do not.
  clubPage: {
    title: 'Club callsigns',
    count: '{count} club callsigns are Allocated in {list}.',
    countOne: '{count} club callsign is Allocated in {list}.',
    listNamed: 'Ofcom’s list of {date}',
    alsoMarked: 'The same list marks {reserved} that {reservedAre} Reserved and {available} that {availableAre} Available.',
    is: 'is',
    are: 'are',
    all: 'Get every callsign that a list marks as a club’s: {count} (CSV, {size})',
    gaps: {
      label: 'What the lists leave out',
      lettersLabel: 'Which region a club is in',
      letters: 'A club can use a regional letter of its own, different from everyone else’s. Ofcom’s lists nearly always leave it out, so they do not say where a club is.',
      lettersOne: 'The only one that has any is from {date}, with {count}.',
      lettersNone: 'None of the lists here has one.',
      lettersAre: 'The letters are {letters}.',
      letter: '{letter} for {region}',
      recentLabel: 'A recent list of clubs alone',
      recent: 'The only list we hold of clubs and nobody else is from {date}. Later lists have clubs among all the other callsigns.',
      namesLabel: 'The clubs’ names',
      names: 'No list kept here gives a club’s name.',
      // Counted in the workbook itself, which the archive does not keep. The
      // record of that release says how.
      namesCallbook: 'Ofcom’s callbook data of {date} names the club for 1,158 callsigns. We have left the names out, because a person’s name and address are beside each one.',
      namesContest: 'The contest callsign tables name some clubs, for contest callsigns only.',
      namesContestLink: 'contest callsign tables',
      typeLabel: 'Callsigns with no licence type',
      type: '{count} callsigns in the list of {date} have no licence type, and {allocated} of those are Allocated.',
      typeOne: '{count} callsigns in the list of {date} have no licence type, and {allocated} of those is Allocated.',
      typeEffect: 'Some of them could be clubs’, so the count above may be too low.',
    },
    markedLabel: 'Lists that mark clubs',
    marked: 'How many callsigns each list gives a club licence, and the status it gives them.',
    dated: 'List dated',
    marks: 'Callsigns',
    statuses: 'Status',
    ofStatus: '{count} {status}',
    noStatus: 'with no status',
    clubsOnly: 'Clubs only. A callsign with more than one status is counted under each.',
    // After the note that says what the list leaves out.
    tooLow: 'These counts may be too low.',
    unmarkedLabel: 'Lists that do not mark clubs',
    unmarked: 'These do not say which callsigns are clubs’. That does not mean they have none.',
    says: 'What it gives',
    why: {
      'names-left-out': 'Club names in the original, which are not in our copy',
      'no-type': 'No licence type',
      'never-club': 'A licence type, but never Club',
    },
    more: 'and {count} more',
    readingLabel: 'Reading the counts',
    reading: 'Ofcom’s lists give the licence type and the status. The counts are ours, and a callsign that is in a list twice is counted once. A callsign marked as a club’s may not be in use: Reserved and Available ones are marked too.',
    trendLabel: 'Comparing lists',
    trend: 'A change between two lists is not always a change in the number of clubs. Some lists leave callsigns out, which their rows say, and lists differ in which callsigns they give a licence type.',
    lookUpLabel: 'Looking one up',
    lookUp: 'A club’s callsign can be looked up with its regional letter or without. Its page says whether the licence is a club’s, where the newest list does.',
  },
  // The page of the suffixes Ofcom withholds. Only Ofcom's own letter is given
  // as a reason, and no one suffix is said to be withheld as offensive.
  withheldPage: {
    title: 'Withheld suffixes',
    count: '{count} suffixes, from {lists} lists dated {first} to {last}.',
    all: 'Get every suffix in one file (CSV, {size})',
    listsLabel: 'The lists',
    dated: 'List dated',
    originalColumn: 'Original',
    fileColumn: 'Our reading',
    // Where the list as Ofcom released it can be had.
    originals: { request: 'FOI request', archived: 'Archived copy', ofcom: 'Ofcom', letter: 'Ofcom’s letter', responses: 'Ofcom’s FOI responses' },
    csv: 'CSV',
    // What a screen reader calls a link whose label is the same on every row.
    named: '{label}, list dated {date}',
    // Beneath the date: how many are in it, and what is not as in the one before.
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
    zs: 'Starting with Z ({count})',
    zRange: 'Every suffix from ZAA to ZZZ.',
    zWhy: 'We have found no reason from Ofcom.',
    others: 'All others ({count})',
    othersWhy: 'Ofcom’s letter says it does not issue callsigns that might spell offensive words or lead to bullying on the air. It does not say which of these are there for that reason.',
    othersShow: 'Show all {count} (includes offensive words)',
    // The callsigns that do end in one, from Ofcom's newest whole list.
    endings: {
      label: 'Callsigns that end in one of these',
      many: 'In {list}, {count} callsigns that end in one of these suffixes are Allocated.',
      one: 'In {list}, 1 callsign that ends in one of these suffixes is Allocated.',
      none: 'In {list}, no callsign that ends in one of these suffixes is Allocated.',
      listNamed: 'Ofcom’s list of {date}',
      // {what} is the list's own phrase (leavesOut in its meta.json).
      leavesOut: 'The list leaves out {what}.',
      file: 'Get these callsigns (CSV, {size})',
      laterMany: `{count} of them have a start date in a later month than the earliest date we have for the suffix. ${START_IS_OF_A_LICENCE} the callsign was issued.`,
      laterOne: `1 of them has a start date in a later month than the earliest date we have for the suffix. ${START_IS_OF_A_LICENCE} the callsign was issued.`,
      laterNone: 'None of them has a start date in a later month than the earliest date we have for the suffix.',
      show: 'Show those that start later (may include offensive words)',
      callsign: 'Callsign',
      start: 'Start date',
      suffixDate: 'Earliest date for the suffix',
      notInLast: 'Not in the list of {date}.',
    },
    aboutLabel: 'What these are',
    about: 'The letters at the end of a callsign are its suffix. Ofcom’s files call these ones “forbidden”. Some callsigns in the Ofcom files do end in one of them. A suffix that is not listed here is not necessarily available.',
    sourceLabel: 'Where these come from',
    source: 'Ofcom released each list under freedom of information. The two of 2019 come from one response. A letter of 29 September 2016 (ZIP, 2 MB) came with the earliest. It says Ofcom has no formal policy on unsuitable callsigns, and that the list changes over time.',
    datesLabel: 'Reading the files',
    dates: 'Each list’s CSV has every suffix once. The one file of every suffix says which lists each is in, and the earliest date we have for it. For most, that is when Ofcom’s entry for it was last changed, as the list of December 2024 gives it. For the others, it is the date of the earliest list they are in. Neither tells us when Ofcom first withheld it.',
  },
  // The page of the callsign series, with a count of each in one of Ofcom's lists.
  seriesPage: {
    title: 'Callsign series',
    count: 'Our count of {list}.',
    listNamed: 'Ofcom’s list of {date}',
    ours: 'The list gives each callsign’s status, such as Allocated. It does not give series or totals: we work those out.',
    series: 'Series',
    allocated: 'Allocated',
    reserved: 'Reserved',
    // The last row of a level's table.
    total: 'All {level}',
    // Beneath the series' name.
    opened: 'Opened in {month}',
    former: 'Formerly issued',
    // Over the series that a list has and our table of prefixes does not.
    unlisted: 'Not in Ofcom’s guidance',
    // The same list's entries again, by how each callsign is written.
    formsTitle: 'How the callsigns are written',
    form: 'Form',
    entries: 'Entries',
    forms: {
      three: { name: 'Three letters at the end', note: 'As in M7TEE' },
      two: { name: 'Two letters at the end', note: 'One fewer than most' },
      regional: { name: 'With a regional letter', note: 'As in MM7TEE, which is M7TEE in Scotland' },
      club: { name: 'With a club’s regional letter', note: '{letters}, for a club with a Full licence. The lists nearly always leave it out' },
      special: { name: 'Special event', note: 'Starts with GB' },
      visitor: { name: 'Visitor', note: 'Starts with M/, or with M, a regional letter, and /' },
      // Shown only where the list has some.
      other: { name: 'Anything else that we can read', note: '' },
      unread: { name: 'Not readable as a callsign', note: '' },
    },
    // The entries behind that last count.
    unreadable: {
      show: 'Show those not readable as a callsign ({count})',
      entry: 'As the list has it',
      status: 'Status',
      blank: 'Blank',
      noStatus: 'No status',
    },
    visitors: {
      title: 'Where visitors’ callsigns are from',
      country: 'Country',
      unplaced: 'No one country',
      unplacedNote: 'Not readable as a callsign, or its start is not one country’s alone',
      label: 'Visitors’ countries',
      note: 'We work out the country from the start of the callsign after the slash. It is where the callsign is from, not where its holder lives. The UK’s count includes its overseas territories, because the international table gives their prefixes to the UK.',
    },
    // Every whole list held, published or released on request.
    overTime: {
      title: 'Allocated in each list',
      list: 'List',
      file: 'Get each series in each of these lists (CSV, {size})',
      label: 'Lists left out',
      note: 'A list known to be missing thousands of allocated callsigns is left out, because it would show a fall that did not happen. So is one with the same counts as the list before it.',
    },
    whatLabel: 'Series',
    what: 'A callsign’s prefix, without any regional letter: M7TEE and MM7TEE are both M7. The # in 2#0 and 2#1 is where that letter goes. Levels are from Ofcom’s guidance.',
    whatLink: 'Ofcom’s guidance',
    most: {
      label: 'How many there can be',
      note: 'Three letters can be put together in {ways} ways (26 × 26 × 26). Ofcom withholds {withheld} of them as suffixes, which leaves {left} for each series. Some Allocated callsigns in this list are outside that sum: {allocatedWithheld} with a withheld suffix, and {allocatedTwo} with only two letters.',
      link: 'Ofcom withholds',
    },
    // Shown only where the list counted is known to be missing some. {what} is
    // the list's own phrase (leavesOut in its meta.json). A letter is recorded
    // only where another list shows that the callsigns with it exist.
    gapLabel: 'Gap in this list',
    gap: 'Ofcom’s file is missing {what}.',
    gapLetter: 'The {letter} can be anywhere in the suffix. Other Ofcom lists do have them, so this looks like a fault in the file.',
    gapEffect: 'Some counts here are too low because of it.',
  },
  // The page of every held copy of the contest callsign table.
  contestTablesPage: {
    title: 'Contest callsign tables',
    count: '{count} copies of the table, from {first} to {last}.',
    all: 'Get every table in one file (CSV, {size})',
    updated: 'Table updated',
    originalColumn: 'Original',
    fileColumn: 'Our reading',
    original: 'Archived copy',
    noOriginal: 'None found',
    csv: 'CSV',
    // What a screen reader calls a link whose label is the same on every row.
    named: '{label}, table of {date}',
    // Beneath the date, where it is not the table's own.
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
    title: '{heading} · Data · UK amateur radio callsigns',
    templateTitle: 'A file · Data · UK amateur radio callsigns',
    // What a page is called in a tab and in a list of search results, where
    // nothing around it says which release it is.
    publishedTitle: 'Ofcom open data, {date}',
    datedTitle: '{heading}, {date}',
    publishedDescription: 'Ofcom’s published list of UK amateur radio callsigns, dated {date}: {count} callsigns, and where to get the file.',
    onRequestDescription: '{heading}. {summary}',
    pending: 'This page is filled in when the site is built.',
    callsigns: '{count} callsigns.',
    latest: 'The latest.',
    released: 'Released by Ofcom on request, dated {date}.',
    releasedUndated: 'Released by Ofcom on request; its date is not known.',
    // What a release came as, and the datasets made from it, where those are
    // not one and the same. Splitting one file up is this site's doing.
    splitWorkbook: '1 workbook, which we have split into {datasets} datasets{names}.',
    splitFile: '1 {format} file, which we have split into {datasets} datasets{names}.',
    oneEach: '{files} files, each of which we read as one dataset.',
    splitFiles: '{files} files, which we have split into {datasets} datasets.',
    datasetNames: ': {names}',
    getOne: 'Get the file ({format}, {size})',
    getNamed: 'Get {name} ({format}, {size})',
    held: 'The file is kept byte for byte as it was released. The link leads to our copy on GitHub.',
    // A file with people's names and addresses in it: we have its callsigns only.
    getCallsigns: 'Get our list of its callsigns ({format}, {size})',
    notKept: 'We do not keep Ofcom’s own file ({format}, {size}). {reason}.',
    elsewhereHeading: 'On other sites',
    elsewhere: {
      request: 'The request, on WhatDoTheyKnow',
      letter: 'Ofcom’s letter (PDF)',
      responses: 'Ofcom’s list of its FOI responses',
      nationalArchives: 'The UK Government Web Archive’s copy',
      nationalArchivesPage: 'Ofcom’s page for it, in the UK Government Web Archive',
      internetArchive: 'The Internet Archive’s copy',
      ofcom: 'Ofcom’s copy',
    },
    elsewhereOf: '{copy} of {name}',
    sizeBytes: '{n} bytes',
    sizeKilobytes: '{n} kB',
    sizeMegabytes: '{n} MB',
    previous: 'Previous: {label}',
    next: 'Next: {label}',
    entryHeading: 'What this release records for {callsign}',
    entryLine: '{title}: {says}',
    // The title of a file that is one sheet of a release, in the line above.
    sheet: 'Sheet {number}',
    namedSheet: 'Sheet {number} ({name})',
    // The dates the release gives for the callsign. The rest of their names
    // are the callsign page's; a start date's is shorter here, because a list
    // may head the column "Original Start Date" and not say of what.
    entryDates: 'Dates this release gives:',
    entryDate: '{label}: {day}',
    entryStartDate: 'Original start date',
    entryDatesUnchecked: 'Any dates this release gives could not be checked.',
    // A file that has the callsign only with, or only without, a regional letter.
    entryOtherForm: 'As {form}: {says}',
    entryInferred: 'We read a date in its place, “{form}”, and take it as this callsign.',
    entryReading: 'This is how this site reads the release. It is not a line copied from a file.',
    entryBack: 'Everything held for {callsign}',
    entryUnchecked: 'What this release records for {callsign} could not be checked.',
  },

  home: {
    title: 'Every UK amateur radio callsign Ofcom has published',
    lede: 'Ofcom’s lists since {first}, kept as they were published. Look up a callsign, or take the files.',
    lookupLabel: 'Look up a callsign',
    placeholder: 'e.g. M7TEE',
    lookupButton: 'Look up',
    independent: 'An independent archive. Not run by Ofcom.',
    // The files held, beside the lookup. The two routes are named for how a
    // file reached the public, not by the project's word for them.
    filesLabel: 'The files',
    filesKind: 'Kind',
    // Some FOI responses have no callsigns to look up, so this is not all we hold.
    filesHeld: 'In the look-up',
    filesYears: 'Years',
    filesLanePublished: 'Ofcom open data',
    filesLaneFoi: 'Ofcom FOI responses',
    filesYearSpan: '{first} to {last}',
    filesNoYears: 'none',
    filesTotal: '{count} Ofcom publications, {first} to {last}.',
    filesNewest: 'Newest list: {date}, with {records} callsigns.',
    lookupHint: 'Resolved in-browser from a single small fetch – latest register state, parsed anatomy, and every sighting across the archive.',
    trust: 'Every value is a projection of an archived publication – copied straight from one dated file, never merged or reinterpreted; every claim traces to the source byte that asserts it. Nothing is independently verified – and disagreeing sources are both kept, unresolved.',
    waysInLabel: 'ways in',
    atAGlanceLabel: 'the record at a glance',
    // The compact archive-span dial inside "the record at a glance": a
    // miniature of the site's dial language showing the archive's temporal
    // coverage – the sparse dated licence history the record reaches back to,
    // a scale break, then the dense run of held publications with a needle at
    // the newest reading. Every figure is read from the centralised, report-
    // cited home-model figures that also feed the readout row (centralised
    // constants, NOT build-derived); these strings carry only the wording, with
    // those numbers interpolated at mount ({count}, {heldStart}, {latest},
    // {historyStart}, {asOf}). Record-scoped throughout, no verdict words. The
    // readout row above carries the identical facts as text, so the dial is
    // given role="img" and summarised by one of the aria templates.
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
      // The bi-temporal enhancement (issue #921): per-publication marks drop
      // DOWN from the axis at each publication's vintage (assertion time), and
      // register-history milestones point UP (event time) – the site-wide
      // convention, in miniature. Both layers are progressive enhancement, drawn
      // from the build-derived holdings manifest; the no-JS baseline keeps the
      // axis, count and needle and honestly says the marks appear with the
      // script. All wording here is record-scoped, no verdict words.
      //
      // The clause appended to the aria-label when marks are drawn: the down-
      // markers summarised as a count over the span, and the up-markers named.
      ariaPublicationsClause: ' {count} held publications are marked along the run, {heldStart} to {latest}.',
      ariaMilestonesClause: ' Register milestones marked: {list}.',
      // The honest no-JS / no-manifest note, shown in the text foot when the
      // individual marks are not drawn. States plainly that they appear with the
      // page's script, so the static baseline never implies marks that are absent.
      enhanceNote: 'Individual publication marks and register milestones appear when the page’s script runs.',
      // The down-marker band: a legend mapping each kind PRESENT to its letter and
      // plain-English name (colour is never the sole cue), and the ringed newest
      // register list. `kindLabels` names each dataset kind; unlisted kinds
      // fall back to their letter.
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
      // The text-parity fold: the full held list, so the marks' information is
      // never colour- or position-only. {count} is the number held.
      allPublicationsSummary: 'list all {count} held publications',
      // A single held publication's line in that fold and its marker title.
      publicationLine: '{title} – {vintage} · {rows} rows',
      publicationLineNoRows: '{title} – {vintage}',
      // The up-marker band: the milestone caption + its paginated controls. Only
      // a small selection is captioned at once (overwhelm control); prev/next
      // cycle the full cited set, state-only, with no viewport movement.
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
    // The ways-in cards – only the journeys the v1 surface actually serves.
    cards: {
      lookup: {
        name: 'Look up a callsign',
        say: 'One callsign, resolved from a single small fetch: latest register state, parsed anatomy, and every sighting across the archive.',
      },
      rawData: {
        name: 'Using the data',
        say: 'Who owns the files and tables, and what you may do with them.',
      },
    },
  },

  callsign: {
    fastAnswerLabel: 'fast answer',
    // Section heading for the signature dial ("The evidence").
    evidenceLabel: 'the evidence',
    evidenceLead: 'One shared year axis. The event readings are the primary scale, above; the publication sightings are the calibration beneath – how the reading was taken. Highlight one clock to read it alone.',
    eventTimelineLabel: 'Dates',
    // The line of dates: the words for the files that give a date, the length
    // of a break between two dates far apart, and the plain name of each kind
    // of licensing date. A break gives its length and nothing more: no dates
    // are held in between, which is not a statement that nothing happened.
    dates: {
      oneFileSays: '1 publication says so',
      manyFilesSay: '{count} publications say so',
      noFile: 'No file named',
      gap: '{years} years',
      gapAbout: 'about {years} years',
      // The dates of the earliest and newest files that list the callsign.
      // Worded as dates of files, never as something that happened: "first
      // listed" would read as an event the files do not record.
      // Named as Ofcom's, as dates of the contest table can be beside them.
      seenEarliest: 'Earliest Ofcom file we hold that lists this callsign',
      seenNewest: 'Newest Ofcom file we hold that lists this callsign',
      seenOnly: 'The only dated Ofcom file we hold that lists this callsign',
      seenBoth: 'Earliest and newest Ofcom files we hold that list this callsign',
      oneFileOfDate: '1 publication of this date',
      manyFilesOfDate: '{count} publications of this date',
      seenNote: 'The date of an Ofcom file is when the file is dated, not when anything happened to the licence.',
      // The timeline takes its names for these dates, and startCaveat, from here.
      kinds: {
        'licence-issued': 'Licence issued',
        // Both keep the files' own words, "original start date". A plainer name
        // says more than Ofcom has: see originSemantic below.
        'licence-original-start': 'Original start date (licence)',
        'licence-version-original-start': 'Original start date (licence version)',
        'licence-cancelled': 'Licence cancelled',
        'reserved-until': 'Reserved until',
        // Named as what the list calls it: Ofcom has not said what it is.
        'licence-version-issued': 'Issued date for the licence version, as Ofcom’s list gives it',
        // Dates of the record, so each says "record": "licence version last
        // changed" would read as something that happened to the licence.
        'record-created': 'Register record created',
        'record-last-modified': 'Register record last changed',
        'licence-created': 'Licence record created',
        'licence-last-modified': 'Licence record last changed',
        'licence-version-last-modified': 'Licence version record last changed',
      },
      startCaveat: 'A start date is the earliest one that survives in the file that gives it. It may not be the original.',
      pre1977: 'A start date before 1977 may be wrong. The OARC community wiki reports that the register’s start dates from before 1977 are unreliable; we have not confirmed that with Ofcom. The date is shown as the files give it.',
      // In the two sentences on a series' opening month, the words that link to it.
      seriesTable: 'our table of prefixes',
      beforeSeries: 'A start date here is before this callsign’s series: our table of prefixes has {series} opening in {month}. It may be carried over from an earlier callsign. The Ofcom files do not name one.',
      keptShowOne: 'Show the {count} record-keeping date – when Ofcom’s system created or changed the record, not licensing events',
      keptShowMany: 'Show the {count} record-keeping dates – when Ofcom’s system created or changed the record, not licensing events',
      // Not "more dates": one of them can be a day already on the line.
      keptAndIssuedShowOne: 'Also show when Ofcom’s system created or changed the record, and the issued date its lists have given since September 2026 ({count} date)',
      keptAndIssuedShowMany: 'Also show when Ofcom’s system created or changed the record, and the issued date its lists have given since September 2026 ({count} dates)',
      issuedShowOne: 'Also show the issued date Ofcom’s lists have given since September 2026 ({count} date)',
      issuedShowMany: 'Also show the issued date Ofcom’s lists have given since September 2026 ({count} dates)',
      issuedNote: 'Ofcom has not said what the issued date for the licence version is. Most are in 2024, including for callsigns with much older start dates, so do not read it as the day the callsign was issued.',
      issuedBeforeSeries: 'An issued date here is from before this callsign’s series: our table of prefixes has {series} opening in {month}.',
      noneLicensing: 'The Ofcom files give no licence start, cancellation, or reservation date for this callsign.',
    },
    // The answer for a contest callsign the published table lists. It leads,
    // where a miss would say no record is held: that is true of the files
    // searched, but the page goes on to show where the callsign was seen.
    contestAnswer: {
      // {status} is the table's own word, shown as spelt there.
      answer: 'Listed as “{status}”. Special contest callsign.',
      rendering: 'The table lists {code}. You looked up {lookedUp}, which is that callsign with a second letter added.',
      source: 'From the RSGB Contest Committee’s table, updated {date}.',
      against: ' The table gives {callsign} as the licensee or club.',
      notInFiles: ' The Ofcom files we hold do not list {code}.',
    },
    // The dates of a special contest callsign, from the copies held of the
    // published table. The table dates itself and nothing in it, so every
    // line speaks of a table and none of the day a callsign was issued.
    //
    // An entry opens with the status that table gives, in a pill and spelt as
    // the table spells it. These are the words after it, so none repeats it.
    contestDates: {
      earliest: 'Earliest contest table we hold.',
      firstListed: 'The first contest table we hold that lists {code}.',
      // {date} is the table before: years can lie between two we hold, and a
      // change can only be placed between them.
      changed: 'The table we hold before this one ({date}) has “{before}”.',
      changedFromHeld: 'The table we hold before this one ({date}) lists it as held.',
      otherCallsign: 'Now against a different callsign from the table we hold before this one ({date}).',
      otherCallsignAndHolder: 'Now against a different callsign. The table we hold before this one ({date}) has “{before}”.',
      callsignGiven: 'Now listed against a callsign.',
      callsignDropped: 'No longer listed against a callsign.',
      relisted: 'Listed again.',
      // For a table that gives a callsign and no status: the pill, and who
      // holds it ahead of the rest. It is never called issued, which is a word
      // that table does not use of it.
      held: 'Held',
      heldBy: 'By {holder}. ',
      // {holder}: the table has "Individual", or the name of a club or group.
      individual: 'an individual',
      club: '“{club}”',
      // The oldest copy lists only the callsigns that were held, so the first
      // table to list every one of them is named apart from it.
      heldOnly: 'Earliest contest list we hold, of held callsigns only. It has no date, so this is the day the Internet Archive saved it.',
      earliestFull: 'Earliest full contest table we hold. An older list of held callsigns, saved on {date}, does not have {code}.',
      // Only where that list is on the line.
      heldOnlyNote: 'The contest list saved on {date} may already have been out of date. A change shown in the table after it may have been made before that day.',
      heldNote: 'Up to 2017 the tables we hold never say “Issued”. Where a callsign is held they say “Individual”, or name the club or group; “Held” is our word for both. We do not list a move from that to “Issued” as a change.',
      archivedLink: 'Archived copy',
      archivedNote: ' Each archived copy was saved by the Internet Archive.',
      tablesLink: 'See and download every contest table we hold',
      gone: 'No longer listed.',
      // With no pill where a change is dated to the same table, which has one.
      newest: 'Newest contest table we hold.',
      newestDoesNot: 'Newest contest table we hold. It does not list {code}.',
      // In the terms of the table's own column, "licensee or club call".
      // "This table", as the sentence before may speak of an earlier one.
      against: ' This table gives {callsign} as the licensee or club.',
      // On the page of the callsign a contest callsign is listed against.
      // {code} is a link to the contest callsign's own page.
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
    // A suffix entered alone, in every series. "Available" is said only where
    // a file says it: being in no file does not show it.
    suffixSeries: {
      heading: '{suffix} in every series',
      list: 'Ofcom’s list of {date}',
      listUndated: 'Ofcom’s newest list',
      leavesOut: '{list} is missing {what}.',
      callsign: 'Callsign',
      // The heading names the list, so that no status has to.
      status: 'Status in ',
      notes: 'Notes',
      noStatus: 'Listed, with no status',
      notListed: 'Not listed',
      // The notes: each a few words, with the rest on the callsign's own page.
      twice: 'Listed more than once',
      earlier: 'In an earlier file',
      // How long the lists have said so (status-history.js). "Every list" is of
      // those that give statuses, which everyList says once for the table.
      since: '{status} in every list since {date} ({lists} lists)',
      sinceEarliest: '{status} in every list since our earliest, {date} ({lists} lists)',
      oneIncomplete: ', apart from 1 incomplete list',
      manyIncomplete: ', apart from {count} incomplete lists',
      everyList: '“Every list” means each one we hold that gives a status. A list we know to be incomplete is counted apart where it does not have the callsign.',
      thisOnly: '{status} in this list only',
      before: 'Before that, {counts}',
      noneBefore: 'In no earlier list',
      statusIn: '{status} in {count}',
      noStatusIn: 'listed with no status in {count}',
      listedNoStatus: 'Listed with no status',
      oneOther: '{status} in 1 of the other {others} Ofcom publications we hold, of {date}',
      manyOther: '{status} in {count} of the other {others} Ofcom publications we hold, the last of {date}',
      mixedOther: 'In {count} of the other {others} Ofcom publications we hold, the last of {date}: {counts}',
      noOther: 'In no Ofcom publication we hold',
      withheld: 'Ofcom withholds this suffix',
      kept: 'Kept for the holder of {callsign}',
      former: 'Series no longer issued',
      formerHolder: 'Only for someone who held it before',
      reading: 'Not listed does not mean available. Ofcom’s guidance lets you choose a prefix and suffix when you apply, but not a suffix it withholds, or a callsign that someone has held in the past five years.',
      readingLink: 'Ofcom’s guidance',
      keptWhy: 'Ofcom has reserved the matching M8 for each 2#0 holder, and the matching M9 for each 2#1. Its lists do not show this.',
      keptLink: 'Ofcom has reserved',
      keptHref: 'https://www.ofcom.org.uk/siteassets/resources/documents/manage-your-licence/amateur/amateur-radio-phase-2-and-3-review.pdf',
    },
    // The table of which held files list the callsign, and what they say.
    files: {
      // The count is of Ofcom's files: the contest table is checked too, and
      // is not one of them (alsoContest).
      heading: 'In {listed} of the {held} Ofcom publications we hold',
      headingAll: 'In all {held} Ofcom publications we hold',
      alsoContest: 'We also check the {count} copies we hold of {table}.',
      alsoContestTable: 'the RSGB Contest Committee’s table of special contest callsigns',
      alsoContestGiven: ' This callsign is given there as the licensee or club of {codes}.',
      alsoContestNot: ' None gives this callsign as the licensee or club.',
      lineKey: 'Each number is how many publications that part of the line covers.',
      times: '{count}x',
      timesSaid: '{count} publications: ',
      timesSaidOne: '{count} publication: ',
      dateRange: '{from} to {to}',
      undated: 'Undated',
      markers: {
        '.': 'Not listed.',
        '?': 'Listed. There is no status column.',
        '-': 'Listed, with no status.',
        '!': 'Listed more than once, and the rows do not give the same status.',
      },
      unnamedStatus: 'Listed, with a status this page has no name for: {marker}.',
      // The file comes last: on a phone its reference can fill the line, and
      // anything after it, even a full stop, would start the next one.
      notListed: 'Not listed',
      notListedIn: 'The publication has {rows} rows: {title}',
      notIn: 'Not in {title}',
      noStatusIn: 'Listed, with no status, in {title}',
      // A reason that several publications share, under the line.
      reasonOnce: '{dates}. {reason}',
      // One publication with two lists in it that each give a status.
      twoStatuses: '{first} in one part of it, and {second} in another.',
      listedAs: 'Listed as {form} in {which}',
      // Why a file does not list the callsign, as a heading over those files.
      why: {
        otherForm: 'Listed there as {form}',
        beforeSeries: 'From before the {series} series opened, in {month}',
        beforeStart: 'From before {date}, the earliest start date the files give for it',
        gap: 'Known not to have every callsign',
        available: 'Lists only of callsigns then available',
        part: 'Lists of only some callsigns',
        none: 'No reason known',
      },
      // Of a row's files, those with a date in the callsign's place.
      inferredOnly: 'callsign inferred from a date',
      inferredAll: 'callsign inferred from a date in all of them',
      inferredSome: 'callsign inferred from a date in {count} of them',
      showAll: 'Show all {listed} publications, one by one',
      showOne: 'Show the publication',
      fileLine: { plain: '{date} – {title}: {says}', ref: '{title}: {says}' },
      showOther: 'Show the other publication, which does not list {callsign}',
      showOthers: 'Show the other {others} publications, which do not list {callsign}',
      // The file comes last here too.
      otherLine: { plain: '{says} rows: {date} – {title}', ref: '{says} rows: {title}' },
      earliest: 'The earliest Ofcom file we hold is from {month}.',
      problemLabel: 'Files',
      problem: 'The list of files that name this callsign could not be drawn: {problem}.',
    },
    // The link-out to the deeper event-time surfaces (issue #932): the same
    // event-first hierarchy, zoomed out to the whole record.
    eventTimelineMoreLead: 'See dates across every callsign: ',
    eventTimelineMoreOnThisDay: 'the on-this-day calendar',
    eventTimelineMoreTimeline: 'the timeline',
    // What was noted about a record when its rows were read. What each thing
    // means is not here: the shared flag-notes table owns that wording.
    noted: {
      label: 'Noted about this callsign',
      lead: 'Each is something seen when the Ofcom files were read. None is a judgement about the callsign or its holder.',
      // The lead where no record is held: nothing was read from a file.
      leadFromText: 'Each is read from the callsign’s text and our reference tables alone. No record is held, so none says anything about a licence.',
      // Said first wherever the page works from a tidied form: what the files
      // have, before any note on what is odd about it.
      writtenLabel: 'Written differently in the Ofcom files',
      // "We read", not "the file says": a date cell comes out of our reading in
      // full, though the workbook shows only its day and month.
      written: 'We read {forms} in at least one file, where this page says {key}.',
      // What is odd about the writing, by flag. Worded here and not taken from
      // the shared flag-notes table, whose notes speak of one row of one file:
      // this page speaks for every file, and some files may be unaffected.
      writing: {
        'encoding-failure': { label: 'A character we could not read', text: 'At least one file has a character here that we could not read. We show it as \uFFFD.' },
        'excel-date-shape': { label: 'A date where a callsign should be', text: 'At least one file has a date here. A spreadsheet can turn a callsign that ends in the letters of a month into a date. We read it as {key}, and say so beside the file.' },
        'hash-in-register': { label: 'A “#” after the slash', text: 'At least one file has a “#” just after the slash. We read it as a gap to be filled in, not as part of the callsign, and leave it out.' },
        lowercase: { label: 'Lower-case letters', text: 'At least one file has lower-case letters here. We read them as capitals.' },
        whitespace: { label: 'A space or unseen character', text: 'At least one file has a space, or a character that cannot be seen, in this entry. We leave it out.' },
      },
    },
    // An entry that is no callsign: said under the heading, which carries the
    // warning mark. For one a spreadsheet put there, the table of which
    // callsign each was, and why, is reference-data/spreadsheet-cells.csv.
    // Nothing held says what one with no digit or no letter was meant to be.
    damaged: {
      mark: 'Not a callsign',
      date: 'This is a date, not a callsign. A spreadsheet can turn a callsign that ends in the letters of a month into a date. The file shows only the day and month, and we write the date in full.',
      errorCode: 'This is not a callsign. At least one file has {forms} here, which a spreadsheet shows when a formula breaks.',
      noDigit: 'As written, this is not a callsign. It has no digit, and a callsign has letters and at least one digit.',
      noLetter: 'As written, this is not a callsign. It has no letter, and a callsign has letters and at least one digit.',
      noGuess: ' We do not guess what was meant.',
      joined: ' We read it as {callsign}, whose page counts this entry too, with any dates it gives.',
      unknown: ' We do not know which callsign was here.',
    },
    // Beside a file that gives a date where this page says a callsign.
    inferred: 'inferred from “{form}”',
    // Beside a file that has the callsign only with, or only without, a regional letter.
    listedInForm: 'listed as {form}',
    // What kind of thing the typed text is, where the page can tell and no
    // record is held. Each is one sentence and a link to where the site says
    // more, with its sources: the facts live on that page, not here.
    thisForm: {
      label: 'About this callsign format',
      // Not "is a special-event callsign": GB callsigns are of more than one
      // kind, and this page cannot tell which from the text.
      specialEvent: 'Callsigns beginning GB are a kind of their own, special-event stations among them, and not the letter, digit, and suffix shape drawn on this site.',
      specialLink: 'Special-event and temporary callsigns',
      contestShape: 'A single-letter suffix is the shape of a special contest callsign.',
      // Where the page is about more than the callsign, or its answer is not
      // the table's: named, as "suffix" could be taken for a /P after it.
      contestShapeOf: '{base} has a single-letter suffix, the shape of a special contest callsign.',
      contestListed: ' The RSGB Contest Committee’s table of those lists {code}.',
      contestUnlisted: 'The RSGB Contest Committee’s table of special contest callsigns, updated {date}, does not list {code}.',
      // The answer above says no publication holds a record; this keeps a
      // reader from taking the table for one of those publications.
      contestTable: 'A single-letter suffix is the shape of those callsigns. We keep that table for reference; it is not one of the Ofcom files searched above.',
      partsLink: 'The parts of a callsign',
      temporaryLetter: 'Letters outside our table have been used in this place for a time, to mark an occasion.',
      temporaryLetterOf: 'The {letter} in {base} is not in our table of regional letters. Letters outside that table have been used in that place for a time, to mark an occasion.',
      slashed: '{base} is the callsign here. What is written before or after a slash is added when operating, and is not part of the callsign in the Ofcom files.',
      abroad: 'UK amateur callsigns begin with G, M, or 2, and {base} does not.',
      // What the table says and no more: who its series are allocated to,
      // the holder named as the table spells it. It is not a statement about
      // where anybody operated.
      prefixHolder: 'In the international table of call-sign series, every series beginning {covered} is allocated to {holder}.',
      whoLink: 'Who decides what is allowed',
      visitor: 'This has the form of a visitor’s callsign: a UK prefix, a slash, and then a home callsign, here {home}.',
      // Where the part after the slash was noted as not looking like a
      // callsign: it is quoted, and not called one.
      visitorUnusual: 'This has the form of a visitor’s callsign: a UK prefix and a slash. What follows the slash here is {rest}, which does not have the shape of a callsign.',
      lookUp: 'Look up {base}',
      slashesLink: 'Operating away or abroad',
    },
    // Under the parts of a callsign with no record: what the table of prefixes
    // says of its series. Attributed to the table, and said of the series.
    series: {
      listed: 'Our table of prefixes lists {series} as {level} series, {status}. That is about the series, not about {key}.',
      levels: { Foundation: 'a Foundation', Intermediate: 'an Intermediate', Full: 'a Full' },
      statuses: { 'currently-issuing': 'currently issuing', 'formerly-issued': 'formerly issued' },
    },
    // Beside the answer, where something noted changes how it reads. A thing
    // to look at and not a finding: neither side is said to be the wrong one.
    answerCaveats: {
      classDiffers: 'The licence recorded differs from the class of the series: our table of prefixes lists {series} as {level} series. We draw no conclusion from the difference: its cause is not known, and the table is our own reading.',
      // Where the table of prefixes is not to hand to name the class.
      classDiffersUnnamed: 'The licence recorded differs from the class this callsign’s series implies. We draw no conclusion from the difference: its cause is not known.',
    },
    // What was noted about one of a callsign's own parts, said under the
    // diagram beside the part's characters and nowhere else on the page.
    // Each says what was seen and no more; the first is true of any letter,
    // geographic or not.
    partNotes: {
      letterShown: 'The Ofcom files usually give a callsign without the letter in this place. This callsign is listed with it.',
      suffixWithheld: '{suffix} is on our list of suffixes Ofcom has withheld from new licences. That is about new issues, not about a callsign already held.',
      // In place of the line above where the start of the licence was noted
      // as later than the withholding: a thing to look at, not a finding.
      suffixWithheldStartLater: `{suffix} is on our list of suffixes Ofcom has withheld from new licences. The start date recorded for this licence is later than the earliest date we have for {suffix} as a withheld suffix. ${START_IS_OF_A_LICENCE} this callsign was issued.`,
      suffixWithheldMore: 'See the withheld suffixes',
      // Why the suffix is withheld, after either line above. Ofcom's letter of
      // September 2016 gives a reason for Q codes and for SOS. It points to the
      // ITU document that has the abbreviations and does not name them, so that
      // one is put as a guess.
      suffixWhy: {
        qCode: 'Q codes are three-letter codes with a set meaning, such as QSL. Ofcom says its licensing system does not allow them as suffixes.',
        signal: 'Ofcom gives {suffix} as an example of a signal that callsigns must not be confused with.',
        abbreviation: '{suffix} is also an ITU operating abbreviation (“{meaning}”), which may be why.',
        z: 'Every suffix from ZAA to ZZZ is on the list. We have found no reason from Ofcom.',
        unknown: 'We have found no reason from Ofcom for withholding {suffix}.',
      },
      // After those, where a callsign beginning GB has the suffix looked up.
      suffixGb: 'Ofcom’s files do list callsigns beginning GB that end in {suffix}.',
      // On the page of such a callsign, whose parts are not shown.
      suffixOfGb: '{suffix} is on our list of suffixes Ofcom has withheld from new licences, but its files do list callsigns beginning GB that end in it.',
      // What each means in ITU-R Recommendation M.1172, section II, shortened.
      abbreviationMeanings: {
        ADS: 'Address',
        CFM: 'Confirm',
        COL: 'Collate',
        DSC: 'Digital selective calling',
        ETA: 'Estimated time of arrival',
        KTS: 'Knots',
        MIN: 'Minute',
        MSG: 'Message to or from the master of a ship',
        MSI: 'Maritime safety information',
        NIL: 'I have nothing to send to you',
        PBL: 'Preamble',
        PSE: 'Please',
        RCC: 'Rescue coordination centre',
        REF: 'Reference to',
        RPT: 'Repeat',
        SAR: 'Search and rescue',
        SIG: 'Signature',
        SLT: 'Radiomaritime letter',
        SVC: 'Service telegram',
        SYS: 'Refer to your service telegram',
        TFC: 'Traffic',
        TXT: 'Text',
      },
      suffixLength: '{suffix} has {count} characters, outside the usual two or three.',
      suffixLengthOne: '{suffix} has {count} character, outside the usual two or three.',
      seriesUnlisted: 'Our table of prefixes does not list {series}, so no licence class is read from it.',
    },
    anatomyLabel: 'The parts of this callsign',
    // What each part is, by the diagram's own name for the part. The Anatomy
    // page's diagram uses the same words (src/ci/render/v1-anatomy.ts).
    anatomyParts: {
      prefix: 'UK callsigns begin with G, M, or 2, which the ITU allocates to the UK.',
      digit: 'A single number.',
      suffix: 'The letters at the end.',
    },
    // In place of the diagram, for text that does not split into those parts.
    anatomyUnsplit: 'No diagram is drawn. We could not split this into the parts of a standard UK callsign, and we do not guess.',
    // Above the parts of a callsign with no record: where the parts come from,
    // and the one thing they must not be taken to show.
    anatomyFromText: 'These are the parts of {key}, read from its text alone. That says what its characters are; it says nothing about whether it was ever issued.',
    anatomyOtherForm: 'No diagram is drawn here. The diagram is of the letter, digit, and suffix shape of a UK callsign, and this callsign has another format, described under About this callsign format, above.',
    // What the letter between the country letter and the digit means, by the
    // table of regional letters. A letter the table does not list is said to
    // be unlisted and is given no place.
    regionalLetter: {
      all: '{letter} is the regional letter for {region}.',
      club: '{letter} is the regional letter for {region}, for club callsigns under a Full licence.',
      unlisted: '{letter} is not recognised by us as a geographic Regional Secondary Locator (RSL).',
      // Closes the aside: to the Anatomy page's section on such letters.
      usedForATimeMore: 'Temporary RSLs, and where they are documented',
      // In the tile in place of the line above, for a letter our table of
      // letters used for a time names: it says the letter is not a routine
      // one, and that there is something to know of it (the aside below).
      unlistedButUsedForATime: '{letter} is not recognised by us as a geographic Regional Secondary Locator (RSL), but is recognised as a special or temporary RSL.',
      // Opens the aside for a letter our table of letters used for a time
      // names. The sources read call such a letter a special or temporary
      // RSL; "non-geographic" is this site's word for it.
      usedForATimeLead: '{letter} has been a non-geographic RSL, used for a time to mark an occasion, not to stand for a place.',
      // In place of the line above where a source limits who could use the
      // letter. Ofcom's 2018 policy gives 'A' for 'Alba', for licensees in
      // Scotland: such a letter cannot be said to stand for no place.
      usedForATimeLeadScoped: '{letter} has been a temporary RSL, used for a time to mark an occasion.',
      // Added to the line above for a letter that could be used for a time,
      // once for each occasion: what a named body records, said as theirs,
      // and in the past. Of the Notice of Variation it says what that body
      // says, and nothing where that body says nothing. {scope} is who could
      // use it, with its own leading space, where a source limits that; it
      // is empty otherwise.
      usedForATime: '{recordedBy} records that it could be used in callsigns{scope} in {period}, for {occasion}{notice}.',
      usedForATimeNotice: {
        required: ', with a Notice of Variation',
        'not-required': ', without a Notice of Variation',
        'not-stated': '',
      },
      // Said once after the occasions. GR2HQ is held with a date in 2016:
      // without this the occasion reads as an account of that callsign, and
      // as the only occasion there was. The table holds only what has been
      // read at its source (reference-data/README.md).
      usedForATimeNotThisCallsign: 'That is about the letter, not about this callsign, and our table may not hold every occasion.',
      // The part's name, and its meaning, where the letter cannot be called
      // regional: it is unlisted, or the data carries no table to ask.
      plainName: 'Second letter',
      unknown: 'The letter between the country letter and the digit.',
    },
    // The link-out from the terse per-callsign anatomy grid to the full
    // structure-reference page (issue #931): the grid answers "what are this
    // callsign's parts", the page answers "what the parts mean, sourced".
    anatomyLinkOut: 'The parts of a UK callsign, explained – the labelled diagram and the sourced facts',
    seriesLinkOut: 'The {series} series, and how many callsigns are in it',
    recordFidelityLabel: 'More than one row for this callsign',
    extrasLabel: 'Where this comes from',
    // Follows the "Using the data" link on the callsign page.
    usingLead: 'says who owns it, and what you may do with it.',
    // The dial's two track labels and their controls.
    dial: {
      eventLabel: 'Event time',
      assertLabel: 'Assertion time',
      eventGloss: EVENT_TIME_GLOSS,
      assertGloss: ASSERTION_TIME_GLOSS,
      showBoth: 'Show both',
      eventOnly: 'Event only',
      assertOnly: 'Assertion only',
      // The instrument legend and a worked micro-example (issue #921, A2): a
      // first-time reader meets unlabelled markers and a clock metaphor carried by
      // prose alone, so the dial names each marker type in plain English (only the
      // types actually drawn), and this is the natural home for the kind-tint
      // scheme – each tinted kind named beside its swatch so the stable colour
      // scheme is learnable. The micro-example reads one diamond and one pip so the
      // event-time / assertion-time distinction is concrete rather than abstract.
      // Record-scoped, no verdict words.
      legendLabel: 'how to read it',
      legendEvent: 'an event – when something happened, as the record states it',
      legendSighting: 'a sighting – a publication that recorded this callsign, at its vintage',
      legendState: 'current state - the status the newest Ofcom register list we hold records for it',
      legendDisputed: 'disputed – held publications assert competing dates for a kind; every one is shown',
      microExample: 'Worked example: a diamond above the axis at 2018 says the record states that happened in 2018; a pip below at 2021 is a publication that recorded this callsign in 2021 – an event can predate the first sighting.',
      // Plain-English names for the tinted event kinds, keyed by kind id, so the
      // legend can name each hue of the stable colour scheme beside its swatch.
      kindLegend: {
        'licence-issued': 'licence issued',
        'licence-original-start': 'licence original start',
        'licence-version-original-start': 'licence-version start',
        'licence-cancelled': 'licence cancelled',
        'reserved-until': 'reserved until',
      },
      // The marker tooltip templates (issue #921, A2): each dial marker carries a
      // title and an accessible equivalent naming its kind, date and – for a
      // sighting – the publication that recorded it. {label}/{day}/{title}/
      // {vintage} are filled at mount.
      tooltipEvent: '{label} · {day}',
      tooltipSighting: 'Sighting: recorded by {title} · {vintage}',
      tooltipSightingNoTitle: 'Sighting · {vintage}',
      tooltipState: '{label} · as of {day}',
      tooltipStateAssertedBy: '{label} · as of {day}, asserted by {source}',
      // A record-scoped context marker on the dial: when the reference data
      // records when this callsign's SERIES was opened, name it beside the
      // event scale – a series-level fact, never a per-record licensing claim.
      // {series} is the prefix ('M7'); {month} is the introduction month
      // rendered as "October 2018".
      seriesIntro: '{series} series opened {month}',
      // Offered beneath the dates when one day holds all three origin kinds
      // (issued, original start, version start) and no held file disagrees
      // (issue #921).
      originSemantic: {
        // Ofcom's one explanation in the files held here, quoted from
        // archive/foi/ofcom-498903--reissued-callsigns-since-2010, and what we
        // add to it. The "Database Fields" sheet of January 2015 is a list of
        // column headings with no meanings, so it is not cited as one.
        interpretationLabel: 'What “original start date” means',
        interpretation: 'We have found one explanation from Ofcom, in a letter of 22 December 2017. It came with a list of re-issued callsigns and their dates of re-issue, and says that the date “refers to the start date of the licence under which the call sign was re-issued”. We read it as the start of a licence in the other lists too, and as a date that is kept when the licence is revised. Both are our reading, not Ofcom’s. It is not always the day the callsign was issued: some callsigns have one from before their series opened.',
      },
      // The current-state terminus suffix. Appended to the record's own latest
      // status value ('Allocated – current state') as the green node closing the
      // event story on both the dial scale and the event rail. Used only for the
      // newest register list's own status (see StatusCurrency in
      // callsign-sections.js); record-scoped, not a claim about the register.
      currentStateLabel: 'current state',
      // The same terminus when its status comes from a publication older than the
      // newest one held: the last status the mirror holds, never presented as the
      // present one (see StatusCurrency in callsign-sections.js).
      lastRecordedStateLabel: 'last recorded',
      scrollerLabel: 'The evidence: event time and assertion time on one year axis',
      legendLastRecordedState: 'last recorded state: the latest status recorded for it in an Ofcom register list we hold, from a row other than the newest register list\'s own',
      legendUncheckedState: 'last recorded state: the latest status recorded for it in an Ofcom register list we hold, not checked against the newest Ofcom register list we hold',
      readingLead: 'Reading',
      calibrationLead: 'Calibration',
      calibrationNote: 'The sightings beneath are how the event story is evidenced. A callsign can exist before any held publication records it, so the earliest event may predate the first sighting.',
      // Shown when no event-time claim is held for this callsign – a
      // non-observation state, never "was available" or "did not exist".
      noEvidence: 'The Ofcom files give no licensing dates for this callsign. That is not evidence that it was available, nor that it never existed.',
      // Shown when the ONLY dated evidence is record-bookkeeping (created /
      // last-modified stamps): system presence, never a licensing event.
      bookkeepingOnly: 'The only dates the Ofcom files give for this callsign are record-keeping ones: when Ofcom’s system created or changed the record. They are not licensing events.',
      // The cross-vintage disagreement block (#467): every camp kept, adjudicated nowhere.
      disagreementLabel: 'The Ofcom files disagree about this callsign’s dates',
      disagreementGloss: 'They give different dates for the same event. Each date is listed with the files that give it. A later file is not automatically the truer one.',
      // Each kind of date the files disagree about is a table: a row per date
      // given, the files that give it beside it (issue #921). The closing line
      // names what is shown, never a verdict.
      disagreementSays: 'The files give {count} dates for “{kind}”:',
      disagreementDate: 'Date given',
      disagreementFiles: 'Files that give it',
      disagreementEnd: 'Every date is shown. None is taken as the right one.',
      // The disputed-entry link and the high-density "examine" nudge (issue #921):
      // where held vintages assert competing dates, every claim renders on the
      // instrument and links to the narrative. Record-scoped, no verdict – the
      // mechanism (claims conflict) is named, never a ruling on which is right.
      disputeLink: 'disputed – why?',
      disputeNudge: 'This record carries {count} conflicting dated claims – the instrument shows every one.',
      disputeNudgeCta: 'examine the disagreements',
    },
    // The carried-origin explainer. Record-scoped throughout: it describes what
    // the HELD RECORD shows, never an unqualified claim about the world, and it
    // attests the reading AS an inference (the chain origin is compared to the
    // series-introduction month, not observed). The rendered path is DATA-DRIVEN
    // and compares months: "fresh" when the origin is dated AFTER the series
    // introduction, "carried" when it pre-dates it, "coincident" when the two
    // fall in the SAME month (too close to read confidently either way). There
    // is wording here only where the page draws it: see mountExtras.
    carriedOrigin: {
      label: 'Whether the start date is this callsign’s own',
      ordinary: 'The start date is after the month this callsign’s series opened, so we read it as a new licence and not one carried over from an earlier callsign. That is our reading from the two dates: no file says so.',
      coincident: 'The start date is in the month this callsign’s series opened. That is too close to tell whether the licence was new or was carried over from an earlier callsign.',
    },
    // The twin-row conflict annotation (#633): a NAME for the shape of the
    // disagreement between differently-spelled rows of the same callsign, never
    // a verdict on which row is right.
    twin: {
      inversion: 'A non-standard spelling holds the active licence',
      formatSplit: 'The written forms differ in format and status',
      statusDisagree: 'Two written forms disagree on status',
      gloss: 'One file lists this callsign more than once, and the rows differ on status. We do not say which is right.',
      // The same disagreement said beside the answer, which shows both statuses.
      caveat: 'The file this comes from lists the callsign more than once, and the rows give different statuses: {rows}. We do not say which is right.',
      rowNoStatus: 'no status recorded',
      rowsAlike: '{count} rows',
      // Rows cleaning to one key with no status conflict between them (one
      // blank, or both equal): listed as published, never merged silently.
      sameKeyRows: 'The file {dated} has more than one row for this callsign: {rows}. Each row is shown as published, with any unseen character named.',
    },
    // The regional-rendering note: a looked-up form resolved to the register's
    // core record. {cleaned} is the typed form; {key} the stored core.
    viaRenderingNote: 'This is the record for {key}. You looked up {cleaned}, which is that callsign with a regional letter; the Ofcom files list it without one.',
    // The same where a list does have the form looked up, and none gives it a status.
    viaRenderingHeldNote: 'This is the record for {key}. You looked up {cleaned}, which is that callsign with a regional letter. The Ofcom files list it both with and without the letter, and give a status only for the form without.',
    // The same note where the typed letter is not one the table lists: the
    // record shown is still named, and the form is not called regional.
    viaUnlistedLetterNote: 'This is the record for {key}, which is {cleaned} without its second letter. {meaning}',
    // Which register list a callsign's latest status row came from, and
    // whether the callsign is in the newest Ofcom register list we hold (the one the
    // site names, see StatusCurrency in callsign-sections.js). {publication} is
    // the title, with its date when the title does not already carry it;
    // {newest} is the newest register list's date. Scope-aware like the
    // per-publication history: absence from one publication is a non-observation,
    // never a statement about the register.
    currency: {
      recordedIn: 'Status as recorded in {publication}.',
      recordedInNewest: 'Status as recorded in {publication}, the newest Ofcom register list we hold.',
      noStatusIn: '{publication} lists it with no status recorded.',
      noStatusInNewest: 'The newest Ofcom register list we hold, {publication}, lists it with no status recorded.',
      listedInNewest: 'It is in the newest Ofcom register list we hold, dated {newest}.',
      notInNewest: 'Not in the newest Ofcom register list we hold, dated {newest}.',
      newestLeavesOut: 'That list leaves out {what}.',
      // "Another", not "an older": a part list of the same date can be the source.
      statusElsewhere: 'The status above is from another Ofcom file.',
      lastHeld: 'This is the last status recorded for it in an Ofcom register list we hold, not a reading of the register today.',
      // Opens the glossary's definition of the status in the answer.
      statusMeans: 'What “{status}” means',
      // Names its own subject: the line before it can be about another file.
      absence: 'Being missing from one list does not show that a callsign is not on Ofcom’s register.',
      newestUnknown: 'We could not check whether that is the newest Ofcom register list we hold.',
    },
    // What was typed against what was looked up (see LookupInput in
    // callsign-sections.js): nothing the cleaning rule drops or changes goes
    // unsaid.
    lookup: {
      entered: 'You entered "{entered}". This page looked up {lookedUp}.',
      spacesIgnored: 'Spaces are ignored.',
      changed: 'Read as plain capitals: {pairs}.',
      changedPair: '{from} as {to}',
      leftOut: 'Left out: {chars}, because a lookup matches only the letters A to Z, the digits 0 to 9, and /.',
      truncated: '({length} characters; the first {shown} are shown.)',
      nothingToLookUp: '"{entered}" has no letters A to Z or digits 0 to 9 in it, so there is nothing to look up. A callsign is made of the letters A to Z, the digits 0 to 9, and sometimes /.',
      statusLookingUp: 'Looking up {entered}...',
      statusStillLookingUp: 'Still looking up {entered}. The connection may be slow.',
      headingNothingToLookUp: 'Nothing to look up',
      statusNothingToLookUp:'Nothing to look up: no letters A to Z or digits 0 to 9 were entered.',
      couldNotLookUp: '{entered} could not be looked up, so this page cannot say whether it is held. Check your connection, then press Look up to try again.',
      unrecognisedShape: '{lookedUp} is not shaped like a callsign this page recognises: a callsign combines letters with at least one digit, as in M7TEE.',
      operatingSuffix: '{lookedUp} ends in what looks like an operating suffix (/{suffix}). ',
      operatingSuffixTry: 'Look up {base} instead',
      // More than one callsign entered together, each then offered.
      oneAtATime: 'This page looks up one callsign at a time.',
      firstOfSeveral: 'The first {shown} of the {count} entered are below.',
      // A callsign the record does hold that differs from what was entered
      // only in letters and numbers that look alike.
      lookalike: '{callsign} has {swaps}, and we hold a record of it.',
      lookalikeSwap: 'the {to} where the {from} was entered',
      characters: { 0: 'number 0', 1: 'number 1', I: 'letter I', O: 'letter O' },
      startOfSeries: '{lookedUp} is the start of a callsign, not a whole one.',
      // Two to four letters alone, which are read as a suffix.
      withSuffixOne: '{suffix} is not a whole callsign. We hold a record of 1 callsign with the suffix {suffix}:',
      withSuffix: '{suffix} is not a whole callsign. We hold a record of {count} callsigns with the suffix {suffix}:',
      // Where a table of every series follows, and the callsigns outside it.
      withSuffixTabledOne: '{suffix} is not a whole callsign. We hold a record of 1 callsign with the suffix {suffix}.',
      withSuffixTabled: '{suffix} is not a whole callsign. We hold a record of {count} callsigns with the suffix {suffix}.',
      withSuffixElsewhere: 'Not in the table below:',
      withSuffixNone: 'We hold no record of a callsign with the suffix {suffix} either.',
      // In place of the hint above when the suffix is one the data's table of
      // suffixes used for a time names: what a named body records of it, once
      // for each occasion, then the same closing sentence as for a letter
      // used for a time (callsign.regionalLetter), for the same reason.
      suffixUsedForATime: '{lookedUp} ends in /{suffix}. ',
      suffixUse: '{recordedBy} records that /{suffix} could be added to a callsign in {period}, {reason}{notice}. ',
      suffixNotThisCallsign: 'That is about the suffix, not about this callsign, and our table may not hold every occasion.',
      // Closes the aside: to the Anatomy page's table of such suffixes.
      suffixUsedForATimeMore: 'Suffixes used for a time, and where they are documented',
      // The label over an aside: worth knowing, not the answer.
      goodToKnow: 'Good to know',
      noRecord: 'No record for {lookedUp} in any of the Ofcom files we hold. That does not show that it is not on Ofcom’s register: the files are what Ofcom has published, or released when people asked, and not the register itself.',
    },
    // Blank-but-present value wording (never a bare em dash).
    answerNoStatusOrProduct: 'No status or licence type recorded.',
    answerNoStatus: 'No status recorded.',
    answerNoProduct: 'No licence type recorded, as for many allocations.',
    noStatusRecorded: '(no status recorded)',
    footer: 'Values are shown as published, and are not independently verified. A callsign missing from the Ofcom files we hold may still be on Ofcom’s register.',
  },

  // The coined-vocabulary glossary (issue #921, B1): the terms this record uses
  // that a newcomer cannot decode from context. Each is wired to a click-toggled
  // popover (site/v1/glossary.js) carrying its definition inline – the
  // interaction grammar for jargon: a definition on click, never a whole-page
  // navigation out of the prose. Record-scoped and non-adjudicating like every
  // other string here (the claims-bar test walks these too); the provenance
  // definitions name the mechanism a chip marks, never a verdict on the value.
  glossary: {
    eventTime: { term: 'Event time', def: 'When something happened, as a publication states it – the day a licence started, for example. The publication that states it may be dated years later.' },
    assertionTime: { term: 'Assertion time', def: 'When a publication said so: the date we give that publication, not the date of what it describes.' },
    sighting: { term: 'Sighting', def: 'One publication that lists a callsign, shown at the date we give that publication.' },
    vintage: { term: 'Vintage', def: 'The date we give a publication. It is the date the file carries, or Ofcom’s own date for it, where there is one. Where there is not, it is our best estimate, such as the latest date in the file or the day it was downloaded. It may be only a month, can differ from the day the file was published, and is not the date of the events it lists.' },
    publication: { term: 'Publication', def: 'One thing Ofcom published, or one release it made when asked. It can have several files, and we may split a file into several datasets to read it, such as one for each sheet of a workbook. It still counts as one.' },
    bookkeeping: { term: 'Record-bookkeeping', def: 'The register’s own created and last-modified stamps. They show that a record was in the system by a date, not that a licensing event happened.' },
    disputed: { term: 'Disputed', def: 'The Ofcom files we hold give different dates for the same kind of event. Every date is shown, and none is taken as the right one.' },
    // The record's central convention, named so it can be linked rather than
    // asserted in passing: everywhere a value looks inconsistent, the record
    // raises a flag and stops there. Every caveat and every fidelity note on the
    // site rests on this, which is why it earns a term of its own.
    flag: { term: 'Flag, never a verdict', def: 'A note about a value as the source published it – never a correction, and never a verdict about a record or its holder. The value is kept exactly as published. Where a page works from a tidied form of it, a flag is there to say what was found. Where the files disagree about a callsign, its page shows every version and chooses none. A report may flag a whole column or file in the same way, giving possible explanations and choosing none. A value with no flag has not been shown to be right.' },
    series: { term: 'Series', def: 'A block of callsigns opened on a date, such as the M7 series. That date says when the block opened, not when any one callsign in it was licensed.' },
    carriedOrigin: {
      term: 'Carried origin',
      def: 'A licence start date earlier than the callsign’s own series. The licence history may have been carried over from an earlier callsign. Where we hold the month the series opened, the callsign’s page says so above its dates.',
      more: 'We hold one explanation from Ofcom of the original start date. It is about a list of callsigns re-issued since 2010, and says that the date is the start date of the licence under which each was re-issued.',
      sources: [{ label: 'Ofcom’s letter of 22 December 2017 on re-issued callsigns', href: OFCOM_LETTERS.reissued.href }],
    },
    // What Ofcom's lists say of a callsign (issue #930). Ofcom has explained two
    // of its words, and its guidance says when a call sign can be applied for, but
    // not which status it shows while it cannot; the entries keep those apart. The
    // counts under Reserved are of named lists, and are recounted from them in
    // src/ci/reserved-in-every-list.corpus.test.ts. What an entry has under
    // `more` is on the glossary page alone: a popover is read on a phone.
    statusAllocated: {
      term: 'Allocated',
      def: 'Ofcom said in 2019 that this means the callsign is currently assigned to a station under an amateur radio licence, so nobody else can have it. A list says so of the day it was made, which may not be true today.',
      sources: [{ label: 'Ofcom’s reply of 6 September 2019', href: 'https://www.whatdotheyknow.com/request/issued_and_available_uk_amateur' }],
    },
    statusReserved: {
      term: 'Reserved',
      def: 'Ofcom said in 2019 that this means the callsign was used within the past two years, no longer is, and is “cooling down” before anyone can apply for it again. But most of those listed as Reserved in September 2016 are also Reserved in every later list we compared, up to September 2026.',
      more: 'In 2023 Ofcom said a callsign is marked this way after a licence is surrendered, generally for two years. Its guidance of October 2025 says a call sign cannot be issued again for five years, without saying which status it has meanwhile. Of the 49,622 callsigns that a list dated 20 September 2016 gives as Reserved, 47,190 are also Reserved in each of eight later lists we compared, the last dated 22 September 2026. The lists do not say why.',
      sources: [
        { label: 'Ofcom’s reply of 6 September 2019', href: 'https://www.whatdotheyknow.com/request/issued_and_available_uk_amateur' },
        { label: 'Ofcom’s reply of 5 December 2023', href: 'https://www.whatdotheyknow.com/request/callsign_allocation_data' },
        { label: 'Ofcom’s amateur radio guidance, 14 October 2025, sections 5.4.2 and 5.6', href: 'https://www.ofcom.org.uk/siteassets/resources/documents/manage-your-licence/amateur/amateur_radio_licence_guidance_for_licensees.pdf' },
      ],
    },
    statusAvailable: {
      term: 'Available',
      def: 'We hold no explanation from Ofcom of this word as a status in its lists. Its guidance of October 2025 calls a call sign available if it has the right format for the licence, is not withheld, and is not assigned to anyone now or in the past five years.',
      more: 'A callsign can be available without being listed: Ofcom said in 2019 that it keeps no full list of them, and that one which is not allocated, reserved, or forbidden, and fits its format rules, is available by default.',
      sources: [
        { label: 'Ofcom’s reply of 6 September 2019', href: 'https://www.whatdotheyknow.com/request/issued_and_available_uk_amateur' },
        { label: 'Ofcom’s amateur radio guidance, 14 October 2025, section 5.4 and its note 5', href: 'https://www.ofcom.org.uk/siteassets/resources/documents/manage-your-licence/amateur/amateur_radio_licence_guidance_for_licensees.pdf' },
      ],
    },
    statusForbidden: {
      term: 'Forbidden',
      def: 'We hold no explanation from Ofcom of this word as a status. Two of the files we hold, both from September 2016, use it, each for 5,431 callsigns. Every one of those ends in a suffix on the list of forbidden suffixes that came with one of the two files.',
      sources: [{ label: 'The suffixes Ofcom withholds, and the files that list them', href: 'withheld-suffixes.html' }],
    },
    statusOther: { term: 'Other statuses', def: 'A few files use other words: Live, Surrendered, Terminated, and Quarantine. The first three are in files that list licences rather than callsigns. Quarantine is given to one callsign, in two files from September 2016. We hold no explanation of any of them from Ofcom, so we show each as the file has it.' },
    // How the record reads a date it holds (issue #965): three named readings the
    // caveats beside a dated figure lean on. Each was previously reachable only by
    // opening the project tracker, so each is defined here and linked from the
    // caveat that invokes it. The sentences on how start dates change rest on the
    // event-time coherency report's counts (reports/event-time-coherency.md): the
    // early finding that they only ever move later compared three open-data
    // publications, and the whole corpus holds moves both ways.
    earliestSurviving: { term: 'Earliest surviving', def: 'The earliest start date still given for a callsign, which may not be its first. On the timeline and on-this-day pages, that means in any Ofcom file we hold. In a report, it can mean in one file, or in the files up to a given date. Rows drop out of Ofcom’s lists, or are replaced when a callsign is re-issued, so an earlier start may have been there once and left no trace, and a later list can go back less far than an earlier one. Most start dates stay the same from one file to the next. Of those that change, far more move later than earlier. The date shows how far back those files go for the callsign, not that nothing came before it.' },
    pre1977: { term: 'Pre-1977 start date', sources: [{ label: 'The OARC wiki’s page on UK callsigns', href: OARC_WIKI }], def: 'An original start date before 1977, as recorded in the register. The OARC community wiki reports that the register’s original-start field is not reliable before 1977, citing an administrative glitch by the regulator of the time. That is a community source, not yet confirmed by one from Ofcom. The date is shown exactly as held, with this limit beside it. Where such a date is called “attested-unreliable” on this site or in its reports, this is what is meant.' },
    massUpdateEpisode: { term: 'Mass-update episode', def: 'A period in which tens of thousands of records carry the same date stamp. A stamp from one largely records the episode itself – for records from before 2016, the move into the current system – rather than something that happened to that record, so we read it as record-keeping and never as a licensing event.', more: 'We have found two, by looking for three weeks or less that hold most of a list’s dates of one kind. The first ran from 23 July to 12 August 2016. In Ofcom’s list of 8 April 2025, 133,659 of the 157,427 records with a creation date have one from then. The second ran from 11 to 30 October 2025. In its list of 11 November 2025, 104,221 of the 105,716 records with a date for when the licence version was last changed have one from then. An update spread over longer would not be found this way.' },
    // Three concepts the committed reports lean on, which link here (issue #965).
    // Each definition restates a source that carries the working: the claim ledger
    // from ADR 0013, bounded by what the collectors register (src/v2/collectors);
    // the policy invariant from the generator of the report that runs them
    // (src/ci/policy-invariants.ts); the clock convention and its limits from the
    // timezone-rendering report's caveats, its classifier (which sets dates before
    // 1996 aside), and the hypothesis register's H3 and H3a.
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
  // inline popover links out to the matching anchor here. The page's heading,
  // introduction, and foot are written in the page alone.
  glossaryPage: {
    statusLabel: 'What each status means',
    readingLabel: 'Reading the record',
    holdingsLabel: 'What the record holds',
    datesLabel: 'How the record reads a date',
    provenanceLabel: 'How a value is produced',
    structureLabel: 'The parts of a callsign',
    popMore: 'Full definition',
  },

  // The v1 history journey (issue #932): two event-first surfaces built on the
  // settled temporal hierarchy – event time leads (what the record states
  // happened), assertion time rides beneath as the evidence layer (which
  // publications state it). Both ledes carry the event-time gloss verbatim, the
  // same calibration the callsign dial rests on. Record-scoped throughout, no
  // verdict words; the claims-bar test walks every string here.
  history: {
    // The limits a date or figure on these pages can have, by caveat id: the
    // label stands beside the figure, and the gloss explains it in the fold at
    // the foot. The engine's own words for them (CAVEAT_GLOSSES in
    // src/ci/state-at-t.ts) are written for the reports, in the project's
    // shorthand. The build takes these in their place, and does not compile
    // unless every caveat the engine has is worded here.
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
      // One sentence, and the only prose above the calendar. "Earliest in the
      // lists held here" is the limit a reader must not miss: it is never "the
      // first ever". The page once opened with a paragraph of the project's own
      // vocabulary, which a reader had to decode before reaching any entry.
      lede: 'For each callsign series, the earliest licence start and the earliest cancellation in the Ofcom lists held here, by the day of the year.',
      // The calendar is stamped into the served HTML at build time, so it reads
      // with no script at all. The note states what the script ADDS on top –
      // never that the substance is waiting on it. It rides in the folded
      // explanation at the foot.
      enhanceNote: 'Every entry is in this page as served, with no script needed to read it. The page’s script adds a line about today’s date, by your device’s clock, and starts the calendar from this month.',
      // The viewer’s own calendar day, surfaced from the rendered calendar.
      // These speak of the CALENDAR, which holds two dates per series - never
      // of the lists, which date over a hundred thousand starts. "Nothing in
      // these lists is dated today" would be false on almost every day.
      todayLead: 'Today is {day}',
      todayEntriesLink: '{count} on this day',
      todayIn: ' in the calendar below.',
      todayNone: 'Today is {day}. No series has its earliest start or cancellation on {day}.',
      todayNext: ' The next day with an entry is ',
      // Per-entry wording. The title says what happened in plain words; where
      // the date comes from is one fold beneath it.
      leadStart: 'earliest {series} start in these lists',
      leadCancellation: 'earliest {series} cancellation in these lists',
      tie: ' – {count} callsigns share the date',
      moreCallsigns: 'and {count} more',
      sourcesFold: 'Given in {count} {files}',
      sourcesNotes: ', with {count} {note}',
      fieldsLine: 'Date fields: {list}.',
      carriedHistory: 'This start is earlier than the {series} series itself ({month}), so it is not the day this callsign was issued. We read it as the start of an earlier licence, carried over (carried licence history).',
      // One odd date, or the front of many: which it is changes the reading.
      carriedMany: '{count} of the {dated} {series} callsigns with a start date have one from before then.',
      // This much of it leads to the chart.
      carriedManyLink: '{count} of the {dated}',
      carriedOnlyOne: 'No other {series} callsign has a start date from before then.',
      next: 'Next:',
      // The folded mechanism explainer; each caveat’s full gloss rides beside it
      // from the manifest legend, so a caveat id never renders bare. Two
      // further bullets carry always-applicable background that no caveat id
      // covers, appended after the legend (see explainerCarriedHistory /
      // explainerUnparsedSeries below).
      explainerLabel: 'How to read these dates',
      explainerLead: 'Every entry is worked out from the dates in the Ofcom files we hold, and names those files. What to bear in mind:',
      // What a start date here is, and why it can be from before its series
      // opened. What is Ofcom's and what is ours: see originSemantic above.
      explainerCarriedHistory: 'Carried licence history – an original start date is not always the day the callsign was issued. A letter of 22 December 2017 from Ofcom says of one list of re-issued callsigns that it is the start date of the licence each was re-issued under. We hold an opening month for three series – M7 from October 2018, M8 and M9 from October 2025 – and each has some callsigns with a date before it. Other series may have them too. Where the earliest start in one of those three is such a date, the entry says so.',
      // Two different reasons. The parser reads no prefix series from a
      // visitor's form. It does read one, GB, from a special event's, but no
      // file held gives any GB callsign a start or a cancellation date.
      explainerUnparsedSeries: 'A visitor’s M/… form has no series that we can read from it. Special event callsigns (GB…) have no licence start or cancellation date in these files. Neither has a place on this calendar, but each still has its own page. A few entries that we cannot read as a callsign are left out too.',
      countFoot: '{count} entries across {days} days of the year. A day not listed is one on which no series has its earliest start or cancellation. Other dated starts and cancellations in these lists are not shown here.',
      empty: 'No entries. These lists hold no dated start or cancellation to place on a calendar.',
      loadError: 'Could not load the on-this-day calendar. The framing and reading notes above are the complete record; the timeline offers the same event time by year.',
    },
    timeline: {
      title: 'Timeline',
      // One sentence, and the only prose above the charts. It carries the one
      // limit a reader must not miss - these are counts from the lists held
      // here - and leaves the rest to the folded explanation at the foot.
      lede: 'The original start dates in the Ofcom lists held here, by year, with the cancellation and reservation dates those lists also state.',
      // The charts, the per-year table and the readout for the record’s own
      // “as at” year are stamped into the served HTML at build time. The note
      // states what the script ADDS – never that the figures are waiting on it.
      enhanceNote: 'Every figure is in this page as served, with no script needed to read it: the charts and their data tables, the totals for every year up to the year of the newest Ofcom file, and that year’s figures in full. The page’s script adds a slider that shows the same figures for any of those years, and shows a year’s figures beside most of the charts when you point at them.',
      histogramsLabel: 'Events by year',
      histogramsNote: 'Each bar counts dates, not licences: one for each callsign and day in that date field, however many files give it. A year with no bar is one we hold no such date for. That does not show that nothing happened in it. The charts run to the year of the newest Ofcom file. A later date is listed beneath its chart, except the end of a reservation, which is drawn and marked as still to come unless it is many years ahead. On a narrow screen a long chart of plain bars is split into rows of years, and its rows share one height scale. Any year with events is drawn at least a sliver high.',
      histogramTotal: '{count} dated events in the Ofcom files we hold',
      // Events the record dates after its own "as at" year (stated future ends
      // of reservation windows): counted in the caption total, so never dropped
      // silently, but not drawn on an axis that stops at the as-at year.
      histogramBeyond: 'Also dated after {year}, the year of the newest Ofcom file, and not drawn: {list}. These are counted in the total above and listed in the data table.',
      // Where the later years run past a handful, the rest are counted.
      histogramBeyondMore: 'and {count} more across {years} later years',
      // One sentence per chart on where its DRAWN events fall: visible under
      // the chart and the start of its accessible name.
      histogramSummary: 'Drawn here: {count} dated events from {first} to {last}; the busiest year is {peak}, with {peakCount}.',
      histogramSummaryNone: 'No dated events fall in the drawn years.',
      histogramBefore: '{count} dated before {year} are not drawn; the data table lists them.',
      // The chart of licence starts. Its note says what the date is and what it
      // leaves out; the labels on its notable years state arithmetic the chart
      // itself shows and never a cause, which the record does not hold.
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
      // In the pointer readout, for a field with no dates in the year pointed
      // at. Never a zero: the record holds dates, not a count of licences.
      pointNone: 'no dates',
      rowPick: 'Show {year} on the chart',
      rowPickTotals: 'Show the totals up to the end of {year}',
      compareName: '{label}, from {first} to {last}.',
      compareTable: 'Data table (all of these fields, every year with events)',
      // A chart for each series with start dates from before it opened.
      bySeriesLabel: 'Start dates from before a series opened',
      bySeriesNote: 'We know the opening month of only a few series. These are the ones with callsigns that have a start date from before it.',
      seriesStartsLabel: '{series} start dates, by year',
      seriesStartsTotal: '{count} callsigns with a start date',
      seriesStartsNote: 'Each callsign is counted once, at the earliest start or issue date in the Ofcom files we hold. The {series} series opened in {month}, and {count} of these dates are from before then. We read those as the start of an earlier licence, not the day the callsign was issued. Licences that had already ended are not here, so the earlier columns do not show how many licences started in those years.',
      seriesStartsName: '{label}, from {first} to {last}: {count} from before {month}, and {rest} from then on.',
      seriesStartsBefore: 'before {month}',
      seriesStartsAfter: '{month} or later',
      seriesStartsTable: 'Data table (every year with a start date)',
      rowsToCome: '{year} (to come)',
      rowsLater: 'Also stated, further ahead: {list}.',
      // The title over a kind's own chart, and the one-line note under it. A
      // kind with no title here is headed by its name (callsign.dates.kinds).
      kindTitles: {
        'licence-cancelled': 'Licences by the year they were cancelled',
        // Of the dates, not of reservations: see its note below.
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
      // The fold holding the same totals for every year: what the slider
      // shows one year at a time, readable in full with no script.
      cumulativeTable: 'Totals for every year, as a table',
      scrubberLabel: 'Choose a year',
      scrubberPrevious: '← Previous year',
      scrubberNext: 'Next year →',
      // The single aggregate announcement the scrubber’s status region makes
      // after a scrub settles – never one announcement per value node.
      scrubberAnnouncement: 'As at end of {year}: {starts} callsigns with a licence start on record, {reservations} with a reservation end date still to come.',
      // The column headings of the table of totals for every year.
      tableYear: 'Year end',
      tableStarts: 'Callsigns with a licence start on record',
      tableReservations: 'Callsigns with a reservation end date still to come',
      readoutAsAt: 'As at end of {year}',
      readoutStarts: '{count} {subject} a licence start or issue date on or before the last day of {year}. Each is counted once, at its earliest.',
      // Both of the count's tests: the end date itself, and the date of the
      // file giving it. It counts a callsign once a year, however many end
      // dates it has (computeTimeline), so it is of callsigns.
      readoutReservations: '{count} {subject} a reservation end date on or after the last day of {year}, in a file from no later than that day. This goes by the date alone, and is not a status.',
      // The readout's glance layer: a short label under each headline number,
      // a caption for the running-total chart, and a heading over each set of
      // bars. The exact wording of what the numbers count stays in the two
      // sentences above, which the readout keeps in its fold.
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
      // The folded mechanism explainer; see the on-this-day copy above for the
      // rationale for the non-caveat background bullets below.
      explainerLabel: 'How to read this page',
      explainerLead: 'Every figure is worked out from the dates in the Ofcom files we hold, and the figures for a chosen year name the files that its dates come from. The date of a file is kept apart from the dates in it. What to bear in mind:',
      explainerCarriedHistory: 'Carried licence history – an original start date is not always the day the callsign was issued. A letter of 22 December 2017 from Ofcom says of one list of re-issued callsigns that it is the start date of the licence each was re-issued under. We hold an opening month for three series – M7 from October 2018, M8 and M9 from October 2025 – and each has some callsigns with a date before it. Other series may have them too. The counts of callsigns with a licence start include them.',
      explainerIssuedDate: 'Left out – Ofcom’s lists from September 2026 also give an issued date for each licence version. Ofcom has not said what this date is, so nothing here counts it. A callsign’s own page can show it.',
      explainerUnparsedSeries: 'A visitor’s M/… form has no series that we can read from it. Special event callsigns (GB…) have no licence start or cancellation date in these files. Neither has a place in the figures by series, but each still has its own page. A few entries that we cannot read as a callsign are left out too.',
      empty: 'No entries. The Ofcom files we hold give no dated licensing events to place on a timeline – a statement about these holdings, not about history.',
      loadError: 'Could not load the timeline data. The framing and reading notes above are the complete record; the on-this-day calendar offers the same event time by calendar day.',
    },
  },
};

// Where a caveat's fuller explanation lives (issue #965). The engine's caveat
// vocabulary is authored in src/ci/state-at-t.ts; this maps a caveat id to the glossary term that explains
// the reading it invokes, so the folded explainer can offer the definition itself
// instead of a tracker reference. Deliberately PARTIAL – only a caveat whose
// concept has a published term appears, and a caveat with none simply renders its
// gloss. Kept OUT of V1_COPY because these are registry keys, not wording, so the
// claims-bar walk stays a walk over reader-facing prose; a guard in
// src/ci/reader-copy-references.test.ts rejects a key that is not a real caveat
// id or a value that is not a real glossary term.
/** @type {Readonly<Record<string, keyof typeof V1_COPY.glossary>>} */
export const CAVEAT_GLOSSARY_TERMS = {
  'earliest-surviving': 'earliestSurviving',
  'pre-1977': 'pre1977',
  'mass-episode-window': 'massUpdateEpisode',
  'vintages-disagree': 'flag',
};

// The source a caveat's own sentence names, by the caveat's id.
/** @type {Readonly<Record<string, { named: string, href: string } | undefined>>} */
export const CAVEAT_SOURCES = {
  'pre-1977': { named: 'OARC community wiki', href: OARC_WIKI },
};

// Every string value in the registry, flattened – the surface the claims-bar
// test walks.
/** @param {unknown} value @returns {string[]} */
export function collectCopyStrings(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(collectCopyStrings);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(collectCopyStrings);
  return [];
}

export const V1_COPY_STRINGS = [EVENT_TIME_GLOSS, ASSERTION_TIME_GLOSS, ...collectCopyStrings(V1_COPY)];
