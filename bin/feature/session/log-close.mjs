// `log-close`: stamp a closed time on a log so the curator takes it at once and record in the action ledger. Used by: bin/cmd/log-close.mjs.
export { closeLogRecorded as closeLogFile } from '../../entity/log.mjs';
