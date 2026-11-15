export default {
  needsBank: false,
  stdin: false,
  async run() {
    const { uninstall } = await import('../feature/uninstall.mjs');
    return uninstall();
  },
};
