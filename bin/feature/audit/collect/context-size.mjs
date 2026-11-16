// Collector for kind `context-size`: the `bank check` sizes row per scope; check.mjs loads lazily.
export default {
  kind: 'context-size',
  async collect() {
    const { checkData } = await import('../../check.mjs');
    const { CONTEXT_WARN } = await import('../../context.mjs');
    return checkData(true).sizes.map(({ scope, rules, works, index, lines, skills, total, session }) => ({ kind: 'context-size', scope, rules, works, index, lines, skills, total, session, warn: CONTEXT_WARN }));
  },
};
