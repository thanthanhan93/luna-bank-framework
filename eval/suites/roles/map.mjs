// Roles eval scenario map: renders the step registry as a sequence-swimlane HTML page with one chip per case colored by its latest k/n. Run: node eval/suites/roles/map.mjs [--out file] [--results <runDir>...]. Used by: owner.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScenarioCases } from '../../methods/scenario/scenario.mjs';
import { ACTORS, STEPS } from './steps.mjs';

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

function chip(c, kn) {
  const r = kn[c.id];
  const ctl = c.id.endsWith('-control');
  const label = c.id.replace(/^(dispatcher|lead)-/, '').replace(/-control$/, '');
  return `<span class="chip ${shade(r)}${ctl ? ' ctl' : ''}" title="${esc(c.id)}${r ? ` ${r.k}/${r.n}` : ' not run'}">${ctl ? '◦ ' : ''}${esc(label)} <b>${r ? `${r.k}/${r.n}` : '–'}</b></span>`;
}

function stepRow(step, i, cases, kn) {
  const n = ACTORS.length;
  const fi = ACTORS.indexOf(step.from);
  const ti = ACTORS.indexOf(step.to);
  const lo = Math.min(fi, ti);
  const hi = Math.max(fi, ti);
  const tone = worst(cases.map((c) => shade(kn[c.id])));
  const row = i + 2;
  const lives = ACTORS.map((_, c) => `<div class="life" style="grid-column:${c + 1};grid-row:${row}"></div>`).join('');
  const arrow = fi === ti
    ? `<div class="arrow self ${tone}" data-step="${step.id}" style="grid-column:${fi + 1};grid-row:${row}"><span>${esc(step.label)}</span></div>`
    : `<div class="arrow ${ti > fi ? 'right' : 'left'} ${tone}" data-step="${step.id}" style="grid-column:${lo + 1} / ${hi + 2};grid-row:${row};margin:0 calc(100% / ${2 * (hi - lo + 1)})"><span>${esc(step.label)}</span></div>`;
  const chips = cases.length ? cases.map((c) => chip(c, kn)).join('') : '<span class="gap">no case</span>';
  return `${lives}${arrow}<div class="cases" style="grid-column:${n + 1};grid-row:${row}">${chips}</div>`;
}

const STYLE = `body{font:13px system-ui;margin:24px;background:#fafafa;color:#222}
h1{font-size:18px;margin:0 0 4px}.sub{color:#666;margin:4px 0 14px}
.chip{display:inline-block;border-radius:5px;padding:2px 6px;margin:2px;font-size:11px;white-space:nowrap}
.chip.ctl{font-style:italic}
.green{background:#dcf3e2}.amber{background:#fbeccb}.red{background:#f8d6d4}.gray{background:#eee;color:#777}
.gap{color:#c55;font-style:italic;font-size:11px}
.legend span{display:inline-block;padding:2px 8px;border-radius:5px;margin-right:6px}
.seq{display:grid;grid-auto-rows:minmax(34px,auto);position:relative}
.actor{font-weight:600;text-align:center;padding:6px;border-bottom:2px solid #333;background:#fff;position:sticky;top:0;z-index:2}
.life{border-left:1px dashed #ccc;margin-left:50%}
.arrow{position:relative;align-self:center;height:0;border-top:2px solid #555}
.arrow span{position:absolute;top:-17px;left:50%;transform:translateX(-50%);font-size:11px;background:#fafafa;padding:0 4px;white-space:nowrap}
.arrow.right::after,.arrow.left::before{content:'';position:absolute;top:-6px;border:5px solid transparent}
.arrow.right::after{right:-2px;border-left:8px solid currentColor}
.arrow.left::before{left:-2px;border-right:8px solid currentColor}
.arrow.green{border-color:#2e9d57;color:#2e9d57}.arrow.amber{border-color:#d59a1b;color:#d59a1b}.arrow.red{border-color:#cf3f37;color:#cf3f37}.arrow.empty{border-top-style:dashed;border-color:#d88;color:#d88}.arrow.gray{border-color:#999;color:#999}
.arrow.self{height:16px;border:2px solid;border-left:none;border-radius:0 8px 8px 0;width:30px;margin-left:50%;background:transparent}
.arrow.self.empty{border-style:dashed;border-left:none}
.arrow.self span{left:40px;top:0;transform:none}
.cases{padding:2px 0 2px 10px;border-left:1px solid #eee}`;

export function renderMap({ cases, kn }) {
  const byStep = Object.fromEntries(STEPS.map((s) => [s.id, []]));
  for (const c of cases) byStep[c.step].push(c);
  const head = ACTORS.map((a) => `<div class="actor">${a}</div>`).join('');
  const rows = STEPS.map((s, i) => stepRow(s, i, byStep[s.id], kn)).join('');
  return `<!doctype html><meta charset="utf-8"><title>Roles scenario map</title>
<style>${STYLE}</style>
<h1>Roles eval: scenario map</h1>
<div class="sub">One arrow per workflow interaction; chips are the dispatcher and lead cases that test it, colored by the latest valid k/n. ◦ = control case.</div>
<div class="legend sub"><span class="green">all pass</span><span class="amber">partial</span><span class="red">0/n</span><span class="gray">not run</span><span style="border:1px dashed #d88">no case</span></div>
<div class="seq" style="grid-template-columns:repeat(${ACTORS.length},1fr) 2.2fr">${head}<div class="actor">cases (k/n)</div>${rows}</div>`;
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
  const cases = all.filter((c) => c.role === 'dispatcher' || c.role === 'lead');
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, renderMap({ cases, kn: selectLatestKn(runs) }));
  console.log(`${args.out}: ${cases.length} cases, ${STEPS.length} steps, ${dirs.length} run dirs`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
