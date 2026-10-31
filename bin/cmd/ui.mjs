export default {
  name: 'ui',
  help: ['ui [port] [--no-open]'],
  needsBank: false,
  stdin: false,
  async run() {
    await import('../feature/serve.mjs'); // lazy: hook startup cost; browse/delete UI, keeps running
  },
};
