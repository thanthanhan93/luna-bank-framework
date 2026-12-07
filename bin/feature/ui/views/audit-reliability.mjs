// Audit reliability dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { renderCatalogTopic } from '../core/audit-catalog.mjs';
import { kpiStrip, panel } from '../core/charts.mjs';
import { periodLabel, registerScreen } from '../core/dashboard-shell.mjs';

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditReliability({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  const cache = ensureAuditMeasuresLoaded();

  if (cache.loading || !cache.data) {
    const msg = cache.error || 'Computing reliability audit measures…';
    const kpis = kpiStrip([{ l: 'Tool errors / session', v: '–' }]);
    const pHtml = panel({
      id: 'a-tool',
      t: 'Tool errors per session',
      span: 12,
      help: 'see whether tool calls fail less per session.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  return renderCatalogTopic('reliability', cache.data.results || [], state, queue, {
    say: `Adapter churn, tool errors, hook latency and test health, per ${periodLabel(state.per)}.`,
  });
}

registerScreen('audit', 'reliability', renderAuditReliability);
