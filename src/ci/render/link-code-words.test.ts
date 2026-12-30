import { describe, it, expect } from 'vitest';
import { linkCodeWords } from './link-code-words.ts';

const hrefOf = (word: string): string | undefined => (word === 'G0' ? '../series/g0.html' : word === 'a&b' ? '../a%26b.html' : undefined);
const LINKED = '<a href="../series/g0.html"><code>G0</code></a>';

describe('links from the code words of a rendered document', { tags: ['unit'] }, () => {
  it('CodeWord_ThatNamesAPage_LinksToIt_AndNothingElseChanges', () => {
    expect(linkCodeWords('<p>The "<code>G0</code>" series &amp; <code>other</code>.</p>\n<hr>', hrefOf))
      .toBe(`<p>The "${LINKED}" series &amp; <code>other</code>.</p>\n<hr>`);
  });

  it('CodeWord_InsideALinkWithALongAddress_IsNotLinkedAgain', () => {
    // Looking back a fixed 80 characters for the link missed one this long.
    const inside = `<p><a href="https://example.org/${'a'.repeat(120)}"><code>G0</code></a> and <code>G0</code></p>`;
    expect(linkCodeWords(inside, hrefOf)).toBe(inside.replace('and <code>G0</code>', `and ${LINKED}`));
  });

  it('CodeWord_InsideALinkAfterOtherWords_IsNotLinkedAgain', () => {
    const inside = '<p><a href="x.html">the <strong><code>G0</code></strong> series</a></p>';
    expect(linkCodeWords(inside, hrefOf)).toBe(inside);
  });

  it('CodeWord_WithAnEscapedCharacter_IsLookedUpAsItReads', () => {
    expect(linkCodeWords('<code>a&amp;b</code>', hrefOf)).toBe('<a href="../a%26b.html"><code>a&amp;b</code></a>');
  });

  it('CodeWords_InATableAndAList_AreEachLinkedWhereTheyStand', () => {
    const page = '<table><tr><td><code>G0</code></td><td><code>G0</code></td></tr></table><ul><li><code>G0</code></li></ul>';
    expect(linkCodeWords(page, hrefOf)).toBe(page.replaceAll('<code>G0</code>', LINKED));
  });
});
