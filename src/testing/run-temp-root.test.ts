import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  ABANDONED_AFTER_MS,
  RUN_TEMP_ROOT_ENV,
  RUN_TEMP_ROOT_PREFIX,
  claimRunTempRoot,
  releaseRunTempRoot,
  runTempRootOwner,
  sweepAbandonedRunTempRoots,
} from './run-temp-root.ts';

// A stand-in for the machine's temporary folder; it sits inside this run's own
// root, so it is removed with everything else.
function machineTempFolder(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'run-temp-root-'));
}

const NOW = Date.UTC(2026, 11, 25, 16, 0, 0);
const THIS_RUN = 4242;
const LIVE_RUN = 5151;
const DEAD_RUN = 6060;
const isAlive = (pid: number): boolean => pid === THIS_RUN || pid === LIVE_RUN;

function directoryLastTouched(base: string, name: string, ageMs: number): string {
  const dir = path.join(base, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'left-behind.txt'), 'x');
  const when = new Date(NOW - ageMs);
  fs.utimesSync(dir, when, when);
  return dir;
}

const RECENT = 60_000;
const PAST_THE_LIMIT = ABANDONED_AFTER_MS + 60_000;

describe('the temporary folder of a test run (issue #1217)', { tags: ['unit'] }, () => {
  it('TestFile_DuringARun_GetsATemporaryFolderInsideTheRunsOwnRoot', () => {
    const root = process.env[RUN_TEMP_ROOT_ENV];
    expect(root, `${RUN_TEMP_ROOT_ENV} is not set in the test worker`).toBeDefined();
    expect(runTempRootOwner(root ?? ''), `${root} is not named as a run root`).toBeDefined();
    expect(path.resolve(os.tmpdir())).toBe(path.resolve(root ?? ''));
    expect(fs.statSync(os.tmpdir()).isDirectory()).toBe(true);
  });

  it('RunRoot_WhenClaimed_BecomesTheTemporaryFolderOnEveryPlatformsVariable', () => {
    const base = machineTempFolder();
    const env: NodeJS.ProcessEnv = { TEMP: base, UNRELATED: 'kept' };
    const root = claimRunTempRoot({ base, env, pid: THIS_RUN, now: NOW, isAlive });
    expect(path.dirname(root)).toBe(base);
    expect(runTempRootOwner(root)).toBe(THIS_RUN);
    expect(fs.statSync(root).isDirectory()).toBe(true);
    expect(env).toEqual({ TEMP: root, TMP: root, TMPDIR: root, [RUN_TEMP_ROOT_ENV]: root, UNRELATED: 'kept' });
  });

  it('RunRoot_WhenClaimedASecondTimeInTheSameRun_IsReusedRatherThanDuplicated', () => {
    const base = machineTempFolder();
    const env: NodeJS.ProcessEnv = {};
    const first = claimRunTempRoot({ base, env, pid: THIS_RUN, now: NOW, isAlive });
    const second = claimRunTempRoot({ base, env, pid: THIS_RUN, now: NOW, isAlive });
    expect(second).toBe(first);
    expect(fs.readdirSync(base)).toEqual([path.basename(first)]);
  });

  it('RunRoot_WhenTheInheritedOneNoLongerExists_IsReplacedByAFreshOne', () => {
    const base = machineTempFolder();
    const gone = path.join(base, `${RUN_TEMP_ROOT_PREFIX}${LIVE_RUN}-abc123`);
    const env: NodeJS.ProcessEnv = { [RUN_TEMP_ROOT_ENV]: gone };
    const root = claimRunTempRoot({ base, env, pid: THIS_RUN, now: NOW, isAlive });
    expect(root).not.toBe(gone);
    expect(fs.statSync(root).isDirectory()).toBe(true);
    expect(env[RUN_TEMP_ROOT_ENV]).toBe(root);
  });

  it('RunRoot_WhenReleasedByTheRunThatClaimedIt_IsRemovedWithEverythingTestsLeftInIt', () => {
    const base = machineTempFolder();
    const root = claimRunTempRoot({ base, env: {}, pid: THIS_RUN, now: NOW, isAlive });
    fs.mkdirSync(path.join(root, 'v1-selfcheck-ev-abc123', 'nested'), { recursive: true });
    fs.writeFileSync(path.join(root, 'v1-selfcheck-ev-abc123', 'nested', 'shard.json'), '{}');
    expect(releaseRunTempRoot(root, THIS_RUN)).toBe('removed');
    expect(fs.readdirSync(base)).toEqual([]);
  });

  it('RunRoot_WhenReleasedByARunStartedInsideItsOwner_IsLeftForTheOwner', () => {
    const base = machineTempFolder();
    const env: NodeJS.ProcessEnv = {};
    const outer = claimRunTempRoot({ base, env, pid: LIVE_RUN, now: NOW, isAlive });
    const inner = claimRunTempRoot({ base, env, pid: THIS_RUN, now: NOW, isAlive });
    expect(inner).toBe(outer);
    expect(releaseRunTempRoot(inner, THIS_RUN)).toBe('not-ours');
    expect(fs.existsSync(outer)).toBe(true);
  });

  it('Release_OfAFolderThisModuleDidNotMake_IsRefusedAndDeletesNothing', () => {
    const base = machineTempFolder();
    for (const name of ['somebody-elses-folder', `${RUN_TEMP_ROOT_PREFIX}no-process-id`]) {
      const precious = path.join(base, name);
      fs.mkdirSync(precious);
      fs.writeFileSync(path.join(precious, 'keep.txt'), 'x');
      expect(() => releaseRunTempRoot(precious, THIS_RUN), name).toThrow(/refusing to delete/);
      expect(fs.existsSync(path.join(precious, 'keep.txt')), name).toBe(true);
    }
  });

  it('RootOfAKilledRun_HoweverRecent_IsRemovedWhenTheNextRunStarts', () => {
    const base = machineTempFolder();
    const killed = directoryLastTouched(base, `${RUN_TEMP_ROOT_PREFIX}${DEAD_RUN}-abc123`, RECENT);
    const root = claimRunTempRoot({ base, env: {}, pid: THIS_RUN, now: NOW, isAlive });
    expect(fs.existsSync(killed)).toBe(false);
    expect(fs.readdirSync(base)).toEqual([path.basename(root)]);
  });

  it('RootOfARunStillAlive_WithinTheLimit_IsLeftAlone', () => {
    const base = machineTempFolder();
    const concurrent = directoryLastTouched(base, `${RUN_TEMP_ROOT_PREFIX}${LIVE_RUN}-abc123`, RECENT);
    expect(sweepAbandonedRunTempRoots(base, { now: NOW, isAlive })).toEqual([]);
    expect(fs.existsSync(path.join(concurrent, 'left-behind.txt'))).toBe(true);
  });

  it('RootWhoseProcessIdNowBelongsToSomethingElse_PastTheLimit_IsRemoved', () => {
    const base = machineTempFolder();
    directoryLastTouched(base, `${RUN_TEMP_ROOT_PREFIX}${LIVE_RUN}-abc123`, PAST_THE_LIMIT);
    directoryLastTouched(base, `${RUN_TEMP_ROOT_PREFIX}no-process-id`, PAST_THE_LIMIT);
    expect(sweepAbandonedRunTempRoots(base, { now: NOW, isAlive })).toEqual([
      `${RUN_TEMP_ROOT_PREFIX}${LIVE_RUN}-abc123`,
      `${RUN_TEMP_ROOT_PREFIX}no-process-id`,
    ]);
    expect(fs.readdirSync(base)).toEqual([]);
  });

  it('Sweep_OverOldEntriesThatAreNotRunRoots_LeavesThemAlone', () => {
    const base = machineTempFolder();
    const unrelated = directoryLastTouched(base, 'some-other-programs-cache', ABANDONED_AFTER_MS * 30);
    const lookalikeFile = path.join(base, `${RUN_TEMP_ROOT_PREFIX}${DEAD_RUN}-a-file`);
    fs.writeFileSync(lookalikeFile, 'x');
    directoryLastTouched(base, `${RUN_TEMP_ROOT_PREFIX}${DEAD_RUN}-abc123`, RECENT);
    expect(sweepAbandonedRunTempRoots(base, { now: NOW, isAlive })).toEqual([`${RUN_TEMP_ROOT_PREFIX}${DEAD_RUN}-abc123`]);
    expect(fs.existsSync(path.join(unrelated, 'left-behind.txt'))).toBe(true);
    expect(fs.existsSync(lookalikeFile)).toBe(true);
  });

  it('OwnerCheck_AgainstRealProcesses_SeesThisProcessAliveAndAnExitedOneDead', () => {
    // The other tests inject the liveness answer; this one exercises the real probe.
    // Only the probe is real: the clock is the one the folders are dated
    // against. Swept against the real clock, this run's own folder was past
    // the limit from a day after that date and the test failed for everyone.
    const base = machineTempFolder();
    const mine = directoryLastTouched(base, `${RUN_TEMP_ROOT_PREFIX}${process.pid}-abc123`, RECENT);
    // 2^31 - 1 is above the largest process id Linux or Windows hands out.
    directoryLastTouched(base, `${RUN_TEMP_ROOT_PREFIX}2147483647-abc123`, RECENT);
    expect(sweepAbandonedRunTempRoots(base, { now: NOW })).toEqual([`${RUN_TEMP_ROOT_PREFIX}2147483647-abc123`]);
    expect(fs.existsSync(mine)).toBe(true);
  });
});
