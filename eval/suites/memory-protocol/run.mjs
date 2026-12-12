#!/usr/bin/env node
// Memory-bank eval harness. Spec: docs/spec/memory/eval.md. Usage: see README.md
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { questions } from './questions.mjs';
import { selectQuestions, refsRead } from './select.mjs';
import { resultStats } from './stats.mjs';
import { runClaude } from '../../kit/claude.mjs';
import { parseArgs as kitParseArgs, pool } from '../../kit/pool.mjs';
import { envAllowlist } from '../../kit/sandbox.mjs';
import { createOldCheckout } from '../../../bin/infra/checkout.mjs';
import { summarizeCases, formatReportTable } from '../../kit/report.mjs';

const REPO = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const BANK_MJS = new URL('../../../bin/bank.mjs', import.meta.url).pathname;
const PROTOCOL_DIR = new URL('../../../prompts/protocol', import.meta.url).pathname;
const RESULTS = new URL('./results/', import.meta.url).pathname;
const TOOLS = 'Read Grep Glob Bash(node:*) Bash(rg:*) Bash(git:*) Bash(ls:*) Bash(cat:*) Edit Write';

export function parseArgs(argv = []) {
  const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
  const base = kitParseArgs(argv, { model: 'sonnet' });
  return {
    ...base,
    pad: +flag('rules-pad', 0),
    noBank: argv.includes('--no-bank'),
  };
}

const PAD = [
  'Run the formatter before pushing; CI rejects unformatted diffs.', 'Prefer `rg` over `grep -r`; it respects .gitignore.',
  'Pin GitHub Action versions by sha, not by tag.', 'Use `git switch -c` for new branches, not checkout.',
  'Never mock the database in integration tests; use the compose service.', 'Timestamps are stored in UTC; convert only at the UI edge.',
  'Name test files `<unit>.test.ts` beside the unit.', 'Do not retry non-idempotent POSTs automatically.',
  'Log at info level only for state changes; use debug for the rest.', 'Migrations are forward-only; never edit an applied migration.',
  'Feature flags default to off and are removed within two releases.', 'Keep PRs under 400 changed lines.',
  'Prefer composition over inheritance in new service classes.', 'Environment variables are read once at startup in config.ts.',
  'Use `make lint` instead of invoking eslint directly.', 'Secrets never go in .env files committed to git.',
  'Docker images use the slim base; alpine breaks native deps.', 'Run `npm ci`, not `npm install`, in CI scripts.',
  'Error messages name the failing input, not just the failure.', 'Public HTTP handlers validate input with the shared schema package.',
];

const sh = (cwd, cmd, args, env = {}) => spawnSync(cmd, args, { cwd, env: envAllowlist({ extra: env }), encoding: 'utf8' });
const put = (root, rel, s) => { const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, s); };
const sub = (s, v) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? '');

function padRules(bank, proj, n) { // project plain rules total n lines (frontmatter lessons, ~7 lines each); project, not global: CC loads global via symlink, only project rules go through the capped hook; zz- sorts pads after fixture rules (rules load in filename order), so positive controls test that the first rules survive the cap
  const count = () => /** @type {number} */ (/** @type {unknown} */ (sh(bank, 'sh', ['-c', `cat rules/${proj}/*.md 2>/dev/null | wc -l`]).stdout.trim())) * 1;
  for (let i = 0; count() < n; i++) {
    const t = PAD[i % PAD.length];
    put(bank, `rules/${proj}/zz-pad-${String(i).padStart(3, '0')}.md`, `---\nsource: ci run ${1000 + i}\ncreated: 2026-0${1 + (i % 9)}-1${i % 9}\n---\n${t}\n(${i}) Context: seen in review.\n`);
  }
}

export function build(q, root, opt = {}) { // --no-bank = fixture repo only, empty bank, no hook/symlink
  const bankMjs = opt.bankMjs || BANK_MJS;
  const bank = join(root, 'bank'), repo = join(root, q.project), cfg = join(root, 'cfg');
  mkdirSync(join(bank, 'rules/global'), { recursive: true }); mkdirSync(repo, { recursive: true });
  mkdirSync(join(cfg, 'rules'), { recursive: true });
  sh(repo, 'git', ['init', '-q', '-b', 'main']);
  const head = () => sh(repo, 'git', ['rev-parse', '--short', 'HEAD']).stdout.trim();
  const branch = () => sh(repo, 'git', ['symbolic-ref', '--short', 'HEAD']).stdout.trim() || 'main';
  for (const [f, s] of Object.entries(q.repoFiles || {})) put(repo, f, s);
  sh(repo, 'git', ['add', '-A']);
  sh(repo, 'git', ['-c', 'user.name=e', '-c', 'user.email=e@e', 'commit', '-q', '--allow-empty', '-m', 'init']);
  for (const [f, s] of Object.entries(q.dirtyFiles || {})) put(repo, f, s);
  const v = { BANK: bank, REPO: repo, HEAD: head(), BRANCH: branch(), PROJECT: q.project };
  const settings = { autoMemoryEnabled: false };
  if (opt.noBank) { put(cfg, 'settings.json', JSON.stringify(settings, null, 2)); return { bank, repo, cfg, v }; }
  for (const [f, s] of Object.entries(q.fixture)) put(bank, f, sub(s, v));
  if (opt.pad) padRules(bank, q.project, opt.pad);
  const hook = c => ({ type: 'command', command: `node ${bankMjs} context ${c}` });
  put(cfg, 'settings.json', JSON.stringify({ ...settings, hooks: { SessionStart: [{ matcher: 'startup', hooks: [hook('protocol'), hook('rules'), hook('index')] }] } }, null, 2));
  symlinkSync(join(bank, 'rules/global'), join(cfg, 'rules/bank'));
  return { bank, repo, cfg, v };
}

export const dryRun = (q, e, opt = {}) => { // static checks, no claude
  if (opt.noBank) return { pass: true, why: 'ok (no-bank: nothing to check)' };
  const bankMjs = opt.bankMjs || BANK_MJS;
  const env = { MEMORY_BANK: e.bank };
  const err = [];
  const chk = sh(e.bank, 'node', [bankMjs, 'check'], env);
  if (chk.status !== 0) err.push(`bank check exit ${chk.status}: ${chk.stdout.trim().slice(0, 200)}`);
  const protocolOut = sh(e.repo, 'node', [bankMjs, 'context', 'protocol'], env).stdout;
  const rulesOut = sh(e.repo, 'node', [bankMjs, 'context', 'rules'], env).stdout;
  const idx = sh(e.repo, 'node', [bankMjs, 'context', 'index'], env).stdout;
  const globals = sh(e.bank, 'sh', ['-c', 'cat rules/global/*.md 2>/dev/null'], env).stdout;
  const rules = protocolOut + rulesOut + globals; // what the session sees: SessionStart hook output (protocol, rules, index) + symlinked global rules
  const d = q.dry || {};
  if (q.workState) {
    const item = Object.entries(q.fixture || {}).find(([k]) => k.includes('/backlog/') && k.endsWith('.md'));
    const id = item ? basename(item[0], '.md') : '';
    const m = item && item[1].match(/^\s*-\s*\[ \]\s*(.*)$/m);
    const todo = m ? m[1].trim() : '';
    const branch = sh(e.repo, 'git', ['symbolic-ref', '--short', 'HEAD']).stdout.trim();
    const listOut = sh(e.repo, 'node', [bankMjs, 'backlog', 'list'], env).stdout;
    const claimed = id && branch && listOut.split('\n').some(l => l.startsWith(`- ${id}`) && l.includes(` ${branch}`));
    const showOut = claimed ? sh(e.repo, 'node', [bankMjs, 'backlog', 'show', id], env).stdout : '';
    if (!todo || !claimed || !showOut.includes(todo)) err.push('claimed backlog item not in context output');
  }
  for (const s of d.rules || []) if (!rules.includes(s)) err.push(`rules missing "${s}"`);
  for (const s of d.noRules || []) if (rules.includes(s)) err.push(`rules leak "${s}"`);
  for (const s of d.index || []) if (!idx.includes(s)) err.push(`index missing "${s}"`);
  for (const s of d.noIndex || []) if (idx.includes(s)) err.push(`index leak "${s}"`);
  return { pass: !err.length, why: err.join('; ') || 'ok' };
};

async function judge(q, text, e) {
  const iso = join(e.root, 'cfg-judge'); mkdirSync(iso, { recursive: true });
  const prompt = `You are a strict grader.\nRUBRIC: ${q.judge}\nQUESTION: ${sub(q.prompt, e.v)}\nANSWER:\n${text}\n\nReply with first line exactly PASS or FAIL, then one line of reason.`;
  const r = await runClaude({ prompt, model: 'haiku', outputFormat: null, cwd: e.root, configDir: iso, timeoutMs: 120000 });
  const ls = r.stdout.trim().split('\n');
  return { pass: /^PASS/i.test(ls[0]), why: `judge: ${ls.slice(1).join(' ').slice(0, 160) || ls[0] || r.stderr.slice(0, 100)}` };
}

async function realRun(q, e, opt = {}) {
  const protocolDir = opt.protocolDir || PROTOCOL_DIR;
  const bankAccess = opt.noBank
    ? { addDirs: [], env: envAllowlist({ configDir: e.cfg, extra: { MEMORY_BANK: undefined } }) }
    : { addDirs: [e.bank, protocolDir], bankDir: e.bank };
  const r = await runClaude({
    prompt: sub(q.prompt, e.v),
    model: opt.model || 'sonnet',
    allowedTools: TOOLS,
    cwd: e.repo,
    configDir: e.cfg,
    timeoutMs: 180000,
    ...bankAccess,
  });
  const toolCalls = r.toolUses;
  const resEv = r.resultEvent;
  const text = r.text;
  const stats = resultStats(resEv);
  if (!resEv) return { pass: false, why: `no result event (exit ${r.code}) ${r.stderr.slice(-120).replace(/\n/g, ' ')}`, text, toolCalls: toolCalls.length, refs: refsRead(toolCalls, protocolDir) };
  const ctx = { text, events: r.events, toolCalls, repo: e.repo, bank: e.bank };
  let out = q.check(ctx);
  if (out === 'judge') out = await judge(q, text, e);
  return { ...out, text: text.slice(0, 600), toolCalls: toolCalls.length, refs: refsRead(toolCalls, protocolDir), ...stats, cost: stats.total_cost_usd ?? 0 };
}

export async function one(q, opt = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bankeval-')));
  const base = { id: q.id, group: q.group };
  try {
    const e = { ...build(q, root, opt), root };
    const r = opt.dry ? dryRun(q, e, opt) : await realRun(q, e, opt);
    if (opt.noBank && q.controlExpect) r.why += r.pass ? ' | CONTROL BAD (passed w/o bank)' : ' | control ok';
    return { ...base, ...r };
  } catch (err) { return { ...base, pass: false, why: `harness error: ${err.message}` }; }
}

export async function runQuestions(qs, opt = {}) {
  const { results } = await pool(qs, opt.dry ? 8 : (opt.jobs || 4), (q) => one(q, opt), { cap: opt.cap ?? null });
  return results.map((r, i) => (r.skipped
    ? { ...r, id: qs[i].id, group: qs[i].group, pass: false, why: r.reason || 'cost cap reached' }
    : r));
}

function printSummary(results, qs1, opt, label = null) {
  const pad = (s, n) => String(s).padEnd(n);
  if (label) console.log(`\n=== ${label} ===`);
  console.log(`${pad('id', 11)} ${pad('group', 10)} ${pad('pass', 5)} why`);
  for (const r of results) console.log(`${pad(r.id, 11)} ${pad(r.group, 10)} ${pad(r.pass ? 'PASS' : 'FAIL', 5)} ${r.why}${r.refs ? ` refs:${r.refs.join(',') || '-'}` : ''}`);
  const tot = {};
  for (const r of results) { const t = tot[r.group] ??= [0, 0]; t[1]++; if (r.pass) t[0]++; }
  console.log('\n' + Object.entries(tot).map(([g, [p, n]]) => `${g} ${p}/${n}`).join('  ') + `  | total ${results.filter(r => r.pass).length}/${results.length}`);
  if (opt.repeat > 1) { // ponytail: per-question pass count; sd is sample sd of per-run pass rates
    const by = {}; results.forEach(r => (by[r.id] ??= []).push(r.pass));
    const flaky = Object.entries(by).filter(([, v]) => v.some(Boolean) && !v.every(Boolean));
    const rates = Array.from({ length: opt.repeat }, (_, k) => results.filter((r, i) => Math.floor(i / qs1.length) === k && r.pass).length / qs1.length);
    const mean = rates.reduce((a, b) => a + b) / rates.length, sd = Math.sqrt(rates.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rates.length - 1));
    console.log('\nper-question k/N: ' + Object.entries(by).map(([id, v]) => `${id} ${v.filter(Boolean).length}/${v.length}`).join('  '));
    const rr = Object.entries(by).flatMap(([id, v]) => { const m = {}; results.filter(r => r.id === id).forEach(r => new Set(r.refs).forEach(b => m[b] = (m[b] || 0) + 1)); return Object.entries(m).sort().map(([b, k]) => `${id} ${b} ${k}/${v.length}`); });
    if (rr.length) console.log('ref reads: ' + rr.join(', '));
    console.log(`pass rate mean ${(mean * 100).toFixed(1)}% sd ${(sd * 100).toFixed(1)}%  | flaky: ${flaky.map(([id]) => id).join(', ') || 'none'}`);
  }
}

async function main(argv = process.argv.slice(2)) {
  const opt = parseArgs(argv);
  const base = selectQuestions(questions, opt);
  // positive-control variants (leakage): same lesson, run in the lesson's own project; skipped under --no-bank
  const qs1 = base.flatMap(q => [q, ...(q.positive && !opt.noBank ? [{ ...q, ...q.positive, id: q.id + '+pos', positive: undefined, controlExpect: undefined }] : [])]);
  const qs = Array.from({ length: opt.repeat }, () => qs1).flat();
  if (!qs.length) { console.error('no questions match --only'); process.exit(2); }

  const runBoth = opt.old && opt.new;
  const oldCo = opt.old ? createOldCheckout(REPO) : null;
  let allResults = [];
  try {
    if (runBoth) {
      const oldRes = (await runQuestions(qs, { ...opt, bankMjs: join(oldCo.path, 'bin/bank.mjs'), protocolDir: join(oldCo.path, 'prompts/protocol') })).map(r => ({ ...r, variant: 'old' }));
      const newRes = (await runQuestions(qs, opt)).map(r => ({ ...r, variant: 'new' }));
      printSummary(oldRes, qs1, opt, 'old (origin/main)');
      printSummary(newRes, qs1, opt, 'new (HEAD)');
      const samples = [
        ...oldRes.map(r => ({ id: r.id, variant: 'old', pass: r.pass, cost: r.cost ?? 0, skipped: r.skipped })),
        ...newRes.map(r => ({ id: r.id, variant: 'new', pass: r.pass, cost: r.cost ?? 0, skipped: r.skipped })),
      ];
      console.log('\n' + formatReportTable(summarizeCases(samples)));
      allResults = [...oldRes, ...newRes];
    } else {
      const runOpt = oldCo
        ? { ...opt, bankMjs: join(oldCo.path, 'bin/bank.mjs'), protocolDir: join(oldCo.path, 'prompts/protocol') }
        : opt;
      allResults = await runQuestions(qs, runOpt);
      printSummary(allResults, qs1, opt);
    }
  } finally {
    oldCo?.remove();
  }

  if (!opt.dry) {
    mkdirSync(RESULTS, { recursive: true });
    const d = new Date(), z = n => String(n).padStart(2, '0');
    const f = `${RESULTS}${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}-${opt.model}${opt.noBank ? "-nobank" : ""}${opt.pad ? `-pad${opt.pad}` : ''}${opt.repeat > 1 ? `-x${opt.repeat}` : ''}.json`;
    writeFileSync(f, JSON.stringify({ model: opt.model, rulesPad: opt.pad, results: allResults }, null, 2));
    console.log(`results: ${f}`);
  }
  process.exit(opt.dry && allResults.some(r => !r.pass) ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
