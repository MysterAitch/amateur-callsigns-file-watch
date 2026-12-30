import { describe, it, expect } from 'vitest';
import { fillPlaceholder } from './fill-placeholder.ts';

describe('a built block put into a hand-written page', { tags: ['unit'] }, () => {
  const PAGE = '<h1>Statistics</h1><!--here--><p>End</p>';

  for (const text of ['$&', '$$', "$'", '$`', '$1', 'M7TEE']) {
    it(`Block_QuotingAValueHolding_${text}_IsPublishedAsItIs`, () => {
      expect(fillPlaceholder(PAGE, '<!--here-->', `<td>${text}</td>`, 'statistics.html')).toBe(`<h1>Statistics</h1><td>${text}</td><p>End</p>`);
    });
  }

  it('Page_WithoutThePlaceForABlock_StopsTheBuildNamingBoth', () => {
    expect(() => fillPlaceholder(PAGE, '<!--gone-->', 'x', 'statistics.html')).toThrow('placeholder not found in statistics.html: <!--gone-->');
  });
});
