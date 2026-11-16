// Collector for kind `session-cost`: one row per session and agent in an ended week (scan: bin/feature/audit-session-cost.mjs, loaded lazily).
// A row already in the history keeps its totals: the calls after it are not counted, so a resumed session stays one row.
const id = r => `${r.platform}|${r.session}|${r.platform === 'opencode' ? '' : r.agent}`;

export const freshRows = (scanned, history) => {
  const written = new Set(history.filter(r => r.kind === 'session-cost').map(id));
  return scanned.filter(r => !written.has(id(r)));
};

export default {
  kind: 'session-cost',
  async collect({ now, history }) {
    const { sessionCostRows } = await import('../../audit-session-cost.mjs');
    return freshRows((await sessionCostRows({ now })).rows, history);
  },
};
