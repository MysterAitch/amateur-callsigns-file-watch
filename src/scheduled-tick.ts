#!/usr/bin/env node

/**
 * The timer's command (`npm run scheduled`): one tick of the scheduled run.
 *
 * It loads the run (scheduled-run.ts) and starts it. Where the run cannot load,
 * and its packages differ from the lockfile, it installs them first
 * (shared/package-recovery.ts says when, and why this is needed), and the next
 * tick runs on them. It imports nothing but Node's own modules and files that
 * do the same, so that it starts whatever state the packages are in.
 */

import * as path from 'path';
import { recoverPackages } from './shared/package-recovery.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

function log(level: 'INFO' | 'WARNING', line: string): void {
  console.log(`[${new Date().toISOString()}] [${level}] ${line}`);
}

let run: typeof import('./scheduled-run.ts') | undefined;
try {
  run = await import('./scheduled-run.ts');
} catch (err) {
  log('WARNING', `The run's code did not load: ${String(err).split('\n')[0]}`);
  process.exitCode = recoverPackages(ROOT, { log: (line) => log('INFO', line) });
}

if (run !== undefined) run.runScheduledTick();
