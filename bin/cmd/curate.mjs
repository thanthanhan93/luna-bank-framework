const BG_FORMS = ['--bg', '--bg-run'];
export default {
  // the --bg forms exit 0 without a bank (bank.mjs reads this before run)
  get needsBank() { return BG_FORMS.includes(process.argv[3]) ? 0 : 2; },
  stdin: false,
  async run(args) {
    if (BG_FORMS.includes(args[0])) return await (await import('../feature/curate/bg.mjs')).curateBg(args); // manual alias of curate-bg
    const [sub, ...rest] = args;
    if (!['prep', 'drive', 'ready', 'runs', 'status', '--drive-run', 'validate', 'verify', 'repair', 'grep', 'inputs', 'apply', 'commit'].includes(sub)) {
      console.error('usage: bank.mjs curate prep [--project <p>|--all] [--batch N] [--budget N] [--latest N] [--one-batch] [--skip-session <id>] [--stage] [--json] [--manual] | validate|verify|repair|grep|inputs|apply|commit --run <id> | drive [--project <p>|--all] [--skip-session <id>] | ready | status <run> [--wait] [--why] | curate-bg [--quiet] [--project <p>] | curate-bg --off|--on');
      return 2;
    }
    const { curateCmd } = await import('../feature/curate/index.mjs'); // script layer, lazy
    return await curateCmd(sub, rest);
  },
};
