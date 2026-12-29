import * as fs from 'node:fs';
import * as path from 'node:path';
import { defaultHomeModel } from '../../site/v1/home-sections.js';
import { homePage } from '../ci/build-v1-home-static.ts';
import { shellPage } from '../ci/build-v1-shell.ts';

/**
 * A page of site/v1 with what the deploy writes into it: the header and footer,
 * and, on the home page, its two sections. The committed page holds only places
 * for these, so a test that asks what a reader meets reads the page from here.
 *
 * The date and count in the header are invented, and match nothing committed.
 * The lists the deploy writes into the files, glossary, and history pages are
 * not written here.
 */
export function servedV1Page(page: string): string {
  const where = path.join('site', 'v1', page);
  const committed = fs.readFileSync(where, 'utf8');
  const body = page === 'index.html' ? homePage(committed, defaultHomeModel(), where) : committed;
  return shellPage(body, { date: '16 March 2027', count: 4323 }, where);
}
