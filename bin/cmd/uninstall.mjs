export default {
  needsBank: false,
  stdin: false,
  async run() {
    await import('../feature/uninstall.mjs');
  },
};
