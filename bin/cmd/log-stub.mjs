import { noopInBg } from '../util.mjs';
import { logStub } from '../stub.mjs';

export default {
  name: 'log-stub',
  help: ['log-stub < hook.json'],
  needsBank: false,
  stdin: true,
  run: noopInBg((_args, { rawStdin }) => {
    try { logStub(rawStdin); } catch (e) { console.error(`bank: log-stub: ${e.message}`); }
    return 0;
  }),
};
