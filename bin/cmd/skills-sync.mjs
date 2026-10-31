import { syncSkills } from '../skills.mjs';

export default {
  name: 'skills-sync',
  help: ['skills-sync'],
  needsBank: false,
  stdin: false,
  run() {
    for (const l of syncSkills()) console.log(l);
    return 0;
  },
};
