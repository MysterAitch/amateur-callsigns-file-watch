import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { glossaryPage } from './build-v1-glossary.ts';
import { EXPLAINER_ANCHORS, OARC_WIKI, explained } from './explainer-links.ts';
import { CAVEAT_SOURCES } from '../../site/v1/copy.js';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// A reader of a committed report must be able to reach an explanation of the
// concept a claim leans on. Eight reports pointed at tracker issues instead:
// flags never verdicts (467), earliest surviving starts (800), pre-1977 starts
// (565), the claim ledger (361), and clock conventions (858); and, after those,
// what is derived or inferred (723), mass updates (801), and start dates carried
// over from an earlier licence (915, 918). The numbers the reports still carry
// say where something is recorded or followed up, and are not walked here.
// Test names follow Subject_Scenario_Outcome.

const SITE = 'https://mysteraitch.github.io/amateur-callsigns-file-watch/';
const CONCEPT_ISSUE = /(?:#|\bissues?[ /])(?:467|800|565|361|858|723|801|915|918)\b/i;

const reports = () => assertNonEmpty(
  fs.readdirSync('reports').filter((f) => f.endsWith('.md')).sort()
    .map((f) => ({ file: f, text: fs.readFileSync(path.join('reports', f), 'utf8') })),
  'committed reports',
);
const glossary = () => glossaryPage(fs.readFileSync('site/v1/glossary.html', 'utf8'), 'the glossary page');

describe('reports explain the concepts they lean on', { tags: ['unit'] }, () => {
  it('ExplainerLink_ForEveryConcept_LandsOnATermTheGlossaryPageShips', () => {
    for (const anchor of assertNonEmpty(Object.values(EXPLAINER_ANCHORS), 'explainer anchors')) {
      expect(glossary(), `no glossary term "${anchor}"`).toContain(`<dt id="${anchor}">`);
    }
    expect(explained('flags', 'flag')).toBe(`[flags](${SITE}glossary.html#def-flag)`);
  });

  it('ReportSource_ForDatesBefore1977_IsTheOneTheSiteLinksTo', () => {
    expect(OARC_WIKI).toEqual(CAVEAT_SOURCES['pre-1977']);
  });

  it('CommittedReport_SiteGlossaryLinks_AllResolveOnTheRootGlossary', () => {
    // Every link to the site's own address, so a mis-spelt page or a missing
    // fragment is an offender rather than something the scan steps over.
    const links = reports().flatMap(({ file, text }) => [...text.matchAll(/\]\(([^)\s]*mysteraitch\.github\.io[^)\s]*)\)/g)].map((m) => ({ file, url: m[1] ?? '' })));
    const offenders = links.filter(({ url }) => !url.startsWith(`${SITE}glossary.html#`) || !glossary().includes(`<dt id="${url.split('#')[1]}">`));
    expect(offenders).toEqual([]);
    // And every explained concept is reached from at least one report.
    const linked = new Set(links.map(({ url }) => url.split('#')[1]));
    expect(Object.values(EXPLAINER_ANCHORS).filter((anchor) => !linked.has(anchor))).toEqual([]);
  });

  it('CommittedReport_ConceptTheGlossaryExplains_IsNeverCitedAsAnIssueNumber', () => {
    expect('Flags, never verdicts (issue #467)').toMatch(CONCEPT_ISSUE);
    expect('(issue 467) and github.com/x/y/issues/800').toMatch(CONCEPT_ISSUE);
    expect('tracked as #4671').not.toMatch(CONCEPT_ISSUE);
    const offenders = reports().flatMap(({ file, text }) => text.split('\n').filter((line) => CONCEPT_ISSUE.test(line)).map((line) => `${file}: ${line.slice(0, 120)}`));
    expect(offenders).toEqual([]);
  });

  it('ReportGenerators_TextTheyPrint_CitesNoConceptIssueNumber', () => {
    // The reports are regenerated from these, so a number left here returns.
    const generators = ['column-drift', 'event-time-coherency', 'policy-invariants', 'reprocessing-stratification', 'sequence-analytics', 'state-at-t', 'survival-cohort', 'timezone-rendering', 'value-catalogue'];
    const offenders = generators.flatMap((name) => fs.readFileSync(`src/ci/${name}.ts`, 'utf8').split('\n')
      .filter((line) => !/^\s*(?:\/\/|\/?\*)/.test(line) && CONCEPT_ISSUE.test(line.replace(/\s\/\/.*$/, '')))
      .map((line) => `${name}: ${line.trim().slice(0, 120)}`));
    expect(offenders).toEqual([]);
  });
});
