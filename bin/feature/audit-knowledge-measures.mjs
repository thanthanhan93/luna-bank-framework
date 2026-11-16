// Knowledge measures of the audit snapshot (docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Topic 2): note growth and summary defects from the bank,
// `bank search` and note Reads from Claude Code transcripts and the opencode DB. Used by: bin/feature/audit-measures.mjs.
// Window: the last `audit.snapshot_days` days for the weekly measures, `windows.unread_days` for unread notes; an event belongs to its session's start.
import { join } from 'node:path';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { load } from '../infra/fs.mjs';
import { today } from '../infra/time.mjs';
import { knowledgeFiles, notesRoot, isInvalid } from '../entity/note.mjs';
import { claudeScan, opencodeScan, noteRel } from './audit-bank-scan.mjs';
import { opencodeDbPath } from '../infra/opencode-db.mjs';

const SUMMARY_MAX = 80;
const share = (k, n) => (n ? k / n : null);
const datePart = v => (typeof v === 'string' ? v.slice(0, 10) : '');

// Live and all notes of the bank as { rel, scope, fm }.
function notes(bank) {
  const out = [];
  for (const f of knowledgeFiles(bank)) {
    const p = load(join(notesRoot(bank), f));
    out.push({ rel: `knowledge/${f}`, scope: f.includes('/') ? f.split('/')[0] : 'root', fm: p?.fm ?? {} });
  }
  return out;
}

function perScope(items, fn, unit) {
  const by = new Map();
  for (const n of items) by.set(n.scope, [...(by.get(n.scope) ?? []), n]);
  return [...by].sort().map(([scope, ns]) => ({ suffix: scope, ...fn(ns), unit }));
}

const windowStart = now => today(new Date(now - cfg('audit.snapshot_days') * DAY_MS));
const countIn = (ns, key, from) => ns.filter(n => datePart(n.fm[key]) >= from && datePart(n.fm[key]) !== '').length;

export const createdPerWeek = ({ bank, now }) => { const from = windowStart(now); return perScope(notes(bank), ns => ({ value: countIn(ns, 'created', from), n: ns.length }), 'notes'); };
export const invalidatedPerWeek = ({ bank, now }) => { const from = windowStart(now); return perScope(notes(bank), ns => ({ value: countIn(ns, 'invalid_at', from), n: ns.length }), 'notes'); };
export const summaryDefects = ({ bank }) => perScope(notes(bank).filter(n => !isInvalid(n.fm)), ns => ({ value: share(ns.filter(n => typeof n.fm.summary !== 'string' || !n.fm.summary.trim() || n.fm.summary.length > SUMMARY_MAX).length, ns.length), n: ns.length }), 'share');

const scans = new WeakMap();
// One scan of the unread window per ctx; `ctx.knowledge` overrides roots and DB path (tests).
function scan(ctx) {
  if (scans.has(ctx)) return scans.get(ctx);
  const sinceMs = ctx.now - cfg('windows.unread_days') * DAY_MS, o = ctx.knowledge ?? {};
  const res = { 'claude-code': claudeScan({ bank: ctx.bank, sinceMs, root: o.claudeRoot }), opencode: opencodeScan({ bank: ctx.bank, sinceMs, db: o.opencodeDb ?? opencodeDbPath() }) };
  scans.set(ctx, res);
  return res;
}

const PLATFORMS = ['claude-code', 'opencode'];
const shortHistory = (src, ctx) => src.oldest !== null && src.oldest > ctx.now - (cfg('windows.unread_days') - 1) * DAY_MS;

// One result per platform (null value and `missing: ['source']` when its source is absent) plus the `pi` placeholder.
function perPlatform(ctx, fn, unit, extraMissing = () => []) {
  const out = PLATFORMS.map(p => {
    const src = scan(ctx)[p];
    if (!src || (!src.sessions.length && src.oldest === null)) return { suffix: p, value: null, n: 0, unit, missing: ['source'] };
    return { suffix: p, ...fn(src), unit, missing: extraMissing(src) };
  });
  out.push({ suffix: 'pi', value: null, n: 0, unit, missing: ['pi'] });
  return out;
}
const readRels = (bank, ss) => ss.flatMap(s => s.reads).map(p => noteRel(bank, p)).filter(Boolean);

export const readCount = ctx => perPlatform(ctx, src => { const r = readRels(ctx.bank, recent(src, ctx)); return { value: r.length, n: recent(src, ctx).length }; }, 'reads');
export const unreadNotes = ctx => {
  const live = notes(ctx.bank).filter(n => !isInvalid(n.fm));
  return perPlatform(ctx, src => { const read = new Set(readRels(ctx.bank, src.sessions)); return { value: live.filter(n => !read.has(n.rel)).length, n: live.length }; }, 'notes', src => shortHistory(src, ctx) ? ['history-90d'] : []);
};
