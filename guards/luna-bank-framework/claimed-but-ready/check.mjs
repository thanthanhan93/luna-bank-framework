// claimed-but-ready: fires while a backlog item has a .claim file but its status frontmatter is still ready.
// The bank root derives from ctx.state.dir (<bank>/.cache/guard-state/<scope>/<id> -> up 3 levels).
// BANK_CLAIMED_READY_ROWS (JSON array of {id, status}) replaces the disk scan; fixture and smoke runs only.
// Imports node: builtins only.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const staleStatus = (status) => status === 'ready' || status === undefined;

const statusOf = (file) => {
  const fm = String(readFileSync(file, 'utf8')).split('---')[1] || '';
  return (fm.match(/^status:\s*(\S+)/m) || [])[1];
};

const scanDisk = (bank) => {
  const stale = [];
  const workDir = join(bank, 'work');
  if (!existsSync(workDir)) return stale;
  for (const project of readdirSync(workDir)) {
    const backlog = join(workDir, project, 'backlog');
    if (!existsSync(backlog)) continue;
    for (const name of readdirSync(backlog)) {
      if (!name.endsWith('.claim')) continue;
      const item = join(backlog, name.replace(/\.claim$/, '.md'));
      if (!existsSync(item)) continue;
      if (staleStatus(statusOf(item))) stale.push(name.replace(/\.claim$/, ''));
    }
  }
  return stale;
};

const scanRows = (rows) =>
  rows.filter((r) => r && staleStatus(r.status)).map((r) => String(r.id));

export default (event, ctx) => {
  try {
    let rows = null;
    try { rows = JSON.parse(process.env.BANK_CLAIMED_READY_ROWS || ''); } catch {}
    const stale = Array.isArray(rows)
      ? scanRows(rows)
      : ctx?.state?.dir
        ? scanDisk(resolve(ctx.state.dir, '..', '..', '..'))
        : [];
    if (!stale.length) return { fire: false };
    return { fire: true, detail: stale.length + ' claimed backlog item(s) still status ready' };
  } catch {
    return { fire: false };
  }
};
