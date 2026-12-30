/**
 * Links from a generated report to the site's own explanation of a concept the
 * report leans on.
 *
 * The committed reports are read as markdown in the repository, away from the
 * site, so a link is absolute. It names the ROOT glossary, not the one under
 * /v0/, so it outlives that tree. explainer-links.test.ts holds every anchor
 * here to a term the glossary page ships, and the reports to these links rather
 * than to a tracker number, which a reader cannot follow to an explanation.
 */

const GLOSSARY_URL = 'https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html';

export const EXPLAINER_ANCHORS = {
  flag: 'def-flag',
  earliestSurviving: 'def-earliest-surviving',
  pre1977: 'def-pre1977',
  claimLedger: 'def-claim-ledger',
  policyInvariant: 'def-policy-invariant',
  clockConvention: 'def-clock-convention',
  derived: 'def-derived',
  inferred: 'def-inferred',
  massUpdate: 'def-mass-update-episode',
  carriedOrigin: 'def-carried-origin',
} as const;

/**
 * The wiki that reports start dates before 1977 to be unreliable. Written here
 * as well as in the site's wording file (site/v1/copy.js) because a report's
 * cache is keyed on every file its code imports: reading it from there would
 * rebuild the reports at each change of wording. explainer-links.test.ts holds
 * the two the same.
 */
export const OARC_WIKI = { named: 'OARC community wiki', href: 'https://wiki.oarc.uk/uk-callsigns' } as const;

/** A markdown link to the glossary's explanation of a concept. */
export function explained(text: string, concept: keyof typeof EXPLAINER_ANCHORS): string {
  return `[${text}](${GLOSSARY_URL}#${EXPLAINER_ANCHORS[concept]})`;
}
