// Generates the standalone audit dashboard HTML document from collected data. Used by: tools/audit-dashboard.mjs, tools/audit-dashboard.test.mjs.
import { resolve } from 'node:path';
import { BANK } from '../../bin/infra/roots.mjs';
import { today, clock } from '../../bin/infra/time.mjs';
import { plain, isoWeek, defaultOutputPath, readCurateCache, fetchAuditReport, buildMeasureViews } from './collect.mjs';
import { TREND_MIN_PERIODS, esc, t } from './render-charts.mjs';
import { renderOverviewTab, renderCurateTab, renderOrchestrateTab, renderBankMemoryTab, renderGuideTab } from './render-tabs.mjs';

const CSS = `:root{
  --bg:#f6f7fb; --card:#fff; --line:#e6e8f0; --line2:#eef0f6; --ink:#0f1222; --mut:#525866; --mut2:#6b7280;
  --c1:#4f46e5; --c1b:#6366f1; --c1c:#c7d2fe; --c2:#d97706; --c2b:#fcd34d; --c3:#dc2626; --c4:#16a34a;
  --inbar:#ffffff;
  --shadow:0 1px 2px rgba(16,24,40,.04),0 2px 8px rgba(16,24,40,.05);
  --shadow2:0 1px 2px rgba(16,24,40,.05),0 8px 24px rgba(16,24,40,.07);
  --r:14px; --r2:10px;
}
@media (prefers-color-scheme: dark){:root{
  --bg:#0e1014; --card:#161920; --line:#252932; --line2:#1e222a; --ink:#eef0f6; --mut:#a3adbf; --mut2:#8b95a7;
  --c1:#818cf8; --c1b:#6366f1; --c1c:#3b3f7a; --c2:#fbbf24; --c2b:#92580a; --c3:#f87171; --c4:#4ade80;
  --inbar:#0e1014;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 2px 8px rgba(0,0,0,.35);
  --shadow2:0 1px 2px rgba(0,0,0,.45),0 8px 24px rgba(0,0,0,.4);
}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:radial-gradient(1100px 360px at 18% -120px,color-mix(in srgb,var(--c1) 10%,transparent),transparent 70%),var(--bg);color:var(--ink);
  font:14px/1.5 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",system-ui,sans-serif;
  font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.ban{background:linear-gradient(90deg,#fef3c7,#fffbeb);color:#92400e;font-size:12px;font-weight:600;padding:7px 24px;border-bottom:1px solid #fde68a}
@media (prefers-color-scheme: dark){.ban{background:linear-gradient(90deg,#2a2410,#1d1a0d);color:#fcd34d;border-bottom-color:#3a3416}}
header.top{background:var(--card);border-bottom:1px solid var(--line)}
header.top .inner{max-width:1180px;margin:0 auto;padding:12px 24px;display:flex;justify-content:space-between;align-items:center;gap:16px}
h1{font-size:22px;line-height:1.2;margin:0;letter-spacing:-.025em;font-weight:700}
.grad{background:linear-gradient(100deg,var(--c1),var(--c4) 92%);-webkit-background-clip:text;background-clip:text;color:transparent}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:5px}
.chip{font-size:11px;color:var(--mut);border:1px solid var(--line);background:var(--line2);padding:2px 9px;border-radius:999px}
.meta{color:var(--mut);font-size:11.5px;text-align:right;line-height:1.45;white-space:nowrap}
.meta b{color:var(--ink);font-weight:600}
.tabs{position:sticky;top:0;z-index:20;backdrop-filter:blur(14px);background:color-mix(in srgb,var(--card) 90%,transparent);border-bottom:1px solid var(--line);transition:box-shadow .2s}
.tabs.scrolled{box-shadow:0 8px 24px rgba(16,24,40,.08)}
@media (prefers-color-scheme: dark){.tabs.scrolled{box-shadow:0 8px 24px rgba(0,0,0,.45)}}
.tabs .inner{max-width:1180px;margin:0 auto;padding:9px 24px;display:flex;gap:6px;align-items:center;overflow-x:auto}
.seg{position:relative;display:inline-flex;gap:2px;padding:4px;border-radius:999px;background:var(--line2)}
.seg .ind{position:absolute;top:4px;left:0;height:calc(100% - 8px);width:0;border-radius:999px;background:var(--card);box-shadow:var(--shadow);transition:transform .28s cubic-bezier(.4,0,.2,1),width .28s cubic-bezier(.4,0,.2,1)}
.seg button{position:relative;z-index:1;font:inherit;font-size:13px;font-weight:500;padding:6px 14px;border:none;background:transparent;color:var(--mut);border-radius:999px;cursor:pointer;transition:color .18s;white-space:nowrap}
.seg button:hover{color:var(--ink)}
.seg button.on{color:var(--ink);font-weight:600}
.bd{font-style:normal;font-size:10px;font-weight:600;margin-left:6px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--mut2)}
.seg button.on .bd{background:color-mix(in srgb,var(--c1) 14%,transparent);color:var(--c1)}
main{max-width:1180px;margin:0 auto;padding:24px 24px 80px}
section.tab{display:none;scroll-margin-top:72px;padding-top:4px;animation:fade .18s ease-out}
section.tab.on{display:block}
@keyframes fade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
.thead{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin:0 0 18px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.tt{font-size:22px;margin:0;letter-spacing:-.025em;font-weight:700}
.tt::after{content:"";display:block;width:36px;height:3px;border-radius:2px;background:linear-gradient(90deg,var(--c1),var(--c4));margin-top:6px}
.tq{margin:6px 0 0;font-size:12.5px;color:var(--mut);max-width:72ch}
.tm{display:flex;gap:6px;flex-wrap:wrap;flex:none;align-items:center}
.box,.panel,.kpi{background:var(--card);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow)}
.box{padding:16px 20px;margin-bottom:16px}
.box h2{font-size:15px;margin:0 0 8px;font-weight:680;letter-spacing:-.01em}
.box h2.h2b{margin-top:16px}
.box p{margin:5px 0;font-size:13px;color:var(--ink)}
.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:16px}
.kpi{padding:14px 16px;position:relative;overflow:hidden;transition:transform .18s,box-shadow .18s;display:flex;flex-direction:column;justify-content:space-between;gap:8px}
.kpi::before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:var(--c1);opacity:.85}
.kpi.kw::before{background:var(--c3)}
.kpi.kg::before{background:var(--c4)}
.kpi.ka::before{background:var(--c2)}
.kpi.early-tile{justify-content:flex-start;gap:10px}
.kpi:hover{transform:translateY(-1px);box-shadow:var(--shadow2)}
.kt-row{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.kt{font-size:13px;color:var(--ink);font-weight:650;line-height:1.35}
.kv{font-size:26px;font-weight:750;letter-spacing:-.025em;margin:2px 0;color:var(--ink)}
.ks{font-size:11.5px;color:var(--mut)}
.delta{font-size:11.5px;font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.delta.good{color:var(--c4)}
.delta.bad{color:var(--c3)}
.delta.neu{color:var(--mut)}
.spark{display:block;width:100%;height:auto;margin-top:2px}
.wmeta{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;padding:2px 9px;border-radius:999px;background:color-mix(in srgb,var(--c1) 9%,var(--line2));border:1px solid color-mix(in srgb,var(--c1) 20%,var(--line));color:var(--ink);white-space:nowrap;flex:none}
.wmeta .wn{color:var(--mut);font-weight:500}
.early-badge{display:inline-block;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--c2) 16%,transparent);color:var(--c2);width:fit-content}
.orca-badge{display:inline-block;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--c2) 16%,transparent);color:var(--c2);border:1px solid color-mix(in srgb,var(--c2) 32%,transparent);white-space:nowrap}
.empty-box{padding:12px 14px;border-radius:var(--r2);border:1px dashed var(--line);background:var(--line2);font-size:12px;color:var(--mut);line-height:1.5}
.empty-box b{color:var(--ink)}
.attn{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.attn-item{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:var(--r2);background:var(--line2);border:1px solid var(--line);font-size:13px}
.dot{width:9px;height:9px;border-radius:50%;flex:none;margin-top:5px}
.dot.red{background:var(--c3);box-shadow:0 0 0 3px color-mix(in srgb,var(--c3) 20%,transparent)}
.dot.amber{background:var(--c2);box-shadow:0 0 0 3px color-mix(in srgb,var(--c2) 20%,transparent)}
.attn-item b{font-weight:650;color:var(--ink)}
.attn-item .meta-tag{margin-left:auto;font-size:11px;color:var(--mut);white-space:nowrap;padding:1px 8px;border-radius:999px;background:var(--card);border:1px solid var(--line)}
.grp{margin:24px 0 12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.grp .num{width:23px;height:23px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11.5px;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--c1),var(--c4));box-shadow:var(--shadow);flex:none}
.grp h3{font-size:15.5px;margin:0;letter-spacing:-.015em;font-weight:680}
.grp .gd{font-size:12px;color:var(--mut)}
.panel{padding:16px 18px;margin-bottom:16px;position:relative;overflow:hidden;transition:transform .18s,box-shadow .18s}
.panel::before{content:"";position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,var(--c1),var(--c4));opacity:.8}
.panel:hover{transform:translateY(-1px);box-shadow:var(--shadow2)}
.phead{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:6px;flex-wrap:wrap}
.panel h3{font-size:14px;margin:0;letter-spacing:-.015em;font-weight:650;line-height:1.35}
.panel h3::before{content:"";display:inline-block;width:7px;height:7px;border-radius:2px;background:linear-gradient(135deg,var(--c1),var(--c4));margin-right:8px;vertical-align:1px}
.hint{font-size:11.5px;color:var(--mut);margin:2px 0 12px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.good-pill{font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--c4) 13%,transparent);color:var(--c4)}
.unit-pill{font-size:10.5px;font-weight:500;padding:1px 7px;border-radius:999px;background:var(--line2);color:var(--mut)}
.panel h4{font-size:12px;margin:12px 0 6px;font-weight:600;color:var(--mut)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.three{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.hbars{display:flex;flex-direction:column;gap:8px}
.hbrow{display:grid;grid-template-columns:150px 1fr 62px 104px;align-items:center;gap:10px;font-size:12.5px}
.hl{color:var(--ink);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hb{background:var(--line2);border-radius:6px;height:10px;overflow:hidden}
.hb i{display:block;height:100%;border-radius:6px}
.hv{text-align:right;font-weight:650}
.hn2{font-size:11px;color:var(--mut);font-style:normal}
.note{font-size:11.5px;color:var(--mut);margin-top:8px;line-height:1.5}
.sbar{display:flex;height:26px;border-radius:8px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--line)}
.sbar i{display:flex;align-items:center;justify-content:center;height:100%;font-style:normal;font-size:11px;font-weight:650;color:var(--inbar);white-space:nowrap;overflow:hidden}
.sleg{display:flex;gap:14px;font-size:12px;margin-top:9px;flex-wrap:wrap;color:var(--mut)}
.sleg b{color:var(--ink);font-weight:650}
.sleg i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:5px}
.fun{display:flex;flex-direction:column;gap:10px;margin-top:8px}
.fst{display:grid;grid-template-columns:168px 1fr 104px;align-items:center;gap:10px;font-size:12.5px}
.flab{color:var(--ink);font-weight:550;white-space:nowrap}
.ftrack{background:var(--line2);border-radius:8px;height:22px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--line)}
.fbar{height:100%;border-radius:7px;min-width:6px}
.fval{text-align:right;white-space:nowrap;color:var(--mut);font-size:12px}
.fval b{color:var(--ink);font-weight:700;font-size:13px}
.scope-grid{display:flex;flex-direction:column;gap:10px;margin-top:12px}
.scope-row{display:grid;grid-template-columns:92px 1fr 165px;align-items:center;gap:12px;font-size:12.5px}
.scope-row .sbar{height:20px}
.scope-row .sbar i{font-size:10.5px}
.chart{width:100%;height:auto;display:block}
svg text{fill:var(--ink)}
svg .axis{stroke:var(--line)}
svg .grid{stroke:var(--line2)}
svg .ax{font-size:10px;fill:var(--mut)}
svg .tot{font-size:10.5px;fill:var(--ink);font-weight:650}
svg .inbar{font-size:9.5px;fill:var(--inbar);font-weight:700}
svg .par{stroke:var(--mut);stroke-width:1.2;stroke-dasharray:4 3;fill-opacity:.72}
.legend{display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid var(--line2);font-size:12px;color:var(--mut)}
.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;vertical-align:-1px;margin-right:5px}
code{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--line2);padding:1px 5px;border-radius:5px;color:var(--mut)}
.snap-big{display:flex;align-items:baseline;gap:10px;margin:4px 0 8px;flex-wrap:wrap}
.snap-big .num{font-size:30px;font-weight:750;letter-spacing:-.03em;color:var(--ink)}
.snap-big .den{font-size:12.5px;color:var(--mut)}
.pill-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.pill-list span{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;padding:3px 8px;border-radius:6px;background:var(--line2);border:1px solid var(--line);color:var(--ink)}
.tbl-wrap{overflow-x:auto}
table.crm{width:100%;border-collapse:collapse;font-size:12px}
table.crm th{text-align:right;font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;color:var(--mut);font-weight:600;padding:6px 6px;border-bottom:1px solid var(--line);white-space:nowrap}
table.crm th:first-child{text-align:left}
table.crm td{padding:7px 6px;border-bottom:1px solid var(--line2);text-align:right;color:var(--ink)}
table.crm td:first-child{text-align:left;font-weight:600;white-space:nowrap}
table.crm td.z{color:var(--mut2)}
table.crm tr.tot-row td{font-weight:700;border-top:1px solid var(--line);border-bottom:none}
table.crm tr.topic-hdr td{text-align:left;background:var(--line2);font-size:11.5px;padding:6px 8px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.badge{display:inline-block;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;white-space:nowrap}
.badge.ok{background:color-mix(in srgb,var(--c4) 15%,transparent);color:var(--c4);border:1px solid color-mix(in srgb,var(--c4) 30%,transparent)}
.badge.mute{background:var(--line2);color:var(--mut);border:1px solid var(--line)}
.intro{display:grid;grid-template-columns:1.2fr .8fr;gap:16px;align-items:start}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px}
.step{background:var(--line2);border-radius:var(--r2);padding:9px 11px;font-size:12px;color:var(--mut);line-height:1.45}
.step b{display:block;color:var(--ink);font-size:12.5px;font-weight:650;margin-bottom:2px}
.step i{font-style:normal;display:inline-flex;width:18px;height:18px;border-radius:50%;background:linear-gradient(135deg,var(--c1),var(--c4));color:#fff;font-size:10px;font-weight:700;align-items:center;justify-content:center;margin-bottom:5px}
.term-list{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.term-row{background:var(--line2);border-radius:var(--r2);padding:7px 11px;font-size:12.5px;line-height:1.45;color:var(--mut)}
.term-row strong{color:var(--ink);font-weight:650}
.b{display:inline-block;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;margin:2px 4px 2px 0;white-space:nowrap}
html[lang="en"] .i18n-vi{display:none}
html[lang="vi"] .i18n-en{display:none}
.hdr-actions{display:flex;gap:10px;align-items:center;flex:none;align-self:center}
#regen-btn{font:inherit;font-size:12px;font-weight:600;padding:6px 14px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--mut);cursor:pointer;white-space:nowrap;transition:color .18s,border-color .18s}
#regen-btn:hover:not(:disabled){color:var(--ink);border-color:var(--mut)}
#regen-btn:disabled{opacity:.55;cursor:progress}
.lang-sw{display:inline-flex;gap:2px;padding:3px;border-radius:999px;background:var(--line2);border:1px solid var(--line);flex:none;align-self:center}
.lang-sw button{font:inherit;font-size:11px;font-weight:600;padding:3px 11px;border:none;background:transparent;color:var(--mut);border-radius:999px;cursor:pointer;transition:color .18s;white-space:nowrap}
.lang-sw button:hover{color:var(--ink)}
.lang-sw button.on{background:var(--card);color:var(--ink);box-shadow:var(--shadow)}
.b-run{background:#ffedd5;color:#9a3412}
.b-early{background:color-mix(in srgb,var(--c2) 18%,transparent);color:var(--c2)}
.b-null{background:var(--line2);color:var(--mut);border:1px solid var(--line)}
.b-good{background:color-mix(in srgb,var(--c4) 15%,transparent);color:var(--c4)}
@media (prefers-color-scheme: dark){
  .b-run{background:#3b2a12;color:#fdba74}
  .b-null{background:#242832;color:#a3adbf}
}
@media (max-width:960px){
  .two,.three,.kpis,.intro,.steps{grid-template-columns:1fr}
  header.top .inner{flex-direction:column;align-items:flex-start}
  .meta{text-align:left}
  .thead{flex-direction:column;align-items:flex-start}
  .hbrow{grid-template-columns:120px 1fr 54px 78px}
  .fst{grid-template-columns:138px 1fr 88px}
  .scope-row{grid-template-columns:76px 1fr 130px}
}`;

export function generateDashboard({ bank = BANK, reportData = null, offline = false, now = Date.now(), outputPath = null } = {}) {
  const report = reportData ?? fetchAuditReport({ bank, offline });
  const curate = readCurateCache(bank, now);
  const views = buildMeasureViews(report, now);
  const nowDate = new Date(now);
  const runAt = `${today(nowDate)} ${clock(nowDate)}`;
  const curWeek = isoWeek(nowDate);
  const curMonth = today(nowDate).slice(0, 7);
  const weekNum = curWeek.split('-W')[1];
  const monthLabel = `${today(nowDate).slice(5, 7)}/${nowDate.getFullYear()}`;
  const skippedList = (report.skipped ?? []).join(', ');
  const skippedCount = (report.skipped ?? []).length;
  const offlineBan = offline || skippedCount > 0
    ? `<div class="ban">${t('Chế độ', 'Mode')} <code>--offline</code>${t(`: đã bỏ qua ${skippedCount} chỉ số GitHub (${skippedList}).`, `: skipped ${skippedCount} GitHub measures (${skippedList}).`)}</div>`
    : '';

  const html = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Audit Dashboard - ${esc(today(nowDate))}</title><style>${CSS}</style></head>
<body>
${offlineBan}<header class="top"><div class="inner">
  <div><h1>${t('Audit: bank và các agent', 'Audit: the bank and its agents')} <span class="grad">${t('đang hoạt động ra sao', 'in actual operation')}</span></h1>
  <div class="chips"><span class="chip">luna-bank-framework</span><span class="chip">${t('5 tab (4 dữ liệu + 1 hướng dẫn)', '5 tabs (4 data + 1 guide)')}</span><span class="chip">${t(`Xu hướng khi đủ ${TREND_MIN_PERIODS} kỳ`, `Trends from ${TREND_MIN_PERIODS} periods`)}</span></div></div>
  <div class="meta">${t('Chụp lúc', 'Captured at')} <b>${esc(runAt)}</b><br>${t('Tuần hiện tại', 'Current week')} <b>W${esc(weekNum)}*</b> · ${t('Tháng', 'Month')} <b>${esc(monthLabel)}*</b></div>
  <div class="hdr-actions"><button type="button" id="regen-btn" title="Tạo lại dashboard từ dữ liệu mới (khoảng 1 phút, chỉ mở qua bank ui)">⟳ ${t('Tạo lại', 'Regenerate')}</button><div class="lang-sw" role="group" aria-label="Ngôn ngữ / Language"><button type="button" data-lang="vi" class="on">VI</button><button type="button" data-lang="en">EN</button></div></div>
</div></header>
<div class="tabs" id="tabs"><div class="inner">
  <div class="seg" id="seg"><span class="ind" id="ind"></span>
    <button data-t="overview">${t('Tổng quan', 'Overview')}<i class="bd" title="11 chỉ số">11</i></button>
    <button data-t="curate">Curate<i class="bd" title="13 chỉ số">13</i></button>
    <button data-t="orchestrate">Orchestrate<i class="bd" title="16 chỉ số">16</i></button>
    <button data-t="bank-memory">Bank memory<i class="bd" title="18 chỉ số">18</i></button>
    <button data-t="guide">${t('Hướng dẫn & Thuật ngữ', 'Guide & Glossary')}</button>
  </div>
</div></div>
<main>
${renderOverviewTab(views, curWeek)}
${renderCurateTab(views, curWeek, curate)}
${renderOrchestrateTab(views, curWeek)}
${renderBankMemoryTab(views, curWeek, curMonth)}
${renderGuideTab()}
</main>
<script>
const LANG_KEY = 'audit-dashboard-lang';
const langBtns = [...document.querySelectorAll('.lang-sw button')];
function setLang(l) {
  document.documentElement.lang = l;
  try { localStorage.setItem(LANG_KEY, l); } catch {}
  langBtns.forEach(b => b.classList.toggle('on', b.dataset.lang === l));
}
let savedLang = 'vi';
try { savedLang = localStorage.getItem(LANG_KEY) || 'vi'; } catch {}
setLang(savedLang === 'en' ? 'en' : 'vi');
langBtns.forEach(b => b.onclick = () => setLang(b.dataset.lang));
const regen = document.getElementById('regen-btn');
regen.onclick = async () => {
  regen.disabled = true;
  const old = regen.textContent;
  regen.textContent = '…';
  try {
    const res = await fetch('/api/dashboard/regenerate', { method: 'POST', headers: { 'x-bank': '1' } });
    if (res.ok) { location.reload(); return; }
    alert((await res.text()) || ('HTTP ' + res.status));
  } catch { alert(t('Chỉ dùng được qua bank ui (bank ui).', 'Only available through bank ui.')); }
  regen.disabled = false; regen.textContent = old;
};
const tabs = [...document.querySelectorAll('.seg button[data-t]')];
const ind = document.getElementById('ind');
function moveInd(b) { if (!b) return; ind.style.width = b.offsetWidth + 'px'; ind.style.transform = 'translateX(' + b.offsetLeft + 'px)'; }
function show(t) {
  document.querySelectorAll('section.tab').forEach(s => s.classList.toggle('on', s.id === t));
  tabs.forEach(b => b.classList.toggle('on', b.dataset.t === t));
  moveInd(tabs.find(b => b.dataset.t === t));
}
tabs.forEach(b => b.onclick = () => {
  history.replaceState(null, '', '#' + b.dataset.t);
  show(b.dataset.t);
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
const validTabs = ['overview','curate','orchestrate','bank-memory','guide'];
const h = location.hash.slice(1);
show(validTabs.includes(h) ? h : 'overview');
window.addEventListener('resize', () => moveInd(document.querySelector('.seg button.on')));
const bar = document.getElementById('tabs');
window.addEventListener('scroll', () => bar.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
</script>
</body></html>\n`;

  const resolvedOut = outputPath ? resolve(outputPath) : defaultOutputPath(bank, now);
  return { html: plain(html), outputPath: resolvedOut, summary: { totalMeasures: views.length, curateRuns: curate.totalRuns, skipped: report.skipped ?? [] } };
}
