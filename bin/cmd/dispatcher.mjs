import { dispatcherMain } from '../feature/dispatcher.mjs';

export default {
  needsBank: 2,
  stdin: false,
  run(args) {
    return dispatcherMain(args);
  },
};
