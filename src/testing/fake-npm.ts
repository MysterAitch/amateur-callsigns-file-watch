import * as fs from 'fs';
import * as path from 'path';

// An npm for tests of the fetch host's own package install, so that each way an
// install can go is constructed rather than waited for. It records how it was
// started, then behaves as named:
//  - install:   writes what the lockfile in its directory lists, leaving out
//               development packages only where it was asked to, and npm's
//               hidden lockfile last, as npm does;
//  - manifests: the same, with manifests and no code, for a checkout whose
//               packages are resolved from elsewhere;
//  - broken:    the same as install, with packages that throw when loaded;
//  - nothing:   exits 0 having installed nothing;
//  - fail:      starts writing, prints what a failing npm prints, and exits 1;
//  - hang:      never finishes.
export type FakeNpmMode = 'install' | 'manifests' | 'broken' | 'nothing' | 'fail' | 'hang';

// What a failing npm prints: a command to run, a link, and a path. None of it
// belongs in an alert.
export const NPM_FAILURE_OUTPUT = path.resolve(import.meta.dirname, 'npm-failure-output.txt');

export interface NpmCall {
  args: string[];
  cwd: string;
  // The names of the npm_* variables it was started with.
  npmVariables: string[];
}

// Writes the fake into `dir` and returns its path. Each call is appended to
// `callsFile`. `name` is the file's: npm's own is npm-cli.js.
export function writeFakeNpm(dir: string, mode: FakeNpmMode, callsFile: string, name = `fake-npm-${mode}.mjs`): string {
  const script = path.join(dir, name);
  fs.writeFileSync(script, `
    import fs from 'node:fs';
    import path from 'node:path';
    const args = process.argv.slice(2);
    fs.appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({
      args, cwd: process.cwd(), npmVariables: Object.keys(process.env).filter((name) => /^npm_/i.test(name)),
    }) + '\\n');
    const mode = ${JSON.stringify(mode)};
    if (mode === 'hang') setInterval(() => {}, 1000);
    else if (mode === 'fail') {
      fs.mkdirSync('node_modules/half-written', { recursive: true });
      process.stderr.write(fs.readFileSync(${JSON.stringify(NPM_FAILURE_OUTPUT)}, 'utf8'));
      process.exit(1);
    } else if (mode !== 'nothing') {
      const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
      const installed = {};
      for (const [key, entry] of Object.entries(lock.packages)) {
        if (!key.startsWith('node_modules/') || (entry.dev && args.includes('--omit=dev'))) continue;
        fs.mkdirSync(key, { recursive: true });
        fs.writeFileSync(path.join(key, 'package.json'), JSON.stringify({ name: key.slice(13), version: entry.version, type: 'module', main: 'index.js' }));
        if (mode !== 'manifests') fs.writeFileSync(path.join(key, 'index.js'), mode === 'broken' ? "throw new Error('cannot load');" : 'export default 1;');
        installed[key] = entry;
      }
      fs.mkdirSync('node_modules', { recursive: true });
      fs.writeFileSync('node_modules/.package-lock.json', JSON.stringify({ packages: installed }));
    }
  `);
  return script;
}

function isNpmCall(value: unknown): value is NpmCall {
  if (value === null || typeof value !== 'object') return false;
  const { args, cwd, npmVariables } = value as Record<string, unknown>;
  const strings = (list: unknown): boolean => Array.isArray(list) && list.every((item) => typeof item === 'string');
  return strings(args) && typeof cwd === 'string' && strings(npmVariables);
}

export function readNpmCalls(callsFile: string): NpmCall[] {
  if (!fs.existsSync(callsFile)) return [];
  return fs.readFileSync(callsFile, 'utf8').trim().split('\n').map((line) => {
    const call: unknown = JSON.parse(line);
    if (!isNpmCall(call)) throw new Error(`not a recorded npm call: ${line}`);
    return call;
  });
}

// The version a package's manifest gives, or null where there is none.
export function installedVersion(manifest: string): string | null {
  if (!fs.existsSync(manifest)) return null;
  const parsed: unknown = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (parsed === null || typeof parsed !== 'object') return null;
  const { version } = parsed as Record<string, unknown>;
  return typeof version === 'string' ? version : null;
}
