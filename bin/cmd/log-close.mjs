import { closeLogFile } from '../feature/log-close.mjs';

export default {
  name: 'log-close',
  help: ['log-close <file>'],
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
