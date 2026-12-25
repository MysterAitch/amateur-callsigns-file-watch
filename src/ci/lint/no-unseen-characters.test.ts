import { describe, it, expect, afterEach, vi } from 'vitest';
import { ESLint } from 'eslint';
import { unseenKind, codePointLabel, escapeFor } from './no-unseen-characters.ts';

// The unseen-character rule, exercised through the real lint configuration
// under a path from each tree the lint run covers. A rule wired into one tree
// only would pass a test that called the rule directly.
//
// Every unseen character below is built from its code point, so this file
// passes the rule it tests. Each sample line carries its known answer.

const ch = (codePoint: number): string => String.fromCodePoint(codePoint);

const SAMPLE_LINES: readonly { readonly line: string; readonly reported: readonly string[] }[] = [
  { line: `export const inString = "x${ch(0x00)}y";`, reported: ['U+0000'] },
  { line: `export const inTemplate = \`x${ch(0x00)}y\`;`, reported: ['U+0000'] },
  { line: `export const inRegex = /a${ch(0x01)}b/;`, reported: ['U+0001'] },
  { line: `// a comment with a zero-width space${ch(0x200b)}here`, reported: ['U+200B'] },
  { line: `export const noBreakSpace = "x${ch(0xa0)}y";`, reported: ['U+00A0'] },
  { line: `export const override = "${ch(0x202e)}";`, reported: ['U+202E'] },
  { line: `export const failedDecode = "${ch(0xfffd)}";`, reported: ['U+FFFD'] },
  { line: `export const mark = "x${ch(0xfeff)}";`, reported: ['U+FEFF'] },
  { line: `export const tag = "${ch(0xe0041)}";`, reported: ['U+E0041'] },
  { line: `export const two = "${ch(0x00)}${ch(0xa0)}";`, reported: ['U+0000', 'U+00A0'] },
  // Not reported: the escape is six visible characters.
  { line: 'export const escaped = "x\\u0000y";', reported: [] },
  { line: 'export const escapedRegex = /a\\u0001b/u;', reported: [] },
  // Not reported: a tab is ordinary whitespace.
  { line: `export const tabbed = "x${ch(0x09)}y";`, reported: [] },
  // Not reported: visible typography is outside this rule.
  { line: `export const typography = "caf${ch(0xe9)} ${ch(0x2014)} ${ch(0x2026)} ${ch(0x2019)}";`, reported: [] },
  // Not reported: the named escape hatch, with its reason.
  {
    line: `export const allowed = "${ch(0x00)}"; // eslint-disable-line local/no-unseen-characters -- sample of the hatch`,
    reported: [],
  },
];

const EXPECTED = SAMPLE_LINES.flatMap(({ reported }, index) => reported.map((label) => `${index + 1}: ${label}`));

// One existing file from each tree the lint run covers, service worker included.
const TREES = [
  { tree: 'src', filePath: 'src/ci/lint-config.test.ts' },
  { tree: 'site', filePath: 'site/v1/timeline-sections.test.ts' },
  { tree: 'siteWorker', filePath: 'site/v1/sw.js' },
];

async function reportedCharacters(filePath: string, lineEnding: string): Promise<string[]> {
  // See lint-config.test.ts for why the single-run assumption is switched off.
  vi.stubEnv('TSESTREE_SINGLE_RUN', 'false');
  const eslint = new ESLint();
  const text = SAMPLE_LINES.map(({ line }) => line).join(lineEnding) + lineEnding;
  const [result] = await eslint.lintText(text, { filePath });
  if (result === undefined) throw new Error(`eslint returned no result for ${filePath}`);
  const fatal = result.messages.filter((m) => m.fatal === true);
  if (fatal.length > 0) throw new Error(`eslint could not lint ${filePath}: ${fatal[0]?.message ?? ''}`);
  return result.messages
    .filter((m) => m.ruleId === 'local/no-unseen-characters')
    .map((m) => `${m.line}: ${/U\+[0-9A-F]+/.exec(m.message)?.[0] ?? '?'}`);
}

describe('Unseen-character lint rule', { tags: ['unit'] }, () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  for (const { tree, filePath } of TREES) {
    it(`UnseenCharacter_InAFileUnder_${tree}_IsReportedWhereverItSitsAndItsEscapeIsNot`, async () => {
      expect(await reportedCharacters(filePath, '\n')).toEqual(EXPECTED);
    }, 120_000);
  }

  it('UnseenCharacter_InAFileWithWindowsLineEndings_ReportsTheSameLinesAndNoLineEnding', async () => {
    expect(await reportedCharacters('src/ci/lint-config.test.ts', '\r\n')).toEqual(EXPECTED);
  }, 120_000);

  it('UnseenCharacter_WhenReported_NamesTheCodePointAndTheEscapeToWrite', async () => {
    vi.stubEnv('TSESTREE_SINGLE_RUN', 'false');
    const [result] = await new ESLint().lintText(`export const x = "${ch(0x00)}";\n`, {
      filePath: 'src/ci/lint-config.test.ts',
    });
    const message = result?.messages.find((m) => m.ruleId === 'local/no-unseen-characters')?.message ?? '';
    expect(message).toContain('U+0000');
    expect(message).toContain('control character');
    expect(message).toContain('\\u0000');
  }, 120_000);

  it('UnseenCharacter_WhenAByteOrderMarkOpensTheFile_IsReportedOnTheFirstLine', async () => {
    vi.stubEnv('TSESTREE_SINGLE_RUN', 'false');
    const [result] = await new ESLint().lintText(`${ch(0xfeff)}export const x = 1;\n`, {
      filePath: 'src/ci/lint-config.test.ts',
    });
    const reports = (result?.messages ?? []).filter((m) => m.ruleId === 'local/no-unseen-characters');
    expect(reports.map((m) => `${m.line}:${m.column} ${m.messageId ?? ''}`)).toEqual(['1:1 leadingMark']);
  }, 120_000);

  it('UnseenCharacter_WhenNoByteOrderMarkOpensTheFile_ReportsNothing', async () => {
    vi.stubEnv('TSESTREE_SINGLE_RUN', 'false');
    const [result] = await new ESLint().lintText('export const x = 1;\n', {
      filePath: 'src/ci/lint-config.test.ts',
    });
    expect((result?.messages ?? []).filter((m) => m.ruleId === 'local/no-unseen-characters')).toEqual([]);
  }, 120_000);

  // Both edges of every range the rule names, written out here and not read
  // from the rule, so dropping or narrowing a range fails by code point.
  const NAMED: readonly (readonly [number, string])[] = [
    [0x0000, 'control character'], [0x0008, 'control character'],
    [0x000b, 'control character'], [0x000c, 'control character'],
    [0x000e, 'control character'], [0x001f, 'control character'],
    [0x007f, 'control character'], [0x009f, 'control character'],
    [0x00a0, 'no-break space'],
    [0x00ad, 'soft hyphen'],
    [0x034f, 'invisible joiner'],
    [0x061c, 'direction mark'],
    [0x115f, 'invisible filler'], [0x1160, 'invisible filler'],
    [0x1680, 'unusual space'],
    [0x17b4, 'invisible vowel'], [0x17b5, 'invisible vowel'],
    [0x180e, 'invisible separator'],
    [0x2000, 'unusual space'], [0x200a, 'unusual space'],
    [0x200b, 'zero-width character'], [0x200d, 'zero-width character'],
    [0x200e, 'direction mark'], [0x200f, 'direction mark'],
    [0x2028, 'line or paragraph separator'], [0x2029, 'line or paragraph separator'],
    [0x202a, 'direction override'], [0x202e, 'direction override'],
    [0x202f, 'unusual space'],
    [0x205f, 'unusual space'],
    [0x2060, 'zero-width character'], [0x2065, 'zero-width character'],
    [0x2066, 'direction override'], [0x206f, 'direction override'],
    [0x2800, 'blank pattern'],
    [0x3000, 'unusual space'],
    [0x3164, 'invisible filler'],
    [0xe000, 'private-use character'], [0xf8ff, 'private-use character'],
    [0xfdd0, 'noncharacter'], [0xfdef, 'noncharacter'],
    [0xfeff, 'byte order mark'],
    [0xffa0, 'invisible filler'],
    [0xfff0, 'unassigned or annotation character'], [0xfffc, 'unassigned or annotation character'],
    [0xfffd, 'replacement character, the mark of a failed decode'],
    [0xfffe, 'noncharacter'], [0xffff, 'noncharacter'],
    [0x1fffe, 'noncharacter'], [0x1ffff, 'noncharacter'],
    [0x10fffe, 'noncharacter'], [0x10ffff, 'noncharacter'],
    [0x13430, 'invisible format control'], [0x1343f, 'invisible format control'],
    [0x1bca0, 'invisible format control'], [0x1bca3, 'invisible format control'],
    [0x1d173, 'invisible format control'], [0x1d17a, 'invisible format control'],
    [0xe0000, 'invisible tag character'], [0xe007f, 'invisible tag character'],
    [0xf0000, 'private-use character'], [0xffffd, 'private-use character'],
    [0x100000, 'private-use character'], [0x10fffd, 'private-use character'],
  ];

  it('UnseenKind_AtBothEdgesOfEveryNamedRange_IsThatKind', () => {
    const got = NAMED.map(([codePoint]) => [codePointLabel(codePoint), unseenKind(codePoint)]);
    expect(got).toEqual(NAMED.map(([codePoint, what]) => [codePointLabel(codePoint), what]));
  });

  // The neighbours just outside those ranges, and the characters the rule
  // leaves alone on purpose: whitespace, typography, and variation selectors.
  const ORDINARY: readonly number[] = [
    0x09, 0x0a, 0x0d, 0x20, 0x41, 0x7e, 0xa1, 0xac, 0xae, 0xe9,
    0x034e, 0x0350, 0x061b, 0x061d, 0x115e, 0x1161, 0x167f, 0x1681, 0x17b3, 0x17b6,
    0x180b, 0x180c, 0x180d, 0x180f,
    0x1fff, 0x2010, 0x2014, 0x2019, 0x2026, 0x2027, 0x2030, 0x205e, 0x2070, 0x2192, 0x26a0,
    0x27ff, 0x2801, 0x2fff, 0x3001, 0x3163, 0x3165,
    0xd7ff, 0xf900, 0xfdcf, 0xfdf0, 0xfe00, 0xfe0f, 0xfefe, 0xff00, 0xff9f, 0xffa1, 0xffef,
    0x10000, 0x1342f, 0x13440, 0x1bc9f, 0x1bca4, 0x1d172, 0x1d17b, 0x1fffd, 0x20000,
    0xe0080, 0xe0100, 0xe01ef, 0xefffd,
  ];

  it('UnseenKind_ForOrdinaryCharactersAndNeighboursOfEachRange_IsUndefined', () => {
    const named = ORDINARY.filter((codePoint) => unseenKind(codePoint) !== undefined).map(codePointLabel);
    expect(named).toEqual([]);
  });

  it('EscapeFor_AboveTheBasicPlane_UsesTheBracedForm', () => {
    expect(escapeFor(0x00)).toBe('\\u0000');
    expect(escapeFor(0xa0)).toBe('\\u00A0');
    expect(escapeFor(0xe0041)).toBe('\\u{E0041}');
  });
});
