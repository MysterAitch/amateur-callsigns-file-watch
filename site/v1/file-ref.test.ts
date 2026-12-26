// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { fileRefFinder, fileRefNode, fileRefOf, shortDate } from './file-ref.js';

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

  it('FileReference_ForAFileKnownToBeIncomplete_CarriesAWarningAndSaysWhyInItsDetail', () => {
    const partial = asElement(fileRefNode('x', fileRefOf({ ...published, intendedComplete: false, scopeNotes: 'Published as 1,074 rows.' })));
    expect(partial.querySelector('.fileref-warn')?.getAttribute('aria-label')).toBe('Known to be incomplete');
    expect(partial.querySelector('.pop')?.textContent).toContain('Published as 1,074 rows.');

    const omits = asElement(fileRefNode('x', fileRefOf({ ...published, coverageNote: 'Leaves out every record with a blank product.' })));
    expect(omits.querySelector('.fileref-warn')).not.toBeNull();
    expect(omits.querySelector('.pop')?.textContent).toContain('Leaves out every record with a blank product.');
  });

  it('FileReference_ForAFileNotKnownToBeIncomplete_CarriesNoWarning', () => {
    expect(asElement(fileRefNode('x', fileRefOf(published))).querySelector('.fileref-warn')).toBeNull();
    // A note about scope on a file meant to be complete is not a warning.
    expect(asElement(fileRefNode('x', fileRefOf({ ...published, scopeNotes: 'Consistent with the full register.' }))).querySelector('.fileref-warn')).toBeNull();
  });

  it('FileReference_ForAFileWithNoPageHere_IsItsNameInPlainWords', () => {
    expect(fileRefOf({ ...published, entry: '../elsewhere' })).toBeNull();
    expect(fileRefOf({ title: 'A file with no lane' })).toBeNull();
    expect(fileRefNode('A file with no page', null)).toBe('A file with no page');
    expect(fileRefNode('A file with no page', undefined)).toBe('A file with no page');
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
