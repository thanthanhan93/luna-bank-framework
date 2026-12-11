// `bank audit snapshot [--due] [--bg]` (audit history snapshot, cadence `audit.snapshot_days` default daily; `--due --bg` is the SessionStart trigger, exit 0, detached), `bank audit report` (measures computed on read). Hot: the feature modules import entity/infra only; report loads lazily.
export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    if (args[0] === 'report') return await (await import('../feature/audit/report.mjs')).reportMain(args.slice(1));
    if (args[0] === 'skill-idle') return await (await import('../feature/audit/skill-idle.mjs')).skillIdleMain(args.slice(1));
    return await (await import('../feature/audit/audit-snapshot.mjs')).auditMain(args);
  },
};
