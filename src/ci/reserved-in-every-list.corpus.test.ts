import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { V1_COPY } from '../../site/v1/copy.js';
import { parseSourceFileName } from '../shared/archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { readSourceText } from '../shared/source-text.ts';
import type { ArchiveMeta } from '../shared/utils.ts';
import { observeEntryHeader } from '../sources/ofcom-amateur/detect-variant.ts';
import { mappingForVariant, rawColumnForCanonical } from '../sources/ofcom-amateur/normalise.ts';

// The glossary says how many callsigns have been Reserved in every one of a set of
// Ofcom's lists. The lists are named here, so that a new one neither changes the
// figure nor leaves it unchecked. They are read from the files committed, whose
// bytes do not change.

type List = ReadonlyMap<string, ReadonlySet<string>>;

function listOf(rows: readonly (readonly [callsign: string, status: string])[]): List {
  const list = new Map<string, Set<string>>();
  for (const [written, status] of rows) {
    const callsign = written.toUpperCase().replace(/[^A-Z0-9/]/g, '');
    if (callsign !== '') list.set(callsign, (list.get(callsign) ?? new Set()).add(status.trim()));
  }
  return list;
}

/** The callsigns whose only status is Reserved in the first list, and how many of them that is also true of in every later one. */
function reservedInEvery([first, ...later]: readonly List[]): { first: number; every: number } {
  if (first === undefined) throw new Error('no lists to compare');
  const only = (list: List, callsign: string): boolean => list.get(callsign)?.size === 1 && list.get(callsign)?.has('Reserved') === true;
  const reserved = [...first.keys()].filter(callsign => only(first, callsign));
  return { first: reserved.length, every: reserved.filter(callsign => later.every(list => only(list, callsign))).length };
}

const STATUSES = ['Reserved', 'Available', 'Allocated'] as const;
type Became = Record<(typeof STATUSES)[number] | 'other', number>;

/** Of the callsigns that are only Allocated in one list and only Reserved in the next, the status each later list gives them. */
function whatBecameOf(allocated: List, reserved: List, later: readonly List[]): { went: number; became: Became[] } {
  const statusIn = (list: List, callsign: string): keyof Became => {
    const given = list.get(callsign);
    return given?.size === 1 ? STATUSES.find(status => given.has(status)) ?? 'other' : 'other';
  };
  const went = [...reserved.keys()].filter(callsign => statusIn(allocated, callsign) === 'Allocated' && statusIn(reserved, callsign) === 'Reserved');
  return {
    went: went.length,
    became: later.map(list => {
      const became: Became = { Reserved: 0, Available: 0, Allocated: 0, other: 0 };
      for (const callsign of went) became[statusIn(list, callsign)] += 1;
      return became;
    }),
  };
}

function readRows(text: string, callsignColumn: string, statusColumn: string): List {
  const records = parse(text, { columns: true, skip_empty_lines: true, bom: true }) as Record<string, string | undefined>[];
  return listOf(records.map(record => {
    const callsign = record[callsignColumn];
    const status = record[statusColumn];
    if (callsign === undefined || status === undefined) throw new Error(`no ${callsignColumn} or ${statusColumn} column`);
    return [callsign, status] as const;
  }));
}

const foiList = (file: string): List => readRows(fs.readFileSync(path.join('archive/foi', file), 'utf8'), 'callsign', 'status');

function openDataList(key: string): List {
  const dir = path.join('archive', key);
  const meta = parseJsonObject(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'), key) as ArchiveMeta;
  const { variant } = observeEntryHeader(dir, { files: meta.files });
  const mapping = variant === undefined ? undefined : mappingForVariant(variant);
  if (mapping === undefined) throw new Error(`${key} has columns nobody has described`);
  const callsign = rawColumnForCanonical(mapping, 'callsign');
  const status = rawColumnForCanonical(mapping, 'status');
  if (callsign === undefined || status === undefined) throw new Error(`${key} has no callsign or status column`);
  return readRows(readSourceText(path.join(dir, parseSourceFileName(meta))), callsign, status);
}

const NINE_LISTS_READ_IN = 120_000;
let read: List[] | undefined;
const nineLists = (): List[] => read ??= [
  foiList('ofcom-2016-09-20--callsign-database--all-callsigns/normalised--sheet-1-sheet1.csv'),
  foiList('ofcom-2017-07-13--all-callsigns/normalised--amateur-call-signs-for-foi-request-13-jul-17.csv'),
  foiList('wdtk-596532--allocated-reserved-forbidden/normalised--sheet-1-all-callsigns-on-record.csv'),
  foiList('ofcom-2021-01--all-callsigns/normalised--sheet-1-callsigns.csv'),
  ...['2022-05-30', '2023-02-20', '2025-04-08', '2025-11-11', '2026-09-22'].map(openDataList),
];

describe('callsigns Reserved in every list compared', { tags: ['data-validity'] }, () => {
  it('ReservedInEveryList_OverListsWithAKnownAnswer_CountsOnlyThoseReservedThroughout', () => {
    const first = listOf([['M7AAA', 'Reserved'], ['M7AAB', 'Reserved'], ['M7AAC', 'Reserved'], ['M7AAD', 'Reserved'], ['M7AAD', 'Allocated'], ['M7AAE', 'Allocated']]);
    const second = listOf([['m7 aaa', 'Reserved'], ['M7AAB', 'Allocated'], ['M7AAC', 'Reserved'], ['M7AAE', 'Reserved']]);
    const third = listOf([['M7AAA', 'Reserved'], ['M7AAB', 'Reserved'], ['M7AAE', 'Reserved']]);
    // AAB was allocated in between, AAC is missing from the third, AAD has two
    // statuses in the first, and AAE was not Reserved in it.
    expect(reservedInEvery([first, second, third])).toEqual({ first: 3, every: 1 });
  });

  it('AllocatedThenReserved_OverListsWithAKnownAnswer_CountsWhatEachLaterListSays', () => {
    const before = listOf([['M7AAA', 'Allocated'], ['M7AAB', 'Allocated'], ['M7AAC', 'Allocated'], ['M7AAD', 'Allocated'], ['M7AAE', 'Reserved'], ['M7AAF', 'Allocated'], ['M7AAF', 'Reserved'], ['M7AAG', 'Allocated']]);
    const after = listOf([['M7AAA', 'Reserved'], ['M7AAB', 'Reserved'], ['M7AAC', 'Reserved'], ['M7AAD', 'Reserved'], ['M7AAE', 'Reserved'], ['M7AAF', 'Reserved'], ['M7AAG', 'Allocated']]);
    const third = listOf([['m7 aaa', 'Reserved'], ['M7AAB', 'Available'], ['M7AAC', 'Reserved'], ['M7AAC', 'Allocated'], ['M7AAE', 'Reserved'], ['M7AAG', 'Reserved']]);
    const fourth = listOf([['M7AAA', 'Reserved'], ['M7AAB', 'Allocated'], ['M7AAC', 'Reserved'], ['M7AAD', 'Reserved']]);
    // A to D went from Allocated to Reserved. E was Reserved already, F had two
    // statuses to begin with, and G went later. In the third list C has two
    // statuses and D is missing, and both are Reserved again in the fourth.
    expect(whatBecameOf(before, after, [third, fourth])).toEqual({
      went: 4,
      became: [
        { Reserved: 1, Available: 1, Allocated: 0, other: 2 },
        { Reserved: 3, Available: 0, Allocated: 1, other: 0 },
      ],
    });
  });

  it('GlossaryReserved_ItsCountsOverTheNineListsItSpeaksOf_AreWhatThoseListsHold', () => {
    const lists = nineLists();
    const { first, every } = reservedInEvery(lists);
    const said = V1_COPY.glossary.statusReserved.more;
    expect(said).toContain(`Of the ${first.toLocaleString('en-GB')} callsigns that a list dated 20 September 2016 gives as Reserved, ${every.toLocaleString('en-GB')} are also Reserved in each of eight later lists we compared, the last dated 22 September 2026`);
    expect(lists).toHaveLength(9);
    // The popover says "most of those", without the figures.
    expect(V1_COPY.glossary.statusReserved.def).toContain('most of those listed as Reserved in September 2016 are also Reserved in every later list we compared, up to September 2026');
    expect(every / first).toBeGreaterThan(0.5);
  }, NINE_LISTS_READ_IN);

  it('HypothesisRegister_WhatBecameOfCallsignsThatWentToReserved_IsWhatTheListsHold', () => {
    const entry = fs.readFileSync('docs/hypothesis-register.md', 'utf8').replace(/\s+/g, ' ');
    const lists = nineLists();
    const groups = lists.slice(1, -1).map((reserved, i) => {
      const { went, became } = whatBecameOf(lists[i], reserved, lists.slice(i + 2));
      return { went, atTheEnd: became[became.length - 1] };
    });
    const said = (n: number): string => n.toLocaleString('en-GB');

    const [first] = groups;
    expect(entry).toContain(`Of the ${said(first.went)} callsigns that are Allocated in the list of 20 September 2016 and Reserved in that of 13 July 2017, ${said(first.atTheEnd.Reserved)} are Reserved in the list of 22 September 2026, ${said(first.atTheEnd.Available)} are Available, and ${said(first.atTheEnd.Allocated)} are Allocated`);

    // The groups that were already Reserved on 20 February 2023 or before.
    const older = groups.slice(0, 5);
    const least = Math.min(...older.map(({ went, atTheEnd }) => atTheEnd.Reserved / went));
    expect(entry).toContain(`at least ${Math.floor(least * 100)}% of each group are Reserved in the list of 22 September 2026`);

    const quick = groups[5];
    expect(entry).toContain(`Of the ${said(quick.went)} that are Allocated on 8 April 2025 and Reserved on 11 November 2025, ${said(quick.atTheEnd.Allocated)} are Allocated again on 22 September 2026`);
  }, NINE_LISTS_READ_IN);
});
