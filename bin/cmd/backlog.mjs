import { project } from '../infra/git.mjs';
import { backlogCmd } from '../backlog.mjs';

export default {
  name: 'backlog',
  help: ['backlog list|add|claim|release|drop|done [--project p]'],
  needsBank: 2,
  stdin: false,
  run([sub, ...rest]) {
    const allRest = [sub, ...rest].filter(Boolean);
    const i = allRest.indexOf('--project'), proj = i >= 0 ? allRest.splice(i, 2)[1] : project();
    const verb = allRest[0];
    if (!verb || !['list', 'add', 'claim', 'done', 'release', 'drop'].includes(verb)) {
      console.error('usage: bank backlog <list|add|claim|done|release|drop> [args]');
      return 2;
    }
    if (!proj || !/^\w[\w.-]*$/.test(proj)) { console.error('bank: backlog needs a project (git repo or --project <name>)'); return 2; }
    try { return backlogCmd(proj, allRest); } catch (e) { console.error(`bank: backlog: ${e.message}`); return 2; }
  },
};
