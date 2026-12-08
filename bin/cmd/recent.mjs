import { recentMain } from '../feature/session/recent.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return recentMain(args);
  },
};
