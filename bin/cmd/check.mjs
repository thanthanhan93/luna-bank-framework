import { check } from '../feature/check.mjs';

export default {
  needsBank: 1,
  stdin: false,
  run() {
    return check();
  },
};
