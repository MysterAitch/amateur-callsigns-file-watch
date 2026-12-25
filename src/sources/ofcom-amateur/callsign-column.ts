import { loadReferenceData, parseCallsign, type ReferenceData } from './components.ts';
import { callsignColumnsByTitle } from './normalise.ts';

// Which column of a publication holds the callsigns.
//
// Records are sorted, matched between publications, and counted on this column,
// so a wrong answer is silent: taking the first column for it once reported
// 158,318 records removed and 6 added for a file that had only had two columns
// swapped. So the column is determined or the publication is refused. It is
// never taken by position, and where two columns could each be it, neither is
// preferred.

export interface CallsignColumn {
  // The header as the file spells it, so records can be read through it.
  column: string;
  // 'values' means no title was recognised: worth telling a person, because
  // the publication's shape is then new.
  identifiedBy: 'title' | 'values';
}

// No callsign column could be determined ('none'), or more than one could
// ('several'). The message carries counts and none of the publisher's text:
// it is shown on a phone and written to a log.
export class CallsignColumnUndetermined extends Error {
  readonly reason: 'none' | 'several';

  constructor(reason: 'none' | 'several', detail: string) {
    super(`The callsign column could not be determined: ${detail}.`);
    this.name = 'CallsignColumnUndetermined';
    this.reason = reason;
  }
}

// A column is taken for the callsign column only where at least this share of
// ALL records hold a callsign-shaped value in it, titled or not. Measured on
// 2026-12-24 over the ten archived publications that have a raw.csv: the real
// callsign column is callsign-shaped in 99.977% to 100% of records (the rest
// are the publisher's own defects, a handful per file), and no other column
// holds one such value. 99% is below every real file and far above anything
// else seen. Lower it only on a real publication that a person agrees was
// plain and that this refused.
const MINIMUM_SHARE_OF_RECORDS = 0.99;

// "Shaped like a callsign" is the repository's one callsign parser reaching any
// reading other than "unparseable". It errs towards refusal: the parser reads
// anything beginning "GB" as a special-event callsign, so a column of country
// codes would count as a second callsign column and stop the run.
function isCallsignShaped(value: string, reference: ReferenceData): boolean {
  if (value.trim() === '') return false;
  const { parseStatus } = parseCallsign(value, '', reference);
  return parseStatus === 'parsed' || parseStatus === 'visitor' || parseStatus === 'special-event';
}

// Any callsign as the world writes them, not only the UK's: one or two
// characters of prefix (at most one a digit), a digit, then up to four more
// ending in a letter. DL1ABC, W1AW, and 2E0XYZ all fit.
const ANY_CALLSIGN = /^(?:[A-Z]{1,2}|[0-9][A-Z]|[A-Z][0-9])[0-9][0-9A-Z]{0,3}[A-Z]$/;

// Whether a value CONTAINS something that looks like a callsign. Deliberately
// looser than isCallsignShaped, and asked of every column, because the two
// questions differ: the column records are matched on must hold well-formed
// callsigns, while a second column of callsigns is a second column of
// callsigns however it writes them. Asked the strict question, a column filled
// in every record with callsigns carrying a "/P", brackets, quote characters, a
// list of several, or a foreign prefix answered "no" every time, and the file
// was archived as an ordinary publication with one column added.
//
// So: the whole value read strictly, or any run of letters and digits within
// it that reads strictly or fits ANY_CALLSIGN.
//
// What this costs is refusals of files that hold no second column of
// callsigns. Free text can hold a token of that shape - "H2O", "B2B", the
// first half of some postcodes - and the strict reading ignores spaces, so a
// phrase, a short code, or a label that begins with a prefix can read as one
// callsign whole. One such value in one record refuses the publication.
// publication-diff.corpus.test.ts holds the count at zero for every other
// column of every archived file.
export function holdsSomethingLikeACallsign(value: string, reference: ReferenceData): boolean {
  if (value.trim() === '') return false;
  if (isCallsignShaped(value, reference)) return true;
  return value.toUpperCase().split(/[^0-9A-Z]+/).some(token =>
    /[0-9]/.test(token) && /[A-Z]/.test(token) && (ANY_CALLSIGN.test(token) || isCallsignShaped(token, reference)));
}

let referenceData: ReferenceData | undefined;

// The values decide, and a title only names what they show.
//
// A column is the callsign column where it is the ONE column holding anything
// like a callsign at all (holdsSomethingLikeACallsign), and holds well-formed
// ones (isCallsignShaped) in nearly every record (MINIMUM_SHARE_OF_RECORDS).
// Every column of every record is read, whatever the titles say. Where that
// column has a known title it is "identified by title"; where no column has
// one, "by values", which is worth telling a person.
//
// Refused:
// - Two or more columns holding anything like a callsign, however few. A
//   "previous callsign" column filled for one record in a hundred is populated
//   by callsigns all the same, and nothing here can say which is the key. The
//   threshold is a single value because no other column of any archived file
//   holds one (publication-diff.corpus.test.ts holds that margin on the files
//   themselves); loosen it on a real publication that a person agrees was
//   plain and that this refused.
// - Two or more known titles, including one title carried by two columns.
//   Read into records, columns of one name collapse into the last, so that
//   case shows only in `publishedHeader`: the header row as the file has it,
//   which intake passes. Without it, such a file is seen as its last column of
//   that name.
// - A known title on a column that is not the one the values point to. A
//   title is the publisher's claim, and records are matched on values.
//
// Each of the last three was once accepted on the title alone, with no value
// read: a file with a known title beside a new column of callsigns was
// archived as an ordinary publication; a titled column of licence classes
// beside the real callsigns gave 1 added and 4 removed for four unchanged
// records; and two columns both titled as the callsign column gave 4 added and
// 4 removed.
export function resolveCallsignColumn(
  headers: readonly string[],
  records: ReadonlyArray<Record<string, string>>,
  publishedHeader: readonly string[] = headers,
): CallsignColumn {
  const titledAsPublished = callsignColumnsByTitle(publishedHeader).length;
  if (titledAsPublished > 1) {
    throw new CallsignColumnUndetermined('several', `${titledAsPublished} columns have a title known to mean callsign, and nothing says which is the key`);
  }
  const [titled] = callsignColumnsByTitle(headers);

  referenceData ??= loadReferenceData();
  const reference = referenceData;
  const count = (column: string, holds: (value: string) => boolean): number =>
    records.reduce((n, record) => n + (holds(record[column] ?? '') ? 1 : 0), 0);
  const holding = headers.filter(column => count(column, value => holdsSomethingLikeACallsign(value, reference)) > 0);
  const known = titled === undefined ? 'no column has a known title' : 'one column has a known title';

  if (holding.length > 1) {
    throw new CallsignColumnUndetermined('several', `${known}, and ${holding.length} columns hold values shaped like callsigns`);
  }
  const only = holding.at(0);
  if (titled !== undefined && only !== titled) {
    throw new CallsignColumnUndetermined(
      'none',
      `the column titled as the callsign column holds values shaped like callsigns in 0 of ${records.length} records` +
      (only === undefined ? '' : ', and one other column holds them'),
    );
  }
  if (only === undefined) {
    throw new CallsignColumnUndetermined('none', 'no column has a known title, and none holds values shaped like callsigns');
  }
  const wellFormed = count(only, value => isCallsignShaped(value, reference));
  if (wellFormed < records.length * MINIMUM_SHARE_OF_RECORDS) {
    throw new CallsignColumnUndetermined(
      'none',
      `${known}, and the one column holding values shaped like callsigns holds well-formed ones in only ${wellFormed} of ${records.length} records`,
    );
  }
  return { column: only, identifiedBy: titled === undefined ? 'values' : 'title' };
}
