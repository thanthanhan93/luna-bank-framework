// Curate decision ledger: line format, validation, merge, IO, migration, bounded slices.
// One line per decision in curate/decisions.jsonl (see docs/spec + protocol/glossary "Declined ledger").
import { DRAFT_SKIPS, SKIP_REASONS, norm } from './curate-lib.mjs';
import { BANK } from './paths.mjs';
import { today } from './time.mjs';
import { one } from './util.mjs';

// Merge key (R3): drafter skips carry no summary, so they merge per target + skip.
export const decisionKey = d => [d.layer, d.target ?? '', d.skip ?? d.kind, norm(d.summary)].join('\0');

// Returns problems ([] = ok). Enums come from curate-lib (one owner per invariant); target is required (R9).
export function validateDecision(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return ['not an object'];
  const p = [];
  if (d.layer !== 'rule' && d.layer !== 'note') p.push(`layer '${d.layer}' must be rule|note`);
  if (typeof d.target !== 'string' || !d.target.trim()) p.push('target must be a non-empty string');
  if (!['new', 'edit', 'skip'].includes(d.kind)) p.push(`kind '${d.kind}' must be new|edit|skip`);
  if ((d.kind === 'new' || d.kind === 'edit') && d.layer !== 'rule') p.push(`kind '${d.kind}' only allowed on the rule layer`);
  if (d.kind === 'skip') {
    if (typeof d.skip !== 'string' || !d.skip.trim()) p.push('kind skip requires skip');
    else {
      const ok = d.layer === 'rule' ? DRAFT_SKIPS : SKIP_REASONS;
      if (!ok.includes(d.skip)) p.push(`skip '${d.skip}' not in ${ok.join('|')}`);
    }
  } else if (d.skip !== undefined) p.push('skip set but kind is not skip');
  if (typeof d.reason !== 'string' || !d.reason.trim()) p.push('reason must be a non-empty string');
  if (typeof d.summary !== 'string') p.push('summary must be a string');
  if (!Array.isArray(d.claims) || !d.claims.every(c => typeof c === 'string' && c.trim())) p.push('claims must be an array of non-empty strings');
  for (const k of ['src', 'run']) if (typeof d[k] !== 'string' || !d[k].trim()) p.push(`${k} must be a non-empty string`);
  if (typeof d.date !== 'string' || !/^(\d{4})-(\d{2})-(\d{2})$/.test(d.date)) p.push('date must match YYYY-MM-DD');
  return p;
}

// Merge (R3): run, date, src, reason, summary take the incoming values; claims is the union (order kept);
// the existing line keeps its position. Pure: inputs are not mutated.
const MERGE_FIELDS = ['run', 'date', 'src', 'reason', 'summary'];
export function mergeDecisions(existing, incoming) {
  const out = existing.map(d => ({ ...d, claims: [...d.claims] }));
  for (const inc of incoming) {
    const i = out.findIndex(d => decisionKey(d) === decisionKey(inc));
    if (i < 0) {
      out.push({ ...inc, claims: [...inc.claims] });
      continue;
    }
    const cur = out[i];
    for (const k of MERGE_FIELDS) cur[k] = inc[k];
    for (const c of inc.claims) if (!cur.claims.includes(c)) cur.claims.push(c);
  }
  return out;
}
