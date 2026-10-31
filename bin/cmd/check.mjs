import { check } from '../feature/check.mjs';

export default {
  name: 'check',
  help: ['check'],
  needsBank: 1,
  stdin: false,
  run() {
    return check();
  },
};
