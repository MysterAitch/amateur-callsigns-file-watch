import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DIST_INDEX_URL, decideNodePin, fetchText, packagesUrl, runNodePinCheck, type Decision } from './node-pin-update.ts';

// Which Node release the daily check proposes, over constructed indexes whose
// right answer is decided here. Their shapes are those served on 2026-11-29.

interface Release {
  version: string;
  date: string;
  security?: boolean;
  files?: string[];
}

function distEntry({ version, date, security = false, files = ['headers', 'linux-x64', 'src'] }: Release): Record<string, unknown> {
  return { version: `v${version}`, date, files, npm: '11.0.0', v8: '14.0.0', modules: '140', lts: false, security };
}

function dist(...releases: Release[]): string {
  return JSON.stringify(releases.map(distEntry));
}

function stanza(version: string, name = 'nodejs', architecture = 'amd64'): string {
  return [
    `Package: ${name}`, 'Priority: optional', `Architecture: ${architecture}`, `Version: ${version}`,
    'Depends: libc6 (>= 2.28)', `Filename: pool/main/n/${name}/${name}_${version}_${architecture}.deb`,
    'Description: Node.js event-based server-side javascript engine', ' Version: 99.99.99-1nodesource1', ' .', ' More words.', '',
  ].join('\n');
}

function packages(...versions: string[]): string {
  return `${versions.map((version) => stanza(`${version}-1nodesource1`)).join('\n')}\n`;
}

const MONDAY = '2026-11-30';
const TUESDAY = '2026-12-01';

const PIN: Release = { version: '26.13.1', date: '2026-11-10', security: true };
const NEXT: Release = { version: '26.14.0', date: '2026-11-25' };
const FIX: Release = { version: '26.14.1', date: '2026-11-30', security: true };

function decide(overrides: Partial<Parameters<typeof decideNodePin>[0]>): Decision {
  return decideNodePin({
    pin: '26.13.1',
    distText: dist(NEXT, PIN),
    packagesText: packages('26.14.0', '26.13.1'),
    today: MONDAY,
    asked: false,
    ...overrides,
  });
}

describe('the Node release the daily check proposes', { tags: ['unit'] }, () => {
  it('NodePinCheck_WhenThePinIsTheNewest_ProposesNothing', () => {
    const decision = decide({ distText: dist(PIN), packagesText: packages('26.13.1') });
    expect(decision).toMatchObject({ target: null, due: false, candidates: [], alarms: [] });
  });

  it('NodePinCheck_OnMonday_ProposesAnOrdinaryRelease', () => {
    expect(decide({ today: MONDAY })).toMatchObject({ target: '26.14.0', due: true, urgent: false, alarms: [] });
  });

  it('NodePinCheck_OnAnyOtherDay_HoldsAnOrdinaryReleaseBack', () => {
    for (const today of ['2026-11-25', '2026-11-28', '2026-11-29', TUESDAY]) {
      expect(decide({ today }), today).toMatchObject({ target: '26.14.0', due: false, candidates: ['26.14.0'], alarms: [] });
    }
  });

  it('NodePinCheck_WhenAMondayRunWasMissed_ProposesAReleaseOnceItIsAWeekOld', () => {
    // Released on Wednesday 25 November, so a week old on Wednesday 2 December.
    expect(decide({ today: TUESDAY }).due).toBe(false);
    expect(decide({ today: '2026-12-02' }).due).toBe(true);
    expect(decide({ today: '2026-12-03' }).due).toBe(true);
  });

  it('NodePinCheck_WhenAPersonRunsIt_ProposesWhateverTheDay', () => {
    expect(decide({ today: TUESDAY, asked: true }).due).toBe(true);
  });

  it('NodePinCheck_WhenTheNewestIsASecurityRelease_ProposesItAtOnce', () => {
    const decision = decide({ distText: dist(FIX, PIN), packagesText: packages('26.14.1', '26.13.1'), today: TUESDAY });
    expect(decision).toMatchObject({ target: '26.14.1', due: false, urgent: true, enough: ['26.14.1'], security: ['26.14.1'], alarms: [] });
  });

  it('NodePinCheck_WhenASecurityReleaseIsBehindANewerOrdinaryOne_IsStillProposedAtOnce', () => {
    const decision = decide({
      distText: dist({ version: '26.15.0', date: '2026-12-01' }, FIX, NEXT, PIN),
      packagesText: packages('26.15.0', '26.14.1', '26.14.0', '26.13.1'),
      today: TUESDAY,
    });
    // Either of the two that hold the fix is enough; the newer is not due itself.
    expect(decision).toMatchObject({ target: '26.15.0', due: false, urgent: true, enough: ['26.15.0', '26.14.1'], security: ['26.14.1'] });
  });

  it('NodePinCheck_WhenThereAreTwoSecurityReleases_OnlyTheNewestFixIsEnough', () => {
    const decision = decide({
      distText: dist({ version: '26.15.0', date: '2026-12-01', security: true }, FIX, NEXT, PIN),
      packagesText: packages('26.15.0', '26.14.1', '26.14.0', '26.13.1'),
      today: TUESDAY,
    });
    expect(decision).toMatchObject({ urgent: true, enough: ['26.15.0'], security: ['26.15.0', '26.14.1'] });
  });

  it('NodePinCheck_WhenOnlyAnOlderReleaseWasSecurity_IsNotUrgent', () => {
    expect(decide({ today: TUESDAY })).toMatchObject({ urgent: false, enough: [], security: [] });
  });

  it('NodePinCheck_WhenAVersionPartHasTwoDigits_ComparesNumbersNotText', () => {
    const decision = decide({
      pin: '26.9.0',
      distText: dist({ version: '26.10.0', date: '2026-09-21' }, { version: '26.9.0', date: '2026-09-16' }),
      packagesText: packages('26.9.0', '26.10.0'),
    });
    expect(decision.target).toBe('26.10.0');
  });

  it('NodePinCheck_WhenAnotherMajorIsNewer_StaysOnThePinnedMajor', () => {
    const decision = decide({
      distText: dist({ version: '27.1.0', date: '2026-11-28', security: true }, NEXT, PIN, { version: '25.9.0', date: '2026-11-28', security: true }),
      packagesText: packages('27.1.0', '26.14.0', '26.13.1', '25.9.0'),
    });
    expect(decision).toMatchObject({ target: '26.14.0', candidates: ['26.14.0'], urgent: false, alarms: [] });
  });

  it('NodePinCheck_WhenOnlyOneSourceHasTheNewest_ProposesTheNewestBothOffer', () => {
    const newer: Release = { version: '26.15.0', date: '2026-11-28' };
    expect(decide({ distText: dist(newer, NEXT, PIN) })).toMatchObject({ target: '26.14.0', candidates: ['26.14.0'], alarms: [] });
    expect(decide({ packagesText: packages('26.15.0', '26.14.0', '26.13.1') })).toMatchObject({ target: '26.14.0', candidates: ['26.14.0'] });
  });

  it('NodePinCheck_WhenAReleaseHasNoLinuxBuild_DoesNotProposeIt', () => {
    const unbuilt = { ...NEXT, files: ['headers', 'src'] };
    expect(decide({ distText: dist(unbuilt, PIN) })).toMatchObject({ target: null, due: false });
  });

  it('NodePinCheck_WhenOnlyAnotherPackageOrArchitectureHasIt_DoesNotProposeIt', () => {
    const packagesText = [stanza('26.13.1-1nodesource1'), stanza('26.14.0-ns6.3.10', 'nsolid'), stanza('26.14.0-1nodesource1', 'nodejs', 'arm64'), stanza('26.14.0-1nodesource1', 'nodejs-dbg')].join('\n');
    expect(decide({ packagesText })).toMatchObject({ target: null, alarms: [] });
  });

  it('NodePinCheck_WhenPrereleasesAreListed_PassesThemOver', () => {
    const distText = JSON.stringify([
      distEntry({ version: '27.0.0-alpha.0.2.0', date: '2026-11-25' }),
      distEntry({ version: '26.15.0-rc.1', date: '2026-11-25' }),
      distEntry(NEXT), distEntry(PIN),
    ]);
    expect(decide({ distText }).target).toBe('26.14.0');
  });
});

describe('a security release that has not reached the host', { tags: ['unit'] }, () => {
  it('SecurityRelease_WhenTheHostsPackageSourceLacksIt_RaisesAnAlarmAndIsNotProposed', () => {
    const decision = decide({ distText: dist(FIX, PIN), packagesText: packages('26.13.1'), today: TUESDAY });
    expect(decision).toMatchObject({ target: null, due: false });
    expect(decision.alarms).toEqual([
      'Node 26.14.1 (2026-11-30) is a security release that NodeSource does not offer for amd64 yet, so it cannot be pinned: the fetch host could not install it.',
    ]);
  });

  it('SecurityRelease_WhenOnlyAnEarlierReleaseIsInstallable_RaisesAnAlarmAndProposesTheEarlierOne', () => {
    const decision = decide({ distText: dist(FIX, NEXT, PIN), packagesText: packages('26.14.0', '26.13.1'), today: MONDAY });
    expect(decision).toMatchObject({ target: '26.14.0', due: true, urgent: false });
    expect(decision.alarms).toHaveLength(1);
    expect(decision.alarms[0]).toContain('26.14.1');
  });

  it('SecurityRelease_WhenNodejsOrgHasNoLinuxBuildYet_RaisesAnAlarm', () => {
    const decision = decide({ distText: dist({ ...FIX, files: ['headers'] }, PIN), packagesText: packages('26.14.1', '26.13.1'), today: TUESDAY });
    expect(decision.target).toBeNull();
    expect(decision.alarms).toEqual(['Node 26.14.1 (2026-11-30) is a security release whose Linux build is not on nodejs.org yet, so it cannot be pinned: CI could not install it.']);
  });

  it('SecurityRelease_WhenASkippedOneIsFollowedByAnInstallableOne_RaisesNoAlarm', () => {
    const decision = decide({
      distText: dist({ version: '26.15.0', date: '2026-12-01' }, FIX, PIN),
      packagesText: packages('26.15.0', '26.13.1'),
      today: TUESDAY,
    });
    expect(decision).toMatchObject({ target: '26.15.0', urgent: true, enough: ['26.15.0'], security: ['26.14.1'], alarms: [] });
  });

  it('SecurityRelease_WhenStillNotPinnedAfterAWeek_RaisesAnAlarmUntilItIs', () => {
    // The only notice is a pull request, and one has sat unmerged for months.
    const sources = { distText: dist(FIX, PIN), packagesText: packages('26.14.1', '26.13.1') };
    expect(decide({ ...sources, today: '2026-12-06' }).alarms).toEqual([]);
    expect(decide({ ...sources, today: '2026-12-07' }).alarms).toEqual([
      'The pin is still 26.13.1, without the security release 26.14.1 of 2026-11-30. Approve the CI run held on the pull request that changes it and merge that, or change it by hand.',
    ]);
    expect(decide({ ...sources, pin: '26.14.1', today: '2027-01-07' }).alarms).toEqual([]);
  });

  it('SecurityRelease_OfAnotherMajor_RaisesNoAlarm', () => {
    expect(decide({ distText: dist({ version: '27.1.0', date: '2026-01-01', security: true }, PIN), packagesText: packages('26.13.1') }).alarms).toEqual([]);
  });
});

describe('a source that has gone quiet', { tags: ['unit'] }, () => {
  it('HostsPackageSource_WhenAFortnightBehindNodejsOrg_RaisesAnAlarm', () => {
    // A source frozen on ordinary releases looks the same as one with none to offer.
    const sources = { distText: dist(NEXT, PIN), packagesText: packages('26.13.1') };
    expect(decide({ ...sources, today: '2026-12-08' }).alarms).toEqual([]);
    expect(decide({ ...sources, today: '2026-12-09' }).alarms).toEqual([
      'Node 26.14.0 has been on nodejs.org since 2026-11-25 and neither it nor a later 26.x can be pinned: its Linux build or its NodeSource amd64 package is missing.',
    ]);
  });

  it('HostsPackageSource_WhenItSkippedOneButHasALaterOne_RaisesNoAlarm', () => {
    const decision = decide({
      distText: dist({ version: '26.15.0', date: '2026-12-01' }, NEXT, PIN),
      packagesText: packages('26.15.0', '26.13.1'),
      today: '2026-12-20',
    });
    expect(decision.alarms).toEqual([]);
  });

  it('Major_WhenItHasHadNoReleaseForLongerThanASupportedOneGoes_RaisesAnAlarm', () => {
    const sources = { distText: dist(PIN), packagesText: packages('26.13.1') };
    // 26.13.1 is of 10 November 2026; 150 days later is 9 April 2027.
    expect(decide({ ...sources, today: '2027-04-08' }).alarms).toEqual([]);
    expect(decide({ ...sources, today: '2027-04-09' }).alarms).toEqual([
      'The newest Node 26.x, 26.13.1, is of 2026-11-10. Either this major no longer gets releases, security releases included, or the nodejs.org index has stopped.',
    ]);
  });

  it('Major_WhenOnlyAnotherMajorIsStillReleased_RaisesTheAlarm', () => {
    const decision = decide({ distText: dist({ version: '27.5.0', date: '2027-04-08' }, PIN), packagesText: packages('26.13.1'), today: '2027-04-09' });
    expect(decision.alarms).toHaveLength(1);
    expect(decision.alarms[0]).toContain('no longer gets releases');
  });
});

describe('a pin that the sources no longer agree with', { tags: ['unit'] }, () => {
  it('Pin_WhenItsPackageIsGoneAndANewerOneExists_ProposesTheNewerAtOnce', () => {
    const decision = decide({ packagesText: packages('26.14.0'), today: TUESDAY });
    expect(decision).toMatchObject({ target: '26.14.0', urgent: true, enough: ['26.14.0'], alarms: [] });
  });

  it('Pin_WhenItsPackageIsGoneAndNothingNewerExists_RaisesAnAlarmAndNeverGoesBack', () => {
    const decision = decide({ distText: dist(PIN, { version: '26.13.0', date: '2026-10-28' }), packagesText: packages('26.13.0') });
    expect(decision).toMatchObject({ target: null, due: false, candidates: [] });
    expect(decision.alarms).toEqual(['The pinned Node 26.13.1 is not offered by both nodejs.org and NodeSource, and nothing newer is: a fresh host could not install it.']);
  });

  it('Pin_WhenNewerThanEverythingOffered_RaisesAnAlarmAndProposesNothing', () => {
    const decision = decide({ pin: '26.99.0' });
    expect(decision).toMatchObject({ target: null, due: false });
    expect(decision.alarms[0]).toContain('26.99.0 is not offered');
  });

  it('Pin_WhenNotAnExactVersion_IsRefused', () => {
    for (const pin of ['26', 'v26.13.1', '26.13.1\n', '']) expect(() => decide({ pin }), pin).toThrow('not an exact version');
  });
});

describe('an index that is not what it should be', { tags: ['unit'] }, () => {
  it('ReleaseIndex_WhenMalformed_IsRefusedRatherThanRead', () => {
    const entry = distEntry(PIN);
    const malformed = [
      '', 'null', '{}', '[]', '"x"', '<html>', JSON.stringify([entry]).slice(0, -5), '[null]', '[[]]',
      JSON.stringify([{ ...entry, version: 26 }]), JSON.stringify([{ ...entry, version: '26.13.1' }]), JSON.stringify([{ ...entry, version: 'v26.13.1\n::error::x' }]),
      JSON.stringify([{ ...entry, version: 'v26.13.1 && x' }]), JSON.stringify([{ ...entry, version: 'v026.13.1' }]),
      JSON.stringify([{ ...entry, date: '10 November' }]), JSON.stringify([{ ...entry, date: '2026-13-45' }]), JSON.stringify([{ ...entry, date: '2026-02-31' }]),JSON.stringify([{ ...entry, date: 5 }]),
      JSON.stringify([{ ...entry, security: 'true' }]), JSON.stringify([{ ...entry, security: undefined }]),
      JSON.stringify([{ ...entry, files: 'linux-x64' }]), JSON.stringify([{ ...entry, files: [1] }]),
      JSON.stringify([entry, entry]),
    ];
    for (const distText of malformed) expect(() => decide({ distText }), distText.slice(0, 120)).toThrow('nodejs.org index');
  });

  it('PackageIndex_WhenMalformed_IsRefusedRatherThanRead', () => {
    const malformed = [
      '', '\n\n', '<html></html>', 'Package: nodejs\n', 'Package: nodejs\nArchitecture: amd64\n', stanza('26.14.0'),
      stanza('26.14.0-2~bpo1'), stanza('1:26.14.0-1nodesource1'), stanza('26.14.0-1nodesource1; x'),
      stanza('26.14.0-1nodesource1').replace('Architecture: amd64\n', ''),
      `${stanza('26.14.0-1nodesource1')}Version: 26.15.0-1nodesource1\n`,
      stanza('26.14.0-ns6.3.10', 'nsolid'),
    ];
    for (const packagesText of malformed) expect(() => decide({ packagesText }), packagesText.slice(0, 160)).toThrow('NodeSource index');
  });

  it('Indexes_WhenTheyShareNoReleaseOfTheMajor_AreRefused', () => {
    expect(() => decide({ distText: dist({ version: '27.0.0', date: '2026-11-01' }) })).toThrow('no 26.x release');
    expect(() => decide({ packagesText: packages('27.0.0') })).toThrow('no 26.x release');
    expect(() => decide({ distText: dist(NEXT), packagesText: packages('26.13.0') })).toThrow('no 26.x release');
  });
});

describe('reading an index over the network', { tags: ['unit'] }, () => {
  const URL_READ = 'https://index.example.com/file';
  const noWait = (): Promise<void> => Promise.resolve();

  function answering(...answers: Array<Response | Error>): { fetcher: typeof fetch; calls: () => number; init: () => RequestInit | undefined } {
    let calls = 0;
    let lastInit: RequestInit | undefined;
    const fetcher = ((_url: string, init?: RequestInit) => {
      lastInit = init;
      const answer = answers[Math.min(calls, answers.length - 1)];
      calls += 1;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    }) as typeof fetch;
    return { fetcher, calls: () => calls, init: () => lastInit };
  }

  it('Index_WhenServed_IsReadWithATimeLimitAndWithoutFollowingRedirects', async () => {
    const server = answering(new Response('text'));
    expect(await fetchText(URL_READ, { fetcher: server.fetcher, wait: noWait })).toBe('text');
    expect(server.init()?.redirect).toBe('error');
    expect(server.init()?.signal).toBeInstanceOf(AbortSignal);
  });

  it('Index_WhenItIsTooLarge_IsRefusedByTheBytesReadWhateverItsStatedLength', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const server = answering(new Response(endless, { headers: { 'content-length': '10' } }));
    await expect(fetchText(URL_READ, { fetcher: server.fetcher, wait: noWait, maxBytes: 4096 })).rejects.toThrow('larger than 4096 bytes');
    expect(sent).toBeLessThan(10);
    expect(server.calls()).toBe(1);
  });

  it('Index_WhenTheServerIsBusyThenAnswers_IsReadOnALaterAttempt', async () => {
    const server = answering(new Response('', { status: 503 }), new Error('reset'), new Response('text'));
    expect(await fetchText(URL_READ, { fetcher: server.fetcher, wait: noWait })).toBe('text');
    expect(server.calls()).toBe(3);
  });

  it('Index_WhenTheServerStaysUnreachable_FailsAfterThreeAttempts', async () => {
    const server = answering(new Error('reset'));
    await expect(fetchText(URL_READ, { fetcher: server.fetcher, wait: noWait })).rejects.toThrow(/could not be read.*reset/);
    expect(server.calls()).toBe(3);
  });

  it('Index_WhenItIsMissing_FailsWithoutAskingAgain', async () => {
    const server = answering(new Response('', { status: 404 }));
    await expect(fetchText(URL_READ, { fetcher: server.fetcher, wait: noWait })).rejects.toThrow('HTTP 404');
    expect(server.calls()).toBe(1);
  });

  it('Index_WhenItIsNotUtf8_IsRefused', async () => {
    const server = answering(new Response(new Uint8Array([0xff, 0xfe, 0x00])));
    await expect(fetchText(URL_READ, { fetcher: server.fetcher, wait: noWait })).rejects.toThrow('not UTF-8');
  });
});

describe('a whole daily check', { tags: ['unit'] }, () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'node-pin-update-'));
    fs.writeFileSync(path.join(root, '.nvmrc'), '26.13.1\n');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function check(sources: Record<string, string>, event = 'schedule', today = TUESDAY): Promise<{ outputs: Record<string, string>; outputText: string; body: (version: string) => string; log: string }> {
    const outputFile = path.join(root, 'output');
    const bodyDir = path.join(root, 'bodies');
    const log: string[] = [];
    await runNodePinCheck({
      root, outputFile, bodyDir, event, today,
      read: (url) => {
        const text = sources[url];
        return text === undefined ? Promise.reject(new Error(`unexpected ${url}`)) : Promise.resolve(text);
      },
      say: (line) => log.push(line),
    });
    const outputText = fs.readFileSync(outputFile, 'utf8');
    const outputs = Object.fromEntries(outputText.trimEnd().split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    return { outputs, outputText, body: (version) => fs.readFileSync(path.join(bodyDir, `${version}.md`), 'utf8'), log: log.join('\n') };
  }

  it('DailyCheck_WhenASecurityReleaseIsInstallable_HandsItToThePullRequestStep', async () => {
    const { outputs, body } = await check({ [DIST_INDEX_URL]: dist(FIX, PIN), [packagesUrl(26)]: packages('26.14.1', '26.13.1') });
    expect(outputs).toEqual({ pin: '26.13.1', target: '26.14.1', due: 'false', urgent: 'true', enough: '26.14.1', candidates: '26.14.1', alarm: '' });
    expect(body('26.14.1')).toContain('in place of 26.13.1');
    expect(body('26.14.1')).toContain('It brings a security release** (26.14.1)');
    // How a later run tells that the text is of this change.
    expect(body('26.14.1')).toContain('<!-- node-pin 26.13.1 to 26.14.1 -->');
    expect(body('26.14.1')).not.toContain('undefined');
  });

  it('DailyCheck_WhenSeveralReleasesAreOffered_LeavesATrueTextForEach', async () => {
    // An open pull request may go on proposing any of them.
    const { body } = await check({ [DIST_INDEX_URL]: dist({ version: '26.15.0', date: '2026-12-01' }, FIX, NEXT, PIN), [packagesUrl(26)]: packages('26.15.0', '26.14.1', '26.14.0', '26.13.1') });
    expect(body('26.15.0')).toContain('It brings a security release** (26.14.1)');
    expect(body('26.14.1')).toContain('Pins Node 26.14.1');
    expect(body('26.14.0')).toContain('It brings no security release');
  });

  it('DailyCheck_WhateverItProposes_SaysThatAPersonMustApproveTheHeldRun', async () => {
    const { body } = await check({ [DIST_INDEX_URL]: dist(FIX, NEXT, PIN), [packagesUrl(26)]: packages('26.14.1', '26.14.0', '26.13.1') });
    for (const version of ['26.14.0', '26.14.1']) {
      expect(body(version)).toContain('A person must approve the CI run that GitHub holds on this pull request');
      expect(body(version)).toContain('Approve workflows to run');
      expect(body(version)).toContain('held again');
      // It must not read as if checks had started, or had started elsewhere.
      expect(body(version)).not.toContain('The CI run on this branch');
    }
  });

  it('DailyCheck_WhenASecurityReleaseIsNotInstallable_HandsOnTheAlarmAlone', async () => {
    const { outputs, log } = await check({ [DIST_INDEX_URL]: dist(FIX, PIN), [packagesUrl(26)]: packages('26.13.1') });
    expect(outputs).toMatchObject({ target: '', due: 'false', urgent: 'false', candidates: '' });
    expect(outputs.alarm).toContain('26.14.1 (2026-11-30) is a security release');
    expect(log).toContain('26.14.1');
  });

  it('DailyCheck_WhenNothingIsNewer_HandsOnNothing', async () => {
    const { outputs } = await check({ [DIST_INDEX_URL]: dist(PIN), [packagesUrl(26)]: packages('26.13.1') });
    expect(outputs).toEqual({ pin: '26.13.1', target: '', due: 'false', urgent: 'false', enough: '', candidates: '', alarm: '' });
  });

  it('DailyCheck_WhenAPersonRunsIt_DoesNotWaitForMonday', async () => {
    const sources = { [DIST_INDEX_URL]: dist(NEXT, PIN), [packagesUrl(26)]: packages('26.14.0', '26.13.1') };
    expect((await check(sources, 'schedule')).outputs.due).toBe('false');
    expect((await check(sources, 'workflow_dispatch')).outputs.due).toBe('true');
  });

  it('DailyCheck_WhenAnIndexCannotBeRead_FailsAndHandsOnNothing', async () => {
    await expect(check({ [DIST_INDEX_URL]: dist(NEXT, PIN) })).rejects.toThrow('unexpected https://deb.nodesource.com/');
    await expect(check({ [packagesUrl(26)]: packages('26.13.1') })).rejects.toThrow('unexpected https://nodejs.org/');
    expect(fs.existsSync(path.join(root, 'output'))).toBe(false);
  });

  it('DailyCheck_WhenAnIndexIsMalformed_FailsAndHandsOnNothing', async () => {
    await expect(check({ [DIST_INDEX_URL]: '[]', [packagesUrl(26)]: packages('26.13.1') })).rejects.toThrow('nodejs.org index');
    expect(fs.existsSync(path.join(root, 'output'))).toBe(false);
  });

  it('DailyCheck_WhenThePinFileIsMalformed_Fails', async () => {
    fs.writeFileSync(path.join(root, '.nvmrc'), '26\n');
    await expect(check({})).rejects.toThrow('.nvmrc does not hold');
  });

  it('DailyCheck_Always_HandsOnOnlyPlainVersionsAndItsOwnWords', async () => {
    const { outputText } = await check({ [DIST_INDEX_URL]: dist(FIX, NEXT, PIN), [packagesUrl(26)]: packages('26.14.0', '26.13.1') });
    expect(outputText).toMatch(/^(?:[a-z]+=[A-Za-z0-9 .,:()-]*\n)+$/);
  });
});
