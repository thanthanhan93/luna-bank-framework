import { contextGuard } from '../guards.mjs';
import { isBg } from '../util.mjs';

export default {
  name: 'context-guard',
  help: ['context-guard < hook.json'],
  needsBank: false,
  stdin: true,
  run(_args, { rawStdin }) {
    if (isBg()) return 0;
    try { contextGuard(rawStdin); } catch (e) { console.error(`bank: context-guard: ${e.message}`); }
    return 0;
  },
};
