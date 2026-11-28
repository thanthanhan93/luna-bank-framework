import { ledgerHookMain } from '../feature/ledger-hook.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return ledgerHookMain(args);
  },
};
