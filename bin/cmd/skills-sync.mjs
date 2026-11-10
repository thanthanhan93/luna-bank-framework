import { syncSkillsReport } from '../feature/skills-sync.mjs';

// `skills-sync`: plain lines on stdout. `skills-sync --hook` (SessionStart hook): stdout is only the hook JSON
// `reloadSkills` when the checkout holds a bank project link, so Claude Code reloads skills; sync lines go to stderr.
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
