import { roleRegisterMain } from '../feature/role-register.mjs';

export default {
  needsBank: 2,
  stdin: false,
  run(args) {
    return roleRegisterMain(args);
  },
};
