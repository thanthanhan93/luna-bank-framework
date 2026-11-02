// Ledger entity: the one owner of the curate decision ledger (line format, skip-reason enums, text normalisation, validation, merge, IO, migration, bounded slices).
// One line per decision in curate/decisions.jsonl (see docs/spec + protocol/glossary "Declined ledger").
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { DATE_RE, today } from '../infra/time.mjs';
import { one } from '../infra/util.mjs';
import { ITEM_ID } from './backlog.mjs';

// Skip reasons: note layer (SKIP_REASONS) and draft layers (DRAFT_SKIPS).
export const SKIP_REASONS = ['in-repo', 'dup-note', 'thin', 'pointer', 'unstable', 'procedure', 'user-ordered'];
export const DRAFT_SKIPS = ['no-evidence', 'not-rule', 'user-ordered', 'covered'];
// Decision layers: one owner for the names. Rule, skill and guard layers are drafted and approved; the note layer is written directly by the writer.
export const LAYER = { rule: 'rule', skill: 'skill', note: 'note', guard: 'guard' };
export const isDraftLayer = layer => layer === LAYER.rule || layer === LAYER.skill || layer === LAYER.guard;
// Text key: drop a trailing `(backlog <id>)` tag, lowercase, strip punctuation, collapse spaces.
export const TAG = new RegExp(`\\s*\\(backlog (${ITEM_ID})\\)\\s*$`);
export const norm = s => String(s).replace(TAG, '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

// Merge key (R3): drafter skips carry no summary, so they merge per target + skip.
export const decisionKey = d => [d.layer, d.target ?? '', d.skip ?? d.kind, norm(d.summary)].join('\0');

// Returns problems ([] = ok). Enums are defined above (one owner per invariant); target is required (R9).
export function validateDecision(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return ['not an object'];
  const p = [];
  if (!isDraftLayer(d.layer) && d.layer !== LAYER.note) p.push(`layer '${d.layer}' must be rule|note|skill|guard`);
  if (typeof d.target !== 'string' || !d.target.trim()) p.push('target must be a non-empty string');
  if (!['new', 'edit', 'skip'].includes(d.kind)) p.push(`kind '${d.kind}' must be new|edit|skip`);
  if ((d.kind === 'new' || d.kind === 'edit') && !isDraftLayer(d.layer)) p.push(`kind '${d.kind}' only allowed on the rule, skill and guard layers`);
  if (d.kind === 'skip') {
    if (typeof d.skip !== 'string' || !d.skip.trim()) p.push('kind skip requires skip');
    else {
      const ok = isDraftLayer(d.layer) ? DRAFT_SKIPS : SKIP_REASONS;
      if (!ok.includes(d.skip)) p.push(`skip '${d.skip}' not in ${ok.join('|')}`);
    }
  } else if (d.skip !== undefined) p.push('skip set but kind is not skip');
  if (typeof d.reason !== 'string' || !d.reason.trim()) p.push('reason must be a non-empty string');
  if (typeof d.summary !== 'string') p.push('summary must be a string');
  if (!Array.isArray(d.claims) || !d.claims.every(c => typeof c === 'string' && c.trim())) p.push('claims must be an array of non-empty strings');
  for (const k of ['src', 'run']) if (typeof d[k] !== 'string' || !d[k].trim()) p.push(`${k} must be a non-empty string`);
  if (typeof d.date !== 'string' || !DATE_RE.test(d.date)) p.push('date must match YYYY-MM-DD');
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

// ---- IO (one JSON decision per line) ----

export const LEDGER_REL = 'curate/decisions.jsonl';
export const OLD_DECLINED_REL = 'rules/declined.jsonl';

function writeLedger(decisions, bank) {
  const f = join(bank, LEDGER_REL);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, decisions.map(d => JSON.stringify(d)).join('\n') + (decisions.length ? '\n' : ''));
}

// Pure line parse (R7 shape), no IO and no migration: one entry per non-empty line,
// {line, decision} or {line, problem}. readLedger throws on the first problem; bank check
// (read-only, must not migrate) consumes the problems itself.
export function parseLedgerLines(text) {
  const out = [];
  text.split('\n').forEach((l, i) => {
    if (!l.trim()) return;
    let d;
    try {
      d = JSON.parse(l);
    } catch {
      out.push({ line: i + 1, problem: 'invalid JSON' });
      return;
    }
    const p = validateDecision(d);
    if (p.length) out.push({ line: i + 1, problem: p[0] });
    else out.push({ line: i + 1, decision: d });
  });
  return out;
}

// Strict read (R7): a bad line throws `curate/decisions.jsonl:<n>: <problem>`; data is never silently rewritten or dropped.
function readLedgerRaw(bank) {
  const f = join(bank, LEDGER_REL);
  if (!existsSync(f)) return [];
  const out = [];
  for (const { line, decision, problem } of parseLedgerLines(readFileSync(f, 'utf8'))) {
    if (problem) throw new Error(`${LEDGER_REL}:${line}: ${problem}`);
    out.push(decision);
  }
  return out;
}

// Convert rules/declined.jsonl into the ledger (write before remove, so a crash is rerunnable); true when converted.
export function migrateDeclined(bank = BANK) {
  const oldF = join(bank, OLD_DECLINED_REL);
  if (!existsSync(oldF)) return false;
  const olds = [];
  readFileSync(oldF, 'utf8').split('\n').forEach((l, i) => {
    if (!l.trim()) return;
    let o;
    try {
      o = JSON.parse(l);
    } catch {
      throw new Error(`${OLD_DECLINED_REL}:${i + 1}: invalid JSON`);
    }
    const d = { layer: LAYER.rule, target: o.target, kind: o.kind, summary: o.summary ?? '', reason: o.reason || '(no reason recorded)', claims: [], src: o.src, run: o.run, date: o.date };
    const p = validateDecision(d);
    if (p.length) throw new Error(`${OLD_DECLINED_REL}:${i + 1}: ${p[0]}`);
    olds.push(d);
  });
  writeLedger(mergeDecisions(readLedgerRaw(bank), olds), bank);
  rmSync(oldF);
  return true;
}

export function readLedger(bank = BANK) {
  migrateDeclined(bank);
  return readLedgerRaw(bank);
}

// Merge incoming decisions into the ledger; writes only when the merged array differs; returns lines added or changed.
export function recordDecisions(incoming, bank = BANK) {
  for (const d of incoming) {
    const p = validateDecision(d);
    if (p.length) throw new Error(`decision ${d.target}: ${p.join('; ')}`);
  }
  const existing = readLedger(bank);
  const merged = mergeDecisions(existing, incoming);
  if (JSON.stringify(merged) === JSON.stringify(existing)) return 0;
  const changed = merged.filter((d, i) => JSON.stringify(d) !== JSON.stringify(existing[i])).length;
  writeLedger(merged, bank);
  return changed;
}

// ---- Bounded slices for the curate agents (R4) ----

export const SLICE_DAYS = 90, SLICE_MAX = 20000;

// Free-text field: collapse newlines (util one) then clip to 80 chars with an ellipsis.
const clip80 = s => {
  s = one(s);
  return s.length > 80 ? s.slice(0, 79) + '…' : s;
};

// Slice text for one layer: newest first, day-bounded, byte-bounded (whole lines; the oldest dropped past the cap).
export function sliceFor(decisions, layer, now = new Date()) {
  const cutoff = today(new Date(now.getTime() - SLICE_DAYS * 864e5));
  const kept = decisions
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.layer === layer && d.date >= cutoff)
    .sort((a, b) => b.d.date.localeCompare(a.d.date) || b.i - a.i); // ties: later ledger line first
  const lines = [`# decisions (layer=${layer}, last ${SLICE_DAYS} days, newest first; one line each)`];
  let size = Buffer.byteLength(lines[0] + '\n');
  for (const { d } of kept) {
    const line = d.kind === 'skip'
      ? (isDraftLayer(layer)
        ? `${d.date} skip:${d.skip} ${d.target} | ${clip80(d.summary || d.reason)}`
        : `${d.date} skip:${d.skip} ${d.target} | ${clip80(d.summary)} | ${clip80(d.reason)}`)
      : `${d.date} declined-${d.kind} ${d.target} | ${clip80(d.summary)} | reason: ${clip80(d.reason)} | src: ${d.src} | run: ${d.run}`;
    const n = Buffer.byteLength(line + '\n');
    if (size + n > SLICE_MAX) break;
    lines.push(line);
    size += n;
  }
  return lines.join('\n') + '\n';
}
