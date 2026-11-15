export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    const { runMain } = await import('../feature/run.mjs');
    return runMain(args);
  },
};
