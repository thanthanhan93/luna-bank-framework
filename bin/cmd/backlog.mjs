import { backlogMain } from '../feature/backlog.mjs';

export default {
  needsBank: 2,
  stdin: false,
  run(args) {
    return backlogMain(args);
  },
};
