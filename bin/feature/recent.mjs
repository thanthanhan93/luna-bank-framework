// `bank recent`: session timeline across projects (read model: bin/entity/log-list.mjs `recentData()`). Used by: bin/bank.mjs `recent`.
import { existsSync } from 'node:fs';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { git, project } from '../infra/git.mjs';
import { clip, cap } from '../infra/fs.mjs';
import { logSlug } from '../entity/log.mjs';
import { recentData } from '../entity/log-list.mjs';
const RECENT_GIT = 15;
const hhmm = t => { const d = new Date(t); const z = n => String(n).padStart(2, '0'); return `${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
export function recent(days) {
  const L = [`recent (${days}d; ~ = approx time):`];
  for (const { proj, entries } of recentData(days)) {
    L.push(`${proj}:`);
    const st = entries.filter(e => e.stub && !e.noise);
    for (const e of entries.filter(e => !e.stub)) {
      L.push(`  ${e.approx ? '~' : ''}${hhmm(e.t)} ${logSlug(e.f)}  [${e.state}]  ${e.open}`);
      if (e.outcome) L.push(`    curated: ${clip(e.outcome, 200)}`);
    }
    if (st.length) L.push(`  stubs (pointer): ${st.length}, newest ${st[0].open}`);
  }
  if (L.length === 1) L.push('no sessions logged');
  if (git('rev-parse', '--git-dir')) {
    const c = git('log', `--since=${days} days ago`, `-n${RECENT_GIT}`, '--format=%h %s').split('\n').filter(Boolean);
    if (c.length) L.push(`repo commits (${project()}, last ${days}d):`, ...c.map(x => '  ' + clip(x, 100)));
  }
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
