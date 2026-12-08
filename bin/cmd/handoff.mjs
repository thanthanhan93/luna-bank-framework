import { handoffMain } from '../feature/work/handoff.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return handoffMain(args);
  },
};
