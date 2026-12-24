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

// A column is taken for the callsign column by its values only where at least
// this share of ALL records hold a callsign-shaped value in it. Measured on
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

// First by title, then by values.
//
// One recognised title settles it and no value is read: that is the bound of
// the value check, and it is what every archived publication takes. Two
// recognised titles are refused.
//
// With no recognised title, a column is accepted only where it is the ONE
// column holding any callsign-shaped value at all, and holds them in nearly
// every record. A second column with even one such value is refused: a
// "previous callsign" column filled for a few records is populated by callsigns
// all the same, and nothing here can say which of the two is the key. Strict on
// purpose, since no archived file has a stray one; loosen on evidence.
export function resolveCallsignColumn(headers: readonly string[], records: ReadonlyArray<Record<string, string>>): CallsignColumn {
  const titled = callsignColumnsByTitle(headers);
  if (titled.length === 1) return { column: titled[0], identifiedBy: 'title' };
  if (titled.length > 1) {
    throw new CallsignColumnUndetermined('several', `${titled.length} columns have a title known to mean callsign, and nothing says which is the key`);
  }

  referenceData ??= loadReferenceData();
  const reference = referenceData;
  const shaped = headers
    .map(column => ({ column, count: records.reduce((n, record) => n + (isCallsignShaped(record[column] ?? '', reference) ? 1 : 0), 0) }))
    .filter(({ count }) => count > 0);

  if (shaped.length > 1) {
    throw new CallsignColumnUndetermined('several', `no column has a known title, and ${shaped.length} columns hold values shaped like callsigns`);
  }
  if (shaped.length === 0) {
    throw new CallsignColumnUndetermined('none', 'no column has a known title, and none holds values shaped like callsigns');
  }
  const [only] = shaped;
  if (only.count < records.length * MINIMUM_SHARE_OF_RECORDS) {
    throw new CallsignColumnUndetermined(
      'none',
      `no column has a known title, and the one column holding values shaped like callsigns does so for only ${only.count} of ${records.length} records`,
    );
  }
  return { column: only.column, identifiedBy: 'values' };
}
