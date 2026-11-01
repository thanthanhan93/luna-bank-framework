// `bank recent`: session timeline across projects (read model: bin/entity/log-list.mjs `recentData()`). Used by: bin/bank.mjs `recent`.
import { existsSync } from 'node:fs';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { clip, cap } from '../infra/fs.mjs';
import { logSlug } from '../entity/log.mjs';
import { recentData } from '../entity/log-list.mjs';
import { itemIntent } from '../entity/backlog.mjs';
const INTENT_CLIP = 100;
const z = n => String(n).padStart(2, '0');
const day = d => `${z(d.getMonth() + 1)}-${z(d.getDate())}`, clock = d => `${z(d.getHours())}:${z(d.getMinutes())}`;
const age = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h${z(m % 60)}` : `${Math.floor(m / 1440)}d`; };
// One log: `<MM-DD HH:MM> -> <close time | curated, no close time | open <age since last edit>>  <slug>`, then its backlog item's Intent. Local times.
function line(proj, e, now) {
  const o = new Date(e.openMs), c = e.closedMs ? new Date(e.closedMs) : null;
  const end = c ? `${day(c) === day(o) ? '' : day(c) + ' '}${clock(c)} closed` : (e.run ? 'curated, no close time' : `open ${age(now - e.mtimeMs)}`);
  const intent = e.item && itemIntent(proj, e.item);
  return [`  ${day(o)} ${clock(o)} -> ${end}  ${logSlug(e.f)}`, ...(intent ? [`      intent: ${clip(intent, INTENT_CLIP)} (backlog ${e.item})`] : [])];
}
export function recent(days) {
  const L = [`recent (${days}d; newest open time first; local times; "open" = no closed: and not curated, age since last edit):`], now = Date.now();
  for (const { proj, entries } of recentData(days)) {
    const logs = entries.filter(e => !e.stub).sort((a, b) => b.openMs - a.openMs);
    if (logs.length) L.push(`${proj}:`, ...logs.flatMap(e => line(proj, e, now)));
  }
  if (L.length === 1) L.push('no sessions logged');
  console.log(cap(L.join('\n')));
}

// `bank recent [--days N]`: argument check, bank check and error mapping (moved from bin/cmd/recent.mjs). Returns the exit code.
export function recentMain([sub, ...rest]) {
  const a = [sub, ...rest].filter(Boolean), i = a.indexOf('--days'), n = i >= 0 ? a[i + 1] : '2';
  if (a.length !== (i >= 0 ? 2 : 0) || !/^[1-9]\d*$/.test(n ?? '')) { console.error('usage: bank.mjs recent [--days N]'); return 2; }
  if (!existsSync(BANK)) { console.error(NO_BANK); return 2; }
  try { recent(Number(n)); } catch (e) { console.error(`bank: recent: ${e.message}`); return 1; }
  return 0;
}
