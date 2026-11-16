// `bank audit snapshot [--due] [--bg]` (weekly audit history snapshot; `--due --bg` is the SessionStart trigger, exit 0, detached) and `bank audit report` (measures computed on read). Hot: the feature modules import entity/infra only; the report loads lazily.
export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    if (args[0] === 'report') return await (await import('../feature/audit/report.mjs')).reportMain(args.slice(1));
    return await (await import('../feature/audit-snapshot.mjs')).auditMain(args);
  },
};
