// SVG chart and HTML panel primitives for the audit dashboard. Used by: tools/audit-dashboard/render-tabs.mjs, tools/audit-dashboard/render.mjs.
import { plain, formatVal, fmtUnitVal } from './collect.mjs';

export const TREND_MIN_PERIODS = 3;
export const PALETTE = ['var(--c1)', 'var(--c4)', 'var(--c2)', 'var(--c3)', 'var(--c1b)', 'var(--c1c)'];

export const esc = s => plain(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const t = (vi, en) => `<span class="i18n-vi">${esc(vi)}</span><span class="i18n-en">${esc(en)}</span>`;

export function measureAttrs(m, extraClass = '') {
  const rawSeries = m.latestRows.map(r => ({ id: r.id, period: r.period, value: r.value, n: r.n }));
  return [
    `class="${extraClass}"`,
    `data-measure-id="${esc(m.id)}"`,
    `data-window-type="${esc(m.windowType)}"`,
    `data-period="${esc(m.latestPeriod)}"`,
    `data-raw-id="${esc(m.canonical?.id ?? m.id)}"`,
    `data-raw-period="${esc(m.canonical?.period ?? '-')}"`,
    `data-raw-value="${m.canonical ? (m.canonical.value === null ? 'null' : String(m.canonical.value)) : 'null'}"`,
    `data-raw-n="${m.canonical ? String(m.canonical.n) : '0'}"`,
    `data-latest-series="${esc(JSON.stringify(rawSeries))}"`,
    `data-ended-periods="${esc((m.endedPeriods ?? []).join(','))}"`,
    `data-partial="${m.isPartial ? 'true' : 'false'}"`,
    `data-marks="${esc(m.marks.join(','))}"`,
    `data-run-at="${esc(m.runAt)}"`,
    `data-skipped="${m.skipped ? 'true' : 'false'}"`,
    `data-empty="${m.empty ? 'true' : 'false'}"`,
  ].join(' ');
}

export const shortPeriod = (p, isRunning = false) => {
  if (/^\d{4}-W(\d{2})$/.test(p)) return `W${p.slice(-2)}${isRunning ? '*' : ''}`;
  if (/^\d{4}-(\d{2})$/.test(p)) return `Thg ${p.slice(5, 7)}${isRunning ? '*' : ''}`;
  return p;
};

export function windowText(m, { range = false } = {}) {
  const p = m.latestPeriod;
  const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
  if (range && pts.length >= TREND_MIN_PERIODS) {
    const shown = pts.slice(-8);
    const first = shown[0].period, last = shown[shown.length - 1].period;
    if (m.windowType === 'week') return t(`Tuần ${shortPeriod(first, false)}-${shortPeriod(last, m.isRunning)}`, `Weeks ${shortPeriod(first, false)}-${shortPeriod(last, m.isRunning)}`);
    if (m.windowType === 'month') return t(`Tháng ${first.slice(5, 7)}-${last.slice(5, 7)}${m.isRunning ? '*' : ''}`, `Months ${first.slice(5, 7)}-${last.slice(5, 7)}${m.isRunning ? '*' : ''}`);
  }
  if (m.windowType === 'week' && /^\d{4}-W\d{2}$/.test(p)) return t(`Tuần ${shortPeriod(p, m.isRunning)}`, `Week ${shortPeriod(p, m.isRunning)}`);
  if (m.windowType === 'month' && /^\d{4}-\d{2}$/.test(p)) return t(`Tháng ${p.slice(5, 7)}/${p.slice(0, 4)}${m.isRunning ? '*' : ''}`, `Month ${p.slice(5, 7)}/${p.slice(0, 4)}${m.isRunning ? '*' : ''}`);
  if (p === 'last-30') return t('30 ngày gần nhất', 'Last 30 days');
  if (/^last-(\d+)$/.test(p)) return t(`${p.slice(5)} gần nhất`, `Last ${p.slice(5)}`);
  if (/^days-(\d+)-(\d+)$/.test(p)) {
    const [, d1, d2] = p.match(/^days-(\d+)-(\d+)$/);
    if (d1 === '0' && d2 === '0') return t('Hôm nay', 'Today');
    return t(`${d1}-${d2} ngày trước`, `${d1}-${d2} days ago`);
  }
  if (p === 'all') return t('Toàn bộ', 'All time');
  return p && p !== '-' ? esc(p) : t('Hiện tại', 'Current');
}

const windowPill = (m, { range = false } = {}) =>
  `<span class="wmeta">${windowText(m, { range })} <span class="wn">· n=<span data-shown-n>${m.display.n}</span></span></span>`;

function statusBadge(m, { range = false } = {}) {
  const parts = [];
  if (m.meta.orca && m.display.value === null) parts.push(`<span class="orca-badge">${t('chưa có dữ liệu thật (orca-run)', 'no real data yet (orca-run)')}</span>`);
  else if (m.skipped) parts.push(`<span class="orca-badge">${t('bỏ qua ở --offline', 'skipped in --offline')}</span>`);
  parts.push(windowPill(m, { range }));
  return parts.length > 1
    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${parts.join('')}</div>`
    : parts[0];
}

export function renderPanelHead(m, badgeHtml = '', { range = false, emitShownVal = true } = {}) {
  const val = m.skipped ? '-' : formatVal(m.display.value, m.meta);
  const hiddenVal = emitShownVal ? `<span hidden><span class="v" data-shown-val>${esc(val)}</span></span>` : '';
  return `<div class="phead"><h3>${t(m.meta.q, m.meta.qEn)}</h3>${badgeHtml || statusBadge(m, { range })}${hiddenVal}</div>
  <div class="hint"><span class="unit-pill">${t(m.meta.unitLabel, m.meta.unitLabelEn)}</span><span class="good-pill">${t(m.meta.goodLabel, m.meta.goodLabelEn)}</span></div>`;
}

export function renderSparkSvg(series, meta, curPeriod, color) {
  const pts = series.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  if (pts.length < TREND_MIN_PERIODS) {
    return `<span class="early-badge">${pts.length === 0 ? t('Chưa có dữ liệu', 'No data yet') : t(`Cần ${TREND_MIN_PERIODS} kỳ để vẽ xu hướng (mới có ${pts.length} kỳ)`, `Needs ${TREND_MIN_PERIODS} periods to draw a trend (only ${pts.length} so far)`)}</span>`;
  }
  const W = 320, H = 58, PAD = 16;
  const vals = pts.map(p => p.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const coords = pts.map((p, i) => [
    PAD + (i * (W - 2 * PAD)) / (pts.length - 1),
    36 - ((p.value - min) / span) * 20,
    p,
  ]);
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const first = coords[0], last = coords[coords.length - 1];
  const dots = coords.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === coords.length - 1 ? 3.2 : i === 0 ? 2.8 : 2.2}" fill="${color}"/>`).join('');
  return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="12" y1="42" x2="308" y2="42"/>
    <polyline fill="none" stroke="${color}" stroke-width="2" points="${poly}"/>${dots}
    <text class="ax" x="${first[0].toFixed(1)}" y="${(first[1] - 7).toFixed(1)}" text-anchor="start">${esc(fmtUnitVal(first[2].value, meta))}</text>
    <text class="tot" x="${last[0].toFixed(1)}" y="${(last[1] - 7).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(last[2].value, meta))}</text>
    <text class="ax" x="${first[0].toFixed(1)}" y="54" text-anchor="start">${esc(shortPeriod(first[2].period, false))}</text>
    <text class="ax" x="${last[0].toFixed(1)}" y="54" text-anchor="end">${esc(shortPeriod(last[2].period, last[2].period === curPeriod))}</text>
  </svg>`;
}

export function renderEarlyTile(m, curPeriod, extraBody = '', extraClass = '') {
  const val = formatVal(m.display.value, m.meta);
  const unit = m.display.value === null || m.skipped ? '' : ` <span style="font-size:14px;font-weight:500;color:var(--mut)">${esc(m.meta.unit)}</span>`;
  const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
  const prevCur = pts.length === 2
    ? `<div class="ks">${esc(shortPeriod(pts[0].period))}: <b>${esc(fmtUnitVal(pts[0].value, m.meta))}</b> -> ${esc(shortPeriod(pts[1].period, pts[1].period === curPeriod))}: <b>${esc(fmtUnitVal(pts[1].value, m.meta))}</b></div>`
    : '';
  const unitWinVi = m.windowType === 'month' ? 'tháng' : 'tuần';
  const unitWinEn = m.windowType === 'month' ? 'months' : 'weeks';
  const badge = m.meta.orca && m.display.value === null
    ? `<span class="orca-badge">${t('chưa có dữ liệu thật (orca-run)', 'no real data yet (orca-run)')}</span>`
    : m.skipped
      ? `<span class="orca-badge">${t('bỏ qua ở --offline', 'skipped in --offline')}</span>`
      : m.empty || pts.length === 0
        ? `<span class="early-badge">${t('Chưa có dữ liệu', 'No data yet')}</span>`
        : `<span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} ${unitWinVi} để vẽ xu hướng (mới có ${pts.length} ${unitWinVi})`, `Needs ${TREND_MIN_PERIODS} ${unitWinEn} to draw a trend (only ${pts.length} ${unitWinEn} so far)`)}</span>`;
  return `<div ${measureAttrs(m, `kpi ka early-tile ${extraClass}`.trim())} style="margin-bottom:16px">
    <div>
      <div class="kt-row"><div class="kt">${t(m.meta.q, m.meta.qEn)}</div><span class="wmeta">${windowText(m)} <span class="wn">· n=<span data-shown-n>${m.display.n}</span></span></span></div>
      <div class="kv"><span class="v" data-shown-val>${esc(val)}</span>${unit}</div>
      <div class="delta neu"><span class="unit-pill">${t(m.meta.unitLabel, m.meta.unitLabelEn)}</span><span class="good-pill">${t(m.meta.goodLabel, m.meta.goodLabelEn)}</span></div>
    </div>
    ${extraBody}
    ${prevCur}
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;gap:8px;flex-wrap:wrap">
      ${badge}
      <span class="ks">${esc(shortPeriod(m.latestPeriod, m.isRunning))}</span>
    </div>
  </div>`;
}

export function renderLineChartSvg(pts, meta, curPeriod, { wide = false, threshold = null } = {}) {
  const W = wide ? 1080 : 520, H = 168, L = wide ? 48 : 36, R = W - 16, B = 136, T = 22;
  const vals = pts.map(p => p.value);
  const rawMax = Math.max(...vals, threshold ?? 0, 1e-6);
  const max = rawMax * 1.18;
  const coords = pts.map((p, i) => [
    L + 32 + (i * (R - L - 64)) / Math.max(pts.length - 1, 1),
    B - (p.value / max) * (B - T),
    p,
  ]);
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const thrY = threshold ? B - (threshold / max) * (B - T) : null;
  const thrHtml = thrY !== null
    ? `<line x1="${L}" y1="${thrY.toFixed(1)}" x2="${R}" y2="${thrY.toFixed(1)}" stroke="var(--c3)" stroke-width="1.4" stroke-dasharray="5 3"/><text class="ax" x="${R - 4}" y="${(thrY - 6).toFixed(1)}" text-anchor="end" style="fill:var(--c3);font-weight:600">ngưỡng: ${threshold.toLocaleString('en-US')} ${esc(meta.unit)}</text>`
    : '';
  const els = coords.map(([x, y, p], i) => {
    const isLast = i === coords.length - 1 && p.period === curPeriod;
    const col = isLast ? 'var(--c4)' : 'var(--c1)';
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="${col}"/><text class="tot" x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" text-anchor="middle">${esc(fmtUnitVal(p.value, meta))}</text><text class="ax" x="${x.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p.period, p.period === curPeriod))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmtUnitVal(max, meta))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(max / 2, meta))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${thrHtml}<polyline fill="none" stroke="var(--c1)" stroke-width="2.4" points="${poly}"/>${els}
  </svg>`;
}

export function renderBarChartSvg(pts, meta, curPeriod, { wide = false } = {}) {
  const W = wide ? 1080 : 520, H = 168, L = wide ? 48 : 36, R = W - 16, B = 136, T = 22;
  const max = Math.max(...pts.map(p => p.value), 1e-6) * 1.18;
  const slot = (R - L) / Math.max(pts.length, 1);
  const bw = Math.min(wide ? 56 : 44, Math.max(18, slot * 0.55));
  const bars = pts.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const h = Math.max(2, (p.value / max) * (B - T));
    const y = B - h;
    const isPar = p.period === curPeriod;
    const fill = isPar ? 'var(--c4)' : 'var(--c1)';
    return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${fill}"/><text class="tot" x="${cx.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle">${esc(fmtUnitVal(p.value, meta))}</text><text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p.period, isPar))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmtUnitVal(max, meta))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmtUnitVal(max / 2, meta))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

/**
 * @param {string[]} periods
 * @param {string[]} keys
 * @param {(p: string, k: string) => number | undefined} getVal
 * @param {{ q?: string, unit?: string, scale?: number }} meta
 * @param {string} curPeriod
 * @param {object} [opts]
 * @param {boolean} [opts.wide]
 * @param {(v: number) => string} [opts.unitFmt]
 * @param {(v: number, p: string, i: number) => string} [opts.totFmt]
 */
export function renderStackedBarSvg(periods, keys, getVal, meta, curPeriod, { wide = false, unitFmt, totFmt } = {}) {
  const W = wide ? 1080 : 520, H = 178, L = 40, R = W - 28, B = 142, T = 26;
  const totals = periods.map(p => keys.reduce((s, k) => s + (getVal(p, k) ?? 0), 0));
  const max = Math.max(...totals, 1e-6) * 1.15;
  const slot = (R - L) / Math.max(periods.length, 1);
  const bw = Math.min(44, Math.max(18, slot * 0.54));
  const fmt = unitFmt ?? (v => fmtUnitVal(v, meta));
  const fmtTot = totFmt ?? ((v) => fmt(v));
  const bars = periods.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const isPar = p === curPeriod;
    let yCursor = B;
    const segs = keys.map((k, ki) => {
      const val = getVal(p, k) ?? 0;
      const h = (val / max) * (B - T);
      yCursor -= h;
      const label = h >= 16
        ? `<text class="inbar" x="${cx.toFixed(1)}" y="${(yCursor + h / 2 + 3).toFixed(1)}" text-anchor="middle">${esc(fmt(val))}</text>`
        : (val > 0 ? `<text class="ax" x="${(cx + bw / 2 + 4).toFixed(1)}" y="${(yCursor + h / 2 + 3).toFixed(1)}" text-anchor="start">${esc(fmt(val))}</text>` : '');
      return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw / 2).toFixed(1)}" y="${yCursor.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${PALETTE[ki % PALETTE.length]}"/>${label}`;
    }).join('');
    return `${segs}<text class="tot" x="${cx.toFixed(1)}" y="${(yCursor - 6).toFixed(1)}" text-anchor="middle">${esc(fmtTot(totals[i], p, i))}</text><text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(shortPeriod(p, isPar))}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmt(max))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmt(max / 2))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

/**
 * @param {string[]} periods
 * @param {(p: string) => number[]} getPair
 * @param {{ q?: string, unit?: string, scale?: number }} meta
 * @param {string} curPeriod
 * @param {object} [opts]
 * @param {(v: number) => string} [opts.unitFmt]
 */
export function renderPairedBarSvg(periods, getPair, meta, curPeriod, { unitFmt } = {}) {
  const W = 520, H = 168, L = 40, R = W - 16, B = 132, T = 24;
  const pairs = periods.map(p => getPair(p));
  const max = Math.max(...pairs.flatMap(([a, r]) => [a, r]), 1e-6) * 1.18;
  const slot = (R - L) / Math.max(periods.length, 1);
  const bw = Math.min(28, Math.max(12, slot * 0.24));
  const gap = 4;
  const fmt = unitFmt ?? (v => fmtUnitVal(v, meta));
  const bars = periods.map((p, i) => {
    const cx = L + slot * (i + 0.5);
    const isPar = p === curPeriod;
    const [added, removed] = pairs[i];
    const hA = Math.max(2, (added / max) * (B - T));
    const hR = Math.max(2, (removed / max) * (B - T));
    const yA = B - hA, yR = B - hR;
    const net = added - removed;
    const netLabel = `${net >= 0 ? '+' : '-'}${fmt(Math.abs(net))}`;
    return `<rect${isPar ? ' class="par"' : ''} x="${(cx - bw - gap / 2).toFixed(1)}" y="${yA.toFixed(1)}" width="${bw.toFixed(1)}" height="${hA.toFixed(1)}" rx="4" fill="var(--c1)"/>`
      + `<text class="tot" x="${(cx - bw / 2 - gap / 2).toFixed(1)}" y="${(yA - 6).toFixed(1)}" text-anchor="middle">+${esc(fmt(added))}</text>`
      + `<rect${isPar ? ' class="par"' : ''} x="${(cx + gap / 2).toFixed(1)}" y="${yR.toFixed(1)}" width="${bw.toFixed(1)}" height="${hR.toFixed(1)}" rx="4" fill="var(--c4)"/>`
      + `<text class="tot" x="${(cx + bw / 2 + gap / 2).toFixed(1)}" y="${(yR - 6).toFixed(1)}" text-anchor="middle">-${esc(fmt(removed))}</text>`
      + `<text class="ax" x="${cx.toFixed(1)}" y="${B + 18}" text-anchor="middle">${esc(`${shortPeriod(p, isPar)} (${netLabel})`)}</text>`;
  }).join('');
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(meta.q)}">
    <line class="axis" x1="${L}" y1="${B}" x2="${R}" y2="${B}"/>
    <line class="grid" x1="${L}" y1="${((T + B) / 2).toFixed(1)}" x2="${R}" y2="${((T + B) / 2).toFixed(1)}"/>
    <line class="grid" x1="${L}" y1="${T}" x2="${R}" y2="${T}"/>
    <text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${esc(fmt(max))}</text>
    <text class="ax" x="${L - 6}" y="${((T + B) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(fmt(max / 2))}</text>
    <text class="ax" x="${L - 6}" y="${B + 4}" text-anchor="end">0</text>
    ${bars}
  </svg>`;
}

export const renderSBar = (segs, leg) => `<div class="sbar">${segs.map(s => `<i style="width:${s.pct.toFixed(1)}%;background:${s.color}">${s.pct >= 9 && s.label ? s.label : ''}</i>`).join('')}</div>${leg?.length ? `<div class="sleg">${leg.map(l => `<span><i style="background:${l.color}"></i>${l.label} <b>${esc(l.val)}</b></span>`).join('')}</div>` : ''}`;

export const renderHBars = rows => `<div class="hbars">${rows.map(r => `<div class="hbrow"><span class="hl">${r.label}</span><span class="hb"><i style="width:${Math.min(100, Math.max(0, r.pct)).toFixed(1)}%;background:${r.color ?? 'var(--c1)'}"></i></span><b class="hv">${esc(r.val)}</b><em class="hn2">${r.sub ?? ''}</em></div>`).join('')}</div>`;

export function renderSnapPanel(m, extraHtml = '') {
  const val = m.skipped ? '-' : formatVal(m.display.value, m.meta);
  const unit = m.display.value === null || m.skipped ? '' : ` ${esc(m.meta.unit)}`;
  return `<div ${measureAttrs(m, 'panel')}>
    ${renderPanelHead(m, '', { emitShownVal: false })}
    <div class="snap-big"><span class="num"><span class="v" data-shown-val>${esc(val)}</span>${unit}</span><span class="den">n=<span data-shown-n>${m.display.n}</span> · ${esc(shortPeriod(m.latestPeriod, m.isRunning))}</span></div>
    ${extraHtml}
  </div>`;
}

export function renderTrendOrTile(m, curPeriod, { kind = 'bar', wide = false, threshold = null, extraBody = '' } = {}) {
  const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  if (pts.length < TREND_MIN_PERIODS) return renderEarlyTile(m, curPeriod, extraBody);
  const svg = kind === 'line'
    ? renderLineChartSvg(pts, m.meta, curPeriod, { wide, threshold })
    : renderBarChartSvg(pts, m.meta, curPeriod, { wide });
  return `<div ${measureAttrs(m, 'panel')}>${renderPanelHead(m, '', { range: true })}${svg}${extraBody}</div>`;
}
