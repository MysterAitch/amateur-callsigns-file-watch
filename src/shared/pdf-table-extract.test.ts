import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { extractAvailableCallsignTable, extractClubCallsignTable } from './pdf-table-extract.ts';

// Self-check for the PDF-table extractor (issue #109 club-callsigns intake).
// Running the committed extractor over the committed disclosure PDF must
// reproduce the committed CSV extract byte-identically - the re-derivation gate.
// A PDF-extractOf extract is (rightly) excluded from the CSV shape-only audit,
// so THIS test is its fidelity guarantee, with the reconciliation arithmetic
// from the extraction's own accounting asserted as encoded assumptions. Test
// names follow Subject_Scenario_Outcome.

const ENTRY_DIR = path.resolve(import.meta.dirname, '..', '..', 'archive', 'foi', 'ofcom-2020-04-23--club-call-signs');
const PDF = path.join(ENTRY_DIR, 'copy-of-club-call-signs-23-04-20.pdf');
const CSV = path.join(ENTRY_DIR, 'club-callsigns.csv');

describe('pdf-table-extract — club-callsigns re-derivation gate', { tags: ['unit'] }, () => {
  const extraction = extractClubCallsignTable(fs.readFileSync(PDF));

  it('ExtractClubCallsignTable_OverCommittedPdf_ReproducesCommittedCsvByteIdentically', () => {
    // The committed CSV was written latin1; its content is pure ASCII, so a
    // utf8 read yields identical bytes to compare against the extraction string.
    const committed = fs.readFileSync(CSV, 'latin1');
    expect(extraction.csv).toBe(committed);
  });

  it('ExtractClubCallsignTable_RowAndTextOpTotals_MatchTheReconciliation', () => {
    // The reconciliation from findings.md: 2049 data rows; the text-show count
    // equals the TJ-operator count, and both reconcile to the rows
    // (1 header x 2 cells + 2037 full rows x 2 + 12 blank-key rows x 1 = 4088).
    expect(extraction.rows).toHaveLength(2049);
    expect(extraction.totalTJ).toBe(4088);
    expect(extraction.totalShows).toBe(4088);
    expect(extraction.headerPages).toEqual([1]);
  });

  it('ExtractClubCallsignTable_StatusBreakdown_MatchesThePerStatusCounts', () => {
    expect(extraction.statusCounts).toEqual({ Live: 1613, Surrendered: 258, Terminated: 178 });
    const total = Object.values(extraction.statusCounts).reduce((a, b) => a + b, 0);
    expect(total).toBe(2049);
  });

  it('ExtractClubCallsignTable_KnownAnomalies_AreSurfacedNotRepaired', () => {
    // 209 callsigns recur (per-licence-record listing, not a per-callsign
    // snapshot); 12 rows carry a status with an empty callsign cell; no column-1
    // token fails the ordinary callsign shape despite the header naming
    // T-numbers; every row assembled unambiguously.
    expect(extraction.duplicateCount).toBe(209);
    expect(extraction.blankKeyCount).toBe(12);
    expect(extraction.oddityCount).toBe(0);
    expect(extraction.ambiguousCount).toBe(0);
  });

  it('ExtractClubCallsignTable_Page1OpeningSequence_MatchesTheAnchor', () => {
    // The page-1 opening sequence (all Live) confirms the extraction landed on
    // the real first records rather than a mis-parse or a dropped continuation.
    expect(extraction.anchorPass).toBe(true);
    expect(extraction.rows.slice(0, 3).map(r => `${r.callsign}/${r.status}`)).toEqual(['M0NUK/Live', 'G3SKY/Live', 'M0SCL/Live']);
  });
});

// The September 2014 list of available M0 callsigns: a spreadsheet published as
// a PDF, whose page order is held in compressed objects.
describe('pdf-table-extract - available M0 callsigns', { tags: ['data-validity'] }, () => {
  const entry = path.resolve(import.meta.dirname, '..', '..', 'archive', 'foi', 'ofcom-268766677--available-m0-callsigns');
  const extraction = extractAvailableCallsignTable(
    fs.readFileSync(path.join(entry, '1-268766677_List_of_Available_M0_callsigns_spreadsheet.pdf')));

  it('AvailableCallsignTable_OverCommittedPdf_ReproducesTheCommittedCsvExactly', () => {
    expect(extraction.csv).toBe(fs.readFileSync(path.join(entry, 'raw-extract-list-of-available-m0-callsigns.csv'), 'utf8'));
  });

  it('AvailableCallsignTable_RowCount_MatchesTheNumberInOfcomsLetter', () => {
    expect(extraction.rows).toHaveLength(7459);
    expect(extraction.pages).toBe(93);
  });

  it('AvailableCallsignTable_RowsWhoseCallsignIsNotM0PlusItsReference_AreExactlyTwo', () => {
    const odd = extraction.rows.filter(([country, series, reference, value]) => value !== `${country}${series}${reference}`);
    // One has a lone letter for its callsign, the other a G3 callsign.
    expect(odd.map(([, , , value]) => value.replace(/[A-Z]{3}$/, '###'))).toEqual(['C', 'G3###']);
  });
});

describe('pdf-table-extract - constructed available lists', { tags: ['unit'] }, () => {
  const HEADING = ['Country', 'Current Series', 'Reference', 'Value', 'Type', 'Product', 'Status', 'Allocated Flag'];
  const row = (suffix: string): string[] => ['M', '0', suffix, `M0${suffix}`, 'Call Sign', 'Amateur Full Radio Licence', 'Available', 'N'];

  // A PDF holding each page's rows as text at a position, with its page tree in
  // a compressed object, as Acrobat writes it. Pages are numbered from object 10
  // and listed in `order`.
  function constructedPdf(pages: string[][][], order = pages.map((_, i) => i)): Buffer {
    const parts: Buffer[] = [Buffer.from('%PDF-1.5\n', 'latin1')];
    const stream = (id: number, dict: string, body: string): void => {
      parts.push(Buffer.from(`${id} 0 obj\n<<${dict}/Filter/FlateDecode>>stream\r\n`, 'latin1'),
        zlib.deflateSync(Buffer.from(body, 'latin1')), Buffer.from('\r\nendstream\nendobj\n', 'latin1'));
    };
    pages.forEach((rows, p) => {
      parts.push(Buffer.from(`${10 + p} 0 obj<</Contents ${100 + p} 0 R/Parent 2 0 R/Type/Page>>\nendobj\n`, 'latin1'));
      stream(100 + p, '', rows.flatMap((cells, r) => cells.map((cell, c) =>
        cell === '' ? '' : `BT\n11 0 0 11 ${50 + c * 90} ${1200 - r * 14} Tm\n(${cell})Tj\nET\n`)).join(''));
    });
    const inner = `<</Count ${pages.length}/Kids[${order.map(p => `${10 + p} 0 R`).join(' ')}]/Parent 2 0 R/Type/Pages>>`;
    const outer = `<</Count ${pages.length}/Kids[3 0 R]/Type/Pages>>`;
    const index = `2 0 3 ${outer.length + 1} `;
    stream(4, `/Type/ObjStm/N 2/First ${index.length}`, `${index}${outer} ${inner}`);
    return Buffer.concat(parts);
  }

  it('AvailableCallsignTable_OverTwoPages_ListsRowsInPageOrderNotStoredOrder', () => {
    const pdf = constructedPdf([[row('QQZ')], [HEADING, row('QQQ')]], [1, 0]);
    expect(extractAvailableCallsignTable(pdf).rows.map(r => r[3])).toEqual(['M0QQQ', 'M0QQZ']);
  });

  it('AvailableCallsignTable_WhenARowLacksACell_RefusesRatherThanShiftingTheRest', () => {
    const short = row('QQQ');
    short[2] = '';
    expect(() => extractAvailableCallsignTable(constructedPdf([[HEADING, short]]))).toThrow(/page 1, row 2: 7 cells/);
  });

  it('AvailableCallsignTable_WhenTheHeadingHasChanged_Refuses', () => {
    const changed = HEADING.map(h => (h === 'Status' ? 'State' : h));
    expect(() => extractAvailableCallsignTable(constructedPdf([[changed, row('QQQ')]]))).toThrow(/heading/);
  });

  it('AvailableCallsignTable_WhenTheFileHasNoPageTree_Refuses', () => {
    expect(() => extractAvailableCallsignTable(Buffer.from('%PDF-1.5\n', 'latin1'))).toThrow(/page tree/);
  });
});
