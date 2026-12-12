// Audit cost dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { AUDIT_PANELS, collectorGap, renderCatalogTopic } from '../core/audit-catalog.mjs';
import { shapeContextTurns } from '../core/audit-shaping-context.mjs';
import { classifyCli } from '../core/audit-shaping.mjs';
import { F, cliC, kpiStrip, lineChart, panel } from '../core/charts.mjs';
import { periodLabel, registerScreen } from '../core/dashboard-shell.mjs';

const panelDef = () => /** @type {import('../core/audit-catalog-panels.mjs').AuditPanelDef} */ (AUDIT_PANELS.find((p) => p.id === 'a-ctx'));

/** @param {string} id */
const shortId = (id) => id.replace(/^ses_/, '').slice(0, 8);

/**
 * Context size per turn: one line chart per costly session, a dot per model call, a diamond at each compaction.
 *
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderContextPanel(results, state, queue) {
  const def = panelDef();
  const { period, sessions } = shapeContextTurns(results, state.per);
  const base = { id: def.id, t: def.title, span: def.span, help: def.help };
  if (!sessions.length) {
    return panel({ ...base, gap: collectorGap(def.measureId) || 'collector', html: '<div class="row"><span class="grow mute">Collector needed for this measure.</span></div>' }, queue, { lens: state.lens });
  }
  const yMax = Math.max(...sessions.map((s) => s.peak));
  const cards = sessions.map((s, i) => {
    const vid = `${def.id}-${i}`;
    const cli = classifyCli(s.platform);
    const color = cliC(cli);
    const x = s.series.map((_, k) => `call ${k + 1}`);
    queue.push({
      id: vid,
      t: def.title,
      help: '',
      draw: (w) => lineChart(w, {
        x, h: 170, f: F.tok, yMax,
        series: [{ name: 'Context', c: color, v: s.series }],
        marks: s.compactions.map((k) => ({ i: k, tip: `Compaction before call ${k + 1}` })),
      }),
    });
    const compaction = cli === 'agy' ? 'no compaction record' : `${s.compactions.length} compaction${s.compactions.length === 1 ? '' : 's'}`;
    return `<div class="ctxm"><h4><i class="cliDot" style="background:${color}"></i><code data-tip="${esc(`${s.platform} ${s.session}`)}">${esc(shortId(s.session))}</code><span class="sub">${esc(s.platform)} · ${s.series.length} calls · peak ${esc(F.tok(s.peak))} · ${esc(compaction)}</span></h4><div data-v="${esc(vid)}"></div></div>`;
  });
  const calls = Math.max(...sessions.map((s) => s.series.length));
  return panel({
    ...base,
    html: `<div class="ctxs mute">${esc(period)} · ranked by session cost</div><div class="ctxg">${cards.join('')}</div>`,
    table: () => [
      ['call', ...sessions.map((s) => `${s.platform} ${shortId(s.session)}`)],
      ...Array.from({ length: calls }, (_, i) => [i + 1, ...sessions.map((s) => (i < s.series.length ? `${s.series[i].toLocaleString('en-US')}${s.compactions.includes(i) ? ' ◆' : ''}` : ''))]),
    ],
  }, queue, { lens: state.lens });
}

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

  const results = cache.data.results || [];
  const topic = renderCatalogTopic('cost', results, state, queue, {
    say: `Bill, cost per shipped PR, and where it goes by CLI, model, role and project, per ${periodLabel(state.per)}.`,
  });
  return { say: topic.say, html: topic.html + renderContextPanel(results, state, queue) };
}

registerScreen('audit', 'cost', renderAuditCost);
