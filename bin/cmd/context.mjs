import { contextMain } from '../feature/session/context.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return contextMain(args);
  },
};
