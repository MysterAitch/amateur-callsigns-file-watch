import * as fs from 'node:fs';
import * as path from 'node:path';
import { JSDOM } from 'jsdom';
import { assertNonEmpty } from './non-vacuity.ts';

/**
 * The words written in the pages of site/v1 themselves, each with where it is.
 *
 * A page's own prose is written in the page and nowhere else, and everything
 * said in more than one place is in copy.js. A check on the site's wording has
 * to read both. Comments are left out: no reader meets them.
 */
export function pageWords(): [string, string][] {
  const words: [string, string][] = [];
  const say = (where: string, text: string | null | undefined): void => {
    const said = (text ?? '').replace(/\s+/g, ' ').trim();
    if (said !== '') words.push([where, said]);
  };
  const pages = fs.readdirSync(path.join('site', 'v1')).filter((name) => name.endsWith('.html')).sort();
  for (const page of assertNonEmpty(pages, 'site/v1/*.html')) {
    const { document } = new JSDOM(fs.readFileSync(path.join('site', 'v1', page), 'utf8')).window;
    say(`${page} title`, document.title);
    say(`${page} description`, document.querySelector('meta[name="description"]')?.getAttribute('content'));
    for (const script of document.body.querySelectorAll('script, style')) script.remove();
    // Every piece of text in the body belongs to exactly one of these: a block
    // that holds no other block.
    const blocks = 'h1, h2, h3, h4, p, li, dt, dd, th, td, label, button, summary, figcaption, caption, div';
    for (const block of document.body.querySelectorAll(blocks)) {
      if (block.querySelector(blocks) === null) say(`${page} <${block.localName}>`, block.textContent);
    }
    for (const labelled of document.body.querySelectorAll('[title], [aria-label], [placeholder], [alt]')) {
      for (const name of ['title', 'aria-label', 'placeholder', 'alt']) say(`${page} ${name}`, labelled.getAttribute(name));
    }
  }
  return words;
}
