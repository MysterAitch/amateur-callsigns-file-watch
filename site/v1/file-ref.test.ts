// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { carryCallsign, fileRefFinder, fileRefNode, fileRefOf, incompleteNote, shortDate } from './file-ref.js';
import { defaultFoiDir, listFoiEntryKeys, readFoiEntryMeta } from '../../src/shared/foi-archive.ts';
import { listArchiveKeys } from '../../src/shared/archive.ts';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

const published = { lane: 'open-data', entry: '2026-12-24', vintage: '2026-12-24', title: 'Ofcom open data, 2026-12-24', intendedComplete: true, scopeNotes: '', coverageNote: '' };
const onRequest = { lane: 'foi', entry: 'ofcom-1--allocated-and-reserved', vintage: '2022-03-07', title: 'List of allocated and reserved amateur radio callsigns (Ofcom FOI 01420046)', intendedComplete: true, scopeNotes: '', coverageNote: '' };

/** @param {string | HTMLElement} node */
const asElement = (node: string | HTMLElement): HTMLElement => {
  if (typeof node === 'string') throw new Error(`expected a reference, got the plain words "${node}"`);
  return node;
};
const text = (root: HTMLElement, selector: string) => root.querySelector(selector)?.textContent ?? null;

describe('a reference to a file held', { tags: ['ui'] }, () => {
  it('FileReference_ForAPublishedList_IsATagOfItsKindAndDateThatLinksToItsPage', () => {
    const node = asElement(fileRefNode('Ofcom open data, 2026-12-24', fileRefOf(published)));
    const tag = node.querySelector('a.fileref');
    expect(tag?.getAttribute('href')).toBe('file-open-data-2026-12-24.html');
    expect(text(node, '.fileref-kind')).toBe('Ofcom open data');
    expect(text(node, '.fileref-date')).toBe('24 Dec 2026');
    // A published list is named by its date alone: it has no title to show.
    expect(node.querySelector('.fileref-title')).toBeNull();
  });

  it('FileReference_ForAReleaseOnRequest_ShowsItsTitleWithoutTheTrailingReferenceBetweenKindAndDate', () => {
    const node = asElement(fileRefNode('whatever the page called it', fileRefOf(onRequest)));
    expect(node.querySelector('a.fileref')?.getAttribute('href')).toBe('file-foi-ofcom-1--allocated-and-reserved.html');
    expect(text(node, '.fileref-kind')).toBe('FOI');
    expect(text(node, '.fileref-title')).toBe('List of allocated and reserved amateur radio callsigns');
    expect(text(node, '.fileref-date')).toBe('7 Mar 2022');
    expect([...(node.querySelector('a.fileref')?.children ?? [])].map((c) => c.className)).toEqual(['fileref-kind', 'fileref-title', 'fileref-date']);
  });

  it('FileReference_WhenItsDetailIsOpened_GivesTheWholeTitleTheKindInWordsAndALinkToThePage', () => {
    const node = asElement(fileRefNode('x', fileRefOf(onRequest)));
    const about = node.querySelector('details.term.cue');
    expect(about?.querySelector('summary')?.getAttribute('aria-label')).toBe('About this file');
    const pop = about?.querySelector('.pop');
    expect(pop?.textContent).toContain('List of allocated and reserved amateur radio callsigns (Ofcom FOI 01420046)');
    expect(pop?.textContent).toContain('Released on request (Freedom of Information)');
    expect(pop?.textContent).toContain('7 Mar 2022');
    expect(pop?.querySelector('a')?.getAttribute('href')).toBe('file-foi-ofcom-1--allocated-and-reserved.html');
    // The detail sits beside the link, never inside it.
    expect(node.querySelector('a.fileref details')).toBeNull();
  });

  it('FileReference_ForAFileDatedToAMonthOrNotAtAll_SaysTheMonthOrThatTheDateIsNotKnown', () => {
    expect(shortDate('2019-08-12')).toBe('12 Aug 2019');
    expect(shortDate('2016-09')).toBe('Sep 2016');
    expect(shortDate('2025-05-27')).toBe('27 May 2025');
    expect(shortDate(null)).toBeNull();
    expect(shortDate('some time in 2016')).toBeNull();
    const undated = asElement(fileRefNode('x', fileRefOf({ ...onRequest, vintage: null })));
    expect(text(undated, '.fileref-date')).toBe('date not known');
  });

  it('FileReference_ForAFileKnownToBeIncomplete_CarriesAWarningAndSaysHowInTheFilesPagesWords', () => {
    const publishedAsAPart = { ...published, intendedComplete: false, scopeNotes: 'Published as 1,074 rows.' };
    const partial = asElement(fileRefNode('x', fileRefOf(publishedAsAPart)));
    expect(partial.querySelector('.fileref-warn')?.getAttribute('aria-label')).toBe('Known to be incomplete');
    expect(text(partial, '.fileref-doubt')).toBe('Incomplete: published as a partial list.');

    const omits = asElement(fileRefNode('x', fileRefOf({ ...published, coverageNote: 'This vintage omits every record with a blank product.' })));
    expect(omits.querySelector('.fileref-warn')).not.toBeNull();
    expect(text(omits, '.fileref-doubt')).toBe('Incomplete: leaves out records it should hold.');
    // The archive's own notes on a file are written for whoever keeps it.
    expect(partial.textContent).not.toContain('1,074 rows');
    expect(omits.textContent).not.toContain('vintage');
  });

  it('IncompleteNote_ForEachWayAFileCanFallShort_GivesOneAnswerAFile', () => {
    const partial = 'Incomplete: published as a partial list.';
    expect(incompleteNote({ intendedComplete: false, coverageNote: '' })).toBe(partial);
    expect(incompleteNote({ intendedComplete: true, coverageNote: 'Leaves some out.' })).toBe('Incomplete: leaves out records it should hold.');
    // A list published as a part is not also faulted for what a part leaves out.
    expect(incompleteNote({ intendedComplete: false, coverageNote: 'Leaves some out.', leavesOut: { what: 'some' } })).toBe(partial);
    expect(incompleteNote({ intendedComplete: true, coverageNote: '' })).toBeNull();
    // Not known either way is not known to be incomplete.
    expect(incompleteNote({ intendedComplete: null })).toBeNull();
    expect(incompleteNote({})).toBeNull();
  });

  it('IncompleteNote_ForAPartOfTheRegisterReleasedOnRequest_SaysWhichPart', () => {
    // Nobody published it, and the archive gives the part as a phrase for the pages.
    expect(incompleteNote({ lane: 'foi', intendedComplete: false, scopeNotes: 'Allocated callsigns only' })).toBe('Incomplete: Allocated callsigns only.');
    // With no phrase, or one that is not text, it is still said to be a part.
    for (const scopeNotes of [undefined, '', 7]) expect(incompleteNote({ lane: 'foi', intendedComplete: false, scopeNotes })).toBe('Incomplete: released as a partial list.');
    // A published list's own notes are for whoever keeps the archive.
    expect(incompleteNote({ lane: 'open-data', intendedComplete: false, scopeNotes: 'A long note.' })).toBe('Incomplete: published as a partial list.');
    // Covering all it set out to is not a shortfall, whatever is noted.
    expect(incompleteNote({ lane: 'foi', intendedComplete: true, scopeNotes: 'Everything' })).toBeNull();
  });

  it('IncompleteNote_WhereWhatIsLeftOutIsRecorded_SaysWhat', () => {
    const list = { ...published, coverageNote: 'For the archive.', leavesOut: { what: 'callsigns with a Z in them, except Allocated ones', letter: 'Z' } };
    expect(incompleteNote(list)).toBe('Incomplete: leaves out callsigns with a Z in them, except Allocated ones.');
    expect(text(asElement(fileRefNode('x', fileRefOf(list))), '.fileref-doubt')).toBe('Incomplete: leaves out callsigns with a Z in them, except Allocated ones.');
    // A phrase with no recorded gap behind it, or one that is not text, says nothing.
    expect(incompleteNote({ ...list, coverageNote: '' })).toBeNull();
    expect(incompleteNote({ ...list, leavesOut: { what: 7 } })).toBe('Incomplete: leaves out records it should hold.');
  });

  it('FileReference_ForAFileNotKnownToBeIncomplete_CarriesNoWarning', () => {
    expect(asElement(fileRefNode('x', fileRefOf(published))).querySelector('.fileref-warn')).toBeNull();
    // A note about scope on a file meant to be complete is not a warning.
    const noted = { ...published, scopeNotes: 'Consistent with the full register.' };
    expect(asElement(fileRefNode('x', fileRefOf(noted))).querySelector('.fileref-warn')).toBeNull();
  });

  it('FileReference_ForAFileWithNoPageHere_IsItsNameInPlainWords', () => {
    expect(fileRefOf({ ...published, entry: '../elsewhere' })).toBeNull();
    expect(fileRefOf({ title: 'A file with no lane' })).toBeNull();
    expect(fileRefNode('A file with no page', null)).toBe('A file with no page');
    expect(fileRefNode('A file with no page', undefined)).toBe('A file with no page');
  });

  it('FileReference_OnACallsignsPage_CarriesTheCallsignToTheFilesPage', () => {
    // The file's page then says what the file records for that callsign.
    const hrefs = (callsign?: string): (string | null)[] => {
      const page = document.createElement('div');
      page.append(fileRefNode('x', fileRefOf(published)));
      // A link on the page that is not a reference to a file is left alone.
      page.insertAdjacentHTML('beforeend', '<a class="other" href="glossary.html">Glossary</a>');
      if (callsign !== undefined) carryCallsign(page, callsign);
      expect(page.querySelector('a.other')?.getAttribute('href')).toBe('glossary.html');
      return [...page.querySelectorAll('.fileref-wrap a')].map((a) => a.getAttribute('href'));
    };
    // Both ways in: the tag itself, and the link in its detail.
    expect(hrefs('M7TEE')).toEqual(['file-open-data-2026-12-24.html?c=M7TEE', 'file-open-data-2026-12-24.html?c=M7TEE']);
    // A slash is part of some callsigns, and is escaped in an address.
    expect(hrefs('M/9A2PIZ/P')).toEqual(['file-open-data-2026-12-24.html?c=M%2F9A2PIZ%2FP', 'file-open-data-2026-12-24.html?c=M%2F9A2PIZ%2FP']);
    // Named from somewhere that is not a callsign's page, the link is bare.
    expect(hrefs()).toEqual(['file-open-data-2026-12-24.html', 'file-open-data-2026-12-24.html']);
  });

  it('FileReference_WhoseAddressAlreadyPointsWithinAPage_IsLeftAlone', () => {
    // After a "#" the callsign would be part of the place in the page, and
    // the file's page would never see it.
    const page = document.createElement('div');
    page.append(fileRefNode('x', fileRefOf(published)));
    page.querySelector('a.fileref')?.setAttribute('href', 'file-open-data-2026-12-24.html#get');
    carryCallsign(page, 'M7TEE');
    expect(page.querySelector('a.fileref')?.getAttribute('href')).toBe('file-open-data-2026-12-24.html#get');
  });

  it('FileReference_WhenTheCallsignIsCarriedTwice_NamesItOnce', () => {
    const page = document.createElement('div');
    page.append(fileRefNode('x', fileRefOf(published)));
    carryCallsign(page, 'M7TEE');
    carryCallsign(page, 'M7TEE');
    expect(page.querySelector('a.fileref')?.getAttribute('href')).toBe('file-open-data-2026-12-24.html?c=M7TEE');
  });

  it('EveryReleaseArchived_ShownAsATag_ReadsApartFromEveryOtherRelease', () => {
    // Over the real archive: two releases with different pages whose tags
    // read the same could not be told apart without opening them. A new
    // release that repeats another's title and date fails here.
    //
    // Two pairs already do, and are named below so that a third is noticed.
    // Neither pair can meet on a page today: measured on 26 December 2026,
    // the list of files held has one release of the first pair and neither
    // of the second (a request Ofcom answered with no data has no files).
    // If a release named here gains files, its pair needs telling apart.
    const ALIKE = [
      ['onRequest | List of ALL Amateur radio callsigns | Sep 2016', ['file-foi-ofcom-337399--all-callsigns-published-copy.html', 'file-foi-wdtk-356636--all-callsigns-plus-forbidden.html']],
      ['onRequest | Amateur Radio available call signs | ', ['file-foi-ofcom-518689--suffix-availability-not-held.html', 'file-foi-ofcom-632469--suffix-availability-not-held.html']],
    ];
    const onRequestRefs = listFoiEntryKeys().map((key) => {
      const meta = readFoiEntryMeta(defaultFoiDir(), key);
      return fileRefOf({ lane: 'foi', entry: key, title: meta.title, vintage: meta.dataVintage ?? null });
    });
    const publishedRefs = listArchiveKeys().map((key) => fileRefOf({ lane: 'open-data', entry: key, title: `Ofcom open data, ${key}`, vintage: key }));
    const refs = assertNonEmpty([...onRequestRefs, ...publishedRefs], 'archived releases');
    // Every archived release makes a page name, so every one has a tag.
    expect(refs.filter((ref) => ref === null)).toEqual([]);
    const pagesByTag = new Map<string, string[]>();
    for (const ref of refs) {
      if (ref === null) continue;
      const tag = `${ref.kind} | ${ref.title ?? ''} | ${ref.date ?? ''}`;
      pagesByTag.set(tag, [...(pagesByTag.get(tag) ?? []), ref.page]);
    }
    expect([...pagesByTag.entries()].filter(([, pages]) => pages.length > 1)).toEqual(ALIKE);
  });

  it('FileReference_ForAFileTheEventDataNamesInItsOwnLaneWord_IsTheReleaseTheListOfFilesHolds', () => {
    const find = fileRefFinder([published, onRequest]);
    expect(find({ lane: 'opendata', key: '2026-12-24' })?.page).toBe('file-open-data-2026-12-24.html');
    expect(find({ lane: 'opendata', key: '2026-12-24' })?.kind).toBe('published');
    expect(find({ lane: 'foi', key: 'ofcom-1--allocated-and-reserved' })?.title).toBe('List of allocated and reserved amateur radio callsigns');
    expect(find({ lane: 'opendata', key: '2001-01-01' })).toBeNull();
    expect(find({ lane: 'foi', key: '2026-12-24' })).toBeNull();
  });
});
