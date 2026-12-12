// Run every non-excluded query in queries.tsv in 3 modes (--k 5 --json), record gold ranks and judged relevance of top 5.
// Also checks INDEX: does the INDEX (`indexOutput`, as `bank context index` builds it, bypassing the off switch), run from the query's project dir, list a live gold note with its summary row?
// usage: node run-queries.mjs queries.tsv > results.tsv
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
if (!process.argv[2] || process.argv[2] === '--help') { console.error('usage: node run-queries.mjs queries.tsv'); process.exit(2); }
const CLI = fileURLToPath(new URL('../../../../../bin/bank.mjs', import.meta.url));
const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').slice(1).map(l => l.split('\t'))
  .map(([query, kind, source, gold, extra, summary_ok, why]) => ({ query, kind, source, gold, extra, summary_ok }));
const list = s => !s || s === '-' ? [] : s.split(';').filter(Boolean);
const match = (pat, p) => pat.endsWith('/*') ? p.startsWith(pat.slice(0, -1)) : p === pat;
const PROJECTS = join(process.env.HOME, '.claude/projects');
const projDir = src => { // the session's cwd, read from its transcript (source = <project dir>/<session>.jsonl:<line>)
  const file = src.split(':')[0].split('/').pop();
  for (const d of readdirSync(PROJECTS)) {
    const p = join(PROJECTS, d, file);
    if (!existsSync(p)) continue;
    for (const l of readFileSync(p, 'utf8').split('\n')) { try { const o = JSON.parse(l); if (o.cwd) return o.cwd.split('/.worktrees/')[0]; } catch {} }
  }
  return '';
};
// the session INDEX switch is off, so `bank context index` prints nothing: call the generator the command wraps
const INDEX_JS = `import { indexOutput } from '${new URL('../../../../../bin/feature/session/context.mjs', import.meta.url).href}'; import { sessionProjects } from '${new URL('../../../../../bin/entity/session-projects.mjs', import.meta.url).href}'; process.stdout.write(indexOutput(sessionProjects()));`;
const idxCache = new Map();
const indexOf = dir => {
  if (!idxCache.has(dir)) idxCache.set(dir, existsSync(dir) ? execFileSync('node', ['--input-type=module', '-e', INDEX_JS], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) : '');
  return idxCache.get(dir);
};
const MODES = { hybrid: [], fts: ['--fts-only'], sem: ['--sem-only'] };
const out = [['query', 'kind', 'lang', 'live_gold', 'invalid_gold', ...Object.keys(MODES).flatMap(m => [`${m}_rank`, `${m}_relevant5`, `${m}_returned`, `${m}_status`]), 'index_row', 'summary_ok', 'hybrid_top5'].join('\t')];
for (const r of rows) {
  if (r.kind === 'exclude') continue;
  const gl = list(r.gold), live = gl.filter(g => !g.startsWith('INVALID:')), inval = gl.filter(g => g.startsWith('INVALID:')).map(g => g.slice(8));
  const rel = [...live, ...list(r.extra)];
  const lang = /[^\x00-\x7f]/.test(r.query) || r.kind === 'vi-user' ? 'vi' : 'en';
  const cells = [];
  let top5 = '';
  for (const [m, flags] of Object.entries(MODES)) {
    const res = JSON.parse(execFileSync('node', [CLI, 'search', ...r.query.split(/\s+/), '--k', '5', '--json', ...flags], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    const paths = res.results.map(h => h.path.replace(/^knowledge\//, ''));
    const rank = paths.findIndex(p => live.includes(p)) + 1;
    cells.push(rank || '', paths.filter(p => rel.some(g => match(g, p))).length, paths.length, res.status || '');
    if (m === 'hybrid') top5 = paths.join(';');
  }
  // INDEX check: gold slug listed as its own `- slug: summary` row in the project's INDEX
  const idx = indexOf(projDir(r.source));
  const idxRow = !live.length ? 'n/a' : live.some(g => new RegExp(`^- ${g.split('/').pop().replace('.md', '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:`, 'm').test(idx)) ? 'row' : live.some(g => idx.includes(g.split('/').pop().replace('.md', ''))) ? 'folded-name-only' : 'absent';
  out.push([r.query, r.kind, lang, live.join(';'), inval.join(';'), ...cells, idxRow, r.summary_ok, top5].join('\t'));
}
console.log(out.join('\n'));
