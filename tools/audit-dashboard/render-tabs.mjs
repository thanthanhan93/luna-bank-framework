// Renders the five audit dashboard tab sections (overview, curate, orchestrate, bank-memory, guide). Used by: tools/audit-dashboard/render.mjs.
import { cfg } from '../../bin/infra/config.mjs';
import { formatVal, fmtUnitVal } from './collect.mjs';
import {
  TREND_MIN_PERIODS, PALETTE, esc, t, measureAttrs, shortPeriod, windowText,
  renderPanelHead, renderSparkSvg, renderEarlyTile, renderLineChartSvg,
  renderStackedBarSvg, renderPairedBarSvg, renderSBar, renderHBars,
  renderSnapPanel, renderTrendOrTile,
} from './render-charts.mjs';

const CONTEXT_WARN_CHARS = () => cfg('context.total_warn_chars');

export function renderOverviewTab(views, curWeek) {
  const byId = new Map(views.map(v => [v.id, v]));
  const kpiIds = [
    'session-cost-usd-per-week',
    'sessions-per-week',
    'session-cache-hit-share',
    'curate-success-share',
    'guard-block-fires-per-session',
    'knowledge-notes-created-per-week',
  ];
  const kpis = kpiIds.map(id => {
    const m = byId.get(id);
    const pts = m.allSeries.filter(s => s.value !== null && Number.isFinite(s.value));
    const cur = pts.at(-1), prev = pts.length >= 2 ? pts.at(-2) : null;
    let deltaCls = 'neu', deltaTxt = esc(shortPeriod(m.latestPeriod, m.isRunning));
    let kpiCls = '';
    if (cur && prev && prev.value !== 0) {
      const diff = m.meta.unit === '%' ? (cur.value - prev.value) * 100 : cur.value - prev.value;
      const pct = ((cur.value - prev.value) / Math.abs(prev.value)) * 100;
      const arrow = diff > 0 ? '▲' : diff < 0 ? '▼' : '·';
      const isGood = (m.meta.good === 'down' && diff < 0) || (m.meta.good === 'up' && diff > 0);
      const isBad = (m.meta.good === 'down' && diff > 0) || (m.meta.good === 'up' && diff < 0);
      deltaCls = isGood ? 'good' : isBad ? 'bad' : 'neu';
      kpiCls = isGood ? 'kg' : isBad ? 'kw' : '';
      deltaTxt = `${arrow} ` + (m.meta.unit === '%'
        ? t(`${diff >= 0 ? '+' : ''}${diff.toFixed(1)} đpt`, `${diff >= 0 ? '+' : ''}${diff.toFixed(1)} pp`)
        : t(`${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`, `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`))
      + t(` so với ${shortPeriod(prev.period)}`, ` vs ${shortPeriod(prev.period)}`);
    }
    const sparkColor = kpiCls === 'kg' ? 'var(--c4)' : kpiCls === 'kw' ? 'var(--c3)' : 'var(--c1)';
    const valStr = fmtUnitVal(m.display.value, m.meta);
    return `<div ${measureAttrs(m, `kpi ${kpiCls}`.trim())}>
      <div>
        <div class="kt-row"><div class="kt">${t(m.meta.q, m.meta.qEn)}</div><span class="wmeta">${windowText(m)} <span class="wn">· n=<span data-shown-n>${m.display.n}</span></span></span></div>
        <div class="kv"><span class="v" data-shown-val>${esc(valStr)}</span></div>
        <div class="delta ${deltaCls}">${deltaTxt} <span class="unit-pill">${t(m.meta.unitLabel, m.meta.unitLabelEn)}</span><span class="good-pill">${t(m.meta.goodLabel, m.meta.goodLabelEn)}</span></div>
      </div>
      ${renderSparkSvg(pts, m.meta, curWeek, sparkColor)}
    </div>`;
  }).join('');

  const cliRole = byId.get('sessions-per-cli-role-week');
  const cliSess = byId.get('sessions-per-week');
  const cliRolePeriods = cliSess.periods.filter(p => (cliSess.periodMap.get(p) ?? []).some(r => r.value !== null)).slice(-6);
  const clis = [...new Set(cliSess.latestRows.map(r => r.id.slice('sessions-per-week.'.length)))].filter(Boolean);
  const leftChart = cliRolePeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(cliRolePeriods, clis, (p, c) => cliSess.periodMap.get(p)?.find(r => r.id === `sessions-per-week.${c}`)?.value ?? 0, cliSess.meta, curWeek, { unitFmt: v => String(Math.round(v)) })
      + `<div class="legend" style="margin-top:6px;padding-top:8px">${clis.map((c, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(c)}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} tuần để vẽ xu hướng (mới có ${cliRolePeriods.length} tuần)`, `Needs ${TREND_MIN_PERIODS} weeks to draw a trend (only ${cliRolePeriods.length} so far)`)}</span></div>`;
  const roles = [...new Set(cliRole.latestRows.map(r => r.id.split('.').pop()))].filter(Boolean);
  const matrixClis = [...new Set(cliRole.latestRows.map(r => r.id.slice('sessions-per-cli-role-week.'.length).split('.')[0]))].filter(Boolean);
  const matrixRows = matrixClis.map(cli => {
    const cells = roles.map(role => {
      const v = cliRole.latestRows.find(r => r.id === `sessions-per-cli-role-week.${cli}.${role}`)?.value ?? 0;
      return `<td${v === 0 ? ' class="z"' : ''}>${v}</td>`;
    }).join('');
    const tot = roles.reduce((s, role) => s + (cliRole.latestRows.find(r => r.id === `sessions-per-cli-role-week.${cli}.${role}`)?.value ?? 0), 0);
    return `<tr><td>${esc(cli)}</td>${cells}<td><b>${tot}</b></td></tr>`;
  }).join('');
  const matrix = matrixClis.length
    ? `<div class="tbl-wrap"><table class="crm" aria-label="Session theo CLI và role"><thead><tr><th>CLI (${esc(shortPeriod(cliRole.latestPeriod, cliRole.isRunning))})</th>${roles.map(r => `<th>${esc(r)}</th>`).join('')}<th>${t('Tổng', 'Total')}</th></tr></thead><tbody>${matrixRows}</tbody></table></div>`
    : `<div class="note">${t('Chưa có dữ liệu CLI x role.', 'No CLI x role data yet.')}</div>`;
  const cliRolePanel = `<div ${measureAttrs(cliRole, 'panel')}>${renderPanelHead(cliRole, '', { range: true })}<div class="two"><div>${leftChart}</div><div>${matrix}</div></div></div>`;

  const attn = [];
  const unread = byId.get('knowledge-notes-unread-90d');
  if (unread.display.value && unread.display.n) {
    const pct = ((unread.display.value / unread.display.n) * 100).toFixed(1);
    attn.push({ dot: 'red', title: t('Tồn đọng note chưa đọc cao:', 'High unread-note backlog:'), text: `${unread.display.value} ${t(`trên ${unread.display.n} note đang hoạt động (${pct}%) chưa được đọc lần nào trong 90 ngày qua.`, `of ${unread.display.n} active notes (${pct}%) were never read in the last 90 days.`)}`, tag: 'Bank memory' });
  }
  const cfail = byId.get('curate-failed-run-share');
  if (cfail.display.value !== null && cfail.display.value > 0) {
    attn.push({ dot: 'amber', title: t('Tỉ lệ run curate thất bại:', 'Curate run failure share:'), text: t(`${(cfail.display.value * 100).toFixed(1)}% thất bại trên ${cfail.display.n} run.`, `${(cfail.display.value * 100).toFixed(1)}% failed of ${cfail.display.n} runs.`), tag: 'Curate' });
  }
  const sc = byId.get('session-start-chars');
  const warnChars = CONTEXT_WARN_CHARS();
  if (sc.display.value !== null && sc.display.value > warnChars) {
    attn.push({ dot: 'amber', title: t(`Context đầu session vượt ${Math.round(warnChars / 1000)}k:`, `Session-start context over ${Math.round(warnChars / 1000)}k:`), text: t(`Scope lớn nhất ở mức ${formatVal(sc.display.value, sc.meta)} ký tự.`, `Largest scope at ${formatVal(sc.display.value, sc.meta)} chars.`), tag: 'Bank memory' });
  }
  const attnBox = `<div class="box"><h2>${t('Cần chú ý', 'Needs attention')}</h2><div class="attn">${attn.length ? attn.map(a => `<div class="attn-item"><span class="dot ${a.dot}"></span><div><b>${a.title}</b> ${a.text}</div><span class="meta-tag">${esc(a.tag)}</span></div>`).join('') : `<div class="note">${t('Không có cảnh báo nào ở ảnh chụp hiện tại.', 'No warnings in the current snapshot.')}</div>`}</div></div>`;

  const cbm = byId.get('cost-by-model');
  const cbmPeriods = cbm.periods.filter(p => (cbm.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const topModels = [...cbm.latestRows].filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 4).map(r => r.id.slice('cost-by-model.'.length));
  const cbmBody = cbmPeriods.length >= TREND_MIN_PERIODS && topModels.length
    ? renderStackedBarSvg(cbmPeriods, [...topModels, 'other'], (p, mKey) => {
      const rs = cbm.periodMap.get(p) ?? [];
      if (mKey === 'other') return rs.filter(r => !topModels.includes(r.id.slice('cost-by-model.'.length))).reduce((s, r) => s + (r.value ?? 0), 0);
      return rs.find(r => r.id === `cost-by-model.${mKey}`)?.value ?? 0;
    }, cbm.meta, curWeek, { unitFmt: v => `$${v >= 10 ? Math.round(v) : v.toFixed(1)}` })
      + `<div class="legend">${[...topModels, 'other'].map((m, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${m === 'other' ? t('khác', 'other') : esc(m.split('/').pop())}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} tuần để vẽ xu hướng (mới có ${cbmPeriods.length} tuần)`, `Needs ${TREND_MIN_PERIODS} weeks to draw a trend (only ${cbmPeriods.length} so far)`)}</span></div>`;
  const cbmPanel = `<div ${measureAttrs(cbm, 'panel')}>${renderPanelHead(cbm, '', { range: true })}${cbmBody}</div>`;

  const rmc = byId.get('role-model-cost-week');
  const rmcPrefix = 'role-model-cost-week.';
  const parseRmcCost = r => {
    if (!r.id.startsWith(rmcPrefix)) return null;
    const rest = r.id.slice(rmcPrefix.length);
    if (rest.startsWith('coverage.') || rest.startsWith('item.')) return null;
    const i1 = rest.indexOf('.');
    const i2 = i1 > 0 ? rest.indexOf('.', i1 + 1) : -1;
    if (i1 < 0 || i2 < 0) return null;
    return { cli: rest.slice(0, i1), group: rest.slice(i1 + 1, i2), model: rest.slice(i2 + 1), value: r.value, n: r.n ?? 0 };
  };
  const parseRmcItem = r => {
    if (!r.id.startsWith(`${rmcPrefix}item.`)) return null;
    const rest = r.id.slice(`${rmcPrefix}item.`.length);
    const i1 = rest.indexOf('.');
    const i2 = i1 > 0 ? rest.indexOf('.', i1 + 1) : -1;
    if (i1 < 0 || i2 < 0) return null;
    return { cli: rest.slice(0, i1), group: rest.slice(i1 + 1, i2), item: rest.slice(i2 + 1), value: r.value ?? 0, n: r.n ?? 0 };
  };
  const fmtUsdCell = v => (v === null || v === undefined || !Number.isFinite(v) ? '-' : `$${v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)}`);
  const rmcCostRows = rmc.latestRows.map(parseRmcCost).filter(Boolean);
  const rmcItemRows = rmc.latestRows.map(parseRmcItem).filter(Boolean);
  const rmcPeriods = rmc.periods.filter(p => (rmc.periodMap.get(p) ?? []).some(r => parseRmcCost(r)?.value > 0)).slice(-6);
  const groupTotals = new Map();
  for (const c of rmcCostRows) if (c.value > 0) groupTotals.set(c.group, (groupTotals.get(c.group) ?? 0) + c.value);
  const topGroups = [...groupTotals].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([g]) => g);
  const trendGroups = groupTotals.size > 5 ? [...topGroups, 'other'] : topGroups;
  const rmcTrend = rmcPeriods.length >= TREND_MIN_PERIODS && topGroups.length
    ? renderStackedBarSvg(rmcPeriods, trendGroups, (p, gKey) => {
      const rs = (rmc.periodMap.get(p) ?? []).map(parseRmcCost).filter(Boolean);
      if (gKey === 'other') return rs.filter(r => !topGroups.includes(r.group)).reduce((s, r) => s + (r.value ?? 0), 0);
      return rs.filter(r => r.group === gKey).reduce((s, r) => s + (r.value ?? 0), 0);
    }, rmc.meta, curWeek, { unitFmt: v => `$${v >= 10 ? Math.round(v) : v.toFixed(1)}` })
      + `<div class="legend" style="margin-top:6px;padding-top:8px">${trendGroups.map((g, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${g === 'other' ? t('khác', 'other') : esc(g)}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} tuần để vẽ xu hướng (mới có ${rmcPeriods.length} tuần)`, `Needs ${TREND_MIN_PERIODS} weeks to draw a trend (only ${rmcPeriods.length} so far)`)}</span></div>`;

  const rmcTables = ['claude-code', 'opencode', 'agy'].map(cli => {
    const mine = rmcCostRows.filter(c => c.cli === cli);
    if (!mine.length) return '';
    const modelTotals = new Map();
    const rowGroupTotals = new Map();
    for (const c of mine) {
      modelTotals.set(c.model, (modelTotals.get(c.model) ?? 0) + (c.value ?? 0));
      rowGroupTotals.set(c.group, (rowGroupTotals.get(c.group) ?? 0) + (c.value ?? 0));
    }
    const models = [...modelTotals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m]) => m);
    const groups = [...rowGroupTotals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g);
    const bodyRows = groups.map(g => {
      const gRows = mine.filter(c => c.group === g);
      const cells = models.map(mod => {
        const hit = gRows.find(c => c.model === mod);
        if (!hit) return '<td class="z">-</td>';
        const per = hit.n > 0 && hit.value !== null ? fmtUsdCell(hit.value / hit.n) : '-';
        return `<td>${hit.n} · ${fmtUsdCell(hit.value)} <span class="wn">(${per})</span></td>`;
      }).join('');
      const totN = gRows.reduce((s, c) => s + c.n, 0);
      const knownCost = gRows.filter(c => c.value !== null);
      const totCost = knownCost.length ? knownCost.reduce((s, c) => s + c.value, 0) : null;
      const avgCost = totN > 0 && totCost !== null ? fmtUsdCell(totCost / totN) : '-';
      const items = rmcItemRows.filter(it => it.cli === cli && it.group === g).sort((a, b) => b.value - a.value).map(it => it.item);
      const itemTxt = items.length ? (g === 'user' ? items.map(x => `user acting as lead on ${x}`).join(', ') : items.join(', ')) : '-';
      const groupLabel = g === 'user' ? `${cli} (user)` : g;
      return `<tr><td>${esc(groupLabel)}</td>${cells}<td><b>${totN} · ${fmtUsdCell(totCost)}</b></td><td><b>${avgCost}</b></td><td style="text-align:left">${esc(itemTxt)}</td></tr>`;
    }).join('');
    const roleCov = rmc.latestRows.find(r => r.id === `${rmcPrefix}coverage.role.${cli}`);
    const itemCov = rmc.latestRows.find(r => r.id === `${rmcPrefix}coverage.item.${cli}`);
    const fmtCov = r => (r && r.value !== null ? `${(r.value * 100).toFixed(1)}% (${Math.round(r.value * r.n)}/${r.n})` : '-');
    const covRow = `<tr class="tot-row"><td>${t('Độ phủ (root)', 'Coverage (root)')}</td><td colspan="${models.length + 3}" style="text-align:left">${t('Role đã đăng ký', 'Registered role')}: <b>${fmtCov(roleCov)}</b> · ${t('Có item', 'With item')}: <b>${fmtCov(itemCov)}</b></td></tr>`;
    return `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="${esc(cli)} role x model"><thead><tr><th>${esc(cli)} (${esc(shortPeriod(rmc.latestPeriod, rmc.isRunning))})</th>${models.map(m => `<th title="${esc(m)}">${esc(m.split('/').pop())}</th>`).join('')}<th>${t('Tổng', 'Total')}</th><th title="${t('Với dòng subagent, tính theo mỗi parent session', 'For subagent rows, cost per parent session')}">$/session</th><th style="text-align:left">${t('Item', 'Item')}</th></tr></thead><tbody>${bodyRows}${covRow}</tbody></table></div>`;
  }).filter(Boolean).join('');
  const rmcNote = `<div class="note">${t('Với dòng subagent, $/session tính theo mỗi parent session.', 'For subagent rows, $/session is per parent session.')}</div>`;
  const rmcBody = rmcTables
    ? `${rmcTrend}${rmcTables}${rmcNote}`
    : `<div class="note">${t('Chưa có dữ liệu role x model.', 'No role x model data yet.')}</div>`;
  const rmcPanel = `<div ${measureAttrs(rmc, 'panel')}>${renderPanelHead(rmc, '', { range: true })}${rmcBody}</div>`;

  const fmtTokKM = v => {
    if (v === null || v === undefined || !Number.isFinite(v)) return '-';
    if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
    if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
    return String(Math.round(v));
  };
  const tbr = byId.get('tokens-by-role-week');
  const tbrPrefix = 'tokens-by-role-week.';
  const tbrRoleRows = [];
  const tbrItems = new Map();
  for (const r of tbr.latestRows) {
    if (!r.id.startsWith(tbrPrefix)) continue;
    const rest = r.id.slice(tbrPrefix.length);
    if (rest.startsWith('item.')) {
      const itemRest = rest.slice('item.'.length);
      const dot = itemRest.lastIndexOf('.');
      if (dot < 0) continue;
      const item = itemRest.slice(0, dot);
      const col = itemRest.slice(dot + 1);
      const entry = tbrItems.get(item) ?? { item, lead: null, implementer: null, reviewer: null, total: null };
      entry[col] = r.value;
      tbrItems.set(item, entry);
    } else {
      const dot = rest.indexOf('.');
      if (dot < 0) continue;
      tbrRoleRows.push({ cli: rest.slice(0, dot), group: rest.slice(dot + 1), value: r.value, n: r.n ?? 0 });
    }
  }
  const tbrPeriod = esc(shortPeriod(tbr.latestPeriod, tbr.isRunning));
  const tbrRoleTbl = tbrRoleRows.length
    ? `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="fresh tokens by role"><thead><tr><th>CLI (${tbrPeriod})</th><th>role</th><th>${t('Token mới (fresh tokens)', 'Fresh tokens')}</th><th>n</th></tr></thead><tbody>${tbrRoleRows.map(r => `<tr><td>${esc(r.cli)}</td><td>${esc(r.group)}</td><td>${esc(fmtTokKM(r.value))}</td><td>${r.n}</td></tr>`).join('')}</tbody></table></div>`
    : '';
  const tbrItemList = [...tbrItems.values()].sort((a, b) => (b.total ?? 0) - (a.total ?? 0) || a.item.localeCompare(b.item));
  const tbrItemTbl = tbrItemList.length
    ? `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="fresh tokens by item"><thead><tr><th>${t('Item', 'Item')} (${tbrPeriod})</th><th>lead</th><th>implementer</th><th>reviewer</th><th>${t('Tổng', 'Total')}</th></tr></thead><tbody>${tbrItemList.map(g => `<tr><td style="text-align:left">${esc(g.item)}</td><td>${esc(fmtTokKM(g.lead))}</td><td>${esc(fmtTokKM(g.implementer))}</td><td>${esc(fmtTokKM(g.reviewer))}</td><td><b>${esc(fmtTokKM(g.total))}</b></td></tr>`).join('')}</tbody></table></div>`
    : '';
  const tbrBody = (tbrRoleTbl || tbrItemTbl)
    ? `${tbrRoleTbl}${tbrItemTbl}`
    : `<div class="note">${t('Chưa có dữ liệu token theo role.', 'No fresh tokens by role data yet.')}</div>`;
  const tbrPanel = renderSnapPanel(tbr, tbrBody);

  const cbp = byId.get('cost-by-project');
  const projRows = [...cbp.latestRows].filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 6);
  const projSum = projRows.reduce((s, r) => s + r.value, 0) || 1;
  const projMax = projRows[0]?.value || 1;
  const cbpPanel = `<div ${measureAttrs(cbp, 'panel')}>${renderPanelHead(cbp)}
    ${renderHBars(projRows.map((r, i) => ({
      label: esc(r.id.slice('cost-by-project.'.length)),
      pct: (r.value / projMax) * 100,
      color: PALETTE[i % PALETTE.length],
      val: `$${formatVal(r.value, cbp.meta)}`,
      sub: `${((r.value / projSum) * 100).toFixed(1)}%`,
    })))}
    <div class="note">${t(`Tổng chi phí trên ${projRows.length} project: `, `Total cost across ${projRows.length} projects: `)}<b>$${formatVal(projSum, cbp.meta)}</b>${t('.', '.')}</div>
  </div>`;

  const cbc = byId.get('cost-by-cli');
  const cbcPeriods = cbc.periods.filter(p => (cbc.periodMap.get(p) ?? []).some(r => r.value !== null && r.value > 0)).slice(-6);
  const cbcClis = ['claude-code', 'opencode', 'agy'];
  const cbcBody = cbcPeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(cbcPeriods, cbcClis, (p, cli) => cbc.periodMap.get(p)?.find(r => r.id === `cost-by-cli.${cli}`)?.value ?? 0, cbc.meta, curWeek, { unitFmt: v => `$${v >= 10 ? Math.round(v) : v.toFixed(1)}` })
      + `<div class="legend">${cbcClis.map((c, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(c)}</span>`).join('')}</div>`
    : `<div class="note"><span class="early-badge">${t(`Cần ${TREND_MIN_PERIODS} tuần để vẽ xu hướng (mới có ${cbcPeriods.length} tuần)`, `Needs ${TREND_MIN_PERIODS} weeks to draw a trend (only ${cbcPeriods.length} so far)`)}</span></div>`;
  const cbcPanel = `<div ${measureAttrs(cbc, 'panel')}>${renderPanelHead(cbc, '', { range: true })}${cbcBody}</div>`;

  return `<section class="tab" id="overview">
    <div class="thead"><div><h2 class="tt">${t('Tổng quan', 'Overview')}</h2><p class="tq">${t('Nhịp tuần của chi phí, số session, tỉ lệ hit cache, curate, guard và tốc độ tích lũy knowledge trong bank.', 'Weekly pulse of cost, session counts, cache hit share, curate, guards and knowledge accumulation in the bank.')}</p></div><div class="tm"><span class="chip">${t('6 KPI · 6 phân rã', '6 KPIs · 6 breakdowns')}</span></div></div>
    <div class="kpis">${kpis}</div>
    ${cliRolePanel}
    ${attnBox}
    <div class="two">${cbmPanel}${cbpPanel}</div>
    ${cbcPanel}
    ${rmcPanel}
    ${tbrPanel}
  </section>`;
}

function renderFunnelCard({ title, nRuns, unitPill, goodPill, steps, footerHtml }) {
  const rows = steps.map(s => `<div class="fst">
    <span class="flab">${s.label}</span>
    <div class="ftrack"><div class="fbar" style="width:${s.pct.toFixed(1)}%;background:${s.color}"></div></div>
    <span class="fval"><b>${s.count.toLocaleString('en-US')}</b> · ${s.pct.toFixed(1)}%</span>
  </div>`).join('');
  return `<div class="panel">
    <div class="phead"><h3>${title}</h3><span class="wmeta">${t('Toàn bộ', 'All time')} <span class="wn">· n=${nRuns} run</span></span></div>
    <div class="hint"><span class="unit-pill">${unitPill}</span><span class="good-pill">${goodPill}</span></div>
    <div class="fun">${rows}</div>
    ${footerHtml}
  </div>`;
}

export function renderCurateTab(views, curWeek, curate) {
  const byId = new Map(views.map(v => [v.id, v]));
  const fail = byId.get('curate-failed-run-share');
  const failPct = (fail.display.value ?? 0) * 100;
  const failClasses = fail.latestRows.filter(r => r.id.includes('.class.') && r.value > 0);
  const failSegs = [
    ...failClasses.map((r, i) => ({ pct: r.value * 100, color: PALETTE[(i + 2) % PALETTE.length], label: `${(r.value * 100).toFixed(0)}%` })),
    { pct: Math.max(0, 100 - failPct), color: 'var(--c4)', label: `${(100 - failPct).toFixed(0)}% ok` },
  ];
  const failLeg = failClasses.map((r, i) => ({ color: PALETTE[(i + 2) % PALETTE.length], label: esc(r.id.split('.class.')[1]), val: `${(r.value * 100).toFixed(1)}%` }));
  const failPanel = renderSnapPanel(fail, renderSBar(failSegs, failLeg));

  const dropPanel = renderSnapPanel(byId.get('curate-dropped-items-per-run'));
  const omisPanel = renderSnapPanel(byId.get('curate-omissions-per-run'));
  const fixPrsPanel = renderTrendOrTile(byId.get('curate-fix-prs-per-month'), curWeek, { kind: 'bar' });

  const dur = byId.get('curate-duration-and-manual-share');
  const manRow = dur.latestRows.find(r => r.id.endsWith('.manual-share'));
  const manPct = (manRow?.value ?? 0) * 100;
  const durBody = manRow && manRow.value !== null ? renderSBar([{ pct: manPct, color: 'var(--c2)', label: t(`${manPct.toFixed(0)}% chạy tay`, `${manPct.toFixed(0)}% manual`) }, { pct: 100 - manPct, color: 'var(--c1)', label: t(`${(100 - manPct).toFixed(0)}% tự động`, `${(100 - manPct).toFixed(0)}% automated`) }], []) : '';
  const durPanel = renderTrendOrTile(dur, curWeek, { kind: 'line', extraBody: durBody });

  const usdBurnedPanel = renderTrendOrTile(byId.get('curate-usd-burned'), curWeek, { kind: 'bar' });
  const retryRoles = [...curate.retryByRole.entries()].map(([role, count]) => ({
    role,
    count,
    cost: curate.retryCostByRole.get(role) ?? 0,
  })).sort((a, b) => (b.cost - a.cost) || (b.count - a.count));
  const retryMax = Math.max(...retryRoles.map(r => r.cost || r.count), 1e-6);
  const retryShare = curate.totalRoleCost > 0 ? ((curate.retryCost / curate.totalRoleCost) * 100).toFixed(1) : '0.0';
  const retryPanel = `<div class="panel">
    <div class="phead"><h3>${t('Tiền lãng phí do retry (chạy lại) rơi vào role nào?', 'Which roles burn retry (re-run) money?')}</h3><span class="wmeta">${t('Toàn bộ', 'All time')} <span class="wn">· n=${curate.roleCalls} ${t('lần gọi', 'calls')}</span></span></div>
    <div class="hint"><span class="unit-pill">${t('USD & số lần retry (attempt > 1)', 'USD & retry counts (attempt > 1)')}</span><span class="good-pill">${t('tốt = giảm', 'good = down')}</span></div>
    <div class="snap-big"><span class="num" style="color:var(--c3)">$${curate.retryCost.toFixed(2)}</span><span class="den">${t(`${retryShare}% của $${curate.totalRoleCost.toFixed(2)} tổng chi phí role`, `${retryShare}% of $${curate.totalRoleCost.toFixed(2)} total role cost`)} · <b>${curate.retryCalls}/${curate.roleCalls}</b> ${t('lần gọi là retry', 'calls were retries')}</span></div>
    ${retryRoles.length ? renderHBars(retryRoles.map((r, i) => ({
      label: esc(r.role),
      pct: ((r.cost || r.count) / retryMax) * 100,
      color: PALETTE[(i + 3) % PALETTE.length],
      val: `$${r.cost.toFixed(2)}`,
      sub: t(`${r.count} lần retry`, `${r.count} retries`),
    }))) : `<div class="empty-box"><b>${t('Chưa có lần retry nào', 'No retries yet')}</b> ${t('trong', 'in')} <code>roles.jsonl</code>.</div>`}
    <div class="note">${t('Đọc từ', 'Read from')} <code>roles.jsonl</code> (<code>attempt &gt; 1</code>)${t(' - cho thấy phần chi phí bị đốt do phải chạy lại từng role.', ' - shows the cost burned by re-running each role.')}</div>
  </div>`;

  const roleCost = byId.get('curate-role-cost-and-timeouts');
  const roleCostRows = roleCost.latestRows.filter(r => r.id.includes('.avg-cost.') && r.value !== null);
  const roleCostMax = Math.max(...roleCostRows.map(r => r.value), 1e-6);
  const roleCostPanel = renderSnapPanel(roleCost, roleCostRows.length ? renderHBars(roleCostRows.map((r, i) => {
    const role = r.id.split('.avg-cost.')[1];
    const failR = roleCost.latestRows.find(x => x.id === `${roleCost.id}.fail-share.${role}`);
    return { label: esc(role), pct: (r.value / roleCostMax) * 100, color: PALETTE[i % PALETTE.length], val: `$${r.value.toFixed(2)}`, sub: failR ? `${(failR.value * 100).toFixed(1)}% fail` : '' };
  })) : `<div class="note">${t('Chưa có dữ liệu role curate.', 'No curate role data yet.')}</div>`);

  const usdPerKeptPanel = renderSnapPanel(byId.get('curate-usd-per-kept-item'));

  const notesAccepted = curate.notesNew + curate.notesUpdated;
  const notesDrafted = notesAccepted + curate.notesSkip;
  const kBase = Math.max(curate.claimsFact, notesDrafted, 1);
  const knowledgeFunnel = renderFunnelCard({
    title: t('Luồng knowledge (note): rút ra -> nháp -> chấp nhận', 'Knowledge (note) funnel: extracted -> drafted -> accepted'),
    nRuns: curate.totalRuns,
    unitPill: t('Phễu fact claim -> note nháp -> note ghi vào bank', 'Fact claim -> draft note -> bank note funnel'),
    goodPill: t('tốt = tỉ lệ giữ ổn định', 'good = stable keep share'),
    steps: [
      { label: t('1. Claim rút ra (fact)', '1. Claims extracted (fact)'), count: curate.claimsFact, pct: (curate.claimsFact / kBase) * 100, color: 'var(--c1c)' },
      { label: t('2. Bản nháp (drafted)', '2. Drafted'), count: notesDrafted, pct: (notesDrafted / kBase) * 100, color: 'var(--c1b)' },
      { label: t('3. Chấp nhận (ghi bank)', '3. Accepted (written to bank)'), count: notesAccepted, pct: (notesAccepted / kBase) * 100, color: 'var(--c1)' },
    ],
    footerHtml: `<div class="note">${t(`Trong ${notesAccepted} note ghi vào bank: `, `Of ${notesAccepted} notes written to the bank: `)}<b>${curate.notesNew} ${t('tạo mới', 'new')}</b>, <b>${curate.notesUpdated} ${t('cập nhật', 'updated')}</b>. ${t(`${curate.notesSkip} nháp bị bỏ qua.`, `${curate.notesSkip} drafts skipped.`)}</div>`,
  });

  const sBase = Math.max(curate.claimsLesson, curate.draftsTotal, 1);
  const skillMax = Math.max(curate.appliedSkill, curate.appliedRule, 1);
  const skillRuleFunnel = renderFunnelCard({
    title: t('Luồng skill & rule: rút ra -> nháp -> chấp nhận', 'Skill & rule funnel: extracted -> drafted -> accepted'),
    nRuns: curate.totalRuns,
    unitPill: t('Phễu lesson claim -> nháp -> owner chấp nhận', 'Lesson claim -> draft -> owner-accepted funnel'),
    goodPill: t('tốt = tỉ lệ chấp nhận tăng', 'good = rising accept share'),
    steps: [
      { label: t('1. Claim rút ra (lesson)', '1. Claims extracted (lesson)'), count: curate.claimsLesson, pct: (curate.claimsLesson / sBase) * 100, color: 'var(--c2b)' },
      { label: t('2. Bản nháp (drafted)', '2. Drafted'), count: curate.draftsTotal, pct: (curate.draftsTotal / sBase) * 100, color: 'var(--c2)' },
      { label: t('3. Chấp nhận (accepted)', '3. Accepted'), count: curate.appliedCount, pct: (curate.appliedCount / sBase) * 100, color: 'var(--c4)' },
    ],
    footerHtml: `<h4>${t('Tách theo loại đã chấp nhận', 'Accepted by kind')}</h4>${renderHBars([
      { label: 'skill', pct: (curate.appliedSkill / skillMax) * 100, color: 'var(--c1)', val: String(curate.appliedSkill), sub: curate.draftsSkill ? t(`từ ${curate.draftsSkill} nháp (${Math.round((curate.appliedSkill / curate.draftsSkill) * 100)}%)`, `from ${curate.draftsSkill} drafts (${Math.round((curate.appliedSkill / curate.draftsSkill) * 100)}%)`) : '' },
      { label: 'rule', pct: (curate.appliedRule / skillMax) * 100, color: 'var(--c2)', val: String(curate.appliedRule), sub: curate.draftsRule ? t(`từ ${curate.draftsRule} nháp (${Math.round((curate.appliedRule / curate.draftsRule) * 100)}%)`, `from ${curate.draftsRule} drafts (${Math.round((curate.appliedRule / curate.draftsRule) * 100)}%)`) : '' },
    ])}`,
  });

  const sc = curate.scopeCounts;
  const totProj = sc.note.project + sc.skill.project + sc.rule.project;
  const totGlob = sc.note.global + sc.skill.global + sc.rule.global;
  const totScope = totProj + totGlob;
  const scopeRows = [
    { label: 'Note', ...sc.note },
    { label: 'Skill', ...sc.skill },
    { label: 'Rule', ...sc.rule },
  ].map(r => {
    const sum = r.project + r.global;
    const pPct = sum ? (r.project / sum) * 100 : 0;
    const gPct = sum ? (r.global / sum) * 100 : 0;
    return `<div class="scope-row">
      <span class="hl"><b>${r.label}</b> (${sum})</span>
      <div class="sbar">${sum ? `<i style="width:${pPct.toFixed(1)}%;background:var(--c1)">${pPct >= 12 ? `${pPct.toFixed(0)}%` : ''}</i><i style="width:${gPct.toFixed(1)}%;background:var(--c4)">${gPct >= 12 ? `${gPct.toFixed(0)}%` : ''}</i>` : ''}</div>
      <span class="hn2"><b>${r.project}</b> project · <b>${r.global}</b> global</span>
    </div>`;
  }).join('');
  const scopePanel = `<div class="panel">
    <div class="phead"><h3>${t('Các mục đã chấp nhận thuộc scope nào: project hay global?', 'Accepted items by scope: project or global?')}</h3><span class="wmeta">${t('Toàn bộ', 'All time')} <span class="wn">· n=${totScope} ${t('mục', 'items')}</span></span></div>
    <div class="hint"><span class="unit-pill">${t('Phân bổ scope (project vs global) của note, skill và rule đã ghi vào bank', 'Scope split (project vs global) of notes, skills and rules written to the bank')}</span><span class="good-pill">${t('tốt = đúng phạm vi sử dụng', 'good = right scope of use')}</span></div>
    ${totScope ? `${renderSBar([
      { pct: (totProj / totScope) * 100, color: 'var(--c1)', label: `${((totProj / totScope) * 100).toFixed(1)}% project (${totProj})` },
      { pct: (totGlob / totScope) * 100, color: 'var(--c4)', label: `${((totGlob / totScope) * 100).toFixed(1)}% global (${totGlob})` },
    ], [])}<div class="scope-grid">${scopeRows}</div>` : `<div class="empty-box">${t('Chưa có mục nào được chấp nhận trong cache curate.', 'No accepted items in the curate cache yet.')}</div>`}
  </div>`;

  const inv = byId.get('curate-written-invalidated-share');
  const invPct = (inv.display.value ?? 0) * 100;
  const invPanel = renderSnapPanel(inv, inv.display.value !== null ? renderSBar([{ pct: invPct, color: 'var(--c3)', label: `${invPct.toFixed(1)}%` }, { pct: 100 - invPct, color: 'var(--c4)', label: t(`${(100 - invPct).toFixed(1)}% còn hiệu lực`, `${(100 - invPct).toFixed(1)}% still valid`) }], []) : '');

  const acc = byId.get('curate-accept-share');
  const accRows = acc.latestRows.filter(r => r.value !== null);
  const accPanel = renderSnapPanel(acc, accRows.length ? renderHBars(accRows.map((r, i) => ({ label: esc(r.id.slice(`${acc.id}.`.length)), pct: r.value * 100, color: PALETTE[i % PALETTE.length], val: `${(r.value * 100).toFixed(1)}%`, sub: `n=${r.n}` }))) : '');

  const accItems = byId.get('curate-accepted-items-per-run');
  const medRows = accItems.latestRows.filter(r => r.id.includes('.median.') && r.value !== null);
  const medMax = Math.max(...medRows.map(r => r.value), 1);
  const accItemsPanel = renderSnapPanel(accItems, medRows.length ? renderHBars(medRows.map((r, i) => {
    const layer = r.id.split('.median.')[1];
    const p90 = accItems.latestRows.find(x => x.id === `${accItems.id}.p90.${layer}`);
    return { label: esc(layer), pct: (r.value / medMax) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value), sub: p90 ? `p90: ${p90.value}` : '' };
  })) : '');

  const findKind = byId.get('curate-finding-share-by-kind');
  const fkRows = findKind.latestRows.filter(r => r.value !== null);
  const findKindPanel = renderSnapPanel(findKind, fkRows.length ? renderSBar(fkRows.map((r, i) => ({ pct: r.value * 100, color: PALETTE[i % PALETTE.length], label: `${(r.value * 100).toFixed(0)}%` })), fkRows.map((r, i) => ({ color: PALETTE[i % PALETTE.length], label: esc(r.id.slice(`${findKind.id}.`.length)), val: `${(r.value * 100).toFixed(1)}%` }))) : `<div class="note">${t('Chưa có dữ liệu findings.', 'No findings data yet.')}</div>`);

  const dec = byId.get('curate-decline-reasons-by-layer');
  const decShares = dec.latestRows.filter(r => r.id.includes('.declined-share.') && r.value !== null);
  const decReasons = dec.latestRows.filter(r => r.id.includes('.reason.') && r.value > 0).sort((a, b) => b.value - a.value).slice(0, 5);
  const decPanel = renderSnapPanel(dec, `${decShares.length ? renderHBars(decShares.map((r, i) => ({ label: esc(r.id.split('.declined-share.')[1]), pct: r.value * 100, color: PALETTE[(i + 2) % PALETTE.length], val: `${(r.value * 100).toFixed(0)}%`, sub: `n=${r.n}` }))) : ''}${decReasons.length ? `<div class="note">${t('Lý do phổ biến: ', 'Top reasons: ')}${decReasons.map(r => `<code>${esc(r.id.split('.reason.')[1])}</code> (${r.value})`).join(', ')}</div>` : ''}`);

  return `<section class="tab" id="curate">
    <div class="thead"><div><h2 class="tt">Curate</h2><p class="tq">${t('Pipeline tự động rút fact, lesson, rule và skill từ session để đưa vào bank - theo dõi độ ổn định, chi phí (gồm retry), phễu nội dung, scope và độ bền.', 'Automated pipeline pulling facts, lessons, rules and skills from sessions into the bank - tracking reliability, cost (incl. retries), content funnels, scope and durability.')}</p></div><div class="tm"><span class="wmeta">${t('Toàn bộ', 'All time')} <span class="wn">· n=${curate.totalRuns} run</span></span><span class="chip">${t('4 nhóm · 13 chỉ số', '4 groups · 13 measures')}</span></div></div>
    <div class="grp"><span class="num">1</span><h3>${t('Độ ổn định & chất lượng run', 'Run reliability & quality')}</h3><span class="gd">${t('Tỉ lệ fail, mục bị bỏ, lỗi bỏ sót, fix PR và thời lượng chạy', 'Fail share, dropped items, omissions, fix PRs and run duration')}</span></div>
    <div class="three">${failPanel}${dropPanel}${omisPanel}</div>
    <div class="two">${fixPrsPanel}${durPanel}</div>
    <div class="grp"><span class="num">2</span><h3>${t('Chi phí & phân bổ theo role', 'Cost & per-role breakdown')}</h3><span class="gd">${t('Chi phí tuần, tiền lãng phí do retry, chi phí/timeout theo role và giá mỗi mục giữ lại', 'Weekly cost, retry waste, per-role cost/timeout and cost per kept item')}</span></div>
    <div class="two">${usdBurnedPanel}${retryPanel}</div>
    <div class="two">${roleCostPanel}${usdPerKeptPanel}</div>
    <div class="grp"><span class="num">3</span><h3>${t('Luồng nội dung & scope', 'Content funnels & scope')}</h3><span class="gd">${t('Phễu claim -> nháp -> chấp nhận tách riêng 2 luồng và phân bổ scope project vs global', 'Claim -> draft -> accepted funnels split into two flows plus project vs global scope split')}</span></div>
    <div class="two">${knowledgeFunnel}${skillRuleFunnel}</div>
    ${scopePanel}
    <div class="grp"><span class="num">4</span><h3>${t('Kết quả, độ bền (Survives) & chất lượng nháp', 'Outcomes, survival (Survives) & draft quality')}</h3><span class="gd">${t('Note curate có sống lâu không, tỉ lệ chấp nhận, findings tự bắt và lý do từ chối', 'How long curate notes survive, accept share, self-caught findings and decline reasons')}</span></div>
    <div class="two">${invPanel}${accPanel}</div>
    <div class="three">${accItemsPanel}${findKindPanel}${decPanel}</div>
  </section>`;
}

export function renderOrchestrateTab(views, curWeek) {
  const byId = new Map(views.map(v => [v.id, v]));
  const handoffPanel = renderTrendOrTile(byId.get('orchestrate-handoff-to-merge-hours-median'), curWeek, { kind: 'line', wide: true });

  const bkl = byId.get('backlog-throughput-and-merge-time');
  const bklBody = bkl.latestRows.length ? renderHBars(bkl.latestRows.filter(r => r.value !== null).map((r, i) => ({
    label: esc(r.id.slice(`${bkl.id}.`.length)), pct: r.unit === 'hours' ? 30 : Math.min(100, (r.value / Math.max(...bkl.latestRows.map(x => x.value ?? 0), 1)) * 100),
    color: PALETTE[i % PALETTE.length], val: r.unit === 'hours' ? `${r.value.toFixed(1)}h` : String(r.value), sub: esc(r.unit),
  }))) : '';
  const bklPanel = renderTrendOrTile(bkl, curWeek, { kind: 'bar', wide: true, extraBody: bklBody });

  const roleTable = (view, head, cell) => {
    const byKey = new Map();
    for (const r of view.latestRows) {
      const [cli, role, stat] = r.id.slice(view.id.length + 1).split('.');
      const g = byKey.get(`${cli}\t${role}`) ?? { cli, role, n: r.n ?? 0 };
      g[stat ?? 'v'] = r.value;
      byKey.set(`${cli}\t${role}`, g);
    }
    if (!byKey.size) return '';
    const body = [...byKey.values()].map(g => `<tr><td>${esc(g.cli)}</td><td>${esc(g.role)}</td>${cell(g)}</tr>`).join('');
    return `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="${esc(view.id)}"><thead><tr><th>CLI (${esc(shortPeriod(view.latestPeriod, view.isRunning))})</th><th>role</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  };
  const fmtMin = v => (v === null || v === undefined || !Number.isFinite(v) ? '-' : v.toFixed(1));
  const unitMinView = byId.get('unit-minutes-by-role');
  const unitMinPanel = renderSnapPanel(unitMinView, roleTable(unitMinView, '<th>p50 min</th><th>p95 min</th><th>n</th>', g => `<td>${fmtMin(g.p50)}</td><td>${fmtMin(g.p95)}</td><td>${g.n}</td>`));
  const silentView = byId.get('silent-exits-by-role');
  const silentPanel = renderSnapPanel(silentView, roleTable(silentView, `<th>${t('im lặng', 'silent')}</th><th>${t('tổng dispatch', 'all dispatches')}</th>`, g => `<td>${g.v}</td><td>${g.n}</td>`));
  const usdRunPanel = renderSnapPanel(byId.get('orchestrate-usd-per-run'));
  const sub = byId.get('subagent-cost-share');
  const subPct = (sub.display.value ?? 0) * 100;
  const subBody = sub.display.value !== null ? renderSBar([{ pct: subPct, color: 'var(--c2)', label: `${subPct.toFixed(1)}%` }, { pct: 100 - subPct, color: 'var(--c1)', label: t(`${(100 - subPct).toFixed(1)}% session chính`, `${(100 - subPct).toFixed(1)}% main session`) }], []) : '';
  const subPanel = renderTrendOrTile(sub, curWeek, { kind: 'line', extraBody: subBody });
  const promptBytesPanel = renderSnapPanel(byId.get('orchestrate-prompt-bytes'));
  const costPerPrPanel = renderTrendOrTile(byId.get('cost-per-merged-pr'), curWeek, { kind: 'line' });

  const idleView = byId.get('idle-time-and-cache-rewrite-by-role');
  const idleRoles = new Map();
  for (const r of idleView.latestRows) {
    const rest = r.id.slice(idleView.id.length + 1);
    const dot = rest.lastIndexOf('.');
    if (dot < 0) continue;
    const role = rest.slice(0, dot), stat = rest.slice(dot + 1);
    const g = idleRoles.get(role) ?? { role, n: r.n ?? 0 };
    g[stat] = r.value;
    idleRoles.set(role, g);
  }
  const fmtUsdIdle = v => (v === null || v === undefined || !Number.isFinite(v) ? '-' : `$${v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)}`);
  const idleBody = idleRoles.size
    ? `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="idle-time-and-cache-rewrite"><thead><tr><th>Role (${esc(shortPeriod(idleView.latestPeriod, idleView.isRunning))})</th><th>${t('Phút chờ', 'Idle min')}</th><th>${t('Token rewrite', 'Rewrite tok')}</th><th>${t('Chi phí rewrite', 'Rewrite USD')}</th><th>n</th></tr></thead><tbody>${[...idleRoles.values()].map(g => `<tr><td>${esc(g.role)}</td><td>${fmtMin(g['idle-minutes'])}</td><td>${g['rewrite-tokens'] ?? '-'}</td><td>${fmtUsdIdle(g['rewrite-usd'])}</td><td>${g.n}</td></tr>`).join('')}</tbody></table></div>`
    : '';
  const idlePanel = renderSnapPanel(idleView, idleBody);

  const compView = byId.get('compactions-by-role');
  const compMax = Math.max(...compView.latestRows.map(r => r.value ?? 0), 0.01);
  const compBody = compView.latestRows.length
    ? renderHBars(compView.latestRows.map((r, i) => ({
      label: esc(r.id.slice(compView.id.length + 1)),
      pct: r.value !== null ? Math.min(100, (r.value / compMax) * 100) : 0,
      color: PALETTE[i % PALETTE.length],
      val: r.value !== null ? r.value.toFixed(2) : '-',
      sub: `n=${r.n ?? 0}`,
    })))
    : '';
  const compactionsPanel = renderSnapPanel(compView, compBody);

  const ownerTurnsPanel = renderTrendOrTile(byId.get('orchestrate-owner-turns-per-run'), curWeek, { kind: 'line' });
  const autonomyPanel = renderTrendOrTile(byId.get('autonomy-turn-class-share'), curWeek, { kind: 'bar' });
  const unwantedPanel = renderTrendOrTile(byId.get('unwanted-stop-or-workaround-share'), curWeek, { kind: 'line' });
  const runKindPanel = renderTrendOrTile(byId.get('consistency-run-kind-share'), curWeek, { kind: 'bar' });

  const verifiedPanel = renderTrendOrTile(byId.get('verified-body-complete'), curWeek, { kind: 'bar' });
  const noRework = byId.get('hq-no-rework-share-proxy');
  const nrPct = (noRework.display.value ?? 0) * 100;
  const noReworkPanel = renderSnapPanel(noRework, noRework.display.value !== null ? renderSBar([{ pct: nrPct, color: 'var(--c4)', label: `${nrPct.toFixed(1)}%` }, { pct: 100 - nrPct, color: 'var(--c3)', label: `${(100 - nrPct).toFixed(1)}%` }], []) : '');
  const fixPrsMergedPanel = renderTrendOrTile(byId.get('fix-prs-per-merged-pr'), curWeek, { kind: 'bar', wide: true });
  const revView = byId.get('review-first-pass-and-rounds');
  const revMed = revView.latestRows.find(r => r.id.endsWith('.rounds-median'))?.value;
  const revP95 = revView.latestRows.find(r => r.id.endsWith('.rounds-p95'))?.value;
  const revExtra = revMed !== undefined || revP95 !== undefined
    ? `<div class="note">${t('Số vòng review mỗi item', 'Review rounds per item')}: p50=<b>${revMed ?? '-'}</b> · p95=<b>${revP95 ?? '-'}</b></div>`
    : '';
  const reviewFirstPassPanel = renderTrendOrTile(revView, curWeek, { kind: 'line', extraBody: revExtra });
  const roleMapPanel = renderTrendOrTile(byId.get('role-map-misses-per-week'), curWeek, { kind: 'bar', wide: true });
  const riView = byId.get('role-invariants');
  const riPrefix = `${riView.id}.`;
  const riCheckedPrefix = `${riPrefix}checked.`;
  const riCheckedRows = riView.latestRows
    .filter(r => r.id.startsWith(riCheckedPrefix))
    .map(r => {
      const rest = r.id.slice(riCheckedPrefix.length);
      const dot = rest.indexOf('.');
      return { role: rest.slice(0, dot), cli: rest.slice(dot + 1), count: r.value ?? 0 };
    });
  const riViolationRows = riView.latestRows
    .filter(r => r.id.startsWith(riPrefix) && !r.id.startsWith(riCheckedPrefix))
    .map(r => {
      const rest = r.id.slice(riPrefix.length);
      const dot = rest.indexOf('.');
      const sessions = Array.isArray(r.covers?.sessions) ? r.covers.sessions : [];
      return { role: rest.slice(0, dot), invariant: rest.slice(dot + 1), count: r.value ?? 0, sessions };
    });
  const riPeriod = esc(shortPeriod(riView.latestPeriod, riView.isRunning));
  const riCheckedNote = riCheckedRows.length
    ? `<div class="note">${t('Đã kiểm tra', 'Checked')} (${riPeriod}): ${riCheckedRows.map(c => `<b>${esc(c.role)}</b>/${esc(c.cli)}: ${c.count}`).join(' · ')}</div>`
    : '';
  const riTable = riViolationRows.length
    ? `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="role-invariants"><thead><tr><th>Role (${riPeriod})</th><th>Invariant</th><th>${t('Vi phạm', 'Violations')}</th><th style="text-align:left">Sessions</th></tr></thead><tbody>${riViolationRows.map(v => `<tr><td>${esc(v.role)}</td><td><code>${esc(v.invariant)}</code></td><td><b>${v.count}</b></td><td style="text-align:left">${v.sessions.length ? v.sessions.map(s => `<code>${esc(s)}</code>`).join(' ') : '-'}</td></tr>`).join('')}</tbody></table></div>`
    : (riCheckedRows.length ? `<div class="note">${t('Không có vi phạm invariant nào trong kỳ này.', 'No invariant violations in this period.')}</div>` : '');
  const roleInvariantsPanel = renderTrendOrTile(riView, curWeek, { kind: 'bar', wide: true, extraBody: `${riCheckedNote}${riTable}` });
  const hookView = byId.get('hook-latency-by-event');
  const hookMap = new Map();
  for (const r of hookView.latestRows) {
    const rest = r.id.slice(hookView.id.length + 1);
    const dot = rest.lastIndexOf('.');
    if (dot < 0) continue;
    const ev = rest.slice(0, dot), stat = rest.slice(dot + 1);
    const g = hookMap.get(ev) ?? { ev, n: r.n ?? 0 };
    g[stat] = r.value;
    hookMap.set(ev, g);
  }
  const hookBody = hookMap.size
    ? `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="hook-latency"><thead><tr><th>Event (${esc(shortPeriod(hookView.latestPeriod, hookView.isRunning))})</th><th>p50 ms</th><th>p95 ms</th><th>n</th></tr></thead><tbody>${[...hookMap.values()].map(g => `<tr><td><code>${esc(g.ev)}</code></td><td>${g.p50 !== undefined ? Math.round(g.p50) : '-'}</td><td>${g.p95 !== undefined ? Math.round(g.p95) : '-'}</td><td>${g.n}</td></tr>`).join('')}</tbody></table></div>`
    : '';
  const hookLatencyPanel = renderSnapPanel(hookView, hookBody);
  const adapterFixPanel = renderTrendOrTile(byId.get('adapter-fix-commit-rate'), curWeek, { kind: 'line' });

  return `<section class="tab" id="orchestrate">
    <div class="thead"><div><h2 class="tt">Orchestrate</h2><p class="tq">${t('Tốc độ bàn giao PR, chi phí mỗi run, tải điều hướng của owner, mức độ tự chủ, chất lượng đầu ra và định tuyến worker.', 'PR delivery speed, cost per run, owner steering load, autonomy, output quality and worker routing.')}</p></div><div class="tm"><span class="chip">${t('5 nhóm · 22 chỉ số', '5 groups · 22 measures')}</span></div></div>
    <div class="grp"><span class="num">1</span><h3>${t('Tốc độ bàn giao & luồng backlog', 'Delivery speed & backlog flow')}</h3><span class="gd">${t('Thời gian từ handoff đến merge và thông lượng backlog mỗi tuần', 'Handoff-to-merge time and weekly backlog throughput')}</span></div>
    ${handoffPanel}${bklPanel}
    <div class="two">${unitMinPanel}${silentPanel}</div>
    <div class="grp"><span class="num">2</span><h3>${t('Chi phí', 'Cost')}</h3><span class="gd">${t('Chi phí mỗi run, mỗi PR merge, tỉ trọng subagent, thời gian chờ và compact', 'Cost per run, per merged PR, subagent share, idle waits and compactions')}</span></div>
    <div class="two">${usdRunPanel}${subPanel}</div>
    <div class="two">${costPerPrPanel}${promptBytesPanel}</div>
    <div class="two">${idlePanel}${compactionsPanel}</div>
    <div class="grp"><span class="num">3</span><h3>${t('Tải điều hướng của owner & mức độ tự chủ', 'Owner steering load & autonomy')}</h3><span class="gd">${t('Số lượt owner phải điều hướng, tỉ lệ lượt tự chủ, dừng ngoài ý muốn và cơ cấu loại run', 'Owner turns needed, autonomy share, unwanted stops and run-kind mix')}</span></div>
    <div class="two">${ownerTurnsPanel}${autonomyPanel}</div>
    <div class="two">${unwantedPanel}${runKindPanel}</div>
    <div class="grp"><span class="num">4</span><h3>${t('Chất lượng đầu ra', 'Output quality')}</h3><span class="gd">${t('PR có phần xác minh đầy đủ, duyệt review lượt đầu, merge sạch và tỉ lệ fix PR', 'PRs with complete verified bodies, first-pass review approval, clean merges and fix-PR ratio')}</span></div>
    <div class="two">${verifiedPanel}${noReworkPanel}</div>
    <div class="two">${reviewFirstPassPanel}${fixPrsMergedPanel}</div>
    <div class="grp"><span class="num">5</span><h3>${t('Định tuyến worker & độ tin cậy', 'Worker routing & reliability')}</h3><span class="gd">${t('Số lần lệch role-map, vi phạm invariant, độ trễ hook và tỉ lệ commit sửa adapter', 'Role-map misses, invariant violations, hook latency and adapter fix-commit rate')}</span></div>
    ${roleMapPanel}
    ${roleInvariantsPanel}
    <div class="two">${hookLatencyPanel}${adapterFixPanel}</div>
  </section>`;
}

export function renderBankMemoryTab(views, curWeek, curMonth) {
  const byId = new Map(views.map(v => [v.id, v]));
  const invPanel = renderTrendOrTile(byId.get('knowledge-notes-invalidated-per-week'), curWeek, { kind: 'bar' });
  const unread = byId.get('knowledge-notes-unread-90d');
  const unPct = unread.display.n ? ((unread.display.value ?? 0) / unread.display.n) * 100 : 0;
  const unreadPanel = renderSnapPanel(unread, unread.display.value !== null ? renderSBar([{ pct: unPct, color: 'var(--c3)', label: t(`${unPct.toFixed(1)}% chưa đọc`, `${unPct.toFixed(1)}% unread`) }, { pct: 100 - unPct, color: 'var(--c4)', label: t(`${(100 - unPct).toFixed(1)}% đã đọc`, `${(100 - unPct).toFixed(1)}% read`) }], []) : '');
  const readPanel = renderTrendOrTile(byId.get('knowledge-read-count'), curWeek, { kind: 'bar' });
  const defects = byId.get('knowledge-summary-defects-share');
  const defPct = (defects.display.value ?? 0) * 100;
  const defectsPanel = renderSnapPanel(defects, defects.display.value !== null ? renderSBar([{ pct: defPct, color: 'var(--c3)', label: `${defPct.toFixed(1)}%` }, { pct: 100 - defPct, color: 'var(--c4)', label: t(`${(100 - defPct).toFixed(1)}% đạt chuẩn`, `${(100 - defPct).toFixed(1)}% up to standard`) }], []) : '');

  const searchCallsPanel = renderTrendOrTile(byId.get('bank-search-calls-per-session'), curWeek, { kind: 'line' });
  const searchZeroPanel = renderTrendOrTile(byId.get('bank-search-zero-hit-share'), curWeek, { kind: 'line' });

  const startCharsPanel = renderTrendOrTile(byId.get('session-start-chars'), curWeek, { kind: 'line', threshold: CONTEXT_WARN_CHARS() });
  const comp = byId.get('session-start-composition');
  const compLayers = ['rules', 'index', 'skills'];
  const compPeriods = comp.periods.filter(p => (comp.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const compSvg = compPeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(compPeriods, compLayers, (p, layer) => {
      const rs = (comp.periodMap.get(p) ?? []).filter(r => r.id.endsWith(`.${layer}`));
      return rs.length ? Math.max(...rs.map(r => r.value ?? 0)) : 0;
    }, comp.meta, curWeek, { unitFmt: v => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)) })
      + `<div class="legend">${compLayers.map((l, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${l}</span>`).join('')}</div>`
    : null;
  const compPanel = compSvg
    ? `<div ${measureAttrs(comp, 'panel')}>${renderPanelHead(comp, '', { range: true })}${compSvg}</div>`
    : renderEarlyTile(comp, curWeek);

  const skill = byId.get('skill-miss-share');
  const neverLoaded = skill.latestRows.filter(r => r.id.includes('.never-loaded.')).map(r => r.id.split('.never-loaded.')[1]);
  const skPct = (skill.display.value ?? 0) * 100;
  const skillBody = `${skill.display.value !== null ? renderSBar([{ pct: 100 - skPct, color: 'var(--c4)', label: t(`${(100 - skPct).toFixed(0)}% đã nạp`, `${(100 - skPct).toFixed(0)}% loaded`) }, { pct: skPct, color: 'var(--c3)', label: `${skPct.toFixed(1)}%` }], []) : ''}${neverLoaded.length ? `<div class="note">${t('Skill chưa từng được nạp:', 'Skills never loaded:')}</div><div class="pill-list">${neverLoaded.slice(0, 8).map(s => `<span>${esc(s)}</span>`).join('')}${neverLoaded.length > 8 ? `<span>${t(`+${neverLoaded.length - 8} khác`, `+${neverLoaded.length - 8} more`)}</span>` : ''}</div>` : ''}`;
  const skillPanel = renderTrendOrTile(skill, curWeek, { kind: 'line', wide: true, extraBody: skillBody });

  const fmtTok = v => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
  const cleanupAct = byId.get('cleanup-actions-per-month');
  const CLEAN_TYPE_META = [
    { key: 'merge', label: t('Gộp / khử trùng (merge)', 'Merge / sanitize'), color: 'var(--c1)' },
    { key: 'compress', label: t('Nén gọn (compress)', 'Compress'), color: 'var(--c1b)' },
    { key: 'demote', label: t('Hạ rule -> skill (demote)', 'Demote rule -> skill'), color: 'var(--c2)' },
    { key: 'promote', label: t('Lên framework (skill/agent)', 'Promote to framework (skill/agent)'), color: 'var(--c4)' },
    { key: 'remove', label: t('Xóa bỏ (remove)', 'Remove'), color: 'var(--c3)' },
  ];
  let cleanupActPanel;
  if (cleanupAct.empty || cleanupAct.skipped) {
    cleanupActPanel = renderEarlyTile(cleanupAct, curWeek);
  } else if ((cleanupAct.display.value ?? 0) === 0 && cleanupAct.display.n === 0) {
    cleanupActPanel = renderSnapPanel(
      cleanupAct,
      `<div class="empty-box"><b>${t('Chưa có sự kiện dọn dẹp nào (n=0):', 'No cleanup events yet (n=0):')}</b> ${t('ledger sự kiện bảo trì bắt đầu ghi từ 2026-11-27.', 'the maintenance-event ledger starts recording on 2026-11-27.')}</div>`,
    );
  } else {
    const bySuffix = new Map(cleanupAct.latestRows.map(r => [r.id.slice(cleanupAct.id.length + 1), r]));
    const rows = CLEAN_TYPE_META.map(t => ({
      ...t,
      count: bySuffix.get(`clean-${t.key}-count`)?.value ?? 0,
      tokens: bySuffix.get(`clean-${t.key}-tokens`)?.value ?? 0,
    }));
    const maxCnt = Math.max(...rows.map(r => r.count), 1);
    const bars = renderHBars(rows.map(r => ({
      label: r.label,
      pct: (r.count / maxCnt) * 100,
      color: r.color,
      val: String(r.count),
      sub: r.tokens > 0 ? `-${fmtTok(r.tokens)} tok` : (r.tokens < 0 ? `+${fmtTok(Math.abs(r.tokens))} tok` : '0 tok'),
    })));
    const monthNote = cleanupAct.allSeries.length
      ? `<div class="note">${t('Theo tháng:', 'By month:')} ${cleanupAct.allSeries.slice(-6).map(s => `${esc(shortPeriod(s.period, s.period === cleanupAct.latestPeriod && cleanupAct.isRunning))}: <b>${s.value ?? 0}</b>`).join(' · ')}</div>`
      : '';
    cleanupActPanel = `<div ${measureAttrs(cleanupAct, 'panel')}>${renderPanelHead(cleanupAct)}${bars}${monthNote}</div>`;
  }

  const cleanupBatch = byId.get('cleanup-tokens-saved-per-batch');
  const batchRows = cleanupBatch.latestRows.filter(r => r.id.includes('.batch-')).sort((a, b) => (a.id < b.id ? 1 : -1));
  const maxBatchTok = Math.max(...batchRows.map(r => Math.abs(r.value ?? 0)), 1);
  const batchBars = batchRows.length
    ? renderHBars(batchRows.map(r => ({
      label: esc(r.id.split('.batch-')[1]),
      pct: (Math.abs(r.value ?? 0) / maxBatchTok) * 100,
      color: 'var(--c4)',
      val: `${(r.value ?? 0) >= 0 ? '-' : '+'}${fmtTok(Math.abs(r.value ?? 0))}`,
      sub: t(`${r.n ?? 0} mục`, `${r.n ?? 0} items`),
    })))
    : `<div class="empty-box">${t('Chưa có đợt dọn dẹp nào được ghi nhận.', 'No cleanup batches recorded yet.')}</div>`;
  const meanBatch = cleanupBatch.latestRows.find(r => r.id === `${cleanupBatch.id}.tokens-per-batch`);
  const batchNote = meanBatch && Number.isFinite(meanBatch.value)
    ? `<div class="note">${t('Trung bình', 'On average')} <b>-${fmtTok(meanBatch.value)} tok</b>${t(' mỗi đợt', ' per batch')}</div>`
    : '';
  const cleanupBatchPanel = renderSnapPanel(cleanupBatch, `${batchBars}${batchNote}`);

  const guardInjPanel = renderTrendOrTile(byId.get('guard-inject-fires-per-session'), curWeek, { kind: 'line' });
  const guardTop = byId.get('guard-pass-fail-and-top-5');
  const top5Rows = guardTop.latestRows.filter(r => r.id.includes('.top.')).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 5);
  const top5Max = Math.max(...top5Rows.map(r => r.value ?? 0), 1);
  const guardTopPanel = renderSnapPanel(guardTop, top5Rows.length ? renderHBars(top5Rows.map((r, i) => ({ label: esc(r.id.split('.top.')[1]), pct: ((r.value ?? 0) / top5Max) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value ?? 0), sub: esc(r.unit) }))) : '');

  const correctsPanel = renderTrendOrTile(byId.get('corrects-lines-per-month'), curWeek, { kind: 'bar' });
  const mistakesPanel = renderTrendOrTile(byId.get('recorded-mistakes'), curWeek, { kind: 'bar' });
  const toolErr = byId.get('tool-errors-per-session');
  const topErrs = toolErr.latestRows.filter(r => r.id.includes('.top.')).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 6);
  const topErrMax = Math.max(...topErrs.map(r => r.value ?? 0), 1);
  const errBars = topErrs.length ? renderHBars(topErrs.map((r, i) => ({ label: esc(r.id.split('.top.')[1]), pct: ((r.value ?? 0) / topErrMax) * 100, color: PALETTE[i % PALETTE.length], val: String(r.value ?? 0), sub: esc(r.unit) }))) : '';
  const toolErrPts = toolErr.allSeries.filter(s => s.value !== null && Number.isFinite(s.value)).slice(-8);
  const toolErrPanel = toolErrPts.length >= TREND_MIN_PERIODS
    ? (errBars
      ? `<div ${measureAttrs(toolErr, 'panel')}>${renderPanelHead(toolErr, '', { range: true })}<div class="two">${renderLineChartSvg(toolErrPts, toolErr.meta, curWeek)}${errBars}</div></div>`
      : `<div ${measureAttrs(toolErr, 'panel')}>${renderPanelHead(toolErr, '', { range: true })}${renderLineChartSvg(toolErrPts, toolErr.meta, curWeek, { wide: true })}</div>`)
    : renderEarlyTile(toolErr, curWeek, errBars);

  const stock = byId.get('rule-skill-stock');
  const stockKeys = ['rule-tokens', 'skill-desc-tokens', 'skill-body-tokens'];
  const stockLabels = [t('rule (luôn nạp)', 'rules (always loaded)'), t('skill description (luôn nạp)', 'skill descriptions (always loaded)'), t('SKILL.md body (khi trigger)', 'SKILL.md body (on trigger)')];
  const stockPeriods = stock.periods.filter(p => (stock.periodMap.get(p) ?? []).some(r => r.value > 0)).slice(-6);
  const stockRowVal = (rows, scope, sfx) => rows.find(r => r.id === `${stock.id}.${scope}.${sfx}`)?.value ?? 0;
  const stockLatest = stock.latestRows ?? [];
  const stockScopes = [...new Set(stockLatest.map(r => r.id.slice(stock.id.length + 1).split('.').slice(0, -1).join('.')).filter(s => s && s !== 'total'))];
  const sumStock = (scopeList, sfx) => scopeList.reduce((s, sc) => s + stockRowVal(stockLatest, sc, sfx), 0);
  const projScopes = stockScopes.filter(s => s !== 'global');
  const stockTableRows = stockLatest.length
    ? [
      { label: 'project', rc: sumStock(projScopes, 'rule-count'), rt: sumStock(projScopes, 'rule-tokens'), sc: sumStock(projScopes, 'skill-count'), sd: sumStock(projScopes, 'skill-desc-tokens'), sb: sumStock(projScopes, 'skill-body-tokens') },
      { label: 'global', rc: sumStock(['global'], 'rule-count'), rt: sumStock(['global'], 'rule-tokens'), sc: sumStock(['global'], 'skill-count'), sd: sumStock(['global'], 'skill-desc-tokens'), sb: sumStock(['global'], 'skill-body-tokens') },
      { label: t('Tổng', 'Total'), cls: 'tot-row', rc: stockRowVal(stockLatest, 'total', 'rule-count'), rt: stockRowVal(stockLatest, 'total', 'rule-tokens'), sc: stockRowVal(stockLatest, 'total', 'skill-count'), sd: stockRowVal(stockLatest, 'total', 'skill-desc-tokens'), sb: stockRowVal(stockLatest, 'total', 'skill-body-tokens') },
    ].map(r => `<tr${r.cls ? ` class="${r.cls}"` : ''}><td>${r.label}</td><td>${r.rc} · ${esc(fmtTok(r.rt))}</td><td>${r.sc}</td><td>${esc(fmtTok(r.sd))} tok</td><td>${esc(fmtTok(r.sb))} tok</td></tr>`).join('')
    : '';
  const stockTableHtml = stockTableRows
    ? `<div class="tbl-wrap" style="margin-top:10px"><table class="crm" aria-label="Tồn kho rule và skill theo scope"><thead><tr><th>Scope (${esc(shortPeriod(stock.latestPeriod, stock.isRunning))})</th><th>Rule (sl · tok)</th><th>Skill (sl)</th><th>${t('Skill desc (luôn nạp)', 'Skill desc (always loaded)')}</th><th>SKILL.md body (trigger)</th></tr></thead><tbody>${stockTableRows}</tbody></table></div>`
    : '';
  const stockSvg = stockPeriods.length >= TREND_MIN_PERIODS
    ? renderStackedBarSvg(stockPeriods, stockKeys, (p, k) => stockRowVal(stock.periodMap.get(p) ?? [], 'total', k), stock.meta, curWeek, {
      unitFmt: fmtTok,
      totFmt: (tot, p) => {
        const rs = stock.periodMap.get(p) ?? [];
        const cnt = stockRowVal(rs, 'total', 'rule-count') + stockRowVal(rs, 'total', 'skill-count');
        return `${fmtTok(tot)} (${cnt})`;
      },
    }) + `<div class="legend">${stockLabels.map((l, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(l)}</span>`).join('')}</div>`
    : null;
  const stockPanel = stockSvg
    ? `<div ${measureAttrs(stock, 'panel')}>${renderPanelHead(stock, '', { range: true })}${stockSvg}${stockTableHtml}</div>`
    : renderEarlyTile(stock, curWeek, stockTableHtml);

  const flow = byId.get('rule-skill-stock-flow');
  const flowPeriods = flow.periods.slice(-6);
  const flowPair = p => {
    const rs = flow.periodMap.get(p) ?? [];
    return [
      rs.find(r => r.id === `${flow.id}.total.added`)?.value ?? 0,
      rs.find(r => r.id === `${flow.id}.total.removed`)?.value ?? 0,
    ];
  };
  const flowSvg = flowPeriods.length >= TREND_MIN_PERIODS
    ? renderPairedBarSvg(flowPeriods, flowPair, flow.meta, curMonth, { unitFmt: fmtTok })
      + `<div class="legend"><span><i style="background:var(--c1)"></i>${t('curate thêm mới', 'added by curate')}</span><span><i style="background:var(--c4)"></i>${t('dọn dẹp cắt giảm', 'removed by cleanup')}</span></div>`
    : null;
  const flowPanel = flowSvg
    ? `<div ${measureAttrs(flow, 'panel')}>${renderPanelHead(flow, '', { range: true })}${flowSvg}</div>`
    : renderEarlyTile(flow, curMonth);

  return `<section class="tab" id="bank-memory">
    <div class="thead"><div><h2 class="tt">Bank memory</h2><p class="tq">${t('Tăng trưởng knowledge, tồn đọng chưa đọc, truy xuất (search), phình context đầu session, skill, bảo trì rule/skill, guard và lỗi tool.', 'Knowledge growth, unread backlog, retrieval (search), session-start context bloat, skills, rule/skill maintenance, guards and tool errors.')}</p></div><div class="tm"><span class="chip">${t('7 nhóm · 18 chỉ số', '7 groups · 18 measures')}</span></div></div>
    <div class="grp"><span class="num">1</span><h3>${t('Kho knowledge & chất lượng', 'Knowledge store & quality')}</h3><span class="gd">${t('Tạo mới vs hủy, tồn đọng 90 ngày chưa đọc, lượt đọc và lỗi summary', 'Created vs invalidated, 90-day unread backlog, read counts and summary defects')}</span></div>
    <div class="two">${invPanel}${unreadPanel}</div>
    <div class="two">${readPanel}${defectsPanel}</div>
    <div class="grp"><span class="num">2</span><h3>${t('Truy xuất (Retrieval)', 'Retrieval')}</h3><span class="gd">${t('Tần suất agent gọi bank search và tỉ lệ trả về 0 kết quả', 'How often agents call bank search and the zero-hit share')}</span></div>
    <div class="two">${searchCallsPanel}${searchZeroPanel}</div>
    <div class="grp"><span class="num">3</span><h3>${t('Context lúc mở session', 'Session-start context')}</h3><span class="gd">${t('Dung lượng context inject đầu session so với ngưỡng 12k ký tự và cơ cấu thành phần', 'Session-start injected context vs the 12k-char threshold and its composition')}</span></div>
    <div class="two">${startCharsPanel}${compPanel}</div>
    <div class="grp"><span class="num">4</span><h3>${t('Skills', 'Skills')}</h3><span class="gd">${t('Tỉ lệ skill bị bỏ lỡ trigger và danh sách skill chưa từng được nạp', 'Missed skill-trigger share and the list of skills never loaded')}</span></div>
    ${skillPanel}
    <div class="grp"><span class="num">5</span><h3>${t('Bảo trì rule & learned skill', 'Rule & learned-skill maintenance')}</h3><span class="gd">${t('Tồn kho số lượng & token theo scope, thao tác dọn dẹp, token tiết kiệm mỗi đợt và tăng trưởng vs dọn dẹp', 'Count & token stock by scope, cleanup actions, tokens saved per batch and growth vs cleanup')}</span></div>
    <div class="two">${stockPanel}${cleanupActPanel}</div>
    <div class="two">${cleanupBatchPanel}${flowPanel}</div>
    <div class="grp"><span class="num">6</span><h3>${t('Guards', 'Guards')}</h3><span class="gd">${t('Tần suất kích hoạt guard inject, tỉ lệ pass/fail và top 5 guard kích hoạt nhiều nhất', 'Guard-inject frequency, pass/fail share and the top 5 most-fired guards')}</span></div>
    <div class="two">${guardInjPanel}${guardTopPanel}</div>
    <div class="grp"><span class="num">7</span><h3>${t('Lỗi & sửa sai', 'Errors & corrections')}</h3><span class="gd">${t('Dòng sửa sai (CORRECTS), lỗi ghi nhận theo tháng và lỗi tool theo session', 'CORRECTS lines, mistakes recorded per month and tool errors per session')}</span></div>
    <div class="two">${correctsPanel}${mistakesPanel}</div>
    ${toolErrPanel}
  </section>`;
}

export function renderGuideTab() {
  return `<section class="tab" id="guide">
  <div class="thead">
    <div>
      <h2 class="tt">${t('Hướng dẫn & Thuật ngữ', 'Guide & Glossary')}</h2>
      <p class="tq">${t('Tóm tắt nhanh cách đọc số, quy ước khung thời gian và định nghĩa các thuật ngữ dùng trong 4 tab dữ liệu.', 'Quick summary of how to read the numbers, time-window conventions and definitions of the terms used across the 4 data tabs.')}</p>
    </div>
    <div class="tm"><span class="chip">${t('Đọc nhanh trong 1 phút', '1-minute read')}</span></div>
  </div>
  <div class="intro">
    <div class="box">
      <h2>${t('Cách đọc nhanh', 'Quick read')}</h2>
      <p>${t('Dashboard gom số liệu theo 4 tab: ', 'The dashboard groups measures into 4 tabs: ')}<b>${t('Tổng quan', 'Overview')}</b>, <b>Curate</b>, <b>Orchestrate</b> ${t('và', 'and')} <b>Bank memory</b>. ${t(`Xu hướng chỉ vẽ khi đủ ${TREND_MIN_PERIODS} kỳ; 1-2 kỳ hiện thẻ trạng thái sớm.`, `Trends draw only from ${TREND_MIN_PERIODS} periods; 1-2 periods show an early status tile.`)}</p>
      <div class="steps">
        <div class="step"><i>1</i><b>${t('Số chính & hướng tốt', 'Main value & good direction')}</b>${t('Số lớn là kỳ mới nhất; nhãn xanh báo chiều cải thiện (', 'The big number is the latest period; green labels mark the improving direction (')}<code>${t('tốt = giảm / tăng', 'good = down / up')}</code>${t(').', ').')}</div>
        <div class="step"><i>2</i><b>${t('Khung & cỡ mẫu (n)', 'Window & sample size (n)')}</b>${t('Góc phải mỗi thẻ dùng một chuẩn: ', 'Every card top-right uses one convention: ')}<code>${t('Khung · n=số mẫu', 'Window · n=samples')}</code>${t('.', '.')}</div>
        <div class="step"><i>3</i><b>${t('Kỳ chưa hết (*)', 'Period not ended (*)')}</b>${t('Dấu ', 'The ')}<code>*</code>${t(' và cột nét đứt là kỳ đang chạy, số còn thay đổi.', ' mark and dashed columns are the running period; numbers still change.')}</div>
      </div>
      <h2 class="h2b">${t('Thuật ngữ', 'Glossary')}</h2>
      <div class="term-list">
        <div class="term-row"><strong>Bank</strong>: ${t('kho git lưu trí nhớ chung của mọi agent và CLI (rule, skill, note, guard, log).', 'a git store of the shared memory of every agent and CLI (rules, skills, notes, guards, logs).')}</div>
        <div class="term-row"><strong>Session</strong>: ${t('một phiên làm việc với coding agent (', 'one working session with a coding agent (')}<code>claude-code</code>, <code>opencode</code>, <code>agy</code>, <code>pi</code>${t(').', ').')}</div>
        <div class="term-row"><strong>Rule</strong>: ${t('nguyên tắc luôn nạp ở đầu session và áp dụng liên tục.', 'a principle loaded at session start and applied continuously.')}</div>
        <div class="term-row"><strong>Skill</strong>: ${t('hướng dẫn theo quy trình, chỉ nạp khi đúng tình huống trigger.', 'procedural guidance, loaded only when the trigger situation matches.')}</div>
        <div class="term-row"><strong>Note</strong>: ${t('sự thật đã kiểm chứng về hệ thống hoặc project trong ', 'a verified fact about the system or a project in ')}<code>knowledge/</code>${t('.', '.')}</div>
        <div class="term-row"><strong>Scope</strong>: ${t('phạm vi áp dụng - ', 'application scope - ')}<code>project</code> ${t('(riêng một repo) hoặc ', '(one repo) or ')}<code>global</code> ${t('(mọi repo).', '(every repo).')}</div>
        <div class="term-row"><strong>Run (curate)</strong>: ${t('một lần chạy 6 bước: preflight -> extract -> draft -> validate -> verify -> write.', 'one 6-step run: preflight -> extract -> draft -> validate -> verify -> write.')}</div>
        <div class="term-row"><strong>Retry cost</strong>: ${t('tiền USD tốn cho các lần gọi role chạy lại (', 'USD spent on re-run role calls (')}<code>attempt &gt; 1</code>${t(').', ').')}</div>
        <div class="term-row"><strong>Claim -&gt; Draft -&gt; Accepted</strong>: ${t('phễu curate từ claim rút ra -> bản nháp -> mục ghi vào bank.', 'the curate funnel from extracted claim -> draft -> item written to the bank.')}</div>
        <div class="term-row"><strong>Invalidated</strong>: ${t('note curate viết ra nhưng sau đó bị đánh dấu ', 'a curate-written note later marked ')}<code>invalid_at</code> ${t('hoặc sửa bằng ', 'or fixed via ')}<code>CORRECTS</code>${t('.', '.')}</div>
        <div class="term-row"><strong>Guard</strong>: ${t('kiểm tra tự động trước thao tác - ', 'automated checks before operations - ')}<code>block</code> ${t('chặn lỗi, ', 'blocks mistakes, ')}<code>inject</code> ${t('chèn nhắc nhở.', 'injects reminders.')}</div>
        <div class="term-row"><strong>Skill description vs SKILL.md body</strong>: <code>description</code> ${t('luôn nạp đầu session; ', 'always loads at session start; ')}<code>SKILL.md body</code> ${t('chỉ nạp khi trigger.', 'loads only on trigger.')}</div>
        <div class="term-row"><strong>${t('Cleanup (bảo trì rule/skill)', 'Cleanup (rule/skill maintenance)')}</strong>: ${t('dọn định kỳ (merge, compress, demote, lên framework, remove) để giảm token.', 'periodic cleanup (merge, compress, demote, promote to framework, remove) to cut tokens.')}</div>
        <div class="term-row"><strong>n</strong>: ${t('cỡ mẫu (số session, run, PR, note hoặc lần gọi) làm cơ sở tính chỉ số.', 'the sample size (sessions, runs, PRs, notes or calls) behind the measure.')}</div>
      </div>
    </div>
    <div>
      <div class="box">
        <h2>${t('Nguồn dữ liệu', 'Data sources')}</h2>
        <p>${t('Chỉ số chính đọc từ ', 'Main measures read from ')}<code>bank audit report --all --json</code>${t('; chi tiết curate tính từ ', '; curate details are computed from ')}<code>~/bank/.cache/curate/</code>.</p>
      </div>
      <div class="box">
        <h2>${t('Quy ước khung thời gian', 'Time-window conventions')}</h2>
        <div class="term-list" style="margin-top:8px">
          <div class="term-row"><strong>${t('Tuần W43-W48* · n=142', 'Weeks W43-W48* · n=142')}</strong>: ${t('chuỗi tuần ISO; ', 'ISO week series; ')}<code>n</code> ${t('là cỡ mẫu kỳ mới nhất.', 'is the latest period sample size.')}</div>
          <div class="term-row"><strong>${t('Tháng 10-11* · n=428', 'Months 10-11* · n=428')}</strong>: ${t('chuỗi tháng dương lịch (cần đủ 3 tháng để vẽ biểu đồ).', 'calendar-month series (3 months needed to draw a chart).')}</div>
          <div class="term-row"><strong>${t('30 ngày gần nhất · n=50', 'Last 30 days · n=50')}</strong>: ${t('cửa sổ trượt theo ngày tính tới hiện tại.', 'a rolling daily window up to now.')}</div>
          <div class="term-row"><strong>${t('90 ngày qua · n=302', 'Last 90 days · n=302')}</strong>: ${t('cửa sổ trượt 90 ngày tính tới hôm nay.', 'a rolling 90-day window up to today.')}</div>
          <div class="term-row"><strong>${t('Toàn bộ · n=96', 'All time · n=96')}</strong>: ${t('cộng dồn toàn bộ lịch sử hiện có.', 'all recorded history summed.')}</div>
          <div class="term-row"><strong>${t('Hiện tại · n=12', 'Current · n=12')}</strong>: ${t('ảnh chụp trạng thái tại thời điểm chạy báo cáo.', 'a state snapshot taken at report time.')}</div>
        </div>
      </div>
      <div class="box">
        <h2>${t('Nhãn trạng thái', 'Status labels')}</h2>
        <div style="margin-top:6px">
          <span class="b b-run">${t('W48* · kỳ chưa hết', 'W48* · period not ended')}</span>
          <span class="b b-early">${t('Cần 3 kỳ (trạng thái sớm)', 'Needs 3 periods (early status)')}</span>
          <span class="b b-null">${t('- · chưa có dữ liệu', '- · no data yet')}</span>
          <span class="b b-good">${t('tốt = giảm / tăng', 'good = down / up')}</span>
        </div>
      </div>
    </div>
  </div>
</section>`;
}
