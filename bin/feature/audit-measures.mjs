// Audit script measures (audit spec Piece 4 step 2): one entry per measure of docs/spec/audit/instruments.md marked extractable now.
// Each `run(ctx)` returns results `{ id, value, n, unit, missing }`; `id` is the entry id or the id plus a `.<split>` suffix (platform, guard, layer, month).
// ctx: { bank, repo, now, prs(fields) (merged PRs, throws when gh fails), contextRows }.
import * as K from './audit-knowledge-measures.mjs';

const MEASURES = [
  { id: 'bank-search-calls-per-session', row: 'bank-memory / Read use', run: K.searchCallsPerSession },
  { id: 'bank-search-zero-hit-share', row: 'bank-memory / Read use', run: K.searchZeroHitShare },
  { id: 'knowledge-read-count', row: 'bank-memory / Read use', run: K.readCount },
  { id: 'knowledge-notes-unread-90d', row: 'bank-memory / Read use', run: K.unreadNotes },
];

// Measure rows for the history file; a script that threw yields an error row (value null, `error`) and `failed` entry, the others still run.
export function measureRows(ctx) {
  const rows = [], failed = [];
  for (const m of MEASURES) {
    let res;
    try { res = m.run(ctx); } catch (e) { failed.push({ id: m.id, error: e.message }); continue; }
    for (const { id, suffix, value, n, unit, missing = [] } of res) rows.push({ kind: 'measure', id: id ?? (suffix ? `${m.id}.${suffix}` : m.id), row: m.row, value, n, unit, missing });
  }
  for (const { id, error } of failed) rows.push({ kind: 'measure', id, error, value: null, n: 0, unit: 'count', missing: [] });
  return { rows, failed };
}
