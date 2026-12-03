// `bank audit snapshot [--due] [--bg]` (weekly audit history snapshot; `--due --bg` is the SessionStart trigger, exit 0, detached), `bank audit report` (measures computed on read), and `bank audit judge` (weekly headless agy judge). Hot: the feature modules import entity/infra only; report and judge load lazily.
export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    if (args[0] === 'report') return await (await import('../feature/audit/report.mjs')).reportMain(args.slice(1));
    if (args[0] === 'judge') return await (await import('../feature/audit/judge.mjs')).judgeMain(args.slice(1));
    if (args[0] === 'skill-idle') return await (await import('../feature/audit/skill-idle.mjs')).skillIdleMain(args.slice(1));
    return await (await import('../feature/audit-snapshot.mjs')).auditMain(args);
  },
};
