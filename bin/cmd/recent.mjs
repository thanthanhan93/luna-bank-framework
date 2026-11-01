import { recentMain } from '../feature/recent.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return recentMain(args);
  },
};
