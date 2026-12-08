// Audit tasks dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { renderCatalogTopic } from '../core/audit-catalog.mjs';
import { kpiStrip, panel } from '../core/charts.mjs';
import { periodLabel, registerScreen } from '../core/dashboard-shell.mjs';

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditTasks({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  const cache = ensureAuditMeasuresLoaded();

  if (cache.loading || !cache.data) {
    const msg = cache.error || 'Computing tasks audit measures…';
    const kpis = kpiStrip([{ l: 'PRs merged', v: '–' }]);
    const pHtml = panel({
      id: 'a-merges',
      t: 'Backlog throughput and PRs merged',
      span: 12,
      help: 'see whether the system ships more or less across dispatch, backlog done, and real PR merges.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  return renderCatalogTopic('tasks', cache.data.results || [], state, queue, {
    say: `Merges, handoff time, first-pass reviews, and owner turns, per ${periodLabel(state.per)}.`,
  });
}

registerScreen('audit', 'tasks', renderAuditTasks);
