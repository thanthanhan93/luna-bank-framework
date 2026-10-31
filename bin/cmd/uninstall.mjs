export default {
  name: 'uninstall',
  help: ['uninstall [--dry]'],
  needsBank: false,
  stdin: false,
  async run() {
    await import('../feature/uninstall.mjs');
  },
};
