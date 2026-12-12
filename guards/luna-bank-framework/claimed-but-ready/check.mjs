// claimed-but-ready: fires while a backlog item of its own project has a .claim file but its status frontmatter is still ready.
// ctx.state.dir is <bank><sep>.cache<sep>guard-state<sep><scope><sep><id> (layout: prompts/protocol/guard.md); the scan reads only <bank>/work/<scope>/backlog.
// BANK_CLAIMED_READY_ROWS (JSON array of {id, status}) replaces the disk scan; fixture and smoke runs only.
// Imports node: builtins only.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

const STATE_SEGMENT = sep + join('.cache', 'guard-state') + sep;

const backlogOf = (stateDir) => {
  const at = stateDir.lastIndexOf(STATE_SEGMENT);
  if (at <= 0) return '';
  const scope = stateDir.slice(at + STATE_SEGMENT.length).split(sep)[0];
  return scope ? join(stateDir.slice(0, at), 'work', scope, 'backlog') : '';
};

const isReady = (status) => status === 'ready';

const statusOf = (file) => {
  const fm = String(readFileSync(file, 'utf8')).split('---')[1] || '';
  return (fm.match(/^status:\s*(\S+)/m) || [])[1];
};

const scanDisk = (backlog) => {
  if (!existsSync(backlog)) return [];
  const stale = [];
  for (const name of readdirSync(backlog)) {
    if (!name.endsWith('.claim')) continue;
    const item = join(backlog, name.replace(/\.claim$/, '.md'));
    if (!existsSync(item)) continue;
    if (isReady(statusOf(item))) stale.push(name.replace(/\.claim$/, ''));
  }
  return stale;
};

const scanRows = (rows) =>
  rows.filter((r) => r && isReady(r.status)).map((r) => String(r.id));

export default (event, ctx) => {
  try {
    let rows = null;
    try { rows = JSON.parse(process.env.BANK_CLAIMED_READY_ROWS || ''); } catch {}
    const backlog = backlogOf(ctx?.state?.dir || '');
    const stale = Array.isArray(rows) ? scanRows(rows) : backlog ? scanDisk(backlog) : [];
    if (!stale.length) return { fire: false };
    return { fire: true, detail: stale.length + ' claimed backlog item(s) still status ready' };
  } catch {
    return { fire: false };
  }
};
