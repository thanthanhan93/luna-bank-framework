import { contextGuard } from '../guards.mjs';
import { noopInBg } from '../util.mjs';

export default {
  name: 'context-guard',
  help: ['context-guard < hook.json'],
  needsBank: false,
  stdin: true,
  run: noopInBg((_args, { rawStdin }) => {
    try { contextGuard(rawStdin); } catch (e) { console.error(`bank: context-guard: ${e.message}`); }
    return 0;
  }),
};
