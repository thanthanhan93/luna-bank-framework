// Measure the committed orchestrate skill tree size.
export default {
  id: 'orchestrate-skill-bytes',
  row: 'orchestrate / Lean process',
  inputs: { kinds: {}, forever: ['repo'] },
  window: { days: [0, 0] },
  unit: 'bytes', current: true,
  compute: (_rows, { forever }) => {
    const tree = forever.repo?.orchestrateTree;
    if (tree === undefined) return [];
    if (!tree) throw new Error('no tree prompts/archive/agent-skills/orchestration/orchestrate/');
    const sizes = tree.split('\n').map(l => +l.split(/\s+/)[3]).filter(Number.isFinite);
    return [{ value: sizes.reduce((a, b) => a + b, 0), n: sizes.length }];
  },
  cases: [{ rows: {}, now: 0, forever: { repo: { orchestrateTree: '100644 blob abc 42\tprompts/archive/agent-skills/orchestration/orchestrate/SKILL.md' } }, expected: [{ id: 'orchestrate-skill-bytes', period: 'days-0-0', value: 42, n: 1, unit: 'bytes', current: true, missing: [] }] }],
};
