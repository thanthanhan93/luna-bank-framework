import { contextGuard } from '../feature/context-guard.mjs';

export default {
  needsBank: false,
  stdin: true,
  run(_args, { rawStdin }) {
    try { contextGuard(rawStdin); } catch (e) { console.error(`bank: context-guard: ${e.message}`); }
    return 0;
  },
};
