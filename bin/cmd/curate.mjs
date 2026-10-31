export default {
  name: 'curate',
  help: [
    'curate prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>] [--stage]',
    'curate validate|verify|grep|inputs|apply|commit --run <id>',
    'curate --bg [--project p] [--quiet]',
  ],
  needsBank: 2,
  stdin: false,
  async run([sub, ...rest]) {
    if (sub === '--bg') return await (await import('../curate-bg.mjs')).curateBg(rest);
    if (!['prep', 'validate', 'verify', 'grep', 'inputs', 'apply', 'commit'].includes(sub)) {
      console.error('usage: bank.mjs curate prep [--project <p>|--all] [--batch N] [--latest N] [--skip-session <id>] [--stage] | validate|verify|grep|inputs|apply|commit --run <id>');
      return 2;
    }
    const { curateCmd } = await import('../curate.mjs'); // script layer, lazy
    return await curateCmd(sub, rest);
  },
};
