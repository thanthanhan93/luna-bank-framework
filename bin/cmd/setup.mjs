export default {
  needsBank: false,
  stdin: false,
  async run() {
    const { setup } = await import('../feature/setup.mjs'); // lazy: hook startup cost; bank may not exist yet
    return setup();
  },
};
