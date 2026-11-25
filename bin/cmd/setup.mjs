export default {
  needsBank: false,
  stdin: false,
  async run() {
    const { setup } = await import('../feature/setup.mjs');
    return setup();
  },
};
