import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { buildV1Glossary, GLOSSARY_REGION_START, GLOSSARY_REGION_END } from './build-v1-glossary.ts';
import { V1_COPY } from '../../site/v1/copy.js';

// The glossary page, whose definitions are written into it at deploy. Test
// names follow Subject_Scenario_Outcome.

const PAGE = 'glossary.html';
const committedPage = (): string => fs.readFileSync(path.join('site', 'v1', PAGE), 'utf8');
const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

function scaffold(page: string | null = committedPage()): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-glossary-'));
  if (page !== null) fs.writeFileSync(path.join(dir, PAGE), page);
  return dir;
}

const bytes = (dir: string): string => fs.readFileSync(path.join(dir, PAGE), 'utf8');

describe('build-v1-glossary - the page as served', { tags: ['unit'] }, () => {
  it('GlossaryPage_WithScriptsOff_GivesEveryTermItsDefinitionUnderTheAddressLinksLeadTo', () => {
    const dir = scaffold();
    expect(buildV1Glossary(dir)).toEqual({ terms: Object.keys(V1_COPY.glossary).length });
    const { document } = new JSDOM(bytes(dir)).window;
    // Written out, so that an address which changes is seen: reports and other
    // sites link to these.
    const rsl = document.getElementById('def-rsl');
    expect(norm(rsl?.textContent)).toBe('Regional Secondary Locator');
    expect(norm(rsl?.nextElementSibling?.textContent)).toMatch(/^A letter inserted after the first character of a callsign/);
    expect(document.getElementById('def-earliest-surviving')?.nextElementSibling?.tagName).toBe('DD');

    const served = [...document.querySelectorAll('main dl.gloss dt')].map((dt) => [norm(dt.textContent), norm(dt.nextElementSibling?.textContent)]);
    const registry = Object.values(V1_COPY.glossary).map(({ term, def }) => [norm(term), norm(def)]);
    expect(served.sort()).toEqual(registry.sort());
  });

  it('GlossaryPage_AroundTheDefinitions_KeepsTheRestOfThePageAsCommitted', () => {
    const dir = scaffold();
    buildV1Glossary(dir);
    const [before, after] = [committedPage(), bytes(dir)];
    expect(after.split(GLOSSARY_REGION_START)[0]).toBe(before.split(GLOSSARY_REGION_START)[0]);
    expect(after.split(GLOSSARY_REGION_END)[1]).toBe(before.split(GLOSSARY_REGION_END)[1]);
    expect(after).not.toContain('added when the site is built');
  });

  it('GlossaryPage_BuiltTwice_IsTheSameToTheByte', () => {
    const dir = scaffold();
    buildV1Glossary(dir);
    const once = bytes(dir);
    buildV1Glossary(dir);
    expect(bytes(dir)).toBe(once);
  });
});

describe('build-v1-glossary - a page it cannot write', { tags: ['unit'] }, () => {
  it.each([
    ['not there', null, /not found/],
    ['without its marked place', committedPage().replace(GLOSSARY_REGION_START, ''), /expected exactly one "glossary" region, found 0/],
    ['with the place marked twice', committedPage().replace(GLOSSARY_REGION_END, `${GLOSSARY_REGION_END}\n${GLOSSARY_REGION_START}\n${GLOSSARY_REGION_END}`), /expected exactly one "glossary" region, found 2/],
    ['with the place never closed', committedPage().replace(GLOSSARY_REGION_END, ''), /no closing marker/],
  ])('GlossaryPage_%s_StopsTheBuildAndIsLeftAlone', (_, page, message) => {
    const dir = scaffold(page);
    expect(() => buildV1Glossary(dir)).toThrow(message);
    if (page !== null) expect(bytes(dir)).toBe(page);
  });
});

describe('build-v1-glossary - the committed page', { tags: ['unit'] }, () => {
  it('CommittedGlossaryPage_AsCommitted_HoldsNoDefinitionAndSaysTheyAreAddedAtDeploy', () => {
    // A definition written by hand here is the second copy this step replaces.
    const { document } = new JSDOM(committedPage()).window;
    expect(document.querySelectorAll('main dl, main dt, main dd')).toHaveLength(0);
    expect(norm(document.querySelector('main')?.textContent)).toContain('The definitions are added when the site is built.');
  });
});
