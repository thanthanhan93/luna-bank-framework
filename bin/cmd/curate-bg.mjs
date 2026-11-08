// curate-bg: hook and adapter trigger for a background curate run; exits 0 without a bank. Hot: the feature module imports entity/infra only.
export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    return await (await import('../feature/curate/bg.mjs')).curateBg(args);
  },
};
