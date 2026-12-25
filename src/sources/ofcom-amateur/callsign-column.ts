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

let referenceData: ReferenceData | undefined;

// The values decide, and a title only names what they show.
//
// A column is the callsign column where it is the ONE column holding any
// callsign-shaped value at all, and holds them in nearly every record
// (MINIMUM_SHARE_OF_RECORDS). Every column of every record is read, whatever
// the titles say. Where that column has a known title it is "identified by
// title"; where no column has one, "by values", which is worth telling a
// person.
//
// Refused:
// - Two or more columns holding a callsign-shaped value, however few. A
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
  const shapedIn = (column: string): number => records.reduce((n, record) => n + (isCallsignShaped(record[column] ?? '', reference) ? 1 : 0), 0);
  const shaped = headers.map(column => ({ column, count: shapedIn(column) })).filter(({ count }) => count > 0);
  const known = titled === undefined ? 'no column has a known title' : 'one column has a known title';

  if (shaped.length > 1) {
    throw new CallsignColumnUndetermined('several', `${known}, and ${shaped.length} columns hold values shaped like callsigns`);
  }
  const only = shaped.at(0);
  if (titled !== undefined && only?.column !== titled) {
    throw new CallsignColumnUndetermined(
      'none',
      `the column titled as the callsign column holds values shaped like callsigns in 0 of ${records.length} records` +
      (only === undefined ? '' : ', and one other column holds them'),
    );
  }
  if (only === undefined) {
    throw new CallsignColumnUndetermined('none', 'no column has a known title, and none holds values shaped like callsigns');
  }
  if (only.count < records.length * MINIMUM_SHARE_OF_RECORDS) {
    throw new CallsignColumnUndetermined(
      'none',
      `${known}, and the one column holding values shaped like callsigns does so for only ${only.count} of ${records.length} records`,
    );
  }
  return { column: only.column, identifiedBy: titled === undefined ? 'values' : 'title' };
}
