import { checkWithFixtures } from '../feature/check.mjs';

export default {
  needsBank: 1,
  stdin: false,
  async run() {
    return checkWithFixtures();
  },
};
