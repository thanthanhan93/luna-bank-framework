// `bank audit snapshot [--due] [--bg]`: weekly audit history snapshot; `--due --bg` is the SessionStart trigger (exit 0, detached). Hot: the feature module imports entity/infra only.
export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    return await (await import('../feature/audit-snapshot.mjs')).auditMain(args);
  },
};
