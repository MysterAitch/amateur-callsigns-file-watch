import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// The file tag (file-ref.js) as the shared stylesheet draws it. jsdom does no
// layout, so this holds shell.css to the rule; what fits was measured in a
// browser. Test names follow Subject_Scenario_Outcome.

const CSS = fs.readFileSync(path.join('site', 'v1', 'shell.css'), 'utf8').replace(/\/\*[^]*?\*\//g, '');

/** The value `selector` ends up with for `prop`, from the last rule naming it exactly. */
function valueOf(selector: string, prop: string): string | null {
  const values = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => (m[1] ?? '').split(',').map((s) => s.trim()).includes(selector))
    .flatMap((m) => (m[2] ?? '').split(';'))
    .map((d) => d.split(':').map((s) => s.trim()))
    .filter(([name]) => name === prop);
  return values.at(-1)?.[1] ?? null;
}

describe('File tag stylesheet', { tags: ['ui'] }, () => {
  it('FileTag_WhereThereIsNoRoomForItsKindAndDate_WrapsTheKindRatherThanCuttingTheDate', () => {
    // The tag hides what overflows it, so a part that can neither shrink nor
    // wrap pushes the date out of sight: at 320px wide, "11 Nov 2025" lost
    // its last figures.
    expect(valueOf('.fileref', 'overflow')).toBe('hidden');
    expect(valueOf('.fileref>span', 'white-space')).toBe('nowrap');
    expect(valueOf('.fileref>.fileref-kind', 'white-space')).toBe('normal');
  });

  it('FileTag_WhereItsKindWraps_KeepsTheDateWholeAndLevelWithIt', () => {
    expect(valueOf('.fileref>.fileref-date', 'flex')).toBe('none');
    expect(valueOf('.fileref>.fileref-date', 'align-self')).toBe('center');
  });
});
