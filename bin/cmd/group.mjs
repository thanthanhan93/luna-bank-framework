import { groupMain } from '../feature/setup/group.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return groupMain(args);
  },
};
