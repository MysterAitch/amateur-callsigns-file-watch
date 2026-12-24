import { describe, it, expect } from 'vitest';
import { expectPinnedMarkup } from './pinned-markup.ts';

// A pin that cannot fail pins nothing, so the comparison is exercised against
// one committed pin of its own: the matching render passes, and every way a
// render can differ from it - a changed byte, an added byte, a missing pin -
// is refused.

const SELF_CHECK = '<p class="note">pinned &amp; escaped</p>';

describe('pinned markup comparison', { tags: ['unit'] }, () => {
  it('PinnedMarkup_WhenTheRenderMatchesItsPin_Passes', () => {
    expect(() => expectPinnedMarkup('pin-self-check', SELF_CHECK)).not.toThrow();
  });

  it('PinnedMarkup_WhenOneByteDiffers_FailsNamingWhereItDiffers', () => {
    expect(() => expectPinnedMarkup('pin-self-check', SELF_CHECK.replace('note', 'nota'))).toThrow(/differs from its pin at offset 13 /);
  });

  it('PinnedMarkup_WhenTheRenderOnlyGainsATrailingByte_Fails', () => {
    expect(() => expectPinnedMarkup('pin-self-check', `${SELF_CHECK} `)).toThrow(/differs from its pin/);
  });

  it('PinnedMarkup_WhenTheRenderIsEmpty_Fails', () => {
    expect(() => expectPinnedMarkup('pin-self-check', '')).toThrow(/differs from its pin at offset 0/);
  });

  it('PinnedMarkup_WhenNoPinExists_FailsRatherThanMintingOne', () => {
    expect(() => expectPinnedMarkup('a-pin-nobody-committed', SELF_CHECK)).toThrow(/no pin at/);
  });

  it('PinnedMarkup_WhenTheNameCouldLeaveThePinDirectory_IsRefused', () => {
    expect(() => expectPinnedMarkup('../escape', SELF_CHECK)).toThrow(/not a kebab-case pin name/);
  });
});
