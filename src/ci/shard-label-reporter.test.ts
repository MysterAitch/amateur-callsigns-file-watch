import { describe, it, expect } from 'vitest';
import { moduleLabels } from './shard-label-reporter.ts';

// A merged module as the test runner hands it to a reporter, reduced to what
// the label reporter reads.
function mergedModule(moduleId: string, meta: Record<string, unknown>, tests: number) {
  return { moduleId, meta: () => meta, children: { allTests: () => Array.from({ length: tests }, (_, i) => ({ name: `test ${i}` })) } };
}

describe('the shard label reporter', { tags: ['unit'] }, () => {
  it('ModuleLabels_ForAFileRunInLabelledShards_RecordsEachEntrysLabelInTheOrderGiven', () => {
    const labels = moduleLabels([
      mergedModule('/runner/repo/src/sharded.test.ts', { __vitest_label__: 'shard-2-of-4' }, 0),
      mergedModule('/runner/repo/src/sharded.test.ts', { __vitest_label__: 'shard-1-of-4' }, 4),
    ]);
    expect(labels).toEqual([
      { name: '/runner/repo/src/sharded.test.ts', label: 'shard-2-of-4', tests: 0 },
      { name: '/runner/repo/src/sharded.test.ts', label: 'shard-1-of-4', tests: 4 },
    ]);
  });

  it.each([
    ['SetNoLabel', {}],
    ['SetAnEmptyLabel', { __vitest_label__: '' }],
    ['CarriesALabelThatIsNotText', { __vitest_label__: 4 }],
  ])('ModuleLabels_WhenTheReport%s_RecordsNoLabelRatherThanInventingOne', (_label, meta) => {
    expect(moduleLabels([mergedModule('/runner/repo/src/whole.test.ts', meta, 3)])).toEqual([
      { name: '/runner/repo/src/whole.test.ts', label: null, tests: 3 },
    ]);
  });

  it('ModuleLabels_WhenTheMergeHoldsNoModules_IsAnEmptyList', () => {
    expect(moduleLabels([])).toEqual([]);
  });
});
