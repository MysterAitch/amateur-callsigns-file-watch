import { describe, it, expect } from 'vitest';
import { linkCodeWords, relink, replaceElements } from './rewrite-markup.ts';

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

describe('links of a rendered document sent somewhere else', { tags: ['unit'] }, () => {
  const elsewhere = (href: string): string | undefined => (href === 'flags.md' ? 'flags.html' : href === 'a&b.md' ? 'x?a=1&b=2' : undefined);

  it('Link_ToAPageThatMoved_IsSentThere_AndNothingElseChanges', () => {
    expect(relink('<p title="a > b"><a class="x" href="flags.md" rel="noopener">Flags</a> &amp; <a href="other.md">other</a></p>\n', elsewhere))
      .toBe('<p title="a > b"><a class="x" href="flags.html" rel="noopener">Flags</a> &amp; <a href="other.md">other</a></p>\n');
  });

  it('Link_WithAnEscapedAddress_IsLookedUpAsItReads_AndWrittenEscaped', () => {
    expect(relink('<a href="a&amp;b.md">x</a>', elsewhere)).toBe('<a href="x?a=1&amp;b=2">x</a>');
  });

  it('Link_WrittenWithoutQuotesOrInCapitals_IsSentThereToo', () => {
    expect(relink("<A HREF='flags.md'>x</A> <a href=flags.md>y</a>", elsewhere)).toBe('<A href="flags.html">x</A> <a href="flags.html">y</a>');
  });

  it('Text_ThatLooksLikeALink_IsLeftAlone', () => {
    const text = '<p>Write href="flags.md" for it</p><p title=\'href="flags.md"\'>so</p><!-- <a href="flags.md">x</a> -->';
    expect(relink(text, elsewhere)).toBe(text);
  });
});

describe('elements of a rendered document replaced', { tags: ['unit'] }, () => {
  it('Element_InsideOneAlreadyReplaced_GoesWithIt', () => {
    expect(replaceElements('<p><b>a<b>c</b></b> <b>d</b></p>', 'b', element => `[${element.textContent}]`)).toBe('<p>[ac] [d]</p>');
  });

  it('Element_WithNothingToReplaceIt_IsLeftAsItWas', () => {
    expect(replaceElements('<p><b>a</b><br></p>', 'b', () => undefined)).toBe('<p><b>a</b><br></p>');
  });
});
