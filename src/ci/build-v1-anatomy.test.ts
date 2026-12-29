import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { buildV1Anatomy, ANATOMY_REGION_START, ANATOMY_REGION_END } from './build-v1-anatomy.ts';
import { ANATOMY_PARTS } from './render/anatomy.ts';

// The Anatomy page, whose diagram and the table of its parts are written into
// it at deploy. What the figure itself holds is tested where it is drawn
// (render/v1-anatomy.test.ts). Test names follow Subject_Scenario_Outcome.

const PAGE = 'anatomy.html';
const committedPage = (): string => fs.readFileSync(path.join('site', 'v1', PAGE), 'utf8');

function scaffold(page: string | null = committedPage()): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-anatomy-'));
  if (page !== null) fs.writeFileSync(path.join(dir, PAGE), page);
  return dir;
}

const bytes = (dir: string): string => fs.readFileSync(path.join(dir, PAGE), 'utf8');

describe('build-v1-anatomy - the page as served', { tags: ['unit'] }, () => {
  it('AnatomyPage_WithScriptsOff_ShowsTheDiagramAndNamesEveryPart', () => {
    const dir = scaffold();
    buildV1Anatomy(dir);
    const { document } = new JSDOM(bytes(dir)).window;
    const figures = [...document.querySelectorAll('main .anatomy-figure')];
    expect(figures).toHaveLength(1);
    expect(figures[0]?.querySelector('svg')).not.toBeNull();
    const names = [...(figures[0]?.querySelectorAll('tbody tr') ?? [])].map((row) => row.textContent ?? '');
    expect(names).toHaveLength(ANATOMY_PARTS.length);
    ANATOMY_PARTS.forEach((part, i) => expect(names[i]).toContain(part.name));
  });

  it('AnatomyPage_AroundTheDiagram_KeepsTheRestOfThePageAsCommitted', () => {
    const dir = scaffold();
    buildV1Anatomy(dir);
    const [before, after] = [committedPage(), bytes(dir)];
    expect(after.split(ANATOMY_REGION_START)[0]).toBe(before.split(ANATOMY_REGION_START)[0]);
    expect(after.split(ANATOMY_REGION_END)[1]).toBe(before.split(ANATOMY_REGION_END)[1]);
  });

  it('AnatomyPage_BuiltTwice_IsTheSameToTheByte', () => {
    const dir = scaffold();
    buildV1Anatomy(dir);
    const once = bytes(dir);
    buildV1Anatomy(dir);
    expect(bytes(dir)).toBe(once);
  });

  it('CommittedAnatomyPage_AsCommitted_HoldsNoDiagram', () => {
    // One drawn by hand here is the second copy this step replaces.
    expect(new JSDOM(committedPage()).window.document.querySelectorAll('figure, svg')).toHaveLength(0);
  });
});

describe('build-v1-anatomy - a page it cannot write', { tags: ['unit'] }, () => {
  it.each([
    ['not there', null, /not found/],
    ['without its marked place', committedPage().replace(ANATOMY_REGION_START, ''), /expected exactly one "anatomy figure" region, found 0/],
    ['with the place marked twice', committedPage().replace(ANATOMY_REGION_END, `${ANATOMY_REGION_END}\n${ANATOMY_REGION_START}\n${ANATOMY_REGION_END}`), /expected exactly one "anatomy figure" region, found 2/],
    ['with the place never closed', committedPage().replace(ANATOMY_REGION_END, ''), /no closing marker/],
  ])('AnatomyPage_%s_StopsTheBuildAndIsLeftAlone', (_, page, message) => {
    const dir = scaffold(page);
    expect(() => buildV1Anatomy(dir)).toThrow(message);
    if (page !== null) expect(bytes(dir)).toBe(page);
  });
});
