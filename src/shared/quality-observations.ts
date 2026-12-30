/**
 * What a list is recorded as getting wrong (qualityObservations in its
 * meta.json), for both archive lanes: how a record is checked, and how a gap in
 * it is read. The fields are described on QualityObservation, in utils.ts.
 */

import { arrayOrProblem, describeShape, isPlainObject, type ValidationProblem } from './json-shape.ts';
import type { LeavesOut, QualityObservation } from './utils.ts';

/** A list's recorded gap: the statement for whoever keeps the archive, blank where there is none, and the reader's phrase. */
export function recordedGap(observations: readonly Pick<QualityObservation, 'statement' | 'coverageAffecting' | 'leavesOut'>[] | undefined): { coverageNote: string; leavesOut?: LeavesOut } {
  const omissions = (observations ?? []).filter(o => o.coverageAffecting === true);
  const leavesOut = omissions.find(o => o.leavesOut !== undefined)?.leavesOut;
  return { coverageNote: omissions.map(o => o.statement).join(' '), ...(leavesOut === undefined ? {} : { leavesOut }) };
}

/** Whether a recorded value can be set inside a sentence that brings its own full stop. */
export const isPhrase = (value: unknown): value is string => typeof value === 'string' && /^\S(.*[^\s.])?$/.test(value);

/**
 * Verified-quality observations are hand-curated and cited, so every one must
 * carry the date, a non-empty statement, and non-empty evidence (an observation
 * with no evidence is not an observation).
 */
export function qualityObservationProblems(value: unknown, metaPath: string): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  const qualityObservations = arrayOrProblem<QualityObservation>(value, 'qualityObservations', metaPath, problems);
  for (const [i, observation] of qualityObservations.entries()) {
    const at = `qualityObservations[${i}]`;
    if (!isPlainObject(observation)) {
      problems.push({ path: metaPath, problem: `${at} must be an object, got ${describeShape(observation)}` });
      continue;
    }
    if (!observation.observedAt || Number.isNaN(Date.parse(observation.observedAt))) {
      problems.push({ path: metaPath, problem: `${at}.observedAt is missing or not a date: ${observation.observedAt}` });
    }
    if (typeof observation.statement !== 'string' || observation.statement.trim() === '') {
      problems.push({ path: metaPath, problem: `${at}.statement is missing or empty` });
    }
    if (typeof observation.evidence !== 'string' || observation.evidence.trim() === '') {
      problems.push({ path: metaPath, problem: `${at}.evidence is missing or empty (a cited observation needs its citation)` });
    }
    if (observation.coverageAffecting !== undefined && typeof observation.coverageAffecting !== 'boolean') {
      problems.push({ path: metaPath, problem: `${at}.coverageAffecting must be a boolean when present` });
    }
    if (observation.leavesOut === undefined) continue;
    if (!isPlainObject(observation.leavesOut)) {
      problems.push({ path: metaPath, problem: `${at}.leavesOut must be an object, got ${describeShape(observation.leavesOut)}` });
      continue;
    }
    const leavesOut: { what?: unknown; letter?: unknown; everyAllocated?: unknown } = observation.leavesOut;
    if (!isPhrase(leavesOut.what)) {
      problems.push({ path: metaPath, problem: `${at}.leavesOut.what must be a phrase that completes "leaves out ...", with no full stop` });
    }
    if (leavesOut.letter !== undefined && (typeof leavesOut.letter !== 'string' || !/^[A-Z]$/.test(leavesOut.letter))) {
      problems.push({ path: metaPath, problem: `${at}.leavesOut.letter must be one capital letter when present` });
    }
    if (leavesOut.everyAllocated !== undefined && leavesOut.everyAllocated !== true) {
      problems.push({ path: metaPath, problem: `${at}.leavesOut.everyAllocated must be true, or left out` });
    }
    if (observation.coverageAffecting !== true) {
      problems.push({ path: metaPath, problem: `${at}.leavesOut needs coverageAffecting to be true, or no page shows it` });
    }
  }
  if (qualityObservations.filter(o => isPlainObject(o) && o.leavesOut !== undefined).length > 1) {
    problems.push({ path: metaPath, problem: 'qualityObservations may say what is left out (leavesOut) once: the pages show one phrase for a list' });
  }
  return problems;
}
