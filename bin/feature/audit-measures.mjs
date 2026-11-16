// Audit script measures (audit spec Piece 4 step 2): one entry per measure of docs/spec/audit/instruments.md marked extractable now.
// Each `run(ctx)` returns results `{ id, value, n, unit, missing, covers? }` (`covers`: the ISO week a weekly measure covers, set by the session measures); `id` is the entry id or the id plus a `.<split>` suffix (platform, guard, layer, month).
// ctx: { bank, repo, now, prs(fields) (merged PRs, throws when gh fails), contextRows, sessionCost: { rows, missing } (session-cost rows of bin/feature/audit-session-cost.mjs) }.
import { existsSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { DAY_MS } from '../infra/config.mjs';
import { isoWeek } from '../entity/audit-history.mjs';
import { git } from '../infra/git.mjs';
import { mds, dirs } from '../infra/fs.mjs';
import { tryJson } from '../infra/util.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { WORK_DIR } from '../entity/layers.mjs';
import { section, logDate, logPlatform, LOG_PLATFORMS } from '../entity/log.mjs';
import { isStub, stubLogWrites } from '../entity/stub.mjs';
import { isInvalid } from '../entity/note.mjs';
import { curateDir } from '../entity/cache.mjs';
import { RUN_RE } from '../entity/run.mjs';
import { readRunEnds } from '../entity/run-state.mjs';
import { readSignals, signalStem } from '../entity/guard-signal.mjs';
import { readGuards } from '../entity/guard.mjs';
import { CURATE_COMMIT_PREFIX } from './curate/commit.mjs';
import { runDir, runFilesOrFlat } from '../entity/run.mjs';
import { countFindings } from '../entity/findings.mjs';
import { applyLists, entryKind } from '../entity/curate-apply.mjs';
import * as K from './audit-knowledge-measures.mjs';

const FIX_RE = /^fix(\(|:|!)/;
const CORRECTS_RE = /^- CORRECTS (\S+?):/;
const PR_FIELDS = ['number', 'title', 'createdAt', 'mergedAt', 'files'];
const ORCH_TREE = 'agent-skills/orchestration/orchestrate/';

const share = (k, n) => (n ? k / n : null);
const median = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const month = iso => String(iso).slice(0, 7);
const isDocFile = p => p.startsWith('docs/') || p.includes('.test.');
// Session id part of a signal file stem `<date>-<sid8>`: `ses_` is opencode, 8 hex is Claude Code (instruments.md, Every platform); pi ids also cut to 8 hex, hence `pi-split` missing.
const platformOf = stem => (signalStem(stem).sid.startsWith('ses') ? 'opencode' : 'claude-code');

// Logs (real logs, not stubs) of every project, live and archived: [{ file, date, text }].
function bankLogs(bank) {
  const out = [];
  for (const p of dirs(join(bank, WORK_DIR)))
    for (const d of [join(bank, WORK_DIR, p, 'log'), join(bank, WORK_DIR, p, 'log', 'archive')])
      for (const f of mds(d)) if (!isStub(f) && logDate(f) !== '?') { try { out.push({ file: join(d, f), date: logDate(f), text: readFileSync(join(d, f), 'utf8') }); } catch {} }
  return out;
}

// One result per calendar month of `date`: value = sum of k, n = items in the month.
const perMonth = (items, unit) => {
  const m = new Map();
  for (const { date, k } of items) { const g = m.get(month(date)) || { k: 0, n: 0 }; g.k += k; g.n++; m.set(month(date), g); }
  return [...m].sort().map(([mo, g]) => ({ suffix: mo, value: g.k, n: g.n, unit }));
};

function followed({ bank }) {
  const sessions = new Map(), fires = new Map();
  for (const r of readSignals(bank, { withFile: true })) {
    const pf = platformOf(r.file);
    sessions.set(pf, (sessions.get(pf) || new Set()).add(r.file));
    if (r.kind !== 'fire' || typeof r.guard !== 'string' || (r.effect !== 'block' && r.effect !== 'inject')) continue;
    const g = fires.get(r.guard) || { block: new Map(), inject: new Map() };
    fires.set(r.guard, g);
    g[r.effect].set(pf, (g[r.effect].get(pf) || 0) + 1);
  }
  for (const { id } of readGuards(bank)) if (!fires.has(id)) fires.set(id, { block: new Map(), inject: new Map() });
  const out = [];
  for (const [guard, g] of [...fires].sort()) for (const effect of ['block', 'inject']) for (const [pf, s] of [...sessions].sort()) {
    const k = g[effect].get(pf) || 0;
    out.push({ id: `guard-${effect}-fires-per-session.${guard}.${pf}`, value: share(k, s.size), n: s.size, unit: 'fires/session', missing: ['eval-rule', ...(pf === 'claude-code' ? ['pi-split'] : [])] });
  }
  return out;
}

// Log file name -> the one platform of the stubs that list it under `bank writes:`; a log listed by stubs of two platforms is left out.
function stubLogPlatforms(bank) {
  const seen = new Map();
  for (const p of dirs(join(bank, WORK_DIR)))
    for (const d of [join(bank, WORK_DIR, p, 'log'), join(bank, WORK_DIR, p, 'log', 'archive')])
      for (const f of mds(d)) {
        if (!isStub(f)) continue;
        let t; try { t = readFileSync(join(d, f), 'utf8'); } catch { continue; }
        const pf = logPlatform(t); // a stub carries the same `session:` line as a log
        if (pf !== 'unknown') for (const name of stubLogWrites(t)) seen.set(name, new Set([...(seen.get(name) ?? []), pf]));
      }
  return new Map([...seen].filter(([, v]) => v.size === 1).map(([k, v]) => [k, [...v][0]]));
}

// Per-month results of `perLog` over all logs, then the same split by log platform with suffix `<month>.<platform>` (no result for a platform with no log in the month).
// A log's platform is its own `session:` line, else the stub that lists the log under `bank writes:`, else `unknown`.
function perMonthByPlatform(bank, perLog, unit, missing) {
  const viaStub = stubLogPlatforms(bank);
  const platformOf = l => { const own = logPlatform(l.text); return own !== 'unknown' ? own : viaStub.get(basename(l.file)) ?? 'unknown'; };
  const items = bankLogs(bank).map(l => ({ date: l.date, k: perLog(l.text), platform: platformOf(l) }));
  const split = LOG_PLATFORMS.flatMap(pf => perMonth(items.filter(i => i.platform === pf), unit).map(r => ({ ...r, suffix: `${r.suffix}.${pf}` })));
  return [...perMonth(items, unit), ...split].map(r => ({ ...r, missing }));
}

const correctsLines = ({ bank }) => perMonthByPlatform(bank, t => t.split('\n').filter(x => x.startsWith('- CORRECTS ')).length, 'lines', ['harm', 'pi']);

const mistakeLines = t => ['Failures', 'Lessons'].flatMap(h => section(t, h).split('\n')).filter(l => /^- /.test(l) && !/^- none\b/i.test(l.trim())).length;
const recordedMistakes = ({ bank }) => perMonthByPlatform(bank, mistakeLines, 'count', ['recurrence', 'pi']);

function survives({ bank }) {
  const log = git('log', `--grep=^${CURATE_COMMIT_PREFIX}`, '--name-status', '--format=@%cI', { cwd: bank, long: true });
  if (!log) throw new Error('no curate commits');
  const firstWrite = new Map();
  let at = null;
  for (const l of log.split('\n')) {
    if (l.startsWith('@')) { at = l.slice(1); continue; }
    const m = /^[AM]\t((?:knowledge|rules|skills)\/\S+)$/.exec(l);
    if (m && at) firstWrite.set(m[1], at);
  }
  const corrected = new Set(bankLogs(bank).flatMap(x => x.text.split('\n').map(l => CORRECTS_RE.exec(l)?.[1]).filter(Boolean)));
  const invalid = p => { const f = join(bank, p); if (!existsSync(f)) return true; if (corrected.has(p)) return true; try { return isInvalid(parse(readFileSync(f, 'utf8')).fm); } catch { return false; } };
  return perMonth([...firstWrite].map(([p, date]) => ({ date, k: invalid(p) ? 1 : 0 })), 'share').map(r => ({ ...r, value: share(r.value, r.n) }));
}

// Last state per run, the 30 most recent ended runs.
function lastEnds(bank) {
  const last = new Map();
  for (const e of readRunEnds(curateDir(bank))) if (typeof e?.run === 'string') last.set(e.run, e);
  return [...last.values()].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).slice(-30);
}

function curateFailed({ bank }) {
  const ends = lastEnds(bank), n = ends.length;
  if (!n) return [];
  const failed = ends.filter(e => e.state === 'failed');
  const out = [{ value: share(failed.length, n), n, unit: 'share' }];
  for (const f of ['class', 'step']) {
    const c = new Map();
    for (const e of failed) c.set(e[f] ?? 'unknown', (c.get(e[f] ?? 'unknown') || 0) + 1);
    for (const [v, k] of [...c].sort()) out.push({ suffix: `${f}.${v}`, value: share(k, n), n, unit: 'share' });
  }
  return out;
}

const curateFixPrs = ({ prs }) => perMonth(prs(PR_FIELDS).map(p => ({ date: p.mergedAt, k: FIX_RE.test(p.title || '') && (p.files || []).some(f => f.path.startsWith('bin/feature/curate/')) ? 1 : 0 })), 'count');

const fixPerMerged = ({ prs }) => perMonth(prs(PR_FIELDS).map(p => ({ date: p.mergedAt, k: FIX_RE.test(p.title || '') ? 1 : 0 })), 'ratio').map(r => ({ ...r, value: share(r.value, r.n) }));

function openToMerge({ prs, now }) {
  const hours = prs(PR_FIELDS).filter(p => now - Date.parse(p.mergedAt) < 7 * DAY_MS).map(p => (Date.parse(p.mergedAt) - Date.parse(p.createdAt)) / 36e5);
  return [{ value: median(hours), n: hours.length, unit: 'hours', missing: ['request-time'] }];
}

function noRework({ prs, now }) {
  const all = prs(PR_FIELDS).map(p => ({ ...p, t: Date.parse(p.mergedAt), code: (p.files || []).map(f => f.path).filter(x => !isDocFile(x)) }));
  const base = all.filter(p => p.t <= now - 14 * DAY_MS && p.t > now - 44 * DAY_MS);
  const fixes = all.filter(p => FIX_RE.test(p.title || ''));
  const clean = base.filter(p => !fixes.some(f => f.number !== p.number && f.t > p.t && f.t - p.t <= 14 * DAY_MS && f.code.some(x => p.code.includes(x))));
  return [{ value: share(clean.length, base.length), n: base.length, unit: 'share', missing: ['orchestrate-filter', 'acceptance'] }];
}

function orchestrateBytes({ repo }) {
  const out = git('ls-tree', '-r', '-l', 'HEAD', ORCH_TREE, { cwd: repo });
  if (!out) throw new Error(`no tree ${ORCH_TREE}`);
  const sizes = out.split('\n').map(l => +l.split(/\s+/)[3]).filter(Number.isFinite);
  return [{ value: sizes.reduce((a, b) => a + b, 0), n: sizes.length, unit: 'bytes' }];
}

const sessionStartChars = ({ contextRows }) => contextRows.map(r => ({ suffix: r.scope, value: r.session, n: 1, unit: 'chars' }));

// Mean findings per run over the same last-30 ended runs as curate-failed-run-share; a flat-layout run (no findings ledger) is not counted and `missing` names findings.jsonl.
function perRunFindings(bank, pick) {
  const ends = lastEnds(bank);
  const counted = ends.map(e => ({ run: e.run, c: countFindings(runDir(bank, e.run)) }));
  const have = counted.filter(x => x.c);
  if (!have.length) return [];
  return [{ value: share(have.reduce((a, x) => a + pick(x.c), 0), have.length), n: have.length, unit: 'per run', missing: counted.some(x => !x.c) ? ['findings.jsonl'] : [] }];
}
const curateDropped = ({ bank }) => perRunFindings(bank, c => c.bySeverity.dropped ?? 0);
const curateOmissions = ({ bank }) => perRunFindings(bank, c => c.byClass.omission ?? 0);

// drafts.json `skip` marks a skipped draft.
function acceptShare({ bank }) {
  const c = { rule: { a: 0, d: 0, s: 0 }, skill: { a: 0, d: 0, s: 0 } };
  const add = (e, f) => { const l = entryKind(e); if (Object.hasOwn(c, l)) c[l][f]++; };
  const dir = curateDir(bank);
  for (const run of dirs(dir).filter(r => RUN_RE.test(r))) {
    const F = runFilesOrFlat(join(dir, run));
    const a = tryJson(F.apply);
    if (!a) continue;
    const { applied, declined, vetoed } = applyLists(a);
    for (const e of applied) add(e, 'a');
    for (const e of [...declined, ...vetoed]) add(e, 'd');
    const drafts = tryJson(F.drafts);
    if (Array.isArray(drafts)) for (const e of drafts) if (e?.skip) add(e, 's');
  }
  return Object.entries(c).map(([l, { a, d, s }]) => ({ suffix: l, value: share(a, a + d + s), n: a + d + s, unit: 'share' }));
}

// Weekly session measures over the session-cost rows of the last ended ISO week, one result per platform (`pi` has no source reader: missing).
const PLATFORMS = ['claude-code', 'opencode'];
function sessionMeasure(pick, unit) {
  return ({ now, sessionCost = { rows: [], missing: [] } }) => {
    const week = isoWeek(new Date(now - 7 * DAY_MS));
    return PLATFORMS.map(pf => {
      const rows = sessionCost.rows.filter(r => r.platform === pf && r.week === week), sessions = new Set(rows.map(r => r.parent ?? r.session)); // an opencode child session counts as its parent, as a Claude Code subagent does
      const src = pf === 'claude-code' ? 'router-db' : 'opencode-db';
      return { suffix: pf, value: rows.length ? pick(rows, sessions) : null, n: sessions.size, unit, covers: week, missing: ['pi', ...(sessionCost.missing.includes(src) ? [src] : [])] };
    });
  };
}
const costSum = rows => (rows.some(r => r.cost === null) ? null : rows.reduce((a, r) => a + r.cost, 0));
const cacheHit = rows => { const t = rows.reduce((a, r) => ({ read: a.read + r.tokens.cacheRead, all: a.all + r.tokens.in + r.tokens.cacheRead + r.tokens.cacheWrite }), { read: 0, all: 0 }); return share(t.read, t.all); };

const MEASURES = [
  { id: 'session-cost-usd-per-week', row: 'orchestrate / Lower cost at kept quality', run: sessionMeasure(costSum, 'usd') },
  { id: 'session-cache-hit-share', row: 'orchestrate / Lower cost at kept quality', run: sessionMeasure(cacheHit, 'share') },
  { id: 'sessions-per-week', row: 'bank-memory / Every platform', run: sessionMeasure((_rows, sessions) => sessions.size, 'sessions') },
  { id: 'hq-no-rework-share-proxy', row: 'orchestrate / High quality', run: noRework },
  { id: 'fix-prs-per-merged-pr', row: 'orchestrate / No bugs from the process', run: fixPerMerged },
  { id: 'recorded-mistakes', row: 'bank-memory / No repeated mistakes', run: recordedMistakes },
  { id: 'guard-fires-per-session', row: 'bank-memory / Followed', run: followed },
  { id: 'corrects-lines-per-month', row: 'bank-memory / Not misled', run: correctsLines },
  { id: 'curate-written-invalidated-share', row: 'curate / Survives', run: survives },
  { id: 'curate-failed-run-share', row: 'curate / Reliable', run: curateFailed },
  { id: 'curate-dropped-items-per-run', row: 'curate / Reliable', run: curateDropped },
  { id: 'curate-omissions-per-run', row: 'curate / Reliable', run: curateOmissions },
  { id: 'curate-fix-prs-per-month', row: 'curate / Reliable', run: curateFixPrs },
  { id: 'pr-open-to-merge-hours-median-proxy', row: 'orchestrate / Time', run: openToMerge },
  { id: 'orchestrate-skill-bytes', row: 'orchestrate / Lean process', run: orchestrateBytes },
  { id: 'session-start-chars', row: 'bank-memory / Lean context', run: sessionStartChars },
  { id: 'curate-accept-share', row: 'curate / Good drafts', run: acceptShare },
  { id: 'knowledge-notes-created-per-week', row: 'bank-memory / Knowledge growth', run: K.createdPerWeek },
  { id: 'knowledge-notes-invalidated-per-week', row: 'bank-memory / Knowledge growth', run: K.invalidatedPerWeek },
  { id: 'knowledge-summary-defects-share', row: 'bank-memory / Knowledge quality', run: K.summaryDefects },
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
    for (const { id, suffix, value, n, unit, covers, missing = [] } of res) rows.push({ kind: 'measure', id: id ?? (suffix ? `${m.id}.${suffix}` : m.id), row: m.row, value, n, unit, ...(covers && { covers }), missing });
  }
  for (const { id, error } of failed) rows.push({ kind: 'measure', id, error, value: null, n: 0, unit: 'count', missing: [] });
  return { rows, failed };
}
