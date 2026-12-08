// `log-close`: stamp a closed time on a log so the curator takes it at once and record in the action ledger. Used by: bin/cmd/log-close.mjs.
import { basename } from 'node:path';
import { closeLogFile as closeLog, logBacklogId } from '../../entity/log.mjs';
import { appendAction } from '../../entity/action-ledger.mjs';
import { BANK } from '../../infra/roots.mjs';
import { load2 } from '../../infra/fs.mjs';

/**
 * @param {string} file
 * @param {string} [iso]
 * @param {Record<string, string>} [extra]
 */
export function closeLogFile(file, iso = new Date().toISOString(), extra = {}) {
  closeLog(file, iso, extra);
  const m = String(file).replace(/\\/g, '/').match(/(?:^|\/)work\/([^/]+)\/log\/([^/]+)$/);
  const proj = m ? m[1] : undefined;
  const item = logBacklogId(load2(file)) || undefined;
  appendAction(
    { ...(proj ? { project: proj } : {}), ...(item !== undefined ? { item } : {}), action: 'log:close', detail: basename(file) },
    { bank: BANK },
  );
}
