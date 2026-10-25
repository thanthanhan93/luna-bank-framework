#!/usr/bin/env node
// Curate pilot runner. Spec: docs/proposals/2026-10-24-curate-role-split.md (decision 12). Usage: README.md
// Isolation: every model call gets MEMORY_BANK=<sandbox clone, no remote>, an empty CLAUDE_CONFIG_DIR (no hooks, no skills, no settings),
// cwd inside /tmp/curate-pilot. The real bank is never passed to a call; the Write tool is scoped to /tmp/curate-pilot.
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, appendFileSync, rmSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { homedir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';

const HERE = new URL('.', import.meta.url).pathname;
const REPO = join(HERE, '../..').replace(/\/$/, '');
const ROOT = '/tmp/curate-pilot', CFG = join(ROOT, 'cfg'), RUNS = join(ROOT, 'runs');
const PROJECT = 'luna-bank-framework';
const ARMS = { P1: { kind: 'extractor', model: 'haiku', n: 3 }, P2: { kind: 'extractor', model: 'sonnet', n: 3 }, P3: { kind: 'extractor', model: 'sonnet', n: 1 },
  P2b: { kind: 'extractor', model: 'sonnet', n: 3 }, P3s: { kind: 'extractor', model: 'sonnet', n: 1 }, P5: { kind: 'extractor', model: 'sonnet', n: 5 },
  A1: { kind: 'extractor', model: 'sonnet', n: 3 } }; // A1: smoke test of the file-output extractor (commit A) // P2b/P3s/P5: reruns with fixed labels; own sandbox + runs dir (RUNS/<arm>) so P1-P3 results are kept
const ALL = ['P1', 'P2', 'P3'];

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
const opt = { arm: flag('arm', ''), jobs: +flag('jobs', 3), dry: argv.includes('--dry'), force: argv.includes('--force'), judgeModel: flag('judge-model', 'sonnet'),
  only: flag('only', '') ? flag('only').split(',') : null, // substrings of log names (limit logs/units)
  limit: +flag('limit-units', 0), noJudge: argv.includes('--no-judge'), judgeOnly: argv.includes('--judge-only') };
if (!opt.arm || !(opt.arm === 'all' || ARMS[opt.arm])) { console.error('usage: run.mjs --arm P1|P2|P3|P2b|P3s|P5|A1|all [--jobs N] [--dry] [--only substr,..] [--limit-units K] [--no-judge|--judge-only] [--force] [--gt path]'); process.exit(2); }
const arms = opt.arm === 'all' ? ALL : [opt.arm];

const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const sandbox = arm => `${ROOT}/bank-${arm}`;
const fill = (s, v) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? '');
const GT_PATH = flag('gt', join(process.env.MEMORY_BANK || join(homedir(), 'bank'), 'work/luna-bank-framework/docs/2026-10-24-curate-pilot-ground-truth.json')); // resolved at startup: real bank, read-only
if (!existsSync(GT_PATH)) { console.error(`ground truth not found: ${GT_PATH} (pass --gt <path>; it lives in the bank under work/luna-bank-framework/docs/, not in this repo)`); process.exit(2); }
const gt = JSON.parse(readFileSync(GT_PATH, 'utf8'));
const isStub = f => f.includes('-stub-');

function units(sb) { // unit = log + its stub (matched by session:), or an orphan stub
  const d = join(sb, 'work', PROJECT, 'log'), files = readdirSync(d).filter(f => f.endsWith('.md')).sort();
  const sess = f => readFileSync(join(d, f), 'utf8').match(/^session:\s*(\S+)/m)?.[1] || '';
  const stubs = files.filter(isStub), logs = files.filter(f => !isStub(f)), used = new Set(), out = [];
  for (const l of logs) { const s = sess(l), st = s ? stubs.find(x => sess(x) === s) : null; if (st) used.add(st); out.push({ log: l, stub: st || null }); }
  for (const s of stubs) if (!used.has(s)) out.push({ log: s, stub: null, orphan: true });
  return out.filter(u => !opt.only || opt.only.some(o => u.log.includes(o)));
}
const unitText = (sb, u) => {
  const d = join(sb, 'work', PROJECT, 'log'), num = t => t.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');
  return `=== UNIT ${u.log} ===\n--- log ${u.log} (line-numbered) ---\n${num(readFileSync(join(d, u.log), 'utf8'))}\n` + (u.stub ? `--- stub ${u.stub} (line-numbered) ---\n${num(readFileSync(join(d, u.stub), 'utf8'))}\n` : '');
};

function plan(arm) {
  const a = ARMS[arm], sb = sandbox(arm);
  const us = units(existsSync(join(sb, 'work')) ? sb : `${ROOT}/bank`).slice(0, opt.limit || undefined); // before setup the default sandbox (setup.sh) has the same content
  const calls = [];
  for (let i = 0; i < us.length; i += a.n) { const g = us.slice(i, i + a.n); calls.push({ id: `ext-${String(calls.length + 1).padStart(2, '0')}`, arm, model: a.model, kind: a.kind, units: g }); }
  return calls;
}

function exec(args, input, o) {
  return new Promise(res => {
    const t0 = Date.now(), p = spawn('claude', args, { ...o, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', er = '';
    const to = setTimeout(() => { p.kill('SIGKILL'); er += '\nTIMEOUT'; }, o.timeout);
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => er += d);
    p.on('close', code => { clearTimeout(to); res({ code, out, er, ms: Date.now() - t0 }); });
    p.stdin.end(input);
  });
}
function parseResult(r) { // claude -p --output-format json -> {text, usage, cost, ms}
  let j = null; try { j = JSON.parse(r.out.trim().split('\n').filter(l => l.startsWith('{')).pop()); } catch {}
  const u = j?.usage || {};
  return { text: j?.result ?? '', cost: j?.total_cost_usd ?? null, ms: j?.duration_ms ?? r.ms, turns: j?.num_turns ?? null, is_error: j ? !!j.is_error : true, err: j ? '' : (r.er || r.out).slice(-300),
    tokens_in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), tokens_in_uncached: u.input_tokens || 0, tokens_out: u.output_tokens || 0, wall_ms: r.ms };
}
function balanced(s, a) { // end index (inclusive) of the balanced {...} starting at a, string-aware; -1 if unbalanced
  let d = 0, q = false;
  for (let i = a; i < s.length; i++) { const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === '"') q = false; continue; }
    if (c === '"') q = true; else if (c === '{') d++; else if (c === '}' && --d === 0) return i; }
  return -1;
}
function firstJson(s) { // prefer a fenced ```json block, else the first balanced top-level JSON object
  if (!s) return null;
  for (const m of s.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)) { try { return JSON.parse(m[1].trim()); } catch {} }
  for (let a = s.indexOf('{'); a >= 0; a = s.indexOf('{', a + 1)) { const b = balanced(s, a); if (b < 0) continue; try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  return null;
}

const env = sb => ({ ...process.env, CLAUDE_CONFIG_DIR: CFG, MEMORY_BANK: sb });
const READ_TOOLS = ['Read', 'Grep', 'Glob', 'Bash(node:*)', 'Bash(rg:*)', 'Bash(sed:*)', 'Bash(jq:*)', 'Bash(ls:*)'];
const EXTRACT_TOOLS = [...READ_TOOLS, 'Write(//tmp/curate-pilot/**)']; // extractor writes its batch JSON to OUT only

function setup(arm) {
  const sb = sandbox(arm), r = sh('/bin/zsh', [join(HERE, 'setup.sh'), sb]);
  if (r.status !== 0) throw new Error(`setup.sh failed: ${r.stderr.slice(-300)}`);
  sh('node', [join(REPO, 'bin/bank.mjs'), 'search', '--index'], { env: { ...process.env, MEMORY_BANK: sb } }); // pre-build the cache so parallel extractors do not race
  return { sb, base: r.stdout.match(/BASE_SHA=(\w+)/)?.[1] };
}

function outPath(sb, c) { return `${sb}/.cache/curate/pilot-${c.arm}/batch-${c.id}.json`; }
function extractorFiles(sb, c) { // decision 13: system prompt = agent body (no frontmatter), user prompt = task lines; units in a file the agent Reads
  const d = dirname(outPath(sb, c)), sys = join(d, `${c.id}.system.md`), uf = join(d, `batch-${c.id}.prompt.md`);
  writeFileSync(sys, readFileSync(join(REPO, 'agent-skills/curate/agents/curate-extractor.md'), 'utf8').replace(/^---[\s\S]*?---\n/, ''));
  writeFileSync(uf, c.units.map(u => unitText(sb, u)).join('\n'));
  return { sys, prompt: `bank=${sb}\nrepo=${REPO}\nproject=${PROJECT}\nout=${outPath(sb, c)}\nunits=${uf}\n` };
}

async function runCall(arm, c, sb) {
  const dir = join(RUNS, arm), of = join(dir, 'calls', `${c.id}.json`);
  if (existsSync(of) && !opt.force) return JSON.parse(readFileSync(of, 'utf8'));
  mkdirSync(join(dir, 'calls'), { recursive: true });
  mkdirSync(dirname(outPath(sb, c)), { recursive: true }); rmSync(outPath(sb, c), { force: true });
  const { sys, prompt } = extractorFiles(sb, c);
  const args = ['-p', '--model', c.model, '--system-prompt-file', sys, '--output-format', 'json', '--allowedTools', ...EXTRACT_TOOLS, '--disable-slash-commands', '--no-session-persistence', '--add-dir', sb, '--add-dir', REPO];
  const r = parseResult(await exec(args, prompt, { cwd: sb, env: env(sb), timeout: 15 * 60000 }));
  const rec = { arm, call: c.id, model: c.model, kind: c.kind, logs: c.units?.map(u => u.log) ?? null, ...r, parsed: null };
  const o = outPath(sb, c); rec.source = null;
  if (existsSync(o)) { try { rec.parsed = JSON.parse(readFileSync(o, 'utf8')); rec.source = 'file'; } catch {} }
  if (!rec.parsed) { rec.parsed = firstJson(r.text); if (rec.parsed) rec.source = 'text'; }
  if (!rec.parsed) rec.parse_error = true;
  writeFileSync(of, JSON.stringify(rec, null, 1));
  appendFileSync(join(dir, 'calls.jsonl'), JSON.stringify({ ...rec, text: undefined, parsed: undefined }) /* raw extractor text stays in calls/<id>.json */ + '\n');
  return rec;
}

const judgeInput = (log, cands) => JSON.stringify(cands[log] ?? [], null, 1);
async function judgeLog(arm, log, outp) {
  const f = join(RUNS, arm, 'judge', `${log.replace(/\.md$/, '')}.json`);
  if (existsSync(f) && !opt.force) return JSON.parse(readFileSync(f, 'utf8'));
  mkdirSync(join(RUNS, arm, 'judge'), { recursive: true });
  const prompt = fill(readFileSync(join(HERE, 'judge.md'), 'utf8'), { LOG: log, ARM: arm, ARMKIND: 'candidates JSON', GT: JSON.stringify(gt[log], null, 1), OUTPUT: outp });
  const r = parseResult(await exec(['-p', '--model', opt.judgeModel, '--output-format', 'json', '--tools', '', '--disable-slash-commands', '--no-session-persistence'], prompt, { cwd: ROOT, env: { ...process.env, CLAUDE_CONFIG_DIR: CFG }, timeout: 10 * 60000 }));
  const rec = { arm, log, ...r, result: firstJson(r.text) }; // r.text = judge raw text, kept for inspecting parse failures
  if (!rec.result) rec.parse_error = true;
  writeFileSync(f, JSON.stringify(rec, null, 1));
  return rec;
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }

async function runArm(arm) {
  const a = ARMS[arm], calls = plan(arm);
  if (opt.dry) {
    console.log(`[${arm}] ${a.kind} model=${a.model}${` N=${a.n}`} sandbox=${sandbox(arm)} calls=${calls.length}`);
    for (const c of calls) console.log(`  ${c.id}: ${c.units.map(u => u.log.replace(/\.md$/, '') + (u.stub ? '+stub' : '')).join(', ')}`);
    const logs = Object.keys(gt).filter(l => !opt.only || opt.only.some(o => l.includes(o)));
    console.log(`  judge: ${logs.length} calls (${opt.judgeModel}, no tools), output ${RUNS}/${arm}/`);
    return;
  }
  const sb = sandbox(arm);
  if (!opt.judgeOnly) setup(arm);
  mkdirSync(join(RUNS, arm), { recursive: true });
  const recs = opt.judgeOnly ? plan(arm).map(c => JSON.parse(readFileSync(join(RUNS, arm, 'calls', `${c.id}.json`), 'utf8'))) : [];
  if (!opt.judgeOnly) await pool(calls, opt.jobs, async c => { const r = await runCall(arm, c, sb); recs.push(r); console.log(`[${arm}] ${c.id} ${r.is_error ? 'ERROR ' + r.err : 'ok'} cost=$${r.cost} in=${r.tokens_in} out=${r.tokens_out} ${(r.wall_ms / 1000).toFixed(0)}s${r.parse_error ? ' PARSE_ERROR' : ''}`); });
  const cands = {};
  for (const r of recs) for (const [k, v] of Object.entries(r.parsed || {})) cands[k] = (cands[k] || []).concat(v);
  writeFileSync(join(RUNS, arm, 'candidates.json'), JSON.stringify(cands, null, 1));
  if (opt.noJudge) return;
  const logs = Object.keys(gt).filter(l => !opt.only || opt.only.some(o => l.includes(o)));
  await pool(logs, opt.jobs, async l => { const r = await judgeLog(arm, l, judgeInput(l, cands)); console.log(`[${arm}] judge ${l} ${r.parse_error ? 'PARSE_ERROR' : 'ok'} cost=$${r.cost}`); });
}

for (const arm of arms) await runArm(arm);
