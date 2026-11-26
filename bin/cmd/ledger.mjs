import { ledgerMain } from '../feature/ledger.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return ledgerMain(args);
  },
};
