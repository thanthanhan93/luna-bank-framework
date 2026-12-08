export default {
  needsBank: false,
  stdin: false,
  async run() {
    await import('../feature/live/serve.mjs');
  },
};
