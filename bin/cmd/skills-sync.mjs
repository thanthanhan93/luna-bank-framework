import { syncSkillsReport } from '../feature/setup/skills-sync.mjs';

const RELOAD = { hookSpecificOutput: { hookEventName: 'SessionStart', reloadSkills: true } };

export default {
  needsBank: false,
  stdin: false,
  run(args = []) {
    const { lines, linked } = syncSkillsReport();
    if (!args.includes('--hook')) {
      for (const l of lines) console.log(l);
      return 0;
    }
    for (const l of lines) console.error(l);
    if (linked) console.log(JSON.stringify(RELOAD));
    return 0;
  },
};
