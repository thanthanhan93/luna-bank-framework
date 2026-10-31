import { contextMain } from '../feature/context.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return contextMain(args);
  },
};
