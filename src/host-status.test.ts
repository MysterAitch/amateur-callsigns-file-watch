import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { SCHEDULED_HHMM, WINDOW_MIN } from './shared/fetch-schedule.ts';
import { WHAT_TO_DO, localTimeZone } from './shared/host-deployment.ts';
import { describeCommit, shortCommit } from './shared/checkout-commit.ts';
import { ownerLines, parseUsers, renderHostStatus, satisfiesMinimum, timeInBothZones, wrongOwners } from './host-status-report.ts';

// Each scenario is a constructed checkout whose answer is known in advance. The
// command itself is run from a copy that holds the source files and nothing
// else, so a package import anywhere beneath it fails the test, and under Node's
// permission model, so a write, a started process, or (where this Node can
// refuse one) a connection fails it too.

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const COMMIT = '0123456789abcdef0123456789abcdef01234567';

let root: string;

function write(relative: string, text: string): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function writeJson(relative: string, value: unknown): void {
  write(relative, JSON.stringify(value));
}

function copySource(): void {
  for (const file of ['src/host-status.ts', 'src/host-status-report.ts', 'src/shared/checkout-commit.ts', 'src/shared/clean-text.ts', 'src/shared/fetch-schedule.ts', 'src/shared/host-deployment.ts', 'src/shared/installed-packages.ts', 'src/shared/json-shape.ts', 'src/shared/node-pin.ts']) {
    write(file, fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'));
  }
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'host-status-')));
  copySource();
  writeJson('package.json', { type: 'module', engines: { node: '>=20.0.0' } });
  write('.nvmrc', `${process.versions.node}\n`);
  writeJson('package-lock.json', { packages: { 'node_modules/axios': { version: '1.20.0' } } });
  writeJson('node_modules/axios/package.json', { version: '1.20.0' });
  writeJson('node_modules/.package-lock.json', { packages: { 'node_modules/axios': { version: '1.20.0' } } });
  write('.git/HEAD', 'ref: refs/heads/main\n');
  write('.git/refs/heads/main', `${COMMIT}\n`);
  writeJson('.notify-state.json', { consecutiveFailures: 0, lastSuccessAt: '2026-11-29T14:02:00Z', lastRunWindowId: '2026-11-29T14:00' });
  tickFinishedAt('2026-11-29T11:58:00');
});

// The state file's own time is when a tick last finished.
function tickFinishedAt(time: string): void {
  fs.utimesSync(path.join(root, '.notify-state.json'), new Date(time), new Date(time));
}

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function status(now = '2026-11-29T12:00:00'): string {
  const zone = localTimeZone();
  return renderHostStatus(root, new Date(now), { zone, recordedByRunner: false, shellZone: zone });
}

function runCommand(env: NodeJS.ProcessEnv = {}): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(process.execPath, ['--permission', '--allow-fs-read=*', path.join(root, 'src/host-status.ts')], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

// Renders at a fixed moment in a zone, in a process started in that zone.
function statusInZone(shellZone: string, now: string): string {
  const script = `
    import { adoptRunnerZone, renderHostStatus } from ${JSON.stringify(pathToFileURL(path.join(root, 'src/host-status-report.ts')).href)};
    const zones = adoptRunnerZone(${JSON.stringify(root)});
    console.log(renderHostStatus(${JSON.stringify(root)}, new Date(${JSON.stringify(now)}), zones));
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, TZ: shellZone } });
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout;
}

describe('the status command as an operator runs it', { tags: ['unit'] }, () => {
  it('StatusCommand_WhenNodeModulesIsMissing_StillReportsAndSaysSo', () => {
    fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
    const run = runCommand();
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('node_modules is missing');
    expect(run.stdout).toContain(`Commit     ${COMMIT} (main)`);
  });

  it('StatusCommand_WhenRun_LeavesEveryFileAsItWas', () => {
    const snapshot = (): string[] => fs.readdirSync(root, { recursive: true, withFileTypes: true })
      .map((entry) => path.join(entry.parentPath, entry.name))
      .map((file) => `${file} ${fs.statSync(file).mtimeMs} ${fs.statSync(file).size}`)
      .sort();
    const before = snapshot();
    expect(before.length).toBeGreaterThan(10);
    expect(runCommand().status).toBe(0);
    expect(snapshot()).toEqual(before);
  });

  it('StatusCommand_WhenTheHostHoldsNotificationSecrets_NeverShowsThem', () => {
    write('.env', 'NTFY_TOPIC_URL=https://ntfy.example.com/private-topic\n');
    const run = runCommand({ NTFY_TOPIC_URL: 'https://ntfy.example.com/private-topic' });
    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain('private-topic');
  });

  // Root is simulated by what the process reports its user to be, since a test
  // cannot become root. The report is replaced by a marker, so that loading it
  // at all would show.
  it('StatusCommand_WhenRunAsRoot_RefusesBeforeLoadingAnythingAndGivesNoCommand', () => {
    write('src/host-status-report.ts', "console.log('REPORT LOADED'); export function printHostStatus() {}");
    const asRoot = 'data:text/javascript,process.getuid = () => 0;';
    const run = spawnSync(process.execPath, ['--import', asRoot, path.join(root, 'src/host-status.ts')], { encoding: 'utf8' });
    expect(run.status).toBe(3);
    expect(run.stderr).toContain('Run it as the service user, as the README section "Check the host and install updates" shows.');
    expect(run.stderr).not.toContain('runuser');
    expect(run.stdout).toBe('');
  });

  it('StatusCommand_AsAnyOtherUser_LoadsTheReport', () => {
    write('src/host-status-report.ts', "console.log('REPORT LOADED'); export function printHostStatus() {}");
    const asService = 'data:text/javascript,process.getuid = () => 998;';
    const run = spawnSync(process.execPath, ['--import', asService, path.join(root, 'src/host-status.ts')], { encoding: 'utf8' });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('REPORT LOADED');
  });
});

describe('what the status report says', { tags: ['unit'] }, () => {
  it('StatusReport_OnAHealthyHost_WarnsOfNothingButTheZone', () => {
    const warnings = status().split('\n').filter((line) => line.includes('WARNING'));
    expect(warnings.filter((line) => !line.includes('Europe/London') && !line.includes('belongs to') && !line.includes('not owned by'))).toEqual([]);
  });

  it('StatusReport_Always_ShowsEverySlotTheRunnerUses', () => {
    const report = status();
    expect(report).toContain(SCHEDULED_HHMM.join(', '));
    expect(report).toContain(`${WINDOW_MIN} minutes either side`);
  });

  it('StatusReport_WhenTicksHaveStopped_WarnsThatTheTimerMayBeStopped', () => {
    expect(status()).toContain('Last tick  Sun 29 Nov 2026 11:58');
    expect(status()).not.toContain('no tick has finished for');
    tickFinishedAt('2026-11-29T08:00:00');
    expect(status()).toContain('WARNING    no tick has finished for 240 minutes; the timer may be stopped');
  });

  it('StatusReport_WhenTheStateFileIsNotAnOrdinaryFile_SaysItCannotBeRead', () => {
    fs.rmSync(path.join(root, '.notify-state.json'));
    fs.mkdirSync(path.join(root, '.notify-state.json'));
    expect(status()).toContain('.notify-state.json cannot be read');
  });

  it('StatusReport_WhenTheFailureCountIsNotACount_SaysItIsUnreadable', () => {
    for (const count of ['1e999', '-3', '1.5']) {
      write('.notify-state.json', `{"consecutiveFailures": ${count}}`);
      expect(status(), count).toContain('the failure count is unreadable');
    }
  });

  it('StatusReport_WhenStoredNamesHoldTerminalControls_DoesNotPassThemOn', () => {
    const escape = String.fromCharCode(27);
    writeJson('.notify-state.json', { consecutiveFailures: 0, lastRunWindowId: `window${escape}[2J` });
    writeJson('package-lock.json', { packages: { 'node_modules/axios': { version: `9${escape}[2J` } } });
    const report = status();
    expect(report).toContain('window [2J');
    expect(report).toContain('package-lock.json lists a package with an unusable name or version');
    expect(report).not.toContain(escape);
  });

  it('StatusReport_WhenNoStateFileExists_SaysNoTickHasFinished', () => {
    fs.rmSync(path.join(root, '.notify-state.json'));
    expect(status()).toContain('no tick has finished in this checkout');
  });

  it('StatusReport_WhenTheStateFileIsCorrupt_SaysSoWithoutQuotingIt', () => {
    for (const text of ['{"consecutiveFailures": 3, "secret', '[]', 'null', '']) {
      write('.notify-state.json', text);
      const report = status();
      expect(report, text).toContain('.notify-state.json is corrupt');
      expect(report, text).not.toContain('secret');
    }
  });

  it('StatusReport_WhenStateFieldsHoldTheWrongTypes_SaysSoRatherThanGuessing', () => {
    writeJson('.notify-state.json', { consecutiveFailures: 'many', lastSuccessAt: 'yesterday', lastRunWindowId: 7 });
    const report = status();
    expect(report).toContain('the failure count is unreadable');
    expect(report).toContain('recorded at an unreadable time');
    expect(report).toContain('Window     none recorded');
  });

  it('StatusReport_DuringAFailureStreak_ShowsItsLengthAndLastError', () => {
    writeJson('.notify-state.json', { consecutiveFailures: 3, lastErrorMessage: 'the page was a challenge' });
    expect(status()).toContain('3 consecutive failures: the page was a challenge');
  });

  it('StatusReport_WhenAStoredMessageHoldsTerminalControls_DoesNotPassThemOn', () => {
    const escape = String.fromCharCode(27);
    const override = String.fromCharCode(0x202e);
    writeJson('.notify-state.json', { consecutiveFailures: 1, lastErrorMessage: `before${escape}[2J\nafter${override}end` });
    const report = status();
    expect(report).toContain('1 consecutive failure: before [2J after end');
    expect(report).not.toContain(escape);
    expect(report).not.toContain(override);
  });

  // A host with everything wrong, so that every line the report can add is there.
  it('StatusReport_WhateverIsWrong_GivesNoCommandAndNamesTheReadmeSection', () => {
    writeJson('.notify-state.json', { consecutiveFailures: 2, lastErrorMessage: 'a failure', lastTickTimeZone: 'UTC' });
    tickFinishedAt('2026-11-29T08:00:00');
    writeJson('package-lock.json', { packages: { 'node_modules/axios': { version: '1.21.0' } } });
    writeJson('.install-previous/left-behind/package.json', { version: '1.0.0' });
    writeJson('package.json', { type: 'module', engines: { node: '>=999.0.0' } });
    const uid = process.getuid?.() ?? 0;
    const report = `${statusInZone('UTC', '2026-07-01T12:00:00Z')}\n${ownerLines(root, parseUsers(`callsign-data-mirror:x:${uid + 1}:\n`)).join('\n')}`;
    expect(report).toContain('What to do: the README section "Check the host and install updates", read on GitHub.');
    expect(report).not.toMatch(/\b(runuser|sudo|su -|bash|systemctl|timedatectl|journalctl|npm ci|npm install|rm -|mv -|chown|safe\.directory|update-service)/);
  });

  it('ReadmeSection_NamedByTheReportAndTheAlert_Exists', () => {
    const named = /"([^"]+)"/.exec(WHAT_TO_DO)?.[1];
    expect(fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8')).toMatch(new RegExp(`^### (\\d+\\. )?${named}\\r?$`, 'm'));
    expect(fs.readFileSync(path.join(REPO_ROOT, 'src/host-status.ts'), 'utf8')).toContain(`README section "${named}" shows`);
  });

  it('StatusReport_WhenAnInstallLeftOldPackagesBehind_SaysSoWithoutCallingThemDrift', () => {
    expect(status()).not.toContain('.install-previous');
    writeJson('.install-previous/left-behind/package.json', { version: '1.0.0' });
    expect(status()).toContain('.install-previous holds old packages');
    expect(status()).toContain('Installed  match package-lock.json');
  });

  it('StatusReport_WhenOldPackagesAreSetAside_SaysTheScheduledRunInstallsNothingMeanwhile', () => {
    writeJson('.install-previous/left-behind/package.json', { version: '1.0.0' });
    expect(status()).toContain('the scheduled run installs nothing while it is there');
  });

  it('StatusReport_AfterAnAutomaticInstall_SaysWhenItStartedAndHowItEnded', () => {
    expect(status()).not.toContain('Automatic');
    for (const [outcome, said] of [['installed', 'installed'], ['failed', 'failed'], [undefined, 'did not finish, or is running now']] as const) {
      writeJson('.notify-state.json', { consecutiveFailures: 0, lastPackageInstallStartedAt: '2026-11-29T11:00:00Z', lastPackageInstallOutcome: outcome });
      expect(status(), String(outcome)).toMatch(new RegExp(`Automatic  the last install started .*29 Nov 2026 11:00 GMT.*: ${said}\\n`));
    }
  });

  it('StatusReport_WhenAnAutomaticInstallLeftItsWorkBehind_SaysSo', () => {
    expect(status()).not.toContain('.install-next');
    writeJson('.install-next/node_modules/partial/package.json', { version: '1.0.0' });
    expect(status()).toContain('.install-next holds an automatic install that is running or was stopped part way');
  });

  it('StatusReport_WhenNodeIsOlderThanRequired_WarnsAndOtherwiseDoesNot', () => {
    expect(status()).not.toContain('TOO OLD');
    writeJson('package.json', { engines: { node: '>=999.0.0' } });
    expect(status()).toContain('requires >=999.0.0: WARNING, TOO OLD');
  });

  it('StatusReport_WhenTheRequirementIsMissingOrInAnotherForm_SaysItWasNotCompared', () => {
    writeJson('package.json', { engines: { node: '^26 || ^28' } });
    expect(status()).toContain('not compared');
    fs.rmSync(path.join(root, 'package.json'));
    expect(status()).toContain('the required version could not be read');
  });

  // Information, whichever way it differs: a warning would make an upgrade made
  // ahead of the pin look like a fault, and the scheduled run already alerts.
  it('StatusReport_WhenNodeIsOlderOrNewerThanThePin_SaysWhichWithoutWarning', () => {
    const major = Number(process.versions.node.split('.')[0]);
    expect(status()).toContain(`Node pin   ${process.versions.node} in .nvmrc, which is the version running`);
    write('.nvmrc', `${major + 1}.0.0\n`);
    expect(status()).toContain(`Node pin   ${major + 1}.0.0 in .nvmrc; the Node running is older`);
    write('.nvmrc', `${major - 1}.0.0\n`);
    expect(status()).toContain(`Node pin   ${major - 1}.0.0 in .nvmrc; the Node running is newer`);
    expect(status().split('\n').filter((line) => line.includes('Node') && line.includes('WARNING'))).toEqual([]);
  });

  it('StatusReport_WhenThePinIsMissingOrMalformed_SaysItWasNotComparedWithoutQuotingIt', () => {
    write('.nvmrc', `26${String.fromCharCode(27)}[2J\n`);
    expect(status()).toContain('Node pin   not compared: .nvmrc does not hold one x.y.z version and a newline');
    fs.rmSync(path.join(root, '.nvmrc'));
    expect(status()).toContain('Node pin   not compared: .nvmrc cannot be read');
  });

  it('StatusReport_WhenManyPackagesDiffer_ListsTenAndCountsTheRest', () => {
    const packages = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`node_modules/package-${String(i).padStart(2, '0')}`, { version: '1.0.0' }]));
    writeJson('package-lock.json', { packages: { 'node_modules/axios': { version: '1.20.0' }, ...packages } });
    const report = status();
    expect(report).toContain('package-09 is not installed');
    expect(report).not.toContain('package-10');
    expect(report).toContain('and 15 more');
  });

  it('StatusReport_WhenOnlyDevelopmentPackagesDiffer_CountsThemInOneLineWithoutWarning', () => {
    const axios = { 'node_modules/axios': { version: '1.20.0' } };
    const dev = (version: string): unknown => ({ version, dev: true });
    writeJson('package-lock.json', { packages: { ...axios, 'node_modules/vitest': dev('5.0.0'), 'node_modules/eslint': dev('10.0.0'), 'node_modules/tinybench': dev('6.0.0') } });
    writeJson('node_modules/vitest/package.json', { version: '4.0.0' });
    writeJson('node_modules/eslint/package.json', { version: '10.0.0' });
    writeJson('node_modules/.package-lock.json', { packages: { ...axios, 'node_modules/vitest': dev('4.0.0'), 'node_modules/eslint': dev('10.0.0'), 'node_modules/left-a': dev('1.0.0'), 'node_modules/left-b': dev('1.0.0') } });
    const report = status();
    expect(report).toContain('  Installed  every package the mirror uses matches package-lock.json\n');
    expect(report).toContain('  Note       4 development packages differ, which the mirror does not use: 1 at another version, 1 missing, 2 left over\n');
    expect(report).not.toMatch(/WARNING +\d+ difference/);
    expect(report).not.toContain('left-a');
  });

  it('StatusReport_WhenBothKindsDiffer_WarnsOfTheMirrorsOwnAndCountsTheOthers', () => {
    writeJson('package-lock.json', { packages: { 'node_modules/axios': { version: '1.21.0' }, 'node_modules/vitest': { version: '5.0.0', dev: true } } });
    writeJson('node_modules/vitest/package.json', { version: '4.0.0' });
    const report = status();
    expect(report).toContain('WARNING    1 difference between the installed packages and package-lock.json\n             axios is 1.20.0, the lockfile has 1.21.0\n');
    expect(report).toContain('Note       1 development package differs, which the mirror does not use: 1 at another version');
  });
});

describe('the times the status report shows', { tags: ['unit'] }, () => {
  function recordZone(zone: unknown): void {
    writeJson('.notify-state.json', { consecutiveFailures: 0, lastTickTimeZone: zone });
  }

  it('StatusReport_WhenTheRunnerIsOnLondonTime_ShowsLondonTimesAndNoWarning', () => {
    recordZone('Europe/London');
    const report = statusInZone('UTC', '2026-07-01T12:00:00Z');
    expect(report).toContain("Time zone  Europe/London (recorded by the runner's last tick)");
    expect(report).toContain('Wed 1 Jul 2026 13:00 BST: no window open');
    expect(report).toContain('opens Wed 1 Jul 2026 13:45 BST');
    expect(report).toContain('closes Wed 1 Jul 2026 14:15 BST');
    expect(report).toContain("this shell's zone is UTC");
    expect(report).not.toContain('WARNING    the runner should be on');
  });

  // 13:45 UTC is the moment the 2026-09-22 publication was committed, by a host on
  // UTC whose slots were read in its own zone and so came an hour late.
  it('StatusReport_WhenTheRunnerIsOnUtcInSummer_WarnsAndShowsTheSlotsOnLondonTime', () => {
    recordZone('UTC');
    const report = statusInZone('Europe/London', '2026-09-22T13:45:31Z');
    expect(report).toContain('WARNING    the runner should be on Europe/London, not UTC; the slots stay on London time either way');
    expect(report).toContain('Slots      03:00, 10:00, 14:00, 18:00 in London');
    expect(report).toMatch(/Tue 22 Sept? 2026 13:45 UTC \(London: Tue 22 Sept? 2026 14:45 BST\): no window open/);
    expect(report).toMatch(/opens Tue 22 Sept? 2026 16:45 UTC \(London: Tue 22 Sept? 2026 17:45 BST\)/);
  });

  // Beside times in the runner's zone, a window's name has to say it is not in it.
  it('StatusReport_WhenItNamesAWindow_SaysTheTimeIsLondons', () => {
    writeJson('.notify-state.json', { consecutiveFailures: 0, lastTickTimeZone: 'UTC', lastRunWindowId: '2026-09-22T10:00' });
    const report = statusInZone('UTC', '2026-09-22T13:00:00Z');
    expect(report).toContain('WINDOW OPEN for 2026-09-22T14:00 in London\n');
    expect(report).toContain('Window     2026-09-22T10:00 in London was the last one run');
  });

  it('StatusReport_AtThatMomentOnLondonTime_HasNoWindowOpen', () => {
    recordZone('Europe/London');
    expect(statusInZone('Europe/London', '2026-09-22T13:45:31Z')).toContain('14:45 BST: no window open');
  });

  it('StatusReport_WhenTheRunnerIsOnUtcInWinter_StillWarnsThoughTheTimesAgree', () => {
    recordZone('UTC');
    const report = statusInZone('UTC', '2026-11-29T12:00:00Z');
    expect(report).toContain('WARNING    the runner should be on Europe/London, not UTC');
    expect(report).toContain('opens Sun 29 Nov 2026 13:45 UTC (London: Sun 29 Nov 2026 13:45 GMT)');
  });

  it('StatusReport_WhenNoTickHasRecordedAZone_UsesTheShellsAndSaysItCanDiffer', () => {
    const report = statusInZone('Europe/London', '2026-11-29T12:00:00Z');
    expect(report).toContain("Time zone  Europe/London (this shell's: the runner has not recorded a usable one)");
    expect(report).toContain("the service's zone can differ from this shell's");
  });

  it('StatusReport_WhenTheRecordedZoneIsNotAZone_FallsBackToTheShells', () => {
    for (const zone of ['Nowhere/Special', '', 7, null]) {
      recordZone(zone);
      expect(statusInZone('Europe/London', '2026-11-29T12:00:00Z'), String(zone)).toContain('Time zone  Europe/London (this shell');
    }
  });

  it('StatusReport_OnTheEveningClocksGoForward_ShowsTheNextWindowInSummerTime', () => {
    recordZone('Europe/London');
    const report = statusInZone('UTC', '2026-03-28T22:00:00Z');
    expect(report).toContain('Sat 28 Mar 2026 22:00 GMT: no window open');
    expect(report).toContain('opens Sun 29 Mar 2026 02:45 BST');
  });

  it('StatusReport_OnTheEveningClocksGoBack_ShowsTheNextWindowInWinterTime', () => {
    recordZone('Europe/London');
    const report = statusInZone('UTC', '2026-10-24T22:00:00Z');
    expect(report).toContain('Sat 24 Oct 2026 23:00 BST: no window open');
    expect(report).toContain('opens Sun 25 Oct 2026 02:45 GMT');
  });

  it('StatusReport_WhileAWindowIsOpen_SaysWhenItClosesAndWhenTheNextOpens', () => {
    recordZone('Europe/London');
    const report = statusInZone('UTC', '2026-11-29T18:00:00Z');
    expect(report).toContain('WINDOW OPEN for 2026-11-29T18:00');
    expect(report).toContain('Closes     Sun 29 Nov 2026 18:15 GMT');
    expect(report).toContain('opens Mon 30 Nov 2026 02:45 GMT');
  });
});

describe('the commit the status report shows', { tags: ['unit'] }, () => {
  it('Commit_WhenTheBranchIsPacked_IsFound', () => {
    fs.rmSync(path.join(root, '.git/refs'), { recursive: true });
    write('.git/packed-refs', `# pack-refs with: peeled fully-peeled sorted\n${'f'.repeat(40)} refs/heads/main-old\n${COMMIT} refs/heads/main\n`);
    expect(describeCommit(root)).toBe(`${COMMIT} (main)`);
  });

  it('Commit_WhenHeadIsDetached_IsShownAsSuch', () => {
    write('.git/HEAD', `${COMMIT}\n`);
    expect(describeCommit(root)).toBe(`${COMMIT} (detached)`);
  });

  it('Commit_InAWorktree_IsFoundInTheCommonDirectory', () => {
    fs.renameSync(path.join(root, '.git'), path.join(root, 'main.git'));
    write('main.git/worktrees/w/HEAD', 'ref: refs/heads/main\n');
    write('main.git/worktrees/w/commondir', '../..\n');
    write('.git', 'gitdir: main.git/worktrees/w\n');
    expect(describeCommit(root)).toBe(`${COMMIT} (main)`);
  });

  it('Commit_WhenThereIsNoUsableCheckout_IsUnknownRatherThanAnError', () => {
    write('.git/HEAD', 'ref: refs/heads/unborn\n');
    expect(describeCommit(root)).toBe('unknown (unborn has no commit)');
    write('.git/HEAD', 'ref: refs/../../elsewhere\n');
    expect(describeCommit(root)).toBe('unknown (unrecognised HEAD)');
    fs.rmSync(path.join(root, '.git'), { recursive: true });
    expect(describeCommit(root)).toBe('unknown (not a git checkout)');
  });

  it('Commit_ForAnAlert_IsShortenedOrLeftOut', () => {
    expect(shortCommit(root)).toBe('0123456');
    write('.git/HEAD', 'ref: refs/heads/unborn\n');
    expect(shortCommit(root)).toBeNull();
  });

  it('Commit_InThisCheckout_IsTheOneGitReports', () => {
    const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(git.status).toBe(0);
    expect(describeCommit(REPO_ROOT)).toContain(git.stdout.trim());
  });
});

describe('ownership and versions', { tags: ['unit'] }, () => {
  // Ownership as a root `npm ci` leaves it: node_modules still the service
  // user's, everything below it root's. The owners are supplied, because a test
  // cannot create another user's files.
  it('Owners_AfterAnInstallAsRoot_CountsEverythingBelowTheTopLevel', () => {
    // The top level is asked about first. It cannot be told by its file number:
    // those are 64 bits on Windows and rounded in a plain Stats, where 1 folder
    // in 3,000 came out with the number of something inside it.
    let asked = 0;
    const result = wrongOwners(root, 1000, () => (asked++ === 0 ? 1000 : 0));
    // axios, axios/package.json, and .package-lock.json.
    expect(result.count).toBe(3);
    expect(result.unreadable).toBe(0);
    expect(result.first).toMatch(/^node_modules\//);
  });

  it('Owners_WhenAllAreTheServiceUsers_FindsNothing', () => {
    expect(wrongOwners(root, 1000, () => 1000)).toEqual({ count: 0, unreadable: 0, first: null });
  });

  it('Owners_WhenNodeModulesIsMissing_FindsNothing', () => {
    fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
    expect(wrongOwners(root, 1000, () => 0)).toEqual({ count: 0, unreadable: 0, first: null });
  });

  // A password file that gives the service user's name to somebody else makes
  // this process's own files the wrong owner's.
  it.skipIf(process.getuid === undefined)('Owners_WhenThePackagesAreNotTheServiceUsers_AreReportedWithTheCountAndAnExample', () => {
    const uid = process.getuid?.() ?? 0;
    const others = parseUsers(`callsign-data-mirror:x:${uid + 1}:\nme:x:${uid}:\n`);
    const lines = ownerLines(root, others).join('\n');
    expect(lines).toContain('the checkout belongs to me, not callsign-data-mirror');
    // node_modules, axios, axios/package.json, and .package-lock.json.
    expect(lines).toContain('4 entries under node_modules not owned by callsign-data-mirror, for example node_modules');
    expect(ownerLines(root, parseUsers(`callsign-data-mirror:x:${uid}:\n`))).toEqual([
      '  Owners     everything under node_modules belongs to callsign-data-mirror',
    ]);
  });

  it('Users_WhenThePasswordFileIsOdd_AreReadWhereTheyCanBe', () => {
    const users = parseUsers('root:x:0:0:root:/root:/bin/bash\n\nbroken\nnouid:x::1\ncallsign-data-mirror:x:998:998::/home/x:/usr/sbin/nologin\n');
    expect(users.uidOf('callsign-data-mirror')).toBe(998);
    expect(users.nameOf(0)).toBe('root');
    expect(users.nameOf(1234)).toBe('uid 1234');
    expect(users.uidOf('nouid')).toBeNull();
    expect(parseUsers(null).uidOf('root')).toBeNull();
  });

  it('Time_WhenItIsNotOne_SaysSoRatherThanFailing', () => {
    expect(timeInBothZones(new Date(Number.NaN), 'Europe/London')).toBe('an unreadable time');
    expect(timeInBothZones(new Date('2026-11-29T12:00:00Z'), 'unknown')).toBe('2026-11-29T12:00:00.000Z (London: Sun 29 Nov 2026 12:00 GMT)');
  });

  it('NodeRequirement_AtAndEitherSideOfTheMinimum_IsComparedByNumberNotText', () => {
    expect(satisfiesMinimum('v26.0.0', '>=26.0.0')).toBe(true);
    expect(satisfiesMinimum('v25.9.9', '>=26.0.0')).toBe(false);
    expect(satisfiesMinimum('v26.10.0', '>=26.9.0')).toBe(true);
    expect(satisfiesMinimum('v100.0.0', '>=26.0.0')).toBe(true);
    expect(satisfiesMinimum('v26.0.0', '26.x')).toBeNull();
  });
});
