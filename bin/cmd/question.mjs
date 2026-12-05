import { questionMain } from '../feature/question.mjs';

export default {
  needsBank: 2,
  stdin: false,
  run(args) {
    return questionMain(args);
  },
};
