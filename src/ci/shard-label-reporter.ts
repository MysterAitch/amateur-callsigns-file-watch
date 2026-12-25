/**
 * A reporter for the merge of the per-job test reports (the `coverage` job),
 * run beside the json reporter. It records which report each file entry of
 * `merged-results.json` came from.
 *
 * The json reporter lists a test file once per report that ran it and does not
 * say which report an entry is. For a file run in shards that leaves the run
 * summary able to count the shards that failed or are absent but not to name
 * them. The report's label (`VITEST_BLOB_LABEL`, set per shard by the
 * `heavy-shard` job) is on each merged module; this writes it out, one record
 * per module in the order the json reporter lists them, so the summary can pair
 * the two by position (`ci-summary.ts`, `pairLabels`).
 *
 * Meta-reporting only: any failure here is logged and swallowed, so it cannot
 * fail the merge, whose exit status carries the coverage floor.
 */

import * as fs from 'fs';
import * as path from 'path';

export const SHARD_LABELS_FILE = '.vitest-reports/merged-shard-labels.json';

// One merged module: the file as the json reporter names it, the label of the
// report it came from (null when that report set none), and how many tests it
// lists. `tests` lets the reader check that a record and a file entry describe
// the same module before trusting the label.
export interface ModuleLabel { name: string; label: string | null; tests: number }

// The part of the test runner's merged module this reads.
interface MergedModule {
  moduleId: string;
  meta: () => Record<string, unknown>;
  children: { allTests: () => Iterable<unknown> };
}

export function moduleLabels(modules: readonly MergedModule[]): ModuleLabel[] {
  return modules.map((module) => {
    const label = module.meta().__vitest_label__;
    return {
      name: module.moduleId,
      label: typeof label === 'string' && label !== '' ? label : null,
      tests: [...module.children.allTests()].length,
    };
  });
}

export default class ShardLabelReporter {
  onTestRunEnd(modules: readonly MergedModule[]): void {
    try {
      fs.mkdirSync(path.dirname(SHARD_LABELS_FILE), { recursive: true });
      fs.writeFileSync(SHARD_LABELS_FILE, JSON.stringify(moduleLabels(modules), null, 2) + '\n');
    } catch (error) {
      console.warn(`shard labels not written (${SHARD_LABELS_FILE}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
