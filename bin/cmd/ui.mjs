export default {
  needsBank: false,
  stdin: false,
  async run() {
    await import('../feature/serve.mjs'); // lazy: hook startup cost; browse/delete UI, keeps running
  },
};
