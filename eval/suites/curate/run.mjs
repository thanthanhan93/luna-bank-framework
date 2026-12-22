#!/usr/bin/env node
// Curate writer pilot runner (haiku vs sonnet on the cases in cases.mjs). Usage: README.md
// Isolation: every call gets MEMORY_BANK=<fresh case bank under /tmp/curate-roles>, an empty CLAUDE_CONFIG_DIR (no hooks, skills, settings),
// cwd = that bank; Write/Edit are scoped to /tmp/curate-roles (covers the case's stage dir). The real bank is never passed to a call.
// Env goes through envAllowlist (eval/kit/sandbox.mjs: 9router, BANK_BG=1) like the driver; models default to the distinct ROLES models.
import { mkdirSync, writeFileSync, readFileSync, existsSync, appendFileSync, realpathSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROLES } from '../../../bin/feature/curate/runner.mjs';
import { PROJECT, CASES, mkCaseBank, snapshot, check } from './cases.mjs';
import { parseStream as kitParseStream, runClaude } from '../../kit/claude.mjs';
import { parseArgs as kitParseArgs, pool } from '../../kit/pool.mjs';
import { envAllowlist } from '../../kit/sandbox.mjs';
import { createOldCheckout } from '../../../bin/infra/checkout.mjs';
import { summarizeCases, formatReportTable } from '../../kit/report.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const REPO = join(HERE, '../../..').replace(/\/$/, '');

// stream-json text -> tool calls + the final result line
export function parseStream(text) {
  const p = kitParseStream(text);
  const res = p.resultEvent;
  const u = res?.usage || {};
  return {
    toolCalls: p.toolUses,
    reply: res?.result ?? '',
    cost: res?.total_cost_usd ?? null,
    duration_ms: res?.duration_ms ?? null,
    turns: res?.num_turns ?? null,
    usage: u,
    tokens_in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0),
    tokens_out: u.output_tokens || 0,
    is_error: res ? p.isError : true,
    permission_denials: res?.permission_denials ?? [],
  };
}

const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-'); // UTC yyyymmdd-hhmmss
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const reader = (key, fileKey, name) => ctx => { try { return { [key]: JSON.parse(readFileSync(ctx[fileKey], 'utf8')), [`${key}Error`]: null }; } catch (e) { return { [key]: null, [`${key}Error`]: e.code === 'ENOENT' ? `${name} file missing` : `invalid JSON: ${e.message}` }; } };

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
  const base = kitParseArgs(argv, { repeat: 2, jobs: 4, cap: 15 });
  const framework = flag('framework', REPO);
  return {
    ...base,
    models: flag('models', DEFAULT_MODELS.join(',')).split(','),
    framework,
    agentsDir: flag('agents-dir', join(framework, 'prompts/commands/curate/agents')),
    hasExplicitAgentsDir: argv.includes('--agents-dir'),
  };
}

// Child env of one call: allowlisted 9router/timeout env (BANK_BG=1) plus the eval's isolation. Unset 9router vars leave no ANTHROPIC_* key.
export function callEnv(env, cfg, bank) {
  const out = envAllowlist({ baseEnv: env, settingsPath: null, configDir: cfg, bankDir: bank, extra: { BANK_BG: '1' } });
  if (!env.NINEROUTER_URL) delete out.ANTHROPIC_BASE_URL;
  if (!env.NINEROUTER_KEY) delete out.ANTHROPIC_API_KEY;
  if (!env.NINEROUTER_URL && !env.NINEROUTER_KEY) {
    for (const k of Object.keys(out)) {
      if (k.startsWith('ANTHROPIC_')) delete out[k];
    }
  }
  return out;
}

// The role's protocol and glossary slices, built by the framework under test the way the driver does (driver.mjs ctxOf): `--framework` picks old or new text.
export function roleSlice(framework, role, bank) {
  const r = spawnSync('node', [join(framework, 'bin/bank.mjs'), 'context', 'agent', role], { env: envAllowlist({ extra: { MEMORY_BANK: bank } }), encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout.trim()) throw new Error(`context agent ${role} failed in ${framework}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

export const toolScope = root => ['Read', 'Grep', 'Glob', 'Bash(node:*)', 'Bash(MEMORY_BANK=*)', 'Bash(jq:*)', 'Bash(grep:*)', 'Bash(rg:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(sed:*)', `Write(/${root}/**)`, `Edit(/${root}/**)`];

async function runVariant({ variant, framework, agentsDir, models, repeat, jobs, cap, dry, only }) {
  const used = [...new Set(CASES.filter(c => !only || only.includes(c.id)).map(c => c.agent))], files = {};
  for (const k of used) {
    files[k] = join(agentsDir, AGENTS[k].file);
    if (!existsSync(files[k])) { console.error(`${k} agent not found: ${files[k]}`); return { ok: false, exitCode: 2, recs: [] }; }
  }
  const calls = plan(models, repeat, only);

  if (dry) {
    if (variant) console.log(`\n=== ${variant} ===`);
    console.log(`${calls.length} planned calls (models ${models.join(',')} x cases ${[...new Set(calls.map(x => x.c.id))].join(',')} x repeat ${repeat}), cap $${cap}`);
    for (const x of calls) console.log(`  ${x.model} ${x.c.id} r${x.rep}`);
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'roles-dry-'))); let ok = true;
    for (const c of CASES.filter(c => !only || only.includes(c.id))) {
      const verdict = kind => { const ctx = mkCaseBank(join(tmp, `${c.id}-${kind}`, 'bank'), c), before = snapshot(ctx.bank), run = c[kind](ctx); return check(c, ctx, before, snapshot(ctx.bank), run); };
      const g = verdict('good'), b = verdict('bad'), good = g.length === 0, bad = b.length > 0;
      ok &&= good && bad;
      console.log(`${c.id}: good ${good ? 'ok' : `BROKEN (${g[0]})`}, bad ${bad ? 'ok' : 'BROKEN (passed)'}`);
    }
    return { ok, recs: [] };
  }

  const ROOT = (() => { mkdirSync('/tmp/curate-roles', { recursive: true }); return realpathSync('/tmp/curate-roles'); })(), CFG = join(ROOT, 'cfg');
  mkdirSync(CFG, { recursive: true });
  const dir = join(ROOT, 'runs', stamp() + (variant ? `-${variant}` : '')); mkdirSync(join(dir, 'raw'), { recursive: true }); mkdirSync(join(dir, 'banks'), { recursive: true });
  const sysFile = {};
  for (const k of used) { sysFile[k] = join(dir, `${k}.system.md`); writeFileSync(sysFile[k], readFileSync(files[k], 'utf8').replace(/^---[\s\S]*?\n---\n/, '')); }
  const TOOLS = toolScope(ROOT);
  const recs = []; let spent = 0;
  console.log(`run dir ${dir}: ${calls.length} calls, ${jobs} jobs, cap $${cap}`);

  const { stoppedByCap } = await pool(calls, jobs, async ({ model, c, rep }) => {
    const tag = `${model}-${c.id}-${rep}`, ctx = mkCaseBank(join(dir, 'banks', tag), c);
    spawnSync('node', [join(REPO, 'bin/bank.mjs'), 'search', '--index'], { env: envAllowlist({ extra: { MEMORY_BANK: ctx.bank } }), stdio: 'ignore' });
    const before = snapshot(ctx.bank);
    const ag = AGENTS[c.agent], prompt = ag.prompt(ctx) + '\n' + roleSlice(framework, c.agent, ctx.bank);
    const r = await runClaude({
      model,
      stdin: prompt,
      systemPromptFile: sysFile[c.agent],
      allowedTools: TOOLS,
      disableSlashCommands: true,
      noSessionPersistence: true,
      addDirs: [ctx.bank, REPO],
      cwd: ctx.bank,
      env: callEnv(process.env, CFG, ctx.bank),
      timeoutMs: 10 * 60000,
    });
    writeFileSync(join(dir, 'raw', `${tag}.jsonl`), r.stdout + (r.stderr ? `\n# stderr\n${r.stderr}\n` : ''));
    const s = parseStream(r.stdout), after = snapshot(ctx.bank);
    const problems = check(c, ctx, before, after, { ...ag.read(ctx), toolCalls: s.toolCalls, reply: s.reply });
    const rec = {
      model, case: c.id, rep, variant: variant || 'new', pass: problems.length === 0, problems,
      cost: s.cost, duration_ms: s.duration_ms ?? r.durationMs, turns: s.turns, tokens_in: s.tokens_in, tokens_out: s.tokens_out,
      toolCalls: s.toolCalls.length, searches: s.toolCalls.filter(t => t.name === 'Bash' && /bank\.mjs search/.test(t.input?.command || '')).map(t => t.input.command),
      permission_denials: s.permission_denials, is_error: s.is_error,
    };
    spent += s.cost || 0; recs.push(rec);
    appendFileSync(join(dir, 'results.jsonl'), JSON.stringify(rec) + '\n');
    console.log(`${rec.pass ? 'PASS' : 'FAIL'} ${tag} $${(s.cost || 0).toFixed(3)} ${((rec.duration_ms || 0) / 1000).toFixed(0)}s (spent $${spent.toFixed(3)})`);
    return { cost: s.cost || 0 };
  }, { cap });

  if (stoppedByCap) console.log(`cap reached ($${spent.toFixed(3)} >= $${cap}): no new calls`);
  const text = summarize(recs, models, [...new Set(calls.map(x => x.c.id))]) + `\n\ntotal cost $${spent.toFixed(3)} of cap $${cap}${stoppedByCap ? ' (cap reached, run incomplete)' : ''}\nrun dir ${dir}`;
  writeFileSync(join(dir, 'summary.txt'), text + '\n');
  console.log('\n' + text);
  return { ok: true, recs };
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = parseArgs(argv);
  const unknown = (opt.only || []).filter(o => !CASES.some(c => c.id === o));
  if (unknown.length || !(opt.repeat >= 1) || !(opt.jobs >= 1)) {
    console.error(`usage: run.mjs [--models ${DEFAULT_MODELS}] [--repeat 2] [--jobs 4] [--only ${CASES.map(c => c.id).join(',')}] [--cap 15] [--framework checkout] [--agents-dir dir] [--old] [--new] [--dry]${unknown.length ? ` (unknown case: ${unknown})` : ''}`);
    process.exit(2);
  }

  const runBoth = opt.old && opt.new;
  const oldCo = opt.old ? createOldCheckout(REPO) : null;
  let exitCode = null;
  try {
    if (runBoth) {
      const oldRes = await runVariant({ ...opt, variant: 'old', framework: oldCo.path, agentsDir: join(oldCo.path, 'prompts/commands/curate/agents') });
      if (oldRes.exitCode) {
        exitCode = oldRes.exitCode;
      } else {
        const newRes = await runVariant({ ...opt, variant: 'new' });
        if (newRes.exitCode) exitCode = newRes.exitCode;
        else if (opt.dry) exitCode = oldRes.ok && newRes.ok ? 0 : 1;
        else {
          const samples = [...oldRes.recs, ...newRes.recs].map(r => ({ id: `${r.model}:${r.case}`, variant: r.variant, pass: r.pass, cost: r.cost ?? 0 }));
          console.log('\n' + formatReportTable(summarizeCases(samples)));
        }
      }
    } else {
      const fw = oldCo ? oldCo.path : opt.framework;
      const ad = oldCo && !opt.hasExplicitAgentsDir ? join(oldCo.path, 'prompts/commands/curate/agents') : opt.agentsDir;
      const res = await runVariant({ ...opt, variant: null, framework: fw, agentsDir: ad });
      if (res.exitCode) exitCode = res.exitCode;
      else if (opt.dry) exitCode = res.ok ? 0 : 1;
    }
  } finally {
    oldCo?.remove();
  }
  if (exitCode !== null) process.exit(exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
