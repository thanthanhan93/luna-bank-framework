#!/usr/bin/env node
// Curate writer pilot runner (haiku vs sonnet on the cases in cases.mjs). Usage: README.md
// Isolation: every call gets MEMORY_BANK=<fresh case bank under /tmp/curate-roles>, an empty CLAUDE_CONFIG_DIR (no hooks, skills, settings),
// cwd = that bank; Write/Edit are scoped to /tmp/curate-roles (covers the case's stage dir). The real bank is never passed to a call.
// Env goes through evalEnv (eval/env.mjs: 9router, BANK_BG=1) like the driver; models default to the distinct ROLES models.
import { mkdirSync, writeFileSync, readFileSync, existsSync, appendFileSync, realpathSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROLES } from '../../bin/feature/curate/runner.mjs';
import { PROJECT, CASES, mkCaseBank, snapshot, check } from './cases.mjs';
import { evalEnv } from '../env.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const REPO = join(HERE, '../..').replace(/\/$/, '');

// stream-json text -> tool calls + the final result line
export function parseStream(text) {
  const toolCalls = []; let res = null;
  for (const line of String(text).split('\n')) {
    if (!line.startsWith('{')) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    if (j.type === 'assistant') for (const c of [].concat(j.message?.content || [])) { if (c?.type === 'tool_use') toolCalls.push({ name: c.name, input: c.input }); }
    else if (j.type === 'result') res = j;
  }
  const u = res?.usage || {};
  return { toolCalls, reply: res?.result ?? '', cost: res?.total_cost_usd ?? null, duration_ms: res?.duration_ms ?? null, turns: res?.num_turns ?? null, usage: u,
    tokens_in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), tokens_out: u.output_tokens || 0,
    is_error: res ? !!res.is_error : true, permission_denials: res?.permission_denials ?? [] };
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

async function pool(items, n, fn) { // run fn over items with n workers; items are picked in order
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, n) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-'); // UTC yyyymmdd-hhmmss
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const reader = (key, fileKey, name) => ctx => { try { return { [key]: JSON.parse(readFileSync(ctx[fileKey], 'utf8')), [`${key}Error`]: null }; } catch (e) { return { [key]: null, [`${key}Error`]: e.code === 'ENOENT' ? `${name} file missing` : `invalid JSON: ${e.message}` }; } };

// One config per case agent kind: system-prompt file, task prompt lines, output reader (-> keys of the run object that check() reads).
export const AGENTS = {
  writer: { file: 'curate-writer.md', read: reader('report', 'report', 'report'),
    prompt: ctx => `bank=${ctx.bank}\nrepo=${REPO}\nproject=${PROJECT}\ntarget=${ctx.slug}\nfacts=${ctx.facts}\nout=${ctx.report}\n${ctx.stage ? `stage=${ctx.stage}\n` : ''}` },
  extractor: { file: 'curate-extractor.md', read: reader('extract', 'extractOut', 'extractor'),
    prompt: ctx => `bank=${ctx.bank}\nrepo=${ctx.repo}\nproject=${PROJECT}\nout=${ctx.extractOut}\nunits=${ctx.units}\n` },
  drafter: { file: 'curate-drafter.md', read: reader('drafts', 'draftsOut', 'drafter'),
    prompt: ctx => `bank=${ctx.bank}\nrepo=${REPO}\nproject=${PROJECT}\nout=${ctx.draftsOut}\nlessons=${ctx.lessons}\nindex=${ctx.index}\nrules=${ctx.rules}\nskills=${ctx.skills}\ndecisions=${ctx.decisions}\ndecisions_skill=${ctx.decisionsSkill}\n` },
};

export function plan(models, repeat, only) { // case-major, then rep, then model: a cap stop leaves both models comparable
  const calls = [];
  for (const c of CASES.filter(c => !only || only.includes(c.id))) for (let rep = 1; rep <= repeat; rep++) for (const model of models) calls.push({ model, c, rep });
  return calls;
}

function summarize(recs, models, cases) {
  const L = [], pad = (s, n) => String(s).padEnd(n);
  L.push(pad('case', 14) + models.map(m => pad(m, 10)).join(''));
  for (const c of cases) L.push(pad(c, 14) + models.map(m => { const r = recs.filter(x => x.model === m && x.case === c); return pad(`${r.filter(x => x.pass).length}/${r.length}`, 10); }).join(''));
  L.push('');
  for (const m of models) {
    const r = recs.filter(x => x.model === m);
    L.push(`${m}: pass ${r.filter(x => x.pass).length}/${r.length}, cost $${r.reduce((s, x) => s + (x.cost || 0), 0).toFixed(3)}, mean ${(mean(r.map(x => x.duration_ms || 0)) / 1000).toFixed(1)}s, mean tokens in ${Math.round(mean(r.map(x => x.tokens_in)))} out ${Math.round(mean(r.map(x => x.tokens_out)))}`);
  }
  const bad = recs.filter(x => !x.pass);
  if (bad.length) L.push('', 'failures:');
  for (const x of bad) L.push(`- ${x.model} ${x.case} r${x.rep}${x.is_error ? ' (is_error)' : ''}: ${x.problems.slice(0, 2).join(' | ')}`);
  return L.join('\n');
}

export const DEFAULT_MODELS = [...new Set(Object.values(ROLES).map(r => r.model))].sort();

export function parseArgs(argv) {
  const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
  const framework = flag('framework', REPO);
  return { models: flag('models', DEFAULT_MODELS.join(',')).split(','), repeat: +flag('repeat', 2), jobs: +flag('jobs', 4), cap: +flag('cap', 15), dry: argv.includes('--dry'),
    only: flag('only', '') ? flag('only').split(',') : null, framework, agentsDir: flag('agents-dir', join(framework, 'prompts/commands/curate/agents')) };
}

// Child env of one call: allowlisted 9router/timeout env (BANK_BG=1) plus the eval's isolation. Unset 9router vars leave no ANTHROPIC_* key.
export function callEnv(env, cfg, bank) {
  const out = evalEnv({ BANK_BG: '1', CLAUDE_CONFIG_DIR: cfg, MEMORY_BANK: bank }, env);
  if (!env.NINEROUTER_URL) delete out.ANTHROPIC_BASE_URL;
  if (!env.NINEROUTER_KEY) delete out.ANTHROPIC_API_KEY;
  return out;
}

// The role's protocol and glossary slices, built by the framework under test the way the driver does (driver.mjs ctxOf): `--framework` picks old or new text.
export function roleSlice(framework, role, bank) {
  const r = spawnSync('node', [join(framework, 'bin/bank.mjs'), 'context', 'agent', role], { env: evalEnv({ MEMORY_BANK: bank }), encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout.trim()) throw new Error(`context agent ${role} failed in ${framework}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

export const toolScope = root => ['Read', 'Grep', 'Glob', 'Bash(node:*)', 'Bash(MEMORY_BANK=*)', 'Bash(jq:*)', 'Bash(grep:*)', 'Bash(rg:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(sed:*)', `Write(/${root}/**)`, `Edit(/${root}/**)`];

async function main() {
  const argv = process.argv.slice(2), { models, repeat, jobs, cap, dry, only, agentsDir, framework } = parseArgs(argv);
  const unknown = (only || []).filter(o => !CASES.some(c => c.id === o));
  if (unknown.length || !(repeat >= 1) || !(jobs >= 1)) { console.error(`usage: run.mjs [--models ${DEFAULT_MODELS}] [--repeat 2] [--jobs 4] [--only ${CASES.map(c => c.id).join(',')}] [--cap 15] [--framework checkout] [--agents-dir dir] [--dry]${unknown.length ? ` (unknown case: ${unknown})` : ''}`); process.exit(2); }
  const used = [...new Set(CASES.filter(c => !only || only.includes(c.id)).map(c => c.agent))], files = {};
  for (const k of used) {
    files[k] = join(agentsDir, AGENTS[k].file);
    if (!existsSync(files[k])) { console.error(`${k} agent not found: ${files[k]}`); process.exit(2); }
  }
  const calls = plan(models, repeat, only);

  if (dry) {
    console.log(`${calls.length} planned calls (models ${models.join(',')} x cases ${[...new Set(calls.map(x => x.c.id))].join(',')} x repeat ${repeat}), cap $${cap}`);
    for (const x of calls) console.log(`  ${x.model} ${x.c.id} r${x.rep}`);
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'roles-dry-'))); let ok = true;
    for (const c of CASES.filter(c => !only || only.includes(c.id))) {
      const verdict = kind => { const ctx = mkCaseBank(join(tmp, `${c.id}-${kind}`, 'bank'), c), before = snapshot(ctx.bank), run = c[kind](ctx); return check(c, ctx, before, snapshot(ctx.bank), run); };
      const g = verdict('good'), b = verdict('bad'), good = g.length === 0, bad = b.length > 0;
      ok &&= good && bad;
      console.log(`${c.id}: good ${good ? 'ok' : `BROKEN (${g[0]})`}, bad ${bad ? 'ok' : 'BROKEN (passed)'}`);
    }
    process.exit(ok ? 0 : 1);
  }

  const ROOT = (() => { mkdirSync('/tmp/curate-roles', { recursive: true }); return realpathSync('/tmp/curate-roles'); })(), CFG = join(ROOT, 'cfg');
  mkdirSync(CFG, { recursive: true });
  const dir = join(ROOT, 'runs', stamp()); mkdirSync(join(dir, 'raw'), { recursive: true }); mkdirSync(join(dir, 'banks'), { recursive: true });
  const sysFile = {};
  for (const k of used) { sysFile[k] = join(dir, `${k}.system.md`); writeFileSync(sysFile[k], readFileSync(files[k], 'utf8').replace(/^---[\s\S]*?\n---\n/, '')); }
  const TOOLS = toolScope(ROOT);
  const recs = []; let spent = 0, capped = false;
  console.log(`run dir ${dir}: ${calls.length} calls, ${jobs} jobs, cap $${cap}`);

  await pool(calls, jobs, async ({ model, c, rep }) => {
    if (spent >= cap) { if (!capped) { capped = true; console.log(`cap reached ($${spent.toFixed(3)} >= $${cap}): no new calls`); } return; }
    const tag = `${model}-${c.id}-${rep}`, ctx = mkCaseBank(join(dir, 'banks', tag), c);
    spawnSync('node', [join(REPO, 'bin/bank.mjs'), 'search', '--index'], { env: evalEnv({ MEMORY_BANK: ctx.bank }), stdio: 'ignore' });
    const before = snapshot(ctx.bank);
    const ag = AGENTS[c.agent], prompt = ag.prompt(ctx) + '\n' + roleSlice(framework, c.agent, ctx.bank);
    const args = ['-p', '--model', model, '--system-prompt-file', sysFile[c.agent], '--output-format', 'stream-json', '--verbose', '--allowedTools', ...TOOLS, '--disable-slash-commands', '--no-session-persistence', '--add-dir', ctx.bank, '--add-dir', REPO];
    const r = await exec(args, prompt, { cwd: ctx.bank, env: callEnv(process.env, CFG, ctx.bank), timeout: 10 * 60000 });
    writeFileSync(join(dir, 'raw', `${tag}.jsonl`), r.out + (r.er ? `\n# stderr\n${r.er}\n` : ''));
    const s = parseStream(r.out), after = snapshot(ctx.bank);
    const problems = check(c, ctx, before, after, { ...ag.read(ctx), toolCalls: s.toolCalls, reply: s.reply });
    const rec = { model, case: c.id, rep, pass: problems.length === 0, problems, cost: s.cost, duration_ms: s.duration_ms ?? r.ms, turns: s.turns, tokens_in: s.tokens_in, tokens_out: s.tokens_out,
      toolCalls: s.toolCalls.length, searches: s.toolCalls.filter(t => t.name === 'Bash' && /bank\.mjs search/.test(t.input?.command || '')).map(t => t.input.command),
      permission_denials: s.permission_denials, is_error: s.is_error };
    spent += s.cost || 0; recs.push(rec);
    appendFileSync(join(dir, 'results.jsonl'), JSON.stringify(rec) + '\n');
    console.log(`${rec.pass ? 'PASS' : 'FAIL'} ${tag} $${(s.cost || 0).toFixed(3)} ${((rec.duration_ms || 0) / 1000).toFixed(0)}s (spent $${spent.toFixed(3)})`);
  });

  const text = summarize(recs, models, [...new Set(calls.map(x => x.c.id))]) + `\n\ntotal cost $${spent.toFixed(3)} of cap $${cap}${capped ? ' (cap reached, run incomplete)' : ''}\nrun dir ${dir}`;
  writeFileSync(join(dir, 'summary.txt'), text + '\n');
  console.log('\n' + text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
