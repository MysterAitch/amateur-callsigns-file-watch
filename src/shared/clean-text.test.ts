import { describe, it, expect } from 'vitest';
import { cleanText } from './clean-text.ts';

const char = (code: number): string => String.fromCharCode(code);

describe('cleanText', { tags: ['unit'] }, () => {
  it('CleanText_WhenGivenOrdinaryText_LeavesItAlone', () => {
    expect(cleanText('axios is 1.20.0, the lockfile has 1.21.0')).toBe('axios is 1.20.0, the lockfile has 1.21.0');
    expect(cleanText('')).toBe('');
  });

  it('CleanText_WhenGivenControlOrFormattingCharacters_ReplacesThemWithASpace', () => {
    const named: Array<[string, number]> = [
      ['escape', 0x1b], ['bell', 0x07], ['backspace', 0x08], ['delete', 0x7f], ['null', 0x00],
      ['an eight-bit control', 0x9b], ['a right-to-left override', 0x202e], ['a zero-width space', 0x200b],
      ['a line feed', 0x0a], ['a carriage return', 0x0d], ['a line separator', 0x2028], ['a paragraph separator', 0x2029],
      ['half a surrogate pair', 0xd800],
    ];
    for (const [name, code] of named) {
      expect(cleanText(`before${char(code)}after`), name).toBe('before after');
    }
  });

  it('CleanText_WhenTooLong_IsCutAndSaysSo', () => {
    expect(cleanText('x'.repeat(200))).toBe('x'.repeat(200));
    expect(cleanText('x'.repeat(201))).toBe(`${'x'.repeat(200)}...`);
    expect(cleanText('abcdef', 3)).toBe('abc...');
  });

  it('CleanText_WhenTheCutFallsInsideACharacter_LeavesNoHalfOfIt', () => {
    expect(cleanText(`ab${String.fromCodePoint(0x1f4fb)}cd`, 3)).toBe('ab...');
  });
});
