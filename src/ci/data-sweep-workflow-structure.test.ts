import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

// Data-sweep structure contract (#583/#588). The sweep is the one automated
// credential that can merge to `main`, so its fail-closed auto-merge fallback
// (#648), its Option A "landing must never go unseen" notification, and the
// split that keeps its write token away from everything that reads a
// publication (#1091) are pinned here rather than left to be caught by a live
// cron run. What the steps DO is the sibling behaviour test's.

const WORKFLOW = path.join('.github', 'workflows', 'data-sweep.yml');
const ALLOWLIST = path.join('.github', 'scripts', 'data-sweep-allowlist.sh');
const REGENERATE = path.join('.github', 'scripts', 'regenerate-reports.sh');
const CICD = path.join('.github', 'workflows', 'cicd.yaml');

// Normalise to LF so line-anchored patterns are line-ending agnostic (a
// Windows checkout carries CRLF; the Linux CI runner carries LF).
function read(file: string): string {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function workflow(): string {
  return read(WORKFLOW);
}

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}

interface Job {
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  steps: Step[];
}

interface Workflow {
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

function parsed(): Workflow {
  return yaml.load(workflow()) as Workflow;
}

function job(name: string): Job {
  const found = parsed().jobs[name];
  if (found === undefined) throw new Error(`job "${name}" not found in ${WORKFLOW}`);
  return found;
}

function script(jobName: string, stepName: string): string {
  const step = job(jobName).steps.find((s) => s.name === stepName);
  if (step?.run === undefined) throw new Error(`step "${stepName}" not found in job "${jobName}" of ${WORKFLOW}`);
  return step.run;
}

const openStep = (): string => script('sweep', 'Open PRs for data branches');
const commitStep = (): string => script('sweep', 'Commit regenerated files to data branches');
const everyScript = (jobName: string): string => job(jobName).steps.map((s) => s.run ?? '').join('\n');

// The data-only branch of the step that opens pull requests: from the
// auto-merge enable call to the matching `else` of the data-only /
// non-data-only split at the end of the loop.
function dataOnlyBranch(): string {
  const m = openStep().match(/\n {2}if \[ "\$data_only" = true \]; then\n([\s\S]*?)\n {2}else\n/);
  if (m === null) throw new Error(`data-only branch not found in ${WORKFLOW}`);
  return m[1];
}

describe('data-sweep.yml structure', { tags: ['unit'] }, () => {
  it('IssuesWritePermission_IsDeclared_ForTheLandingsDigest', () => {
    // The digest comment (gh issue create/comment) needs issues: write, in
    // the job that posts it.
    expect(job('sweep').permissions, 'issues: write is missing - the landings digest cannot be posted').toMatchObject({ issues: 'write' });
  });

  it('DataOnlyLanding_AssignsThePR_BeforeMerging', () => {
    // Option A visibility: every auto-merged data-only PR gets an assignee,
    // resolved from the repository's own owner field rather than a
    // hardcoded login, so the mechanism survives an ownership change.
    const branch = dataOnlyBranch();
    expect(branch, 'the data-only branch no longer assigns the landed PR').toMatch(/gh pr edit "\$pr_url" --add-assignee/);
    expect(branch, 'the assignee is no longer resolved from the repo owner field').toMatch(/gh api "repos\/\$GITHUB_REPOSITORY" --jq \.owner\.login/);
  });

  it('DataOnlyLanding_AppendsTheRollingDigest', () => {
    // The digest is additive by design: search-title / create-if-missing,
    // then a comment per landing - never an overwrite of prior entries.
    const branch = dataOnlyBranch();
    expect(branch, 'the rolling digest issue title changed or is missing').toMatch(/Data landings \(rolling digest\)/);
    expect(branch, 'the digest no longer searches for an existing issue by title before creating one').toMatch(/gh issue list --state open --search/);
    expect(branch, 'the digest no longer appends a comment per landing').toMatch(/gh issue comment "\$digest_number"/);
  });

  it('FailClosedAutoMergeFallback_IsUnchanged', () => {
    // #648: enabling auto-merge failing must still park the PR and fail the
    // job, never fall back to a direct merge past pending checks. This must
    // hold regardless of the Option A additions layered after it.
    const branch = dataOnlyBranch();
    // Auto-merge is enabled only on the commit the allowlist was asked about:
    // GitHub refuses the call when the pull request's head is any other.
    expect(branch, 'the fail-closed auto-merge fallback regressed').toMatch(/if ! gh pr merge --auto --merge --delete-branch "\$pr_url" --match-head-commit "\$tip"; then/);
    expect(branch, 'auto-merge failure no longer fails the job').toMatch(/failed=1\n\s*continue/);
    expect(openStep(), 'the step no longer ends on what its branches recorded').toMatch(/\nexit "\$failed"\n?$/);
    expect(workflow(), 'a direct-merge fallback (|| gh pr merge --merge) has reappeared - this fails OPEN').not.toMatch(/\|\|\s*gh pr merge --merge/);
    // The only merge calls anywhere: enabling auto-merge, and withdrawing it.
    const merges = workflow().match(/gh pr merge [^\n]*/g) ?? [];
    expect(merges.map((m) => m.replace(/ "\$pr_url".*$/, '')).sort()).toEqual(['gh pr merge --auto --merge --delete-branch', 'gh pr merge --disable-auto']);
  });

  it('WithdrawingAutoMerge_IsAJobOfItsOwn_ThatNothingElseInTheSweepCanStop', () => {
    // Were it a later part of the sweep, a failure before it - in planning,
    // in regeneration, in committing, or on an earlier branch - would leave
    // auto-merge on a branch that is no longer data.
    const guard = parsed().jobs.guard;
    expect(guard.needs, 'the guard waits for another job').toBeUndefined();
    expect(guard.if, 'the guard is conditional').toBeUndefined();
    expect(guard.permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
    const text = script('guard', 'Withdraw auto-merge from branches that are no longer data');
    expect(text, 'one failing command would stop the guard before later branches are judged').not.toMatch(/^\s*set -[a-z]*e/m);
    expect(text).toMatch(/gh pr merge --disable-auto "\$pr_url"/);
    expect(text, 'the guard no longer ends on what its branches recorded').toMatch(/\nexit "\$failed"\n?$/);
    // And only there: no other job turns auto-merge off.
    for (const name of ['plan', 'regenerate', 'sweep']) expect(everyScript(name)).not.toContain('--disable-auto');
  });

  it('NonDataOnlyLanding_NeverGetsTheDigestOrAssignee', () => {
    // The digest and assignee are additive ON TOP OF an auto-merge that
    // actually happened; a non-data-only PR is parked for human review
    // instead and must keep its existing, unchanged comment-only behaviour.
    const step = openStep();
    const elseBranch = step.slice(step.lastIndexOf('\n  else\n'));
    expect(elseBranch, 'the non-data-only branch gained the digest/assignee calls').not.toMatch(/add-assignee|Data landings/);
    expect(elseBranch, 'the non-data-only human-review comment regressed').toMatch(/needs human review/);
  });
});

// The auto-merge credential must only ever land pure data publications: the
// sweep watches ONLY `data/*` branches, and its allowlist admits only archived
// data paths and the two generated ones, so ingested code/xlsx (the `ingest/*`
// lane) can never reach auto-merge (issue #969). This locks that structural
// invariant.
describe('data-sweep.yml auto-merge path allowlist (issue #969)', { tags: ['unit'] }, () => {
  it('SweepScope_OnlyDataStarBranches_AreWatchedNeverIngestOrCode', () => {
    const wf = workflow();
    // The fetch and the enumeration both target data/* and nothing else.
    expect(wf, 'the sweep no longer fetches only data/* branches').toMatch(/git fetch origin '\+refs\/heads\/data\/\*:refs\/remotes\/origin\/data\/\*'/);
    const enumerations = wf.match(/git for-each-ref[^\n]*/g) ?? [];
    expect(enumerations.length, 'no step enumerates branches').toBeGreaterThan(0);
    for (const line of enumerations) expect(line, 'a step enumerates something other than data/* branches').toContain("'refs/remotes/origin/data/*'");
    // The ingest/* lane (bundled converter code + regenerated masters) is never
    // swept, so it can never be auto-merged.
    expect(wf, 'the sweep now watches an ingest/* ref - ingested code could auto-merge').not.toMatch(/refs\/(heads|remotes\/origin)\/ingest/);
    expect(wf, 'the scope note documenting that ingest/* is ignored has gone').toMatch(/ingest\/\*/);
  });

  it('DataOnlyAllowlist_AdmitsOnlyArchivedAndGeneratedPaths', () => {
    const list = read(ALLOWLIST);
    // archive/* plus the named data files, the two generated paths, and a
    // catch-all that refuses everything else.
    expect(list, 'the archive/* allowlist entry regressed').toMatch(/\n\s*archive\/\*\)\s*;;/);
    expect(list, 'the catch-all that rejects anything outside the allowlist regressed - the sweep could fail OPEN').toMatch(/\n\s*\*\) refuse "\$p" ;;\n/);
    expect(list, 'refusing no longer records that something was refused').toMatch(/\nrefuse\(\) \{\n[^}]*outside=1\n\}/);
    expect(list, 'the script no longer exits with what the catch-all found').toMatch(/\nexit "\$outside"\n/);
    const paths = list.match(/case "\$p" in\n([\s\S]*?)\n\s*esac/);
    const accepted = [...(paths === null ? '' : `\n${paths[1]}`).matchAll(/\n\s+([^\n()]+)\)\s*;;/g)].flatMap((m) => m[1].split('|')).sort();
    expect(accepted, 'the set of paths a data publication may change has changed - this is what auto-merges').toEqual([
      'amateur-callsigns-raw.csv',
      'archive/*',
      'docs/dataset-status.md',
      'latest-meta.json',
      'latest-raw-sorted.csv',
      'latest-raw-sorted.json',
      'latest-raw.csv',
      'latest.json',
      'metadata-download-info.json',
      'reports/*',
    ]);
  });

  it('DataOnlyAllowlist_AdmitsOnlyPlainFilesAndRemovals_NeverALinkOrASubmodule', () => {
    // What the script does with each is in the executed tests; this holds the
    // list of modes still, because it too is what auto-merges.
    const modes = read(ALLOWLIST).match(/case "\$new_mode" in\n([\s\S]*?)\n\s*esac/);
    expect(modes, 'the allowlist no longer judges what kind of entry a path holds').not.toBeNull();
    const body = modes === null ? '' : `\n${modes[1]}`;
    const accepted = [...body.matchAll(/\n\s+([^\n()]+)\)\s*;;/g)].flatMap((m) => m[1].split('|')).sort();
    expect(accepted).toEqual(['000000', '100644', '100755']);
    expect(body, 'any other mode is no longer refused').toMatch(/\n\s*\*\)\n\s*refuse [^\n]*\n\s*continue\n\s*;;/);
  });

  it('CodeAndWorkbookPaths_AreNeverAllowlisted_SoNeverAutoMerge', () => {
    const allowlist = read(ALLOWLIST).match(/case "\$p" in\n([\s\S]*?)\n\s*esac/);
    expect(allowlist, 'the allowlist block is missing').not.toBeNull();
    const body = allowlist === null ? '' : allowlist[1];
    // A branch touching code or a workbook must fall through to the catch-all,
    // so none of these may appear as an accepting case.
    expect(body, 'source code was added to the auto-merge allowlist').not.toMatch(/src\//);
    expect(body, 'a workbook extension was added to the auto-merge allowlist').not.toMatch(/\.xlsx/);
    expect(body, 'an ingest/* path was added to the auto-merge allowlist').not.toMatch(/ingest\//);
    expect(body, 'a workflow path was added to the auto-merge allowlist').not.toMatch(/\.github\//);
  });

  it('EveryJudgementOfABranch_AsksTheOneAllowlist_WithRenamesOff', () => {
    // Four places judge a branch: the guard, the plan, the job about to run
    // code over it, and the step that opens its pull request. Each must ask
    // the shared script, with each entry's mode beside its path, and with
    // rename detection off - with it on, a file moved out of src/ into
    // archive/ is listed under its new name alone and its removal is never
    // judged.
    const judgements = [
      script('guard', 'Withdraw auto-merge from branches that are no longer data'),
      script('plan', 'Plan regeneration'),
      script('regenerate', "Merge the publication into main's tree"),
      openStep(),
    ];
    for (const text of judgements) {
      expect(text, 'a step judges a branch without the shared allowlist').toMatch(/git diff --no-renames --raw "[^"\n]+\.\.\.[^"\n]+" \| bash \.github\/scripts\/data-sweep-allowlist\.sh/);
    }
    const asked = workflow().match(/[^\n]*\| bash \.github\/scripts\/data-sweep-allowlist\.sh/g) ?? [];
    expect(asked.length).toBeGreaterThanOrEqual(judgements.length);
    for (const call of asked) expect(call, 'the allowlist is asked without modes, or with rename detection on').toMatch(/git diff --no-renames --raw "/);
    const listings = workflow().match(/git diff [^\n|]*--(name-only|raw)[^\n|]*/g) ?? [];
    expect(listings.length).toBeGreaterThan(0);
    for (const listing of listings) expect(listing, 'a listing of changes has rename detection on').toContain('--no-renames');
    expect(workflow(), 'the workflow carries an allowlist of its own beside the shared one').not.toMatch(/case "\$p" in/);
  });
});

// Issue #1091: the sweep regenerates the reports and the status file before it
// opens a publication's pull request. That puts package installs and parsers
// in the workflow that holds the credential reaching main, so which job may do
// what is the thing to hold still.
describe('data-sweep.yml job split (issue #1091)', { tags: ['unit'] }, () => {
  it('WorkflowDefault_GrantsNothing_SoEachJobDeclaresItsOwn', () => {
    expect(parsed().permissions).toEqual({});
  });

  it('OnlyTheSweepJob_MayWriteToTheRepository_AndOnlyTheGuardBesidesItMayEditAPullRequest', () => {
    const jobs = parsed().jobs;
    expect(Object.keys(jobs).sort()).toEqual(['guard', 'plan', 'regenerate', 'sweep']);
    expect(jobs.guard.permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
    expect(jobs.plan.permissions).toEqual({ contents: 'read', 'pull-requests': 'read' });
    expect(jobs.regenerate.permissions).toEqual({ contents: 'read' });
    expect(jobs.sweep.permissions).toEqual({ contents: 'write', 'pull-requests': 'write', issues: 'write' });
  });

  it('JobsThatPushNothing_DoNotKeepTheirTokenInTheCheckout', () => {
    for (const name of ['guard', 'plan', 'regenerate']) {
      const checkout = job(name).steps.find((s) => s.uses?.startsWith('actions/checkout@'));
      expect(checkout?.with, `${name} persists its credentials`).toMatchObject({ 'persist-credentials': false });
    }
  });

  it('TheJobHoldingTheWriteToken_RunsNoPackageAndNoRepositoryProgram', () => {
    // git, gh, and the allowlist script only. No install, no node, no npm,
    // and no action beyond the checkout and the artefact download.
    const scripts = everyScript('sweep');
    expect(scripts).not.toMatch(/(^|[\s;&|(])(npm|npx|node|tsx)\s/);
    // Nor do the other two jobs that only judge.
    for (const name of ['guard', 'plan']) {
      expect(everyScript(name), `${name} runs a package or a program`).not.toMatch(/(^|[\s;&|(])(npm|npx|node|tsx)\s/);
      expect(job(name).steps.map((s) => s.uses?.split('@')[0]).filter((u) => u !== undefined)).toEqual(['actions/checkout']);
    }
    // The same pattern does find the installs where they belong, so its
    // silence above is not a pattern that can find nothing.
    expect(everyScript('regenerate')).toMatch(/(^|[\s;&|(])(npm|npx|node|tsx)\s/);
    const programs = scripts.match(/\bbash [^\n]*/g) ?? [];
    for (const call of programs) expect(call).toMatch(/^bash \.github\/scripts\/data-sweep-allowlist\.sh/);
    const actions = job('sweep').steps.map((s) => s.uses).filter((u): u is string => u !== undefined);
    expect(actions.map((u) => u.split('@')[0])).toEqual(['actions/checkout', 'actions/download-artifact']);
  });

  it('TheJobThatRunsCode_JudgesTheCommitBeforeInstallingOrRunningAnything', () => {
    const steps = job('regenerate').steps;
    const position = (match: (s: Step) => boolean): number => steps.findIndex(match);
    const judged = position((s) => s.name === "Merge the publication into main's tree");
    const installed = position((s) => s.run === 'npm ci');
    const generated = position((s) => s.run === 'bash .github/scripts/regenerate-reports.sh');
    const status = position((s) => s.run?.trim() === 'rm -f docs/dataset-status.md\nnpm run dataset:status');
    expect(judged, 'the judging step is missing').toBeGreaterThan(-1);
    expect(installed, 'npm ci runs before the branch is judged').toBeGreaterThan(judged);
    expect(generated, 'the reports are regenerated before the install').toBeGreaterThan(installed);
    expect(status, 'the dataset status step is missing').toBeGreaterThan(-1);
  });

  it('BranchNames_ReachScriptsThroughTheEnvironment_NeverThroughTheTemplate', () => {
    // A branch name is chosen by whoever pushed it. Expanded into a script by
    // the workflow template it would be run as part of that script.
    for (const [name, definition] of Object.entries(parsed().jobs)) {
      for (const step of definition.steps) {
        expect(step.run ?? '', `a script in ${name} expands a template expression`).not.toContain('${{');
      }
    }
  });

  it('CommitStep_StagesOnlyTheTwoGeneratedPaths_AndNeverForcesAPush', () => {
    const step = commitStep();
    const staged = step.match(/ add [^\n]*/g) ?? [];
    expect(staged).toEqual([' add --quiet --detach "$work" "$tip"', ' add --all --force -- reports', ' add --force -- docs/dataset-status.md']);
    const pushes = workflow().match(/git push [^\n]*/g) ?? [];
    for (const push of pushes) expect(push, 'a push is forced').not.toMatch(/--force|-f\b|\+/);
    expect(step, 'the step no longer checks what it is about to push').toMatch(/git diff --no-renames --name-only "\$tip" "\$new"/);
    expect(step, 'the step no longer checks that the branch merges back to the regenerated bytes').toMatch(/git merge-tree --write-tree origin\/main "\$new"/);
  });

  it('DataOnlyPullRequest_IsOpenedOnlyAtACommitWhoseFilesWereRegenerated', () => {
    const step = openStep();
    const guard = step.indexOf('grep -qxF "$branch $tip" "$READY_FILE"');
    const create = step.indexOf('gh pr create');
    expect(guard, 'the pull request step no longer asks whether the branch was regenerated').toBeGreaterThan(-1);
    expect(create, 'a pull request is created before that is asked').toBeGreaterThan(guard);
  });

  it('StalenessInputs_CoverEverythingGoldenMasterHashes_SoNoReportChangeGoesUnflagged', () => {
    // The notice on an open pull request compares main then and now over a
    // list of paths. It must hold every input golden-master keys its cache
    // on, or a change that moves a report could pass without the notice.
    const declared = openStep().match(/regeneration_inputs=\(([^)]*)\)/);
    expect(declared, 'the list of regeneration inputs is missing').not.toBeNull();
    const inputs = declared === null ? [] : declared[1].trim().split(/\s+/);
    const closure = read(CICD).match(/golden-master:[\s\S]*?uses: \.\/\.github\/actions\/closure-hash\n\s+with:\n\s+paths: ([^\n]+)/);
    expect(closure, 'the golden-master closure paths were not found').not.toBeNull();
    const hashed = closure === null ? [] : closure[1].trim().split(/\s+/);
    expect(hashed.length).toBeGreaterThan(10);
    const uncovered = hashed.filter((p) => !inputs.some((i) => p === i || p.startsWith(`${i}/`)));
    expect(uncovered).toEqual([]);
  });
});

// One script regenerates the reports, for the check that compares them and
// for the sweep that commits them.
describe('shared report regeneration (issue #1091)', { tags: ['unit'] }, () => {
  it('Regeneration_BuildsTheParquetThenTheProjection_ThenSweepsAnEmptiedDirectory', () => {
    const text = read(REGENERATE);
    const order = [
      'node src/v2/build-ledger-db.ts "$RUNNER_TEMP/claims.parquet" --parquet-only',
      'node src/v2/build-builder-projection.ts "$RUNNER_TEMP/builder-projection"',
      'rm -rf reports',
      'CLAIMS_PARQUET="$RUNNER_TEMP/claims.parquet" BUILDER_PROJECTION_DIR="$RUNNER_TEMP/builder-projection" npm run reports:sweep',
    ].map((line) => text.indexOf(`\n${line}\n`));
    expect(order.every((at) => at > -1), `a stage is missing: ${order.join(', ')}`).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('BothWorkflows_CallTheSharedScript_AndNeitherCarriesItsOwnCopy', () => {
    const call = 'bash .github/scripts/regenerate-reports.sh';
    expect(everyScript('regenerate')).toContain(call);
    const cicd = read(CICD);
    const goldenMaster = cicd.slice(cicd.indexOf('\n  golden-master:\n'), cicd.indexOf('\n  build-site-databases:\n'));
    expect(goldenMaster).toContain(call);
    for (const text of [workflow(), goldenMaster]) {
      expect(text, 'a workflow runs the report sweep itself, beside the shared script').not.toMatch(/npm run reports:sweep|build-ledger-db\.ts|build-builder-projection\.ts/);
    }
  });
});
