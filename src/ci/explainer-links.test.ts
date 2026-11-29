import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXPLAINER_ANCHORS, explained } from './explainer-links.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// A reader of a committed report must be able to reach an explanation of the
// concept a claim leans on. Eight reports pointed at tracker issues instead:
// flags never verdicts (467), earliest surviving starts (800), pre-1977 starts
// (565), the claim ledger (361), and clock conventions (858). The other tracker
// numbers the reports carry record where a piece of work was discussed, and are
// not walked here. Test names follow Subject_Scenario_Outcome.

const SITE = 'https://mysteraitch.github.io/amateur-callsigns-file-watch/';
const CONCEPT_ISSUE = /#(?:467|800|565|361|858)\b/;

const reports = () => assertNonEmpty(
  fs.readdirSync('reports').filter((f) => f.endsWith('.md')).sort()
    .map((f) => ({ file: f, text: fs.readFileSync(path.join('reports', f), 'utf8') })),
  'committed reports',
);
const glossary = () => fs.readFileSync('site/v1/glossary.html', 'utf8');

describe('reports explain the concepts they lean on', { tags: ['unit'] }, () => {
  it('ExplainerLink_ForEveryConcept_LandsOnATermTheGlossaryPageShips', () => {
    for (const anchor of assertNonEmpty(Object.values(EXPLAINER_ANCHORS), 'explainer anchors')) {
      expect(glossary(), `no glossary term "${anchor}"`).toContain(`<dt id="${anchor}">`);
    }
    expect(explained('flags', 'flag')).toBe(`[flags](${SITE}glossary.html#def-flag)`);
  });

  it('CommittedReport_SiteGlossaryLinks_AllResolveOnTheRootGlossary', () => {
    const links = reports().flatMap(({ file, text }) => [...text.matchAll(/\]\((https:[^)]*\/glossary\.html[^)]*)\)/g)].map((m) => ({ file, url: m[1] ?? '' })));
    // Eight reports lean on the convention alone, so an empty scan cannot pass.
    expect(new Set(links.map((l) => l.file)).size).toBeGreaterThanOrEqual(8);
    const offenders = links.filter(({ url }) => !url.startsWith(`${SITE}glossary.html#`) || !glossary().includes(`<dt id="${url.split('#')[1]}">`));
    expect(offenders).toEqual([]);
  });

  it('CommittedReport_ConceptTheGlossaryExplains_IsNeverCitedAsAnIssueNumber', () => {
    expect('Flags, never verdicts (issue #467)').toMatch(CONCEPT_ISSUE);
    expect('tracked as #4671').not.toMatch(CONCEPT_ISSUE);
    const offenders = reports().flatMap(({ file, text }) => text.split('\n').filter((line) => CONCEPT_ISSUE.test(line)).map((line) => `${file}: ${line.slice(0, 120)}`));
    expect(offenders).toEqual([]);
  });

  it('ReportGenerators_TextTheyPrint_CitesNoConceptIssueNumber', () => {
    // The reports are regenerated from these, so a number left here returns.
    const generators = ['column-drift', 'event-time-coherency', 'policy-invariants', 'reprocessing-stratification', 'sequence-analytics', 'state-at-t', 'survival-cohort', 'timezone-rendering'];
    const offenders = generators.flatMap((name) => fs.readFileSync(`src/ci/${name}.ts`, 'utf8').split('\n')
      .filter((line) => !/^\s*(?:\/\/|\/?\*)/.test(line) && CONCEPT_ISSUE.test(line.replace(/\s\/\/.*$/, '')))
      .map((line) => `${name}: ${line.trim().slice(0, 120)}`));
    expect(offenders).toEqual([]);
  });
});
