// Audit cost dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { renderCatalogTopic } from '../core/audit-catalog.mjs';
import { kpiStrip, panel } from '../core/charts.mjs';
import { periodLabel, registerScreen } from '../core/dashboard-shell.mjs';

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditCost({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  const cache = ensureAuditMeasuresLoaded();

  if (cache.loading || !cache.data) {
    const msg = cache.error || 'Computing cost audit measures…';
    const kpis = kpiStrip([{ l: 'Session cost', v: '–' }]);
    const pHtml = panel({
      id: 'a-cost',
      t: 'Session cost',
      span: 12,
      help: 'see the bill per period and whether it trends down.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  return renderCatalogTopic('cost', cache.data.results || [], state, queue, {
    say: `Bill, cost per shipped PR, and where it goes by CLI, model, role and project, per ${periodLabel(state.per)}.`,
  });
}

registerScreen('audit', 'cost', renderAuditCost);
