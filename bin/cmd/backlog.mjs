import { backlogMain } from '../feature/backlog.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return backlogMain(args);
  },
};
