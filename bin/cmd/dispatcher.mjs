import { dispatcherMain } from '../feature/session/dispatcher.mjs';

export default {
  needsBank: 2,
  stdin: false,
  run(args) {
    return dispatcherMain(args);
  },
};
