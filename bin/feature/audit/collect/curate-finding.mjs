// Collector for kind `curate-finding`: one row per findings.jsonl line of a run dir, keyed by raw line order (`seq`) so appends are stable.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { curateDir } from '../../../entity/cache.mjs';
import { RUN_RE, runDate, runFiles } from '../../../entity/run.mjs';
import { isoWeek } from '../../../entity/audit-history.mjs';

const line = l => { try { return JSON.parse(l); } catch { return null; } };

function curateFindingRows(bank, now) {
  const out = [];
  let names = [];
  try { names = readdirSync(curateDir(bank)).filter(n => RUN_RE.test(n)); } catch {}
  for (const run of names) {
    const f = runFiles(join(curateDir(bank), run)).findings;
    if (!existsSync(f)) continue;
    const w = isoWeek(runDate(run) ?? new Date(now));
    const lines = readFileSync(f, 'utf8').split('\n').filter(Boolean);
    lines.forEach((l, seq) => {
      const r = line(l);
      if (r && typeof r === 'object' && typeof r.severity === 'string') out.push({ kind: 'curate-finding', week: w, run, seq, severity: r.severity, step: r.step ?? null, role: r.role ?? null, attempt: Number.isFinite(r.attempt) ? r.attempt : null, class: r.class ?? null });
    });
  }
  return out;
}

export default { kind: 'curate-finding', collect: ({ bank, now }) => curateFindingRows(bank, now) };
