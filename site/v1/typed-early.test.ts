// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';
import { shellPage } from '../../src/ci/build-v1-shell.ts';

// A page can be read and typed into before its scripts arrive, which on a slow
// connection is seconds. Until 29 December 2026 every script drew the header,
// the footer, and the front page's look-up again on arrival, over the ones
// already there: what had been typed was gone, and so was the cursor.
//
// Each page is taken as served, typed into, and only then given its scripts.
// The pages are listed from the directory, so a new one is covered. Test names
// follow Subject_Scenario_Outcome.

const PAGES = fs.readdirSync('site/v1').filter((name) => name.endsWith('.html')).sort();

function open(page: string): string[] {
  const served = shellPage(fs.readFileSync(`site/v1/${page}`, 'utf8'), { date: '16 March 2027', count: 4323 }, page);
  const doc = new DOMParser().parseFromString(served, 'text/html');
  const scripts = [...doc.querySelectorAll('script[src]')].map((script) => script.getAttribute('src') ?? '');
  document.body.replaceWith(document.importNode(doc.body, true));
  return scripts;
}

async function runScripts(scripts: string[]): Promise<void> {
  for (const script of scripts) await import(`./${script.replace(/\.js$/, '')}.js`);
  // Let whatever the scripts started, such as a fetch that is refused, finish.
  await new Promise((resolve) => { setTimeout(resolve, 0); });
}

describe('v1 pages - what a reader does before the scripts arrive', { tags: ['ui'] }, () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('no network in this test')));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each(PAGES)('LookupBox_On_%s_TypedIntoBeforeTheScriptsRun_KeepsTheTextAndTheCursor', async (page) => {
    const scripts = open(page);
    const boxes = assertNonEmpty([...document.querySelectorAll<HTMLInputElement>('input[name="c"]')], `look-up boxes on ${page}`);
    for (const box of boxes) box.value = 'M7TE';
    boxes[0]?.focus();
    await runScripts(scripts);
    const now = [...document.querySelectorAll<HTMLInputElement>('input[name="c"]')];
    expect(now.map((box) => box.value)).toEqual(boxes.map(() => 'M7TE'));
    expect(document.activeElement).toBe(boxes[0]);
  });

  it.each(PAGES)('HeaderLink_On_%s_ReachedByKeyboardBeforeTheScriptsRun_KeepsTheFocus', async (page) => {
    const scripts = open(page);
    const link = document.querySelector<HTMLAnchorElement>('header.sitebar a[href="timeline.html"]');
    link?.focus();
    expect(document.activeElement).toBe(link);
    await runScripts(scripts);
    expect(document.activeElement).toBe(link);
  });
});
