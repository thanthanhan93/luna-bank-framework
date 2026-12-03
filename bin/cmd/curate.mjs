const BG_FORMS = ['--bg', '--bg-run'];
export default {
  get needsBank() { return BG_FORMS.includes(process.argv[3]) ? 0 : 2; },
  stdin: false,
  async run(args, ctx) {
    if (BG_FORMS.includes(args[0])) return await (await import('../feature/curate/bg.mjs')).curateBg(args);
    const [sub, ...rest] = args;
    if (!['prep', 'drive', 'ready', 'runs', 'status', '--drive-run', 'validate', 'verify', 'repair', 'grep', 'inputs', 'apply', 'commit'].includes(sub)) {
      console.error(ctx.usage);
      return 2;
    }
    const { curateCmd } = await import('../feature/curate/index.mjs');
    return await curateCmd(sub, rest);
  },
};
