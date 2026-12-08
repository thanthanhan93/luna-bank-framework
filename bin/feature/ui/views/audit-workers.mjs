// Audit workers dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { renderCatalogTopic } from '../core/audit-catalog.mjs';
import { kpiStrip, panel } from '../core/charts.mjs';
import { periodLabel, registerScreen } from '../core/dashboard-shell.mjs';

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditWorkers({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  const cache = ensureAuditMeasuresLoaded();

  if (cache.loading || !cache.data) {
    const msg = cache.error || 'Computing workers audit measures…';
    const kpis = kpiStrip([{ l: 'Sessions', v: '–' }]);
    const pHtml = panel({
      id: 'a-sess',
      t: 'Sessions by CLI',
      span: 12,
      help: 'see how work shifts between claude, opencode and agy.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  return renderCatalogTopic('workers', cache.data.results || [], state, queue, {
    say: `Who ran how much, unit duration, and silent exits, per ${periodLabel(state.per)}.`,
  });
}

registerScreen('audit', 'workers', renderAuditWorkers);
