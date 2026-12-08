// Adapter monitoring status: computes CLI x hook-event matrix and adapter error summary from bank signals, ledger and stubs. Used by: bin/feature/live/serve.mjs.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { DAY_MS } from '../../infra/config.mjs';
import { dirs, mds } from '../../infra/fs.mjs';
import { CLIS } from '../../entity/guard.mjs';
import { readSignals } from '../../entity/guard-signal.mjs';
import { readActions } from '../../entity/action-ledger.mjs';
import { isStub } from '../../entity/stub.mjs';

export const HOOK_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'SubagentStart',
  'SubagentStop',
  'PreCompact',
  'Stop',
  'SessionEnd',
];

/** @type {Record<string, string>} */
const MOMENT_TO_EVENT = {
  'prompt-submit': 'UserPromptSubmit',
  'before-tool': 'PreToolUse',
  'after-tool': 'PostToolUse',
  'pre-compact': 'PreCompact',
  'subagent-start': 'SubagentStart',
};

/** @type {Record<string, Record<string, string[] | null>>} */
const EXPECTED_TRACES = {
  SessionStart: { claude: [], opencode: [], agy: [] },
  UserPromptSubmit: { claude: ['guard'], opencode: ['guard'], agy: ['guard'] },
  PreToolUse: { claude: ['guard'], opencode: ['guard'], agy: ['guard'] },
  PostToolUse: { claude: ['guard', 'ledger'], opencode: ['guard', 'ledger'], agy: ['guard', 'ledger'] },
  SubagentStart: { claude: ['guard', 'ledger'], opencode: ['guard'], agy: null },
  SubagentStop: { claude: ['ledger'], opencode: ['ledger'], agy: ['ledger'] },
  PreCompact: { claude: ['guard', 'stub'], opencode: ['stub'], agy: null },
  Stop: { claude: [], opencode: ['stub'], agy: ['stub'] },
  SessionEnd: { claude: ['stub'], opencode: ['stub'], agy: null },
};

const CORE_EVENTS = new Set(['UserPromptSubmit', 'PreToolUse', 'PostToolUse']);
export const MAX_RECENT_ERRORS = 50;

/** @param {{ guard?: string, kind?: string, cli?: string }} r */
export const isAdapterErrorSignal = (r) => Boolean(r.cli && CLIS.includes(r.cli) && r.guard === '-' && r.kind === 'error');

/** @param {string} a @param {string} b */
const newer = (a, b) => (!a ? b : !b ? a : a > b ? a : b);

/** @param {string} transcriptLine */
function cliFromTranscript(transcriptLine) {
  if (transcriptLine.includes('opencode session export')) return 'opencode';
  if (transcriptLine.includes('antigravity-cli') || /\bagy\b/.test(transcriptLine)) return 'agy';
  if (transcriptLine.includes('.claude') || transcriptLine.includes('claude-profiles')) return 'claude';
  return '';
}

/** @param {string} rawEvent */
function stubHookEvent(rawEvent) {
  const e = rawEvent.trim();
  if (e === 'PreCompact' || e === 'opencode compaction') return 'PreCompact';
  if (e === 'Stop' || e === 'opencode session.execution.succeeded') return 'Stop';
  if (e === 'SessionEnd' || e === 'opencode SessionEnd') return 'SessionEnd';
  return '';
}

/**
 * @param {string} bank
 * @returns {{ byCli: Record<string, number>, total: number, recent: Array<{ ts: string, cli: string, event: string, detail: string, project: string }>, traceTs: Map<string, string> }}
 */
function collectSignals(bank) {
  /** @type {Record<string, number>} */
  const byCli = Object.fromEntries(CLIS.map(c => [c, 0]));
  /** @type {Array<{ ts: string, cli: string, event: string, detail: string, project: string }>} */
  const recent = [];
  /** @type {Map<string, string>} */
  const traceTs = new Map();

  let signals = /** @type {ReturnType<typeof readSignals>} */ ([]);
  try { signals = readSignals(bank, { withProject: true }); } catch {}

  for (const r of signals) {
    if (!r.cli || !CLIS.includes(r.cli) || r.kind === 'latency') continue;
    if (isAdapterErrorSignal(r)) {
      byCli[r.cli]++;
      recent.push({
        ts: r.ts,
        cli: r.cli,
        event: r.event || '-',
        detail: r.detail || '',
        project: r.project || 'global',
      });
      continue;
    }
    const ev = (r.event && MOMENT_TO_EVENT[r.event]) || (r.event && HOOK_EVENTS.includes(r.event) ? r.event : '');
    if (!ev) continue;
    const key = `${r.cli}|${ev}|guard`;
    traceTs.set(key, newer(traceTs.get(key) ?? '', r.ts));
  }

  recent.sort((a, b) => (a.ts > b.ts ? -1 : a.ts < b.ts ? 1 : 0));
  return {
    byCli,
    total: Object.values(byCli).reduce((a, b) => a + b, 0),
    recent: recent.slice(0, MAX_RECENT_ERRORS),
    traceTs,
  };
}

/**
 * @param {string} bank
 * @param {Map<string, string>} traceTs
 */
function collectLedger(bank, traceTs) {
  const workDir = join(bank, 'work');
  for (const proj of dirs(workDir)) {
    let rows = /** @type {Array<Record<string, any>>} */ ([]);
    try { rows = readActions({ project: proj, bank }); } catch { continue; }
    for (const row of rows) {
      if (!CLIS.includes(row.cli) || typeof row.t !== 'string') continue;
      const via = row.meta?.via ?? (typeof row.detail === 'string' && row.detail.includes('via=orca') ? 'orca' : (typeof row.detail === 'string' && row.detail.includes('via=subagent') ? 'subagent' : ''));
      const evs = [];
      if (row.action === 'dispatch') {
        if (via === 'orca') continue;
        evs.push('PostToolUse');
        if (via === 'subagent') evs.push('SubagentStart');
      } else if (row.action === 'pr:open') {
        evs.push('PostToolUse');
      } else if (row.action === 'unit:done' || row.action === 'review') {
        evs.push(via === 'orca' ? 'PostToolUse' : 'SubagentStop');
      }
      for (const ev of evs) {
        const key = `${row.cli}|${ev}|ledger`;
        traceTs.set(key, newer(traceTs.get(key) ?? '', row.t));
      }
    }
  }
}

/**
 * @param {string} bank
 * @param {Map<string, string>} traceTs
 */
function collectStubs(bank, traceTs) {
  const workDir = join(bank, 'work');
  for (const proj of dirs(workDir)) {
    const logDir = join(workDir, proj, 'log');
    for (const dir of [logDir, join(logDir, 'archive')]) {
      if (!existsSync(dir)) continue;
      for (const f of mds(dir)) {
        if (!isStub(f)) continue;
        const full = join(dir, f);
        let text = '';
        try { text = readFileSync(full, 'utf8').slice(0, 1024); } catch { continue; }
        const evMatch = text.match(/^# Log stub \(([^)]+)\):/m);
        const trMatch = text.match(/^transcript:\s*(.+)$/m);
        if (!evMatch || !trMatch) continue;
        const ev = stubHookEvent(evMatch[1]);
        const cli = cliFromTranscript(trMatch[1]);
        if (!ev || !cli) continue;
        const closedMatch = text.match(/^closed:\s*(.+)$/m);
        const startedMatch = text.match(/^started:\s*(.+)$/m);
        let ts = (closedMatch?.[1] ?? startedMatch?.[1] ?? '').trim();
        if (!ts || Number.isNaN(Date.parse(ts))) {
          try { ts = statSync(full).mtime.toISOString(); } catch { continue; }
        }
        const key = `${cli}|${ev}|stub`;
        traceTs.set(key, newer(traceTs.get(key) ?? '', ts));
      }
    }
  }
}

/**
 * @param {string} [bank]
 * @param {{ now?: Date }} [opts]
 */
export function adapterStatus(bank = BANK, { now = new Date() } = {}) {
  const sig = collectSignals(bank);
  collectLedger(bank, sig.traceTs);
  collectStubs(bank, sig.traceTs);

  /** @type {Record<string, string>} */
  const cliLastActive = Object.fromEntries(CLIS.map(c => [c, '']));
  for (const [k, ts] of sig.traceTs.entries()) {
    const cli = k.split('|')[0];
    cliLastActive[cli] = newer(cliLastActive[cli], ts);
  }

  const nowMs = now.getTime();
  /** @type {Record<string, Record<string, { status: string, lastTs: string, expected: string[], landed: Record<string, boolean> }>>} */
  const matrix = {};
  for (const cli of CLIS) {
    matrix[cli] = {};
    const activeMs = cliLastActive[cli] ? Date.parse(cliLastActive[cli]) : 0;
    const cliActiveRecently = activeMs > 0 && nowMs - activeMs <= DAY_MS;

    for (const ev of HOOK_EVENTS) {
      const expected = EXPECTED_TRACES[ev][cli];
      if (expected === null) {
        matrix[cli][ev] = { status: 'na', lastTs: '', expected: [], landed: {} };
        continue;
      }
      if (expected.length === 0) {
        matrix[cli][ev] = { status: 'gh', lastTs: '', expected: [], landed: {} };
        continue;
      }
      /** @type {Record<string, boolean>} */
      const landed = {};
      let lastTs = '';
      for (const kind of expected) {
        const ts = sig.traceTs.get(`${cli}|${ev}|${kind}`) ?? '';
        landed[kind] = Boolean(ts);
        lastTs = newer(lastTs, ts);
      }
      let status = 'gh';
      if (lastTs) {
        const ageMs = nowMs - Date.parse(lastTs);
        status = cliActiveRecently && ageMs > DAY_MS && CORE_EVENTS.has(ev) ? 'watch' : 'ok';
      } else if (cliActiveRecently && CORE_EVENTS.has(ev)) {
        status = 'act';
      }
      matrix[cli][ev] = { status, lastTs, expected, landed };
    }
  }

  return {
    clis: CLIS,
    events: HOOK_EVENTS,
    matrix,
    errors: { byCli: sig.byCli, total: sig.total, recent: sig.recent },
    updatedAt: now.toISOString(),
  };
}
