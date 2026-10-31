import { gitGuard } from '../feature/git-guard.mjs';

export default {
  name: 'git-guard',
  help: ['git-guard < hook.json'],
  needsBank: false,
  stdin: true,
  run(_args, { rawStdin }) {
    try { gitGuard(rawStdin); } catch (e) { console.error(`bank: git-guard: ${e.message}`); }
    return 0;
  },
};
