// Audit overview dashboard screen (Report card, Biggest wins/regressions, Did my last changes help?). Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { AUDIT_KPIS, REPORT_CARD_MEASURES, buildKpiItem, collectorGap, extractMeasureSeries } from '../core/audit-catalog.mjs';
import { computeKpi, judgeMeasure } from '../core/audit-data.mjs';
import {
  kpiStrip, panel, legend, spark, stb, niceMax, PRKIND, F, fmtU,
} from '../core/charts.mjs';
import { TOPICS, periodLabel, registerScreen, vsPreviousLabel } from '../core/dashboard-shell.mjs';

const CHANGE_ROWS = /** @type {const} */ ([
  ['Session cost', 'session-cost-usd-per-week', 'sum', 'sum-suffix', F.usd],
  ['Guard blocks / session', 'guard-block-fires-per-session', 'mean', 'guard-fires', F.n],
  ['Role-invariant violations', 'role-invariants', 'sum', 'violations', F.n],
]);

/** @param {string} period `YYYY-MM-DD`, `YYYY-Www` or `YYYY-MM`; returns the period start (UTC ms) or NaN */
function periodStartMs(period) {
  const dy = /^(\d{4})-(\d{2})-(\d{2})$/.exec(period);
  if (dy) return Date.UTC(Number(dy[1]), Number(dy[2]) - 1, Number(dy[3]));
  const wk = /^(\d{4})-W(\d{2})$/.exec(period);
  if (wk) {
    const jan4 = Date.UTC(Number(wk[1]), 0, 4);
    const mon = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * 864e5;
    return mon + (Number(wk[2]) - 1) * 7 * 864e5;
  }
  const mo = /^(\d{4})-(\d{2})$/.exec(period);
  return mo ? Date.UTC(Number(mo[1]), Number(mo[2]) - 1, 1) : NaN;
}

/**
 * @param {number} w
 * @param {import('../core/audit-cache.mjs').AuditPr[]} prs
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {'day' | 'week' | 'month'} per
 * @returns {string}
 */
function drawChanges(w, prs, results, per) {
  const L0 = 150;
  const R0 = 60;
  const iw = Math.max(80, w - L0 - R0);
  const rh = 76;
  const top = 44;
  const h = top + CHANGE_ROWS.length * (rh + 18) + 20;

  const sortedPrs = [...prs].sort((a, b) => a.mergedAt.localeCompare(b.mergedAt)).slice(-60);
  const shapedRows = CHANGE_ROWS.map(([, measureId, agg, aggMode]) => extractMeasureSeries(results, { measureId, agg, aggMode }, per));
  const pointTimes = shapedRows.flatMap((sh) => sh.periods.map((p, idx) => (sh.values[idx] != null ? periodStartMs(p) : NaN)));
  const times = [...sortedPrs.map((p) => Date.parse(p.mergedAt)), ...pointTimes].filter(Number.isFinite);
  const minT = times.length ? Math.min(...times) : Date.now() - 14 * 864e5;
  const maxT = times.length ? Math.max(...times, minT + 864e5) : Date.now();
  const spanT = Math.max(864e5, maxT - minT);
  /** @param {number} t */
  const X = (t) => L0 + ((t - minT) / spanT) * iw;

  const rawPos = sortedPrs.map((p, i) => ({ i, x: X(Date.parse(p.mergedAt)) })).sort((a, b) => a.x - b.x);
  const gap = Math.min(10, (iw - 8) / Math.max(1, rawPos.length - 1));
  for (let k = 1; k < rawPos.length; k++) rawPos[k].x = Math.max(rawPos[k].x, rawPos[k - 1].x + gap);
  if (rawPos.length) rawPos[rawPos.length - 1].x = Math.min(rawPos[rawPos.length - 1].x, L0 + iw - 4);
  for (let k = rawPos.length - 2; k >= 0; k--) rawPos[k].x = Math.min(rawPos[k].x, rawPos[k + 1].x - gap);
  /** @type {number[]} */
  const tx = [];
  for (const q of rawPos) tx[q.i] = q.x;

  let s = `<svg width="${w}" height="${h}" role="img"><text class="lab" x="${L0 - 8}" y="24" text-anchor="end">Prompt/guard PRs (${sortedPrs.length})</text><line class="base" x1="${L0}" x2="${L0 + iw}" y1="32" y2="32"/>`;
  sortedPrs.forEach((p, pi) => {
    const c = PRKIND[p.kind] || PRKIND.prompt;
    const dayStr = p.mergedAt.slice(0, 10);
    const label = `#${p.number} ${p.title} (${p.kind}), merged ${dayStr}`;
    s += `<line x1="${tx[pi]}" x2="${tx[pi]}" y1="8" y2="32" stroke="${c}" stroke-width="3" pointer-events="none"/>`;
    s += `<rect class="hit prtick" x="${tx[pi] - 4.5}" y="0" width="9" height="40" fill="transparent" style="cursor:pointer" data-pr="${esc(label)}" data-tip="${esc(label + '. Click to pin.')}"/>`;
  });

  CHANGE_ROWS.forEach(([label, , , , fmt], j) => {
    const shaped = shapedRows[j];
    const pts = shaped.periods
      .map((p, idx) => ({ p, v: shaped.values[idx], t: periodStartMs(p) }))
      .filter((x) => x.v != null);
    const y0 = top + j * (rh + 18);
    s += `<text class="lab" x="${L0 - 8}" y="${y0 + rh / 2 + 4}" text-anchor="end">${esc(label)}</text>`;
    s += `<line class="base" x1="${L0}" x2="${L0 + iw}" y1="${y0 + rh}" y2="${y0 + rh}"/><line class="grid" x1="${L0}" x2="${L0 + iw}" y1="${y0}" y2="${y0}"/>`;
    if (!pts.length) {
      s += `<text class="tick" x="${L0 + 8}" y="${y0 + rh / 2 + 4}">no period data</text>`;
      return;
    }
    const vals = pts.map((x) => /** @type {number} */ (x.v));
    const mx = niceMax(Math.max(...vals, 1e-9) * 1.05);
    /** @param {number} v */
    const Y = (v) => y0 + rh - (v / mx) * rh;
    /** @param {number} idx */
    const px = (idx) => (Number.isFinite(pts[idx].t) ? X(pts[idx].t) : L0 + (pts.length <= 1 ? iw / 2 : (idx * iw) / (pts.length - 1)));
    s += `<text class="tick" x="${L0 + 4}" y="${y0 + 10}">${esc(fmt(mx))}</text>`;
    for (const p of sortedPrs) {
      const x = X(Date.parse(p.mergedAt));
      s += `<line x1="${x}" x2="${x}" y1="${y0}" y2="${y0 + rh}" stroke="${PRKIND[p.kind] || PRKIND.prompt}" stroke-opacity=".18"/>`;
    }
    const d = pts.map((pt, idx) => `${idx ? 'L' : 'M'}${px(idx).toFixed(1)},${Y(/** @type {number} */ (pt.v)).toFixed(1)}`).join('');
    s += `<path d="${d}" fill="none" stroke="var(--seq-3)" stroke-width="2"/>`;
    pts.forEach((pt, idx) => {
      const val = /** @type {number} */ (pt.v);
      s += `<circle cx="${px(idx)}" cy="${Y(val)}" r="${idx === pts.length - 1 ? 4.5 : 3.2}" fill="var(--seq-3)" stroke="var(--panel)" stroke-width="1.5"/>`;
      s += `<circle class="hit" cx="${px(idx)}" cy="${Y(val)}" r="9" data-tip="${esc(`${label}, ${pt.p}: ${fmt(val)}`)}"/>`;
    });
    const last = /** @type {number} */ (pts[pts.length - 1].v);
    s += `<text class="labb" x="${px(pts.length - 1) + 8}" y="${Y(last) + 4}">${esc(fmt(last))}</text>`;
  });

  return s + '</svg>';
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditOverview({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  const cache = ensureAuditMeasuresLoaded();

  if (cache.loading || !cache.data) {
    const msg = cache.error || 'Computing audit overview…';
    const kpis = kpiStrip([{ l: 'PRs merged', v: '–' }]);
    const pHtml = panel({
      id: 'card',
      t: 'Report card',
      span: 12,
      help: 'see in one table which area got better or worse in the last ended period.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  const results = cache.data.results || [];
  const prs = cache.data.prs || [];
  const per = state.per;
  const kpis = kpiStrip(AUDIT_KPIS.overview.map((d) => buildKpiItem(results, d, per)), vsPreviousLabel(state));

  /** @type {Array<{ def: (typeof REPORT_CARD_MEASURES)[number], series: ReturnType<typeof extractMeasureSeries>, judgment: ReturnType<typeof judgeMeasure> }>} */
  const allJudged = [];

  const rowsHtml = TOPICS.slice(1).map(([t, nm]) => {
    const defs = REPORT_CARD_MEASURES.filter((m) => m.topic === t);
    const items = defs.map((def) => {
      const series = extractMeasureSeries(results, def, per);
      const kpi = computeKpi(series);
      const judgment = judgeMeasure({ ...kpi, good: def.good, allMissing: series.allMissing, isNonPeriod: series.isNonPeriod });
      allJudged.push({ def, series, judgment });
      return { def, series, judgment };
    });

    const betterCount = items.filter((x) => x.judgment.state === 'better').length;
    const worseCount = items.filter((x) => x.judgment.state === 'worse').length;
    const gradedCount = items.filter((x) => x.judgment.state !== 'not_graded').length;
    const st = worseCount > betterCount ? 'act' : worseCount === betterCount && worseCount > 0 ? 'watch' : 'ok';

    const worst = items.filter((x) => x.judgment.state === 'worse' && x.judgment.ch != null)
      .sort((a, b) => Math.abs(/** @type {number} */ (b.judgment.ch)) - Math.abs(/** @type {number} */ (a.judgment.ch)))[0];
    const best = items.filter((x) => x.judgment.state === 'better' && x.judgment.ch != null)
      .sort((a, b) => Math.abs(/** @type {number} */ (b.judgment.ch)) - Math.abs(/** @type {number} */ (a.judgment.ch)))[0];
    const focus = worst || best;
    const why = focus && focus.judgment.ch != null
      ? `${focus.def.label} ${focus.judgment.ch > 0 ? 'up' : 'down'} ${Math.abs(Math.round(focus.judgment.ch * 100))}%`
      : 'no change';

    const dots = items.map(({ def, series, judgment }) => {
      const cls = judgment.state === 'better' ? 'b' : judgment.state === 'worse' ? 'w' : judgment.state === 'flat' ? 'f' : 'g';
      const glyph = judgment.state === 'better' ? '▲' : judgment.state === 'worse' ? '▼' : judgment.state === 'flat' ? '=' : '·';
      const owned = series.periods.length ? undefined : collectorGap(def.measureId);
      const reason = owned ? `needs ${owned}` : series.allMissing ? 'needs collector' : 'not enough ended periods';
      const tip = judgment.state === 'not_graded'
        ? `${def.label}: ${reason}`
        : `${def.label}: ${fmtU(def.unit, judgment.a)} → ${fmtU(def.unit, judgment.b)} (${judgment.prev} → ${judgment.lab}), ${judgment.state}`;
      return `<span class="md ${cls}" data-tip="${esc(tip)}">${glyph}</span>`;
    }).join('');

    return `<a class="rc" href="#audit/${esc(t)}"><span class="nm">${esc(nm)}</span><span class="mdots">${dots}</span><span class="score"><b>${betterCount}</b> of ${gradedCount} better<small>${worseCount} worse</small></span><span style="display:flex;gap:8px;align-items:center;min-width:0">${stb(st, st === 'ok' ? 'better' : st === 'watch' ? 'mixed' : 'worse')}<span class="alert" style="color:var(--ink-2);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(why)}</span></span></a>`;
  }).join('');

  const anyGraded = allJudged.find((x) => x.judgment.state !== 'not_graded' && x.judgment.lab);
  const cardTitle = anyGraded ? `Report card, ${anyGraded.judgment.lab} against ${anyGraded.judgment.prev}` : 'Report card';
  const cardPanel = panel({
    id: 'card',
    t: cardTitle,
    span: 12,
    help: 'see in one table which area got better or worse in the last ended period; each square is one measure, hover for the numbers.',
    html: rowsHtml + legend([
      ['better', 'color-mix(in srgb,var(--good) 40%,transparent)'],
      ['worse', 'color-mix(in srgb,var(--crit) 40%,transparent)'],
      ['flat', 'var(--panel-2)'],
      ['planned or too new', 'transparent', true],
    ]),
  }, queue, { lens: state.lens });

  const wins = allJudged
    .filter((x) => x.judgment.state === 'better' && x.judgment.ch != null)
    .sort((a, b) => Math.abs(/** @type {number} */ (b.judgment.ch)) - Math.abs(/** @type {number} */ (a.judgment.ch)))
    .slice(0, 3);
  const regs = allJudged
    .filter((x) => x.judgment.state === 'worse' && x.judgment.ch != null)
    .sort((a, b) => Math.abs(/** @type {number} */ (b.judgment.ch)) - Math.abs(/** @type {number} */ (a.judgment.ch)))
    .slice(0, 3);

  /** @param {(typeof allJudged)[number]} item @param {boolean} good */
  const renderMover = ({ def, series, judgment }, good) => {
    const vals = series.values.filter((/** @type {number | null} */ v) => v != null).slice(-6);
    const sparkVals = /** @type {number[]} */ (vals.length > 1 ? vals : [vals[0] ?? 0, vals[0] ?? 0]);
    const ch = judgment.ch ?? 0;
    const tip = `${def.label}: ${fmtU(def.unit, judgment.a)} in ${judgment.prev}, ${fmtU(def.unit, judgment.b)} in ${judgment.lab}`;
    return `<div class="mover" data-tip="${esc(tip)}"><div class="t">${esc(def.label)}</div><div style="display:flex;align-items:center;gap:10px"><span class="v">${esc(fmtU(def.unit, judgment.b))}</span><span class="dl ${good ? 'up-good' : 'up-bad'}">${ch > 0 ? '↑' : '↓'} ${Math.abs(Math.round(ch * 100))}%</span></div>${spark(sparkVals, good ? 'var(--good)' : 'var(--crit)', 150, 26)}</div>`;
  };

  const winsPanel = panel({
    id: 'wins',
    t: 'Biggest wins',
    span: 6,
    help: 'see what improved most, so you know which change to keep.',
    html: `<div class="movers">${wins.map((x) => renderMover(x, true)).join('') || '<span class="mute">none</span>'}</div>`,
  }, queue, { lens: state.lens });

  const regsPanel = panel({
    id: 'regs',
    t: 'Biggest regressions',
    span: 6,
    help: 'see what got worse most, so you know where to look first.',
    html: `<div class="movers">${regs.map((x) => renderMover(x, false)).join('') || '<span class="mute">none</span>'}</div>`,
  }, queue, { lens: state.lens });

  const hasPrs = prs.length > 0;
  const changesRaw = panel({
    id: 'changes',
    t: 'Did my last changes help?',
    span: 12,
    gap: hasPrs ? undefined : 'collector',
    help: 'line up every prompt and guard PR with cost, guard blocks and violations, to see whether a change moved them. Ticks are coloured by PR kind; click one to pin its name.',
    leg: legend([['prompt PR', PRKIND.prompt], ['guard PR', PRKIND.guard]]),
    draw: hasPrs ? (w) => drawChanges(w, prs, results, per) : undefined,
    html: hasPrs ? '' : '<div class="row"><span class="grow mute">No merged prompt/guard PRs cached in bank yet.</span></div>',
    table: hasPrs ? () => [['PR', 'kind', 'title', 'merged'], ...prs.map((p) => [`#${p.number}`, p.kind, p.title, p.mergedAt.slice(0, 10)])] : undefined,
  }, queue, { lens: state.lens });
  const changesPanel = hasPrs
    ? changesRaw.replace('<div class="tbl">', '<div class="prpick" id="prpick">Click a PR tick to pin its name here.</div><div class="tbl">')
    : changesRaw;

  const betterTotal = allJudged.filter((x) => x.judgment.state === 'better').length;
  const worseTotal = allJudged.filter((x) => x.judgment.state === 'worse').length;
  return {
    say: `${betterTotal} measures got better, ${worseTotal} got worse in the last ended ${periodLabel(per)}.`,
    html: kpis + cardPanel + winsPanel + regsPanel + changesPanel,
  };
}

registerScreen('audit', 'overview', renderAuditOverview);
