/**
 * Vitest global setup: delete the run's temporary folder when the run ends.
 * The folder is claimed in vitest.config.ts; why it exists is in run-temp-root.ts.
 */

import { releaseRunTempRoot, RUN_TEMP_ROOT_ENV } from './run-temp-root.ts';

export default function (): () => void {
  const root = process.env[RUN_TEMP_ROOT_ENV];
  if (root === undefined) {
    throw new Error(`${RUN_TEMP_ROOT_ENV} is not set: vitest.config.ts must claim the run's temporary folder before the run starts`);
  }
  // The outcome is not checked: none of them should fail the run, as releaseRunTempRoot explains.
  return () => { releaseRunTempRoot(root); };
}
