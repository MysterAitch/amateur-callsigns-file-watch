import * as fs from 'fs';
import * as path from 'path';
import { cleanText as clean } from './clean-text.ts';

// The commit a checkout is at, read from git's own files. No git is started, so
// it needs no particular user and no exception to git's ownership rule. No
// package is imported: the host status command uses this before anything is
// installed.

// Ordinary files only: opening a pipe would wait for ever.
export function readText(file: string): string | null {
  try {
    return fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null;
  } catch {
    return null;
  }
}

// The commit and branch. A worktree keeps its HEAD apart from the refs, so both
// directories are looked in.
export function describeCommit(root: string): string {
  let gitDir = path.join(root, '.git');
  const pointer = readText(gitDir);
  if (pointer?.startsWith('gitdir:')) gitDir = path.resolve(root, pointer.slice('gitdir:'.length).trim());
  const head = readText(path.join(gitDir, 'HEAD'))?.trim();
  if (head === undefined) return 'unknown (not a git checkout)';

  const isCommit = (text: string | undefined): text is string => text !== undefined && /^[0-9a-f]{40,64}$/.test(text);
  if (isCommit(head)) return `${head} (detached)`;
  const ref = /^ref: (refs\/[^\s]+)$/.exec(head)?.[1];
  if (ref === undefined || ref.split('/').includes('..')) return 'unknown (unrecognised HEAD)';

  const branch = clean(ref.replace(/^refs\/heads\//, ''));
  const common = path.resolve(gitDir, readText(path.join(gitDir, 'commondir'))?.trim() ?? '.');
  for (const dir of [gitDir, common]) {
    const loose = readText(path.join(dir, ref))?.trim();
    if (isCommit(loose)) return `${loose} (${branch})`;
  }
  for (const line of readText(path.join(common, 'packed-refs'))?.split('\n') ?? []) {
    const [commit, name] = line.trim().split(' ');
    if (name === ref && isCommit(commit)) return `${commit} (${branch})`;
  }
  return `unknown (${branch} has no commit)`;
}

// The first seven characters of it, or null where there is none to be found.
export function shortCommit(root: string): string | null {
  return /^[0-9a-f]{7}/.exec(describeCommit(root))?.[0] ?? null;
}
