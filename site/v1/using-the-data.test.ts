// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import { readPublisherRegister } from '../../src/shared/publishers.ts';

// The "Using the data" page: who owns what is here, and what a reader may do
// with it. What it says of Ofcom's terms is held to the register of publishers,
// and its links into the repository to what the repository holds. Test names
// follow Subject_Scenario_Outcome.

const REPO = 'https://github.com/MysterAitch/amateur-callsigns-file-watch';
const html = fs.readFileSync('site/v1/using-the-data.html', 'utf8');
const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

function servedDocument(): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function sectionHeaded(heading: string): Element | undefined {
  return [...servedDocument().querySelectorAll('main section')].find((s) => norm(s.querySelector('h2')?.textContent) === heading);
}

describe('using the data', { tags: ['ui'] }, () => {
  it('UsingTheData_ForAReaderAskingWhatTheyMayDo_GivesEachOfOfcomsConditions', () => {
    const section = sectionHeaded('Ofcom’s files');
    const conditions = [...(section?.querySelectorAll('li') ?? [])].map((li) => norm(li.textContent));
    expect(conditions).toHaveLength(3);
    // Each condition the register records is on the page, and in no fewer words
    // than it takes to follow it. If the register's account of the terms
    // changes, this fails and the page is read again.
    const ofcom = readPublisherRegister().publishers.find((p) => p.id === 'ofcom');
    expect(ofcom?.licenceBasis).toBe('ofcom-terms');
    const recorded = `${ofcom?.licenceStatement} ${ofcom?.licenceCitations.map((c) => c.note).join(' ')}`;
    for (const [inRegister, onPage] of [
      [/reproduced accurately/, /accurate/],
      [/misleading context/, /misleading context/],
      [/acknowledged as Ofcom copyright with the document title/, /Ofcom copyright.*title/],
    ] as const) {
      expect(recorded).toMatch(inRegister);
      expect(conditions.filter((c) => onPage.test(c)), String(onPage)).toHaveLength(1);
    }
    expect(recorded).toMatch(/free of charge/);
    expect(norm(section?.textContent)).toMatch(/free of charge/);
    expect([...(section?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))).toContain(ofcom?.licenceUrl);
  });

  it('UsingTheData_ForTablesThatAreNotOfcoms_DoesNotLetOfcomsTermsStandForThem', () => {
    const others = norm(sectionHeaded('Other organisations’ tables')?.textContent);
    expect(others).toMatch(/RSGB/);
    expect(others).toMatch(/we have not established any/);
    expect(norm(sectionHeaded('Our code')?.textContent)).toMatch(/does not cover the data/);
  });

  it('UsingTheData_OfTheDatabases_SaysTheyArePublishedButNotLinkedYet', () => {
    // They are published with each build. To say only that there is no link
    // would read as though they did not exist.
    const all = norm(sectionHeaded('All of it at once')?.textContent);
    expect(all).toMatch(/published with each build of this site/i);
    expect(all).toMatch(/not linked from these pages yet/i);
  });

  it('UsingTheData_LinksIntoTheRepository_EachNameAPathItHolds', () => {
    const links = [...servedDocument().querySelectorAll('main a[href]')].map((a) => a.getAttribute('href') ?? '').filter((href) => href.startsWith(REPO));
    expect(links).toContain(REPO);
    const paths = links.filter((href) => /\/(?:tree|blob)\/main\//.test(href)).map((href) => href.replace(/^.*?\/(?:tree|blob)\/main\//, ''));
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.filter((path) => !fs.existsSync(path))).toEqual([]);
  });
});
