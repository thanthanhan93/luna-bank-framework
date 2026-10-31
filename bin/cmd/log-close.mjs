import { closeLogFile } from '../feature/log-close.mjs';

export default {
  needsBank: false,
  stdin: false,
  run([file]) {
    if (!file) {
      console.error('usage: bank.mjs log-close <file>');
      return 0;
    }
    try {
      closeLogFile(file);
    } catch (e) {
      console.error(`bank: log-close: ${e.message}`);
    }
    return 0;
  },
};
