import { isBg } from '../util.mjs';
import { logStub } from '../stub.mjs';

export default {
  name: 'log-stub',
  help: ['log-stub < hook.json'],
  needsBank: false,
  stdin: true,
  run(_args, { rawStdin }) {
    if (isBg()) return 0;
    try { logStub(rawStdin); } catch (e) { console.error(`bank: log-stub: ${e.message}`); }
    return 0;
  },
};
