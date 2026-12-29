import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// The two themes a reader may meet: light, and dark where their device asks for
// it. These read the shipped colours and work out the contrast of each pair a
// page draws. What the pages look like, and that no rule escapes the tokens,
// is seen in a browser and not here. Test names follow Subject_Scenario_Outcome.

const read = (file: string): string => fs.readFileSync(path.join('site', 'v1', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const DARK_BLOCK = /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*([^{}]+)\{([^{}]*)\}\s*\}/g;

function declarations(body: string): Map<string, string> {
  return new Map([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]));
}

/** The custom properties `selector` declares in a sheet, in light and then as dark leaves them. */
function themes(css: string, selector: string): { light: Map<string, string>; dark: Map<string, string>; darkOnly: Map<string, string> } {
  const darkBlocks = [...css.matchAll(DARK_BLOCK)].filter((m) => m[1]?.trim() === selector);
  if (darkBlocks.length !== 1) throw new Error(`expected one dark block for ${selector}, found ${darkBlocks.length}`);
  const outside = css.replace(DARK_BLOCK, '');
  const at = outside.indexOf(`${selector}{`);
  if (at === -1) throw new Error(`no ${selector} block`);
  const light = declarations(outside.slice(at, outside.indexOf('}', at)));
  const darkOnly = declarations(darkBlocks[0]?.[2] ?? '');
  return { light, dark: new Map([...light, ...darkOnly]), darkOnly };
}

const TOKENS = themes(read('tokens.css'), ':root');
const FIGURE = themes(read('anatomy.html'), '.anatomy-figure');
const BOTH = [['light', TOKENS.light, FIGURE.light], ['dark', TOKENS.dark, FIGURE.dark]] as const;

function colour(tokens: ReadonlyMap<string, string>, name: string): string {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`no ${name}`);
  const other = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (other !== undefined) return colour(tokens, other);
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} is ${value}, which is not a six-digit colour`);
  return value;
}

function contrast(a: string, b: string): number {
  const luminance = (hex: string): number => {
    const [r = 0, g = 0, blue = 0] = [1, 3, 5].map((i) => {
      const s = parseInt(hex.slice(i, i + 2), 16) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  };
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('v1 themes - what can be read in each', { tags: ['unit'] }, () => {
  it('Contrast_OfBlackOnWhiteAndOfAColourOnItself_IsTwentyOneAndOne', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBe(1);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it.each(BOTH)('Text_In_%s_IsReadableOnThePageAndOnAnInsetRegion', (_theme, tokens) => {
    for (const text of ['--ink', '--ink-2', '--muted', '--signal', '--signal-strong', '--ok', '--warn', '--flag']) {
      for (const ground of ['--bg', '--panel', '--bg-2', '--panel-2', '--signal-tint', '--warn-tint']) {
        expect(contrast(colour(tokens, text), colour(tokens, ground)), `${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(BOTH)('AnatomyDiagram_In_%s_NamesEveryPartReadablyAndDrawsItsTileApart', (_theme, tokens, figure) => {
    const parts = [...figure.keys()].filter((name) => name.startsWith('--anat-'));
    expect(parts).toHaveLength(5);
    for (const part of parts) {
      expect(contrast(colour(figure, part), colour(tokens, '--panel')), `${part} as a label`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colour(figure, part), colour(figure, '--surface-2')), `${part} round its tile`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(colour(tokens, '--ink'), colour(figure, '--surface-2')), 'a character on its tile').toBeGreaterThanOrEqual(4.5);
  });

  it.each([['the tokens', TOKENS], ['the Anatomy diagram', FIGURE]] as const)('DarkTheme_ForEveryColourWrittenOutIn_%s_HasOneOfItsOwn', (_where, { light, darkOnly }) => {
    // A colour added to light alone would be drawn on the dark page as it is.
    const writtenOut = [...light].filter(([, value]) => /#|rgb/.test(value)).map(([name]) => name);
    expect(writtenOut.length).toBeGreaterThan(4);
    expect([...darkOnly.keys()].sort()).toEqual(writtenOut.sort());
  });

  it('BrowserControls_InEachTheme_AreToldBothAreServed', () => {
    // Without it a dark page keeps a white scrollbar and white form controls.
    expect(read('tokens.css')).toMatch(/:root\{[^}]*color-scheme:\s*light dark;/);
  });
});
