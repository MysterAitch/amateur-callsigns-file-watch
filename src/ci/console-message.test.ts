import { describe, it, expect } from 'vitest';
import { consoleMessageText } from './console-message.ts';

// The browser reports a file it could not load without saying which file. The
// address is only in the message's location.
// Test names follow Subject_Scenario_Outcome.

const FAILED_LOAD = 'Failed to load resource: the server responded with a status of 503 ()';
const FILE = 'https://example.test/v0/home.js';

describe('what a live-site check says about a console message', { tags: ['unit'] }, () => {
  it('FailedLoad_WhenItsAddressIsKnown_NamesTheFile', () => {
    expect(consoleMessageText(FAILED_LOAD, FILE)).toBe(`${FAILED_LOAD} - ${FILE}`);
  });

  it('FailedLoad_WhenNoAddressIsGiven_KeepsTheMessageAsItIs', () => {
    expect(consoleMessageText(FAILED_LOAD, '')).toBe(FAILED_LOAD);
  });

  it('Message_WhenItAlreadyNamesTheAddress_DoesNotSayItTwice', () => {
    const refused = `Refused to load the script '${FILE}'`;

    expect(consoleMessageText(refused, FILE)).toBe(refused);
  });
});
