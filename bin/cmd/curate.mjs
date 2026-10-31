export default {
  name: 'curate',
  help: [
    'curate prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>]',
    'curate validate|verify|grep|inputs|apply|commit --run <id>',
  ],
  needsBank: 2,
  stdin: false,
  async run([sub, ...rest]) {
    if (!['prep', 'validate', 'verify', 'grep', 'inputs', 'apply', 'commit'].includes(sub)) {
      console.error('usage: bank.mjs curate prep [--project <p>|--all] [--batch N] [--latest N] [--skip-session <id>] | validate|verify|grep|inputs|apply|commit --run <id>');
      return 2;
    }
    const { curateCmd } = await import('../feature/curate/index.mjs'); // script layer, lazy
    return await curateCmd(sub, rest);
  },
};
