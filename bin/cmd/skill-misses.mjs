export default {
  needsBank: 2,
  stdin: false,
  async run(args) {
    const { skillMissesMain } = await import('../feature/skill-misses.mjs');
    return skillMissesMain(args);
  },
};
