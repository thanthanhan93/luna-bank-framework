import { syncSkills } from '../skills.mjs';

export default {
  name: 'skills-sync',
  help: ['skills-sync'],
  needsBank: false,
  stdin: false,
  run() {
    try {
      for (const l of syncSkills()) {
        console.log(l);
        if (l.startsWith('conflict ')) console.error(l);
      }
    } catch (e) { console.error(`bank: skills-sync: ${e.message}`); }
    return 0;
  },
};
