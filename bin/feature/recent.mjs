// `bank recent`: session timeline across projects (read model: bin/entity/log-list.mjs `recentData()`). Used by: bin/bank.mjs `recent`.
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
    const st = entries.filter(e => e.stub);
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

