import { projectMain } from '../feature/session/project-cmd.mjs';

export default {
  needsBank: 2,
  stdin: false,
  run(args) {
    return projectMain(args);
  },
};
