import { describe, it, expect } from 'vitest';
import { decideHeldReminder, summariseGitError } from './scheduled-run.ts';
import { heldAlert } from './shared/alerts.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// These cover the line of git's output an alert shows for a failed git op, which
// for the 2026-07-10 concurrent-pull race was a benign warning instead of the
// real cause, and the reminder for a publication that is not live.

describe('summariseGitError', { tags: ['unit'] }, () => {
  it('SummariseGitError_WhenStderrLeadsWithWarnings_SurfacesTheFatalLine', () => {
    // The exact shape of the 2026-07-10 race: git prints the warning first,
    // then the real reason. The alert must show the reason, not the warning.
    const stderr = [
      'warning: fetch updated the current branch head.',
      'warning: fast-forwarding your working tree from',
      'fatal: Not possible to fast-forward, aborting.',
    ].join('\n');

    expect(summariseGitError(stderr)).toBe('fatal: Not possible to fast-forward, aborting.');
  });

  it('SummariseGitError_WhenErrorLinePresent_PrefersItOverWarnings', () => {
    const stderr =
      'warning: something benign\nerror: Your local changes would be overwritten by merge';

    expect(summariseGitError(stderr)).toBe(
      'error: Your local changes would be overwritten by merge',
    );
  });

  it('SummariseGitError_WhenOnlyWarnings_FallsBackToLastNonEmptyLine', () => {
    const stderr = 'warning: fetch updated the current branch head.\n\n';

    expect(summariseGitError(stderr)).toBe('warning: fetch updated the current branch head.');
  });

  // git's advice is commands, and not always the right ones.
  it('SummariseGitError_WhenItEndsInAdvice_GivesTheReasonAndNotTheAdvice', () => {
    expect(summariseGitError('Could not apply 1234567... an update\nhint: Resolve all conflicts manually\nhint: run "git rebase --continue"\n')).toBe('Could not apply 1234567... an update');
    expect(summariseGitError('hint: run "git rebase --abort"\n')).toBe('(no error message)');
  });

  it('SummariseGitError_WhenEmpty_ReturnsPlaceholder', () => {
    expect(summariseGitError('')).toBe('(no error message)');
    expect(summariseGitError('   \n  \n')).toBe('(no error message)');
  });
});

// The reminder for a publication that has not reached main. Every scenario
// names its own clock, so the expected outcome is decided before the call.
describe('decideHeldReminder', { tags: ['unit'] }, () => {
  const authoredAt = new Date('2026-09-22T16:00:00Z');
  const held = { count: 1, oldestSubject: 'Update amateur callsigns CSV', oldestAuthoredAt: authoredAt };
  const hoursAfter = (hours: number): Date => new Date(authoredAt.getTime() + hours * 3_600_000);

  it('HeldReminder_WhenNothingIsHeld_StaysSilent', () => {
    expect(decideHeldReminder({ count: 0 }, undefined, hoursAfter(500)).notify).toBe(false);
  });

  it('HeldReminder_WhenDetectionDidNotApply_StaysSilent', () => {
    expect(decideHeldReminder(null, undefined, hoursAfter(500)).notify).toBe(false);
  });

  it('HeldReminder_WhenHeldLessThanADay_StaysSilent', () => {
    // The landing itself was announced; a pull request that merges within the
    // day needs no second message.
    expect(decideHeldReminder(held, undefined, hoursAfter(23.9)).notify).toBe(false);
  });

  it('HeldReminder_WhenHeldExactlyADay_RemindsAtDefaultPriority', () => {
    expect(decideHeldReminder(held, undefined, hoursAfter(24))).toMatchObject({
      notify: true,
      priority: 'default',
    });
  });

  it('HeldReminder_WhenHeldJustUnderThreeDays_IsStillDefaultPriority', () => {
    expect(decideHeldReminder(held, undefined, hoursAfter(71.9))).toMatchObject({
      notify: true,
      priority: 'default',
    });
  });

  it('HeldReminder_WhenHeldThreeDays_EscalatesToHighPriority', () => {
    expect(decideHeldReminder(held, undefined, hoursAfter(72))).toMatchObject({
      notify: true,
      priority: 'high',
    });
  });

  it('HeldReminder_WhenRemindedLessThanADayAgo_StaysSilent', () => {
    const lastReminded = hoursAfter(24).toISOString();

    expect(decideHeldReminder(held, lastReminded, hoursAfter(47.9)).notify).toBe(false);
  });

  it('HeldReminder_WhenRemindedADayAgo_RemindsAgain', () => {
    const lastReminded = hoursAfter(24).toISOString();

    expect(decideHeldReminder(held, lastReminded, hoursAfter(48)).notify).toBe(true);
  });

  it('HeldReminder_WhenHeldForTwoMonths_IsStillRemindingAtHighPriority', () => {
    // 22 September to 24 November 2026: the wait this reminder exists for.
    const lastReminded = hoursAfter(63 * 24 - 24).toISOString();

    expect(decideHeldReminder(held, lastReminded, hoursAfter(63 * 24))).toMatchObject({
      notify: true,
      priority: 'high',
    });
  });

  it('HeldReminder_WhenTheStoredReminderTimeIsUnreadable_RemindsRatherThanStaySilent', () => {
    expect(decideHeldReminder(held, 'not a timestamp', hoursAfter(30)).notify).toBe(true);
  });

  it('HeldReminder_WhenTheHostClockIsBehindTheCommit_StaysSilent', () => {
    expect(decideHeldReminder(held, undefined, hoursAfter(-5)).notify).toBe(false);
  });
});

describe('the reminder for a publication that is not live', { tags: ['unit'] }, () => {
  const authoredAt = new Date('2026-09-22T16:00:00Z');
  const reminder = (held: { count: number; oldestSubject: string }, hours: number): { title: string; body: string } =>
    heldAlert(
      { now: new Date(authoredAt.getTime() + hours * 3_600_000), host: 'mirror-one', commit: '0123456' },
      { ...held, oldestAuthoredAt: authoredAt },
      24,
      'default',
    );

  it('HeldReminderMessage_WhenOnePublicationHeldThreeDays_NamesItAndTheWait', () => {
    const message = reminder({ count: 1, oldestSubject: 'Update amateur callsigns CSV (Ofcom updated: 2026-09-22)' }, 75);

    expect(message.title).toBe('Publication not live, day 3 on mirror-one');
    expect(message.body).toMatch(/^An Ofcom publication is not on the main branch, 3 days 3 hours after it was fetched\.\n/);
    expect(message.body).toContain('"Update amateur callsigns CSV (Ofcom updated: 2026-09-22)"');
    expect(message.body).toMatch(/Fetched Tue 22 Sept? 17:00 BST\./);
  });

  it('HeldReminderMessage_WhenHeldJustOverOneDay_UsesTheSingular', () => {
    const message = reminder({ count: 1, oldestSubject: 'a publication' }, 25);

    expect(message.title).toBe('Publication not live, day 1 on mirror-one');
    expect(message.body).toContain('1 day 1 hour');
  });

  it('HeldReminderMessage_WhenSeveralAreHeld_SaysHowManyAndNamesTheOldest', () => {
    const message = reminder({ count: 3, oldestSubject: 'the oldest publication' }, 240);

    expect(message.title).toBe('Publication not live, day 10 on mirror-one');
    expect(message.body).toMatch(/^3 Ofcom publications are not on the main branch, the oldest 10 days after it was fetched\.\n/);
    expect(message.body).toContain('"the oldest publication"');
  });
});
