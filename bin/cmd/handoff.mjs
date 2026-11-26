import { handoffMain } from '../feature/handoff.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return handoffMain(args);
  },
};
