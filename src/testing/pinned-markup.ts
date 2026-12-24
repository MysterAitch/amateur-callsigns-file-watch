// Pinned markup: the serialised form of a render, held in a committed file so a
// change to HOW a tree is constructed can be shown to leave WHAT is constructed
// untouched. The assertion is exact string equality on the platform's own
// serialisation - the question is "did the bytes move", which is narrower than
// the parsed-tree comparisons the encoding tests make and is the right
// question for a refactor that claims to change nothing.
//
// A pin is deliberately brittle: it fails on ANY difference, including an
// intended one (reworded copy, a new class). That failure is the deliverable -
// read the difference, and where it is intended regenerate the pin and review
// the changed file in the same diff:
//
//   PINNED_MARKUP_WRITE=1 npx vitest run <the test file>
//
// A missing pin fails rather than being written silently, so a run in CI can
// never mint its own expectation.

import * as fs from 'node:fs';
import * as path from 'node:path';

const PIN_DIRECTORY = path.join('src', 'testing', 'pinned-markup');

const PIN_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Assert that `markup` is byte-for-byte the committed pin called `name`.
 * Throws (naming the first differing offset, with the text either side) rather
 * than returning a verdict, so it reads as an assertion at the call site.
 */
export function expectPinnedMarkup(name: string, markup: string): void {
  if (!PIN_NAME_PATTERN.test(name)) {
    throw new Error(`pinned markup: "${name}" is not a kebab-case pin name`);
  }
  const file = path.join(PIN_DIRECTORY, `${name}.html`);
  const serialised = `${markup}\n`;
  if (process.env['PINNED_MARKUP_WRITE'] === '1') {
    fs.mkdirSync(PIN_DIRECTORY, { recursive: true });
    fs.writeFileSync(file, serialised, 'utf8');
    return;
  }
  if (!fs.existsSync(file)) {
    throw new Error(`pinned markup: no pin at ${file} - generate it deliberately (see src/testing/pinned-markup.ts) and commit it`);
  }
  const pinned = fs.readFileSync(file, 'utf8');
  if (pinned === serialised) return;
  let at = 0;
  while (at < pinned.length && at < serialised.length && pinned[at] === serialised[at]) at += 1;
  const from = Math.max(0, at - 60);
  throw new Error([
    `pinned markup: "${name}" differs from its pin at offset ${at} (pin ${pinned.length} chars, render ${serialised.length} chars)`,
    `  pinned:   ...${JSON.stringify(pinned.slice(from, at + 60))}`,
    `  rendered: ...${JSON.stringify(serialised.slice(from, at + 60))}`,
  ].join('\n'));
}
