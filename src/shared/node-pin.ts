import * as fs from 'fs';
import * as path from 'path';

// The exact Node version this repository pins, and how a running Node compares
// with it. docs/node-version.md is the contract for the file itself. No package
// is imported: the host status command and the scheduled Node check both use
// this where nothing has been installed.

export const NODE_PIN_FILE = '.nvmrc';

const PART = '(?:0|[1-9][0-9]{0,3})';
const VERSION = new RegExp(`^${PART}\\.${PART}\\.${PART}$`);

// Far more than a pin needs, and all that is ever read of the file.
const MAX_PIN_BYTES = 32;

// One plain release: three numbers, no leading zeros, no "v", no prerelease.
export function isExactVersion(text: string): boolean {
  return VERSION.test(text);
}

// The version a pin file's text holds, or null for any other text. Nothing is
// trimmed, because the file's other reader is not this code.
export function parseNodePin(text: string): string | null {
  const version = text.endsWith('\n') ? text.slice(0, -1) : '';
  return isExactVersion(version) ? version : null;
}

// Below zero where `a` is the older of two exact versions.
export function compareVersions(a: string, b: string): number {
  const right = b.split('.').map(Number);
  const differences = a.split('.').map((part, i) => Number(part) - right[i]);
  return differences.find((difference) => difference !== 0) ?? 0;
}

export function majorOf(version: string): number {
  return Number(version.split('.')[0]);
}

export type NodePinCheck =
  | { state: 'match'; pin: string }
  | { state: 'differs'; pin: string; running: string; direction: 'older' | 'newer' }
  | { state: 'unknown'; reason: string };

// Ordinary files only: opening a pipe would wait for ever.
function readPinFile(file: string): string | null {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return null;
    return stat.size > MAX_PIN_BYTES ? '' : fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// `running` is the Node to compare, without a leading "v".
export function checkNodePin(root: string, running: string): NodePinCheck {
  const text = readPinFile(path.join(root, NODE_PIN_FILE));
  if (text === null) return { state: 'unknown', reason: `${NODE_PIN_FILE} cannot be read` };
  const pin = parseNodePin(text);
  if (pin === null) return { state: 'unknown', reason: `${NODE_PIN_FILE} does not hold one x.y.z version and a newline` };
  if (!isExactVersion(running)) return { state: 'unknown', reason: 'the running Node is not a plain x.y.z release' };
  const difference = compareVersions(running, pin);
  if (difference === 0) return { state: 'match', pin };
  return { state: 'differs', pin, running, direction: difference < 0 ? 'older' : 'newer' };
}
