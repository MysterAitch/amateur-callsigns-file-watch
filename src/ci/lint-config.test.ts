import { describe, it, expect, afterEach, vi } from 'vitest';
import { ESLint } from 'eslint';

// The syntax bans in eslint.config.mjs, exercised rather than read (each one's rationale is there).
//
// A selector is easy to scope too narrowly without anything failing:
// the asserted-JSON.parse ban was applied to src/ alone, and two assertions in a site/ test went unreported,
// while lint stayed green.
// So this lints a known sample under a path from each tree and checks what is reported.
//
// The sample is linted in place of a real file's contents, because type-aware lint
// refuses a path that belongs to no TypeScript project.

const SAMPLE = [
  'export const asAssertion = JSON.parse("[]") as unknown[];',
  'export const angleAssertion = <unknown[]>JSON.parse("[]");',
  'export const annotated: unknown = JSON.parse("[]");',
  "import { expect } from 'vitest';",
  'declare const row: { cell?: { text: string | null } | null } | undefined;',
  'expect(row?.cell).not.toBeNull();',
  "expect(row?.cell?.text, 'with a message').not.toBeNull();",
  'expect(row?.cell).not.toBe(null);',
  'expect(row).not.toBeNull();',
  'expect(row?.cell).toBeNull();',
  "expect(row?.cell).not.toBe('');",
  'expect(row?.cell).toBeTruthy();',
  '',
].join('\n');

// One existing file from each tree the lint run covers, and the lines of SAMPLE that must be reported.
const TREES = [
  { tree: 'src', filePath: 'src/ci/lint-config.test.ts' },
  { tree: 'site', filePath: 'site/v1/timeline-sections.test.ts' },
];
const JSON_PARSE_LINES = [1, 2];
const MISSING_PARENT_LINES = [6, 7, 8];

async function bannedLines(filePath: string): Promise<number[]> {
  // With CI set, the parser assumes one lint run over files on disk,
  // and for a `project`-configured tree (site/) it lints the file's disk contents and ignores the text given.
  // The site case then reported nothing in CI while passing on a workstation.
  vi.stubEnv('TSESTREE_SINGLE_RUN', 'false');
  const eslint = new ESLint();
  const [result] = await eslint.lintText(SAMPLE, { filePath });
  if (result === undefined) throw new Error(`eslint returned no result for ${filePath}`);
  const fatal = result.messages.filter((m) => m.fatal === true);
  if (fatal.length > 0) throw new Error(`eslint could not lint ${filePath}: ${fatal[0]?.message ?? ''}`);
  return result.messages
    .filter((m) => m.ruleId === 'no-restricted-syntax')
    .map((m) => m.line)
    .sort((a, b) => a - b);
}

describe('Lint configuration', { tags: ['unit'] }, () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  for (const { tree, filePath } of TREES) {
    // One test for both bans, because each lint of the sample builds the tree's TypeScript program.
    it(`BannedSyntax_InAFileUnder_${tree}_IsReportedOnItsOwnLinesAndNoOthers`, async () => {
      expect(await bannedLines(filePath)).toEqual([...JSON_PARSE_LINES, ...MISSING_PARENT_LINES]);
    }, 120_000);
  }
});
