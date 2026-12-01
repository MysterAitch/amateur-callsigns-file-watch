import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { checkNodePin, compareVersions, parseNodePin } from './node-pin.ts';

// The pinned Node version: what counts as a pin, and how a running Node
// compares with it. docs/node-version.md states the same format to the host's
// configuration management, which reads the file without this code.

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

// What the file's other readers are told to match.
function documentedPattern(): RegExp {
  const note = fs.readFileSync(path.join(REPO_ROOT, 'docs/node-version.md'), 'utf8');
  const pattern = /`(\^\S+\$)`/.exec(note)?.[1];
  if (pattern === undefined) throw new Error('docs/node-version.md gives no pattern');
  return new RegExp(pattern);
}

describe('the pinned Node version', { tags: ['unit'] }, () => {
  it('NodePin_WhenThreeNumbersAndOneNewline_IsThatVersion', () => {
    expect(parseNodePin('26.13.1\n')).toBe('26.13.1');
    expect(parseNodePin('26.0.0\n')).toBe('26.0.0');
  });

  it('NodePin_InAnyOtherShape_IsNotAPin', () => {
    const malformed = [
      '', '\n', '26\n', '26.13\n', 'v26.13.1\n', '26.13.1', '26.13.1\r\n', '26.13.1\n\n', ' 26.13.1\n', '26.13.1 \n',
      '26.13.x\n', '26.13.1-rc.1\n', '26.13.1+1\n', '26.013.1\n', '>=26.13.1\n', 'lts/*\n', '26.13.1\n27.0.0\n',
      `${String.fromCharCode(0xfeff)}26.13.1\n`, '26.13.99999\n', '-26.13.1\n', '26.13.1.1\n',
    ];
    for (const text of malformed) expect(parseNodePin(text), JSON.stringify(text)).toBeNull();
  });

  it('Versions_WhenOneNumberHasMoreDigits_AreComparedAsNumbersNotText', () => {
    expect(compareVersions('26.9.0', '26.10.0')).toBeLessThan(0);
    expect(compareVersions('26.10.0', '26.9.9')).toBeGreaterThan(0);
    expect(compareVersions('26.13.1', '26.13.1')).toBe(0);
    expect(compareVersions('27.0.0', '26.99.99')).toBeGreaterThan(0);
    expect(compareVersions('26.13.2', '26.13.10')).toBeLessThan(0);
  });

  it('CommittedPin_Always_IsExactlyOneVersionAndOneNewline', () => {
    // Read as bytes: the file's other reader is not this code.
    const bytes = fs.readFileSync(path.join(REPO_ROOT, '.nvmrc'));
    expect(documentedPattern().test(bytes.toString('latin1'))).toBe(true);
    expect(parseNodePin(bytes.toString('utf8'))).not.toBeNull();
  });

  it('DocumentedPattern_ForEveryShape_AgreesWithTheParser', () => {
    const texts = [
      '26.13.1\n', '0.0.0\n', '9999.9999.9999\n', '26.0.10\n', '10000.0.0\n', '26.10000.1\n', '26.1.10000\n', '026.1.1\n', '26.01.1\n',
      '26.13.1', '26.13.1\r\n', '26.13.1\n\n', 'v26.13.1\n', '26.13\n', '26\n', '', '26.13.1\n27.0.0\n', ' 26.13.1\n', '26.13.1-rc.1\n',
    ];
    const accepted = texts.filter((text) => documentedPattern().test(text));
    expect(accepted).toEqual(['26.13.1\n', '0.0.0\n', '9999.9999.9999\n', '26.0.10\n']);
    expect(texts.filter((text) => parseNodePin(text) !== null)).toEqual(accepted);
  });
});

describe('a running Node compared with the pin', { tags: ['unit'] }, () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'node-pin-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function pin(text: string): void {
    fs.writeFileSync(path.join(root, '.nvmrc'), text);
  }

  it('RunningNode_WhenItIsThePinnedVersion_Matches', () => {
    pin('26.13.1\n');
    expect(checkNodePin(root, '26.13.1')).toEqual({ state: 'match', pin: '26.13.1' });
  });

  it('RunningNode_WhenItDiffers_IsCalledOlderOrNewer', () => {
    pin('26.13.1\n');
    expect(checkNodePin(root, '26.9.0')).toEqual({ state: 'differs', pin: '26.13.1', running: '26.9.0', direction: 'older' });
    expect(checkNodePin(root, '26.13.2')).toEqual({ state: 'differs', pin: '26.13.1', running: '26.13.2', direction: 'newer' });
    expect(checkNodePin(root, '27.0.0')).toMatchObject({ direction: 'newer' });
    expect(checkNodePin(root, '25.0.0')).toMatchObject({ direction: 'older' });
  });

  it('RunningNode_WhenThePinIsMissingOrMalformed_IsNotCompared', () => {
    expect(checkNodePin(root, '26.13.1')).toEqual({ state: 'unknown', reason: '.nvmrc cannot be read' });
    for (const text of ['26\n', 'v26.13.1\n', `${'1'.repeat(5000)}\n`]) {
      pin(text);
      expect(checkNodePin(root, '26.13.1')).toEqual({ state: 'unknown', reason: '.nvmrc does not hold one x.y.z version and a newline' });
    }
  });

  it('RunningNode_WhenThePinIsADirectory_IsNotCompared', () => {
    fs.mkdirSync(path.join(root, '.nvmrc'));
    expect(checkNodePin(root, '26.13.1')).toEqual({ state: 'unknown', reason: '.nvmrc cannot be read' });
  });

  it('RunningNode_WhenItIsNotAPlainRelease_IsNotCompared', () => {
    pin('26.13.1\n');
    for (const running of ['27.0.0-nightly20261101', 'v26.13.1', '']) {
      expect(checkNodePin(root, running)).toEqual({ state: 'unknown', reason: 'the running Node is not a plain x.y.z release' });
    }
  });
});
