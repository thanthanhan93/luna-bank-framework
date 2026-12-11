// Measure the committed orchestrate prompt files byte size.
export default {
  id: 'orchestrate-prompt-bytes',
  combine: 'mean',
  row: 'orchestrate / Lean process',
  inputs: { kinds: {}, forever: ['repo'] },
  window: { days: [0, 0] },
  unit: 'bytes',
  current: true,
  /** @param {Record<string, unknown>} _rows @param {{ forever: { repo?: { promptTree?: string } } }} ctx */
  compute: (_rows, { forever }) => {
    const tree = forever.repo?.promptTree;
    if (tree === undefined) return [];
    if (!tree) throw new Error('no tree prompts/pstack/ prompts/agents/');
    const sizes = tree.split('\n').filter(Boolean).map(l => +l.trim().split(/\s+/)[3]).filter(Number.isFinite);
    if (!sizes.length) throw new Error('no prompt *.md files');
    return [{ value: sizes.reduce((a, b) => a + b, 0), n: sizes.length }];
  },
  cases: [{
    rows: {},
    now: 0,
    forever: {
      repo: {
        promptTree: [
          '100644 blob abc 42\tprompts/pstack/bank.md',
          '100644 blob def 58\tprompts/agents/implementer.md',
        ].join('\n'),
      },
    },
    expected: [{ id: 'orchestrate-prompt-bytes', period: 'days-0-0', value: 100, n: 2, unit: 'bytes', current: true, missing: [] }],
  }],
};
