// Bank UI adapter monitoring helpers: formats CLI x hook-event matrix cells and adapter error summaries. Used by: bin/feature/ui/views/dashboard.mjs.

/** @type {Record<string, string>} */
export const CLI_COLORS = {
  claude: '#818cf8',
  opencode: '#10b981',
  agy: '#f59e0b',
};

/** @type {Record<string, string>} */
export const TRACE_LABELS = {
  guard: 'guard signal',
  ledger: 'ledger row',
  stub: 'stub',
};

/** @type {Record<string, string>} */
export const TRACE_CODES = {
  guard: 'G',
  ledger: 'L',
  stub: 'S',
};

/** @type {Record<string, string>} */
export const EVENT_SHORT = {
  SessionStart: 'SessionStart',
  UserPromptSubmit: 'Prompt',
  PreToolUse: 'PreTool',
  PostToolUse: 'PostTool',
  SubagentStart: 'SubStart',
  SubagentStop: 'SubStop',
  PreCompact: 'PreCompact',
  Stop: 'Stop',
  SessionEnd: 'SessionEnd',
};

/** @param {string} iso @param {number} [nowMs] */
export function shortAge(iso, nowMs = Date.now()) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

/** @param {string} status */
export function statusIcon(status) {
  if (status === 'ok') return '✓';
  if (status === 'watch') return '▲';
  if (status === 'act') return '✖';
  return '';
}

/**
 * @param {{ status: string, lastTs: string, expected: string[], landed: Record<string, boolean> }} cell
 * @param {number} [nowMs]
 */
export function cellLabel(cell, nowMs = Date.now()) {
  if (cell.status === 'na') return 'n/a';
  if (cell.status === 'gh') return '–';
  if (cell.status === 'act') return '✖ silent';
  const age = shortAge(cell.lastTs, nowMs) || 'now';
  return `${statusIcon(cell.status)} ${age}`;
}

/**
 * @param {string} cli
 * @param {string} ev
 * @param {{ status: string, lastTs: string, expected: string[], landed: Record<string, boolean> }} cell
 * @param {number} [nowMs]
 */
export function cellTooltip(cli, ev, cell, nowMs = Date.now()) {
  if (cell.status === 'na') return `${cli} ${ev}: not supported on this CLI`;
  if (cell.status === 'gh') {
    return cell.expected.length
      ? `${cli} ${ev}: no trace yet (expects ${cell.expected.map(k => TRACE_LABELS[k] || k).join(', ')})`
      : `${cli} ${ev}: leaves no bank trace`;
  }
  const traceDesc = cell.expected
    .map(k => `${TRACE_LABELS[k] || k}: ${cell.landed[k] ? 'landed' : 'missing'}`)
    .join(', ');
  if (cell.status === 'act') return `${cli} ${ev}: silent while CLI is active (${traceDesc})`;
  const age = shortAge(cell.lastTs, nowMs) || 'just now';
  return `${cli} ${ev}: last fired ${age} ago (${traceDesc})`;
}
