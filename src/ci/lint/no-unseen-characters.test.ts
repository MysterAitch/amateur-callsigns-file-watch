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

  it('UnseenKind_ForOrdinaryCharacters_IsUndefined', () => {
    for (const codePoint of [0x09, 0x0a, 0x0d, 0x20, 0x41, 0x7e, 0xe9, 0x2014, 0x2019, 0x2026, 0x2192, 0x26a0, 0xfe0f]) {
      expect(unseenKind(codePoint), codePointLabel(codePoint)).toBeUndefined();
    }
  });

  it('UnseenKind_ForEachEdgeOfTheControlRanges_IsNamed', () => {
    for (const codePoint of [0x00, 0x08, 0x0b, 0x0c, 0x0e, 0x1f, 0x7f, 0x9f, 0xa0, 0xad, 0x200b, 0x202e, 0x2069, 0xfeff, 0xffff]) {
      expect(unseenKind(codePoint), codePointLabel(codePoint)).toBeTypeOf('string');
    }
  });

  it('EscapeFor_AboveTheBasicPlane_UsesTheBracedForm', () => {
    expect(escapeFor(0x00)).toBe('\\u0000');
    expect(escapeFor(0xa0)).toBe('\\u00A0');
    expect(escapeFor(0xe0041)).toBe('\\u{E0041}');
  });
});
