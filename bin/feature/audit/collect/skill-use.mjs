// Collector for kind `skill-use`: one row per learned skill per ended ISO week.
export default {
  kind: 'skill-use',
  async collect({ bank, now }) {
    const { weeklyUse } = await import('../../skill-use.mjs');
    return weeklyUse({ bank, now });
  },
};
