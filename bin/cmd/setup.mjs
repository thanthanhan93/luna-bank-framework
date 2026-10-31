export default {
  needsBank: false,
  stdin: false,
  async run() {
    await import('../feature/setup.mjs'); // lazy: hook startup cost; bank may not exist yet
  },
};
