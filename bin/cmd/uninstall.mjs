export default {
  needsBank: false,
  stdin: false,
  async run() {
    const { uninstall } = await import('../feature/setup/uninstall.mjs');
    return uninstall();
  },
};
