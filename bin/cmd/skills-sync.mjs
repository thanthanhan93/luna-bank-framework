import { syncSkills } from '../feature/skills-sync.mjs';

export default {
  needsBank: false,
  stdin: false,
  run() {
    for (const l of syncSkills()) console.log(l);
    return 0;
  },
};
