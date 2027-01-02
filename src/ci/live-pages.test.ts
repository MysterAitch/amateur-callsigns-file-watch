import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import { filePageName } from '../../site/v1/file-page-name.js';
import { LIVE_PAGES } from './live-pages.ts';

// Which pages are opened in a browser after each deploy. Only the older ones
// under /v0/ once were, while readers used the new ones.
// Test names follow Subject_Scenario_Outcome.

describe('the pages opened in a browser after a deploy', { tags: ['unit'] }, () => {
  const opened = LIVE_PAGES.map(page => page.replace(/\?.*$/, ''));

  it('LivePages_ForEveryPageOfTheNewSite_OpenIt', () => {
    const pages = fs.readdirSync('site/v1').filter(file => file.endsWith('.html'))
      // Served in place of an address that does not exist, which the browser
      // itself reports as an error. smoke-test.ts checks it.
      .filter(file => file !== '404.html')
      // Old addresses, each of which leaves at once for a page that is opened.
      // smoke-test.ts checks where they send a reader.
      .filter(file => !['files.html', 'how-to-get-the-raw-data.html'].includes(file))
      // The pattern the page of each file is written from, and not itself served.
      .filter(file => file !== 'file.html');
    expect(pages.length).toBeGreaterThan(8);
    expect(opened).toEqual(expect.arrayContaining(pages.map(file => `../${file}`)));
  });

  it('LivePages_ForThePagesWrittenFromAPattern_OpenOneWhoseFileIsInTheArchive', () => {
    const files = fs.readdirSync('archive/foi').map(entry => `../${filePageName('foi', entry)}`);
    expect(opened.filter(page => files.includes(page))).toHaveLength(1);
  });

  it('LivePages_ForAPageThatAnswersAQuestion_AskItOne', () => {
    expect(LIVE_PAGES).toContain('../callsign.html?c=M7TEE');
  });
});
