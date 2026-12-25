import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it, expect } from 'vitest';
import { parseJsonObject } from './json-shape.ts';

// load-env.ts is the host's only route from a .env file to process.env, and it
// must load the same values on every dotenv version the package may be on when
// the code lands, whatever dotenv option variables the host's environment
// holds. Each case runs it in a fresh child process (it acts on import), in a
// temporary working directory holding a real .env, and compares what it added
// to the environment with a known answer decided beforehand.

const LOAD_ENV_URL = pathToFileURL(path.resolve(import.meta.dirname, 'load-env.ts')).href;

const ENV_FILE = [
  'PLAIN=value',
  'QUOTED="a # b"',
  'HASH=before # comment',
  'export EXPORTED=ok',
  'BLANK=',
  'MULTI="l1\\nl2"',
  'ALREADY=fromfile',
  '',
].join('\n');

const LOADED_WITH_ALREADY_KEPT: Record<string, string> = {
  PLAIN: 'value',
  QUOTED: 'a # b',
  HASH: 'before',
  EXPORTED: 'ok',
  BLANK: '',
  MULTI: 'l1\nl2',
};

interface RunResult { added: Record<string, string>; already: string | undefined; stdout: string; stderr: string; status: number | null }

function run(files: { cwd: string; parent?: string }, childEnv: Record<string, string> = {}): RunResult {
  const root = mkdtempSync(path.join(tmpdir(), 'load-env-'));
  const cwd = path.join(root, 'work');
  mkdirSync(cwd);
  if (files.cwd !== '') writeFileSync(path.join(cwd, '.env'), files.cwd);
  if (files.parent !== undefined) writeFileSync(path.join(root, '.env'), files.parent);
  const probe = `
    const before = new Set(Object.keys(process.env));
    await import(${JSON.stringify(LOAD_ENV_URL)});
    const added = {};
    for (const k of Object.keys(process.env)) if (!before.has(k)) added[k] = process.env[k];
    process.stdout.write('RESULT:' + JSON.stringify({ added, already: process.env.ALREADY }));
  `;
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', probe], {
    cwd,
    env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', NODE_NO_WARNINGS: '1', ALREADY: 'fromenv', ...childEnv },
    encoding: 'utf8',
  });
  const marker = r.stdout.indexOf('RESULT:');
  const parsed = marker === -1 ? { added: {}, already: undefined } : readProbeResult(r.stdout.slice(marker + 7));
  return { ...parsed, stdout: marker === -1 ? r.stdout : r.stdout.slice(0, marker), stderr: r.stderr, status: r.status };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readProbeResult(raw: string): { added: Record<string, string>; already: string | undefined } {
  const payload = parseJsonObject(raw, 'probe result');
  if (!isRecord(payload)) throw new Error('probe result is not an object');
  const added = payload.added;
  if (!isRecord(added)) throw new Error('probe result has no added object');
  const already = payload.already;
  if (already !== undefined && typeof already !== 'string') throw new Error('probe result already is not a string');
  return {
    added: Object.fromEntries(Object.entries(added).map(([k, v]) => {
      if (typeof v !== 'string') throw new Error(`probe result value for ${k} is not a string`);
      return [k, v];
    })),
    already,
  };
}

describe('Environment loading', { tags: ['unit'] }, () => {
  it('LoadEnv_WhenEnvFileInWorkingDirectory_LoadsEachValueAsWritten', () => {
    const r = run({ cwd: ENV_FILE });
    expect(r.status).toBe(0);
    expect(r.added).toEqual(LOADED_WITH_ALREADY_KEPT);
  });

  it('LoadEnv_WhenVariableAlreadyInEnvironment_KeepsTheExistingValue', () => {
    expect(run({ cwd: ENV_FILE }).already).toBe('fromenv');
  });

  it('LoadEnv_WhenFileHasCrlfLineEndings_LoadsTheSameValues', () => {
    expect(run({ cwd: ENV_FILE.replace(/\n/g, '\r\n') }).added).toEqual(LOADED_WITH_ALREADY_KEPT);
  });

  it('LoadEnv_WhenFileHasAByteOrderMark_LoadsTheSameValues', () => {
    expect(run({ cwd: '\uFEFF' + ENV_FILE }).added).toEqual(LOADED_WITH_ALREADY_KEPT);
  });

  it('LoadEnv_WhenNoEnvFile_LoadsNothingAndPrintsNothing', () => {
    const r = run({ cwd: '' });
    expect(r).toMatchObject({ status: 0, added: {}, stdout: '', stderr: '' });
  });

  it('LoadEnv_WhenOnlyAParentDirectoryHasAnEnvFile_LoadsNothing', () => {
    expect(run({ cwd: '', parent: 'PARENTONLY=1\n' }).added).toEqual({});
  });

  it('LoadEnv_WhenEnvFileIsEmpty_LoadsNothing', () => {
    expect(run({ cwd: '\n' }).added).toEqual({});
  });

  it('LoadEnv_WhenLoadingSucceeds_PrintsNothing', () => {
    const r = run({ cwd: ENV_FILE });
    expect({ stdout: r.stdout, stderr: r.stderr }).toEqual({ stdout: '', stderr: '' });
  });

  // Every dotenv option variable, set in the process environment: the loading
  // rules must not move. The values are chosen to be harmful if honoured: a path
  // to a file that does not exist, an override that would replace ALREADY, and
  // a request for chatty output.
  const HOSTILE_ENVIRONMENTS: Record<string, Record<string, string>> = {
    DOTENV_PATH: { DOTENV_PATH: 'elsewhere.env' },
    DOTENV_CONFIG_PATH: { DOTENV_CONFIG_PATH: 'elsewhere.env' },
    DOTENV_OVERRIDE: { DOTENV_OVERRIDE: 'true' },
    DOTENV_CONFIG_OVERRIDE: { DOTENV_CONFIG_OVERRIDE: 'true' },
    DOTENV_QUIET: { DOTENV_QUIET: 'false' },
    DOTENV_CONFIG_QUIET: { DOTENV_CONFIG_QUIET: 'false' },
    DOTENV_DEBUG: { DOTENV_DEBUG: 'true' },
    DOTENV_CONFIG_DEBUG: { DOTENV_CONFIG_DEBUG: 'true' },
    DOTENV_ENCODING: { DOTENV_ENCODING: 'latin1' },
    DOTENV_CONFIG_ENCODING: { DOTENV_CONFIG_ENCODING: 'latin1' },
    DOTENV_FAST: { DOTENV_FAST: 'true' },
    DOTENV_KEY: { DOTENV_KEY: 'dotenv://:key_0000@dotenvx.com/vault/.env.vault?environment=production' },
  };
  for (const [name, hostile] of Object.entries(HOSTILE_ENVIRONMENTS)) {
    it(`LoadEnv_When${name}IsInTheEnvironment_LoadsTheSameValuesAndPrintsNothing`, () => {
      const r = run({ cwd: ENV_FILE }, hostile);
      expect(r.added).toEqual({ ...LOADED_WITH_ALREADY_KEPT });
      expect({ already: r.already, stdout: r.stdout, stderr: r.stderr }).toEqual({ already: 'fromenv', stdout: '', stderr: '' });
    });
  }

  it('LoadEnv_WhenDotenvOptionVariablesAreInsideTheEnvFile_LoadsThemAsOrdinaryValuesAndChangesNothingElse', () => {
    const inFile = [
      'DOTENV_PATH=elsewhere.env',
      'DOTENV_CONFIG_PATH=elsewhere.env',
      'DOTENV_OVERRIDE=true',
      'DOTENV_CONFIG_OVERRIDE=true',
      'DOTENV_CONFIG_QUIET=false',
      'DOTENV_CONFIG_DEBUG=true',
      'DOTENV_KEY=not-a-key',
      ENV_FILE,
    ].join('\n');
    const r = run({ cwd: inFile });
    expect(r.added).toEqual({
      ...LOADED_WITH_ALREADY_KEPT,
      DOTENV_PATH: 'elsewhere.env',
      DOTENV_CONFIG_PATH: 'elsewhere.env',
      DOTENV_OVERRIDE: 'true',
      DOTENV_CONFIG_OVERRIDE: 'true',
      DOTENV_CONFIG_QUIET: 'false',
      DOTENV_CONFIG_DEBUG: 'true',
      DOTENV_KEY: 'not-a-key',
    });
    expect({ already: r.already, stdout: r.stdout, stderr: r.stderr }).toEqual({ already: 'fromenv', stdout: '', stderr: '' });
  });
});
