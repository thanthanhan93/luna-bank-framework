import { closeLogFile } from '../feature/session/log-close.mjs';

export default {
  needsBank: false,
  stdin: false,
  run([file], ctx) {
    if (!file) {
      console.error(ctx.usage);
      return 0;
    }
    try {
      closeLogFile(file);
    } catch (e) {
      console.error(`bank: log-close: ${e.message}`);
    }
    return 0;
  },
};
