// Roles eval scenario map: renders the step registry as a sequence-swimlane HTML page with one chip per case colored by its latest k/n. Run: node eval/suites/roles/map.mjs [--out file] [--results <runDir>...]. Used by: owner.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScenarioCases } from '../../methods/scenario/scenario.mjs';
import { ACTORS, PHASES, STEPS } from './steps.mjs';

const suiteDir = dirname(fileURLToPath(import.meta.url));
const resultsRoot = resolve(suiteDir, '../../results/roles');

export function selectLatestKn(runs) {
  const latest = {};
  for (const results of runs) {
    const tally = {};
    for (const r of results) {
      if (r.isError) continue;
      const t = (tally[r.id] ??= { k: 0, n: 0 });
      t.n++;
      if (r.pass) t.k++;
    }
    Object.assign(latest, tally);
  }
  return latest;
}

const shade = (r) => (!r ? 'gray' : r.k === r.n ? 'green' : r.k === 0 ? 'red' : 'amber');

function worst(shades) {
  if (!shades.length) return 'empty';
  for (const s of ['red', 'amber']) if (shades.includes(s)) return s;
  return shades.every((s) => s === 'gray') ? 'gray' : 'green';
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const ACTOR_HUE = {
  Owner: '#7a5af5', Dispatcher: '#0e8f8a', Kanban: '#b7791f', Lead: '#2f6fde',
  Orca: '#5b6b82', Implementer: '#2c9a55', Reviewer: '#c2417a', GitHub: '#2b2f36',
};

const SHADE_TEXT = { green: 'passes every sample', amber: 'passes some samples', red: 'fails every sample', gray: 'not run' };

function chip(c, kn) {
  const r = kn[c.id];
  const ctl = c.id.endsWith('-control');
  const label = c.id.replace(/^(dispatcher|lead)-/, '').replace(/-control$/, '');
  const dots = r ? `${'<i class="s ok"></i>'.repeat(r.k)}${'<i class="s no"></i>'.repeat(r.n - r.k)}` : '<i class="s none"></i>';
  const verdict = r ? `${r.k} of ${r.n} valid samples passed in the latest run` : 'Not run yet';
  const tip = `<span class="tip" role="tooltip"><span class="tip-head"><span class="role ${c.role}">${c.role}</span>${c.invariant ? `<span class="inv">${esc(c.invariant)}</span>` : ''}${ctl ? '<span class="inv">control</span>' : ''}</span>`
    + `<strong>${esc(c.id)}</strong><span class="about">${esc(c.about ?? 'No description in the case file.')}</span>`
    + `<span class="verdict ${shade(r)}">${dots}${verdict}</span></span>`;
  return `<span class="chip ${shade(r)} ${c.role}${ctl ? ' is-ctl' : ''}" tabindex="0" data-for="${c.step}" aria-label="${esc(`${c.id}, ${verdict}`)}"><span class="name">${esc(label)}</span>${ctl ? '<span class="ctl">control</span>' : ''}<span class="dots">${dots}</span><b>${r ? `${r.k}/${r.n}` : 'n/a'}</b>${tip}</span>`;
}

function stepRow(step, i, row, cases, kn) {
  const n = ACTORS.length;
  const fi = ACTORS.indexOf(step.from);
  const ti = ACTORS.indexOf(step.to);
  const lo = Math.min(fi, ti);
  const hi = Math.max(fi, ti);
  const tone = worst(cases.map((c) => shade(kn[c.id])));
  const bg = `<div class="rowbg" data-row="${step.id}" style="grid-row:${row}"></div>`;
  const num = `<div class="num ${tone}" style="grid-column:1;grid-row:${row}">${i + 1}</div>`;
  const lives = ACTORS.map((a, c) => `<div class="life" style="grid-column:${c + 2};grid-row:${row};--hue:${ACTOR_HUE[a]}"></div>`).join('');
  const arrow = fi === ti
    ? `<div class="arrow self ${tone}" data-arrow="${step.id}" data-step="${step.id}" style="grid-column:${fi + 2};grid-row:${row}"><span>${esc(step.label)}</span></div>`
    : `<div class="arrow ${ti > fi ? 'right' : 'left'} ${tone}" data-arrow="${step.id}" data-step="${step.id}" style="grid-column:${lo + 2} / ${hi + 3};grid-row:${row};margin:0 calc(100% / ${2 * (hi - lo + 1)})"><span>${esc(step.label)}</span></div>`;
  const chips = cases.length ? cases.map((c) => chip(c, kn)).join('') : '<span class="gap">no case tests this step yet</span>';
  return `${bg}${num}${lives}${arrow}<div class="cases" style="grid-column:${n + 2};grid-row:${row}">${chips}</div>`;
}

function summary(cases, kn, stepsCovered) {
  const count = { green: 0, amber: 0, red: 0, gray: 0 };
  for (const c of cases) count[shade(kn[c.id])]++;
  const bar = ['green', 'amber', 'red', 'gray']
    .filter((s) => count[s])
    .map((s) => `<span class="seg ${s}" style="flex:${count[s]}" title="${count[s]} ${SHADE_TEXT[s]}">${count[s]}</span>`).join('');
  const key = ['green', 'amber', 'red', 'gray']
    .map((s) => `<span class="key"><i class="dot ${s}"></i>${count[s]} ${SHADE_TEXT[s]}</span>`).join('');
  return `<p class="lede">${cases.length} cases test ${stepsCovered} of ${STEPS.length} workflow steps. Each arrow is one interaction between two actors; the cases beside it are the evals that check it, colored by their latest valid run.</p>
<div class="bar">${bar}</div><div class="keys">${key}<span class="key"><i class="dot empty"></i>dashed arrow: no case yet</span><span class="key"><i style="width:3px;height:12px;background:#0e8f8a"></i>dispatcher case</span><span class="key"><i style="width:3px;height:12px;background:#2f6fde"></i>lead case</span><span class="key">dashed chip: control case</span><span class="key">hover a case to see what it tests</span></div>`;
}

const STYLE = `:root{--paper:#fbfbfc;--ink:#1e2330;--muted:#6b7280;--line:#e5e7eb;--green:#1f9d55;--amber:#c98500;--red:#d64545;--gray:#a3a8b3;
--green-bg:#e7f6ed;--amber-bg:#fdf3dc;--red-bg:#fce8e8;--gray-bg:#f1f2f4}
*{box-sizing:border-box}
body{font:14px/1.45 "Avenir Next","Segoe UI",system-ui,sans-serif;margin:0;background:var(--paper);color:var(--ink);font-variant-numeric:tabular-nums}
main{max-width:1680px;margin:0 auto;padding:40px 40px 64px}
h1{font-size:30px;line-height:1.15;font-weight:700;letter-spacing:-.01em;margin:0 0 10px;max-width:22em}
.lede{color:var(--muted);font-size:15px;max-width:62em;margin:0 0 18px}
.bar{display:flex;height:22px;border-radius:11px;overflow:hidden;max-width:720px;gap:2px}
.seg{display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:600}
.seg.green{background:var(--green)}.seg.amber{background:var(--amber)}.seg.red{background:var(--red)}.seg.gray{background:var(--gray)}
.keys{display:flex;flex-wrap:wrap;gap:6px 18px;margin:10px 0 30px;color:var(--muted);font-size:13px}
.key{display:inline-flex;align-items:center;gap:6px}
.dot{width:9px;height:9px;border-radius:50%;display:inline-block}
.dot.green{background:var(--green)}.dot.amber{background:var(--amber)}.dot.red{background:var(--red)}.dot.gray{background:var(--gray)}.dot.empty{border:1.5px dashed var(--red);width:14px;height:0;border-radius:0}
.board{background:#fff;border:1px solid var(--line);border-radius:14px;padding:0 8px 8px;overflow-x:auto}
.seq{display:grid;grid-auto-rows:minmax(40px,auto);min-width:1280px;position:relative}
.actor{position:sticky;top:0;z-index:3;background:#fff;padding:16px 4px 12px;text-align:center;font-weight:600;font-size:13px;border-bottom:1px solid var(--line)}
.actor i{display:block;width:26px;height:4px;border-radius:2px;margin:0 auto 7px;background:var(--hue)}
.actor.cases-h{text-align:left;padding-left:18px;color:var(--muted);font-weight:500}
.phase{grid-column:1 / -1;padding:18px 14px 6px;font-size:13px;font-weight:600;color:var(--ink);border-top:1px solid var(--line);z-index:1}
.phase.first{border-top:none}
.phase small{color:var(--muted);font-weight:500;margin-left:6px}
.rowbg{grid-column:1 / -1;border-radius:8px;z-index:0}
.rowbg:hover{background:#f5f7fb}
.num{align-self:center;justify-self:center;width:22px;height:22px;border-radius:50%;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;color:#fff;z-index:1;pointer-events:none}
.num.green{background:var(--green)}.num.amber{background:var(--amber)}.num.red{background:var(--red)}.num.gray{background:var(--gray)}.num.empty{background:#fff;color:var(--red);border:1.5px dashed var(--red)}
.life{margin-left:50%;border-left:1.5px solid color-mix(in srgb,var(--hue) 28%,transparent);pointer-events:none;z-index:1}
.arrow{position:relative;align-self:center;height:0;border-top:2px solid;z-index:2;pointer-events:none}
.arrow span{position:absolute;bottom:4px;left:50%;transform:translateX(-50%);font-size:12px;white-space:nowrap;color:var(--ink);background:#fff;padding:0 6px;border-radius:4px}
.arrow.right::after,.arrow.left::before{content:'';position:absolute;top:-6px;border:5px solid transparent}
.arrow.right::after{right:-3px;border-left:9px solid currentColor}
.arrow.left::before{left:-3px;border-right:9px solid currentColor}
.arrow.green{color:var(--green)}.arrow.amber{color:var(--amber)}.arrow.red{color:var(--red)}.arrow.gray{color:var(--gray)}
.arrow.empty{color:var(--red);border-top-style:dashed}.arrow.empty span{color:var(--red)}
.arrow.self{height:18px;width:34px;margin-left:50%;border:2px solid;border-left:none;border-radius:0 10px 10px 0}
.arrow.self span{left:44px;bottom:auto;top:0;transform:none}
.cases{display:flex;flex-wrap:wrap;align-content:center;gap:5px;padding:6px 6px 6px 18px;z-index:1}
.chip{display:inline-flex;align-items:center;gap:6px;padding:3px 4px 3px 9px;border-radius:7px;font-size:12px;white-space:nowrap;background:var(--bg);border:1px solid color-mix(in srgb,var(--fg) 22%,transparent)}
.chip b{font-weight:700;color:var(--fg);background:#fff;border-radius:5px;padding:0 6px}
.chip .ctl{font-size:10.5px;color:var(--muted);border:1px solid var(--line);background:#fff;border-radius:4px;padding:0 4px}
.chip.green{--bg:var(--green-bg);--fg:var(--green)}.chip.amber{--bg:var(--amber-bg);--fg:var(--amber)}.chip.red{--bg:var(--red-bg);--fg:var(--red)}.chip.gray{--bg:var(--gray-bg);--fg:#7b818c;color:#6b7280}
.gap{color:var(--red);font-size:12px;font-style:italic}
.chip{position:relative;cursor:default;border-left:3px solid var(--role)}
.chip.dispatcher{--role:#0e8f8a}.chip.lead{--role:#2f6fde}
.chip.is-ctl{border-style:dashed;border-left-style:solid}
.chip:hover,.chip:focus-visible{outline:2px solid var(--fg);outline-offset:1px;z-index:5}
.dots{display:inline-flex;gap:2px}
.s{width:7px;height:7px;border-radius:50%;display:inline-block}
.s.ok{background:var(--green)}.s.no{background:var(--red)}.s.none{background:#c9ccd3}
.tip{display:none;position:absolute;right:calc(100% + 12px);top:50%;transform:translateY(-50%);width:360px;white-space:normal;background:#fff;color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:12px 14px;box-shadow:0 10px 30px rgba(30,35,48,.16);font-size:12.5px;line-height:1.5;z-index:10;text-align:left}
.chip:hover .tip,.chip:focus-visible .tip{display:block}
.tip-head{display:flex;gap:6px;margin-bottom:6px}
.role,.inv{font-size:11px;padding:1px 7px;border-radius:10px;border:1px solid var(--line);color:var(--muted)}
.role.dispatcher{background:#e3f4f3;color:#0b6e6a;border-color:#bfe5e2}.role.lead{background:#e6eefc;color:#2456b3;border-color:#c6d7f6}
.tip strong{display:block;font-size:13px;margin-bottom:3px}
.tip .about{display:block;color:#3b4252}
.verdict{display:flex;align-items:center;gap:3px;margin-top:8px;padding-top:8px;border-top:1px solid var(--line);color:var(--fg);font-weight:600}
.verdict.green{--fg:var(--green)}.verdict.amber{--fg:var(--amber)}.verdict.red{--fg:var(--red)}.verdict.gray{--fg:#7b818c}
.verdict .s:last-of-type{margin-right:6px}
.rowbg.hot{background:#eef3fb}
.cases:hover,.cases:focus-within{z-index:20}
.arrow.hot{border-top-width:4px}.arrow.self.hot{border-width:4px;border-left:none}
.arrow.hot span{font-weight:700}
.roles{display:inline-flex;gap:14px;margin-left:8px}.roles i{display:inline-block;width:3px;height:12px;vertical-align:-2px;margin-right:5px}
@media (max-width:900px){main{padding:24px 14px}h1{font-size:24px}}`;

const SCRIPT = `for (const chip of document.querySelectorAll('.chip')) {
  const on = (v) => document.querySelectorAll('[data-row="' + chip.dataset.for + '"],[data-arrow="' + chip.dataset.for + '"]').forEach((el) => el.classList.toggle('hot', v));
  for (const [e, v] of [['mouseenter', true], ['mouseleave', false], ['focus', true], ['blur', false]]) chip.addEventListener(e, () => on(v));
}`;

export function readAbout(file) {
  const m = readFileSync(file, 'utf8').split('\n', 1)[0].match(/^\/\/ [^:]*: (.*?)(?: Used by:.*)?$/);
  return m ? m[1] : undefined;
}

export function renderMap({ cases, kn }) {
  const byStep = Object.fromEntries(STEPS.map((s) => [s.id, []]));
  const base = (c) => c.id.replace(/-control$/, '');
  const sorted = [...cases].sort((a, b) => base(a).localeCompare(base(b)) || a.id.length - b.id.length);
  for (const c of sorted) byStep[c.step].push(c);
  const head = `<div class="actor"></div>${ACTORS.map((a) => `<div class="actor" style="--hue:${ACTOR_HUE[a]}"><i></i>${a}</div>`).join('')}<div class="actor cases-h">Cases and latest k/n</div>`;
  let row = 2;
  const body = PHASES.map((p, pi) => {
    const steps = STEPS.filter((s) => s.phase === p.id);
    const band = `<div class="phase${pi ? '' : ' first'}" style="grid-row:${row++}">${pi + 1}. ${esc(p.label)}<small>${steps.length} steps</small></div>`;
    return band + steps.map((s) => stepRow(s, STEPS.indexOf(s), row++, byStep[s.id], kn)).join('');
  }).join('');
  const covered = STEPS.filter((s) => byStep[s.id].length).length;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Roles eval scenario map</title>
<style>${STYLE}</style>
<main><h1>Which workflow step each roles eval case tests</h1>
${summary(cases, kn, covered)}
<div class="board"><div class="seq" style="grid-template-columns:40px repeat(${ACTORS.length},minmax(96px,1fr)) minmax(360px,2.4fr)">${head}${body}</div></div></main>
<script>${SCRIPT}</script></html>`;
}

function listRunDirs(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => join(root, e.name))
    .filter((d) => { try { return statSync(join(d, 'report.json')).isFile(); } catch { return false; } })
    .sort((a, b) => statSync(join(a, 'report.json')).mtimeMs - statSync(join(b, 'report.json')).mtimeMs);
}

export function parseArgs(argv) {
  const args = { out: join(resultsRoot, '..', 'roles-map.html'), results: [] };
  let mode = null;
  for (const a of argv) {
    if (a === '--out') mode = 'out';
    else if (a === '--results') mode = 'results';
    else if (mode === 'out') { args.out = resolve(a); mode = null; }
    else if (mode === 'results') args.results.push(resolve(a));
    else throw new Error(`unexpected argument ${a}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dirs = args.results.length ? args.results : listRunDirs(resultsRoot);
  const runs = dirs.map((d) => JSON.parse(readFileSync(join(d, 'report.json'), 'utf8')).results);
  const all = await loadScenarioCases(suiteDir);
  const cases = all.filter((c) => c.role === 'dispatcher' || c.role === 'lead')
    .map((c) => ({ ...c, about: readAbout(join(suiteDir, c.role, `${c.id}.mjs`)) }));
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, renderMap({ cases, kn: selectLatestKn(runs) }));
  console.log(`${args.out}: ${cases.length} cases, ${STEPS.length} steps, ${dirs.length} run dirs`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
