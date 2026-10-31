// `log-close`: stamp a closed time on a log so the curator takes it at once (the write lives in entity/log.mjs `closeLogFile`). Used by: bin/bank.mjs `log-close`.
export { closeLogFile } from '../entity/log.mjs';
