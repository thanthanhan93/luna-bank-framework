export default {
  name: 'setup',
  help: ['setup [--dry]'],
  needsBank: false,
  stdin: false,
  async run() {
    await import('../setup.mjs'); // lazy: hook startup cost; bank may not exist yet
  },
};
