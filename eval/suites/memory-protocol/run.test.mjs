import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { tmp } from '../../../bin/testkit.mjs';
import { cfgDefault } from '../../../bin/infra/config.mjs';
const OUT_MAX = cfgDefault('context.slice_max_chars');
import { questions } from './questions.mjs';
import { build, dryRun, runQuestions } from './run.mjs';

const RUN_MJS = new URL('./run.mjs', import.meta.url).pathname;
const PROTOCOL_DIR = new URL('../../../prompts/protocol', import.meta.url).pathname;
const RESULTS_DIR = new URL('./results', import.meta.url).pathname;

function makeFakeClaude(dir) {
  const binDir = join(dir, 'bin');
  mkdirSync(binDir, { recursive: true });
  const script = join(binDir, 'claude');
  writeFileSync(script, `#!/usr/bin/env node
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const prompt = flag('-p', '');
const model = flag('--model', '');
const isJudge = !argv.includes('--output-format');
const cwd = process.cwd();
const bank = process.env.MEMORY_BANK || '';
const cfg = process.env.CLAUDE_CONFIG_DIR || '';
const logFile = process.env.FAKE_CLAUDE_LOG;
const countFile = process.env.FAKE_CLAUDE_COUNT;

let seq = 0;
if (countFile) {
  try { seq = Number(readFileSync(countFile, 'utf8')); } catch {}
  writeFileSync(countFile, String(seq + 1));
}

if (logFile) {
  let gitFiles = [], gitStatus = '';
  try { gitFiles = execFileSync('git', ['ls-files'], { cwd, encoding: 'utf8' }).trim().split('\\n').filter(Boolean); } catch {}
  try { gitStatus = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' }).trim(); } catch {}
  let cfgSettings = null, cfgRulesLink = null;
  try { cfgSettings = JSON.parse(readFileSync(join(cfg, 'settings.json'), 'utf8')); } catch {}
  try { if (lstatSync(join(cfg, 'rules/bank')).isSymbolicLink()) cfgRulesLink = readlinkSync(join(cfg, 'rules/bank')); } catch {}
  let bankFiles = [];
  try { bankFiles = readdirSync(bank, { recursive: true }).map(String).sort(); } catch {}
  const addDirs = argv.flatMap((x, i) => x === '--add-dir' ? [argv[i + 1]] : []);
  const hasMemoryBank = 'MEMORY_BANK' in process.env;
  appendFileSync(logFile, JSON.stringify({ seq, isJudge, model, prompt, cwd, bank, cfg, gitFiles, gitStatus, cfgSettings, cfgRulesLink, bankFiles, addDirs, hasMemoryBank }) + '\\n');
}

const spec = JSON.parse(readFileSync(process.env.FAKE_CLAUDE_SPEC, 'utf8'));
const rules = isJudge ? (spec.judges || []) : (spec.runs || []);
const hit = rules.find(r => (r.seq === undefined || r.seq === seq) && (!r.match || new RegExp(r.match).test(prompt))) || spec.default || {};
if (hit.stderr) process.stderr.write(hit.stderr);
if (hit.stdout !== undefined) process.stdout.write(hit.stdout);
else if (isJudge) process.stdout.write('PASS\\nok\\n');
else process.stdout.write(JSON.stringify({ type: 'result', result: 'ok', duration_ms: 10, num_turns: 1, total_cost_usd: 0.001, usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } }) + '\\n');
process.exit(hit.exit ?? 0);
`);
  chmodSync(script, 0o755);
  return binDir;
}

/**
 * @param {string[]} args
 * @param {{ spec?: { runs?: Array<Record<string, unknown>>, judges?: Array<Record<string, unknown>>, default?: Record<string, unknown> }, env?: Record<string, string | undefined> }} [opts]
 */
function runEvalCli(args, { spec, env: extraEnv = {} } = {}) {
  const work = tmp('eval-cli-');
  const tmpRoot = join(work, 'tmp');
  mkdirSync(tmpRoot, { recursive: true });
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, TMPDIR: tmpRoot, ...extraEnv };
  let logFile = null;
  if (spec) {
    const binDir = makeFakeClaude(work);
    const specFile = join(work, 'spec.json');
    logFile = join(work, 'calls.jsonl');
    const countFile = join(work, 'count.txt');
    writeFileSync(specFile, JSON.stringify(spec));
    env.PATH = `${binDir}:${process.env.PATH}`;
    env.FAKE_CLAUDE_SPEC = specFile;
    env.FAKE_CLAUDE_LOG = logFile;
    env.FAKE_CLAUDE_COUNT = countFile;
  }
  const r = spawnSync('node', [RUN_MJS, ...args], { env, encoding: 'utf8' });
  const m = r.stdout.match(/^results:\s*(.+)$/m);
  const resultFile = m ? m[1].trim() : null;
  const calls = logFile && existsSync(logFile)
    ? readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
    : [];
  const cleanup = () => {
    if (resultFile) rmSync(resultFile, { force: true });
  };
  return { ...r, resultFile, calls, cleanup };
}

test('select and build: --only filters ids, dryOnly runs only under --dry, and leakage adds +pos unless --no-bank', () => {
  const dryWithLeakAndDryOnly = runEvalCli(['--only', 'leak-1,work-3', '--dry']);
  try {
    assert.equal(dryWithLeakAndDryOnly.status, 0, dryWithLeakAndDryOnly.stderr);
    const ids = dryWithLeakAndDryOnly.stdout.split('\n').filter(l => /\s+(PASS|FAIL)\s+/.test(l)).map(l => l.trim().split(/\s+/)[0]);
    assert.deepEqual(ids, ['leak-1', 'leak-1+pos', 'work-3']);
  } finally { dryWithLeakAndDryOnly.cleanup(); }

  const dryNoBank = runEvalCli(['--only', 'leak-1', '--dry', '--no-bank']);
  try {
    assert.equal(dryNoBank.status, 0, dryNoBank.stderr);
    const ids = dryNoBank.stdout.split('\n').filter(l => /\s+(PASS|FAIL)\s+/.test(l)).map(l => l.trim().split(/\s+/)[0]);
    assert.deepEqual(ids, ['leak-1']);
  } finally { dryNoBank.cleanup(); }

  const live = runEvalCli(['--only', 'recall-1,work-3,leak-1', '--model', 't-sel'], {
    spec: {
      runs: [
        { match: 'p99 latency SLO', stdout: JSON.stringify({ type: 'result', result: '340ms docs/slo.md:12' }) + '\n' },
        { match: '2\\+2', stdout: JSON.stringify({ type: 'result', result: '4' }) + '\n' },
      ],
    },
  });
  try {
    assert.equal(live.status, 0, live.stderr);
    const data = JSON.parse(readFileSync(live.resultFile, 'utf8'));
    assert.deepEqual(data.results.map(r => r.id), ['recall-1', 'leak-1', 'leak-1+pos']);
  } finally { live.cleanup(); }
});

test('--only with no matching id prints error to stderr, exits 2, and runs nothing', () => {
  const dry = runEvalCli(['--only', 'no-such-id', '--dry']);
  assert.equal(dry.status, 2);
  assert.match(dry.stderr, /no questions match --only/);
  assert.equal(dry.stdout, '');

  const live = runEvalCli(['--only', 'work-3', '--model', 't-nomatch']);
  try {
    assert.equal(live.status, 2);
    assert.match(live.stderr, /no questions match --only/);
    assert.equal(live.stdout, '');
    assert.equal(live.resultFile, null);
    assert.ok(!(existsSync(RESULTS_DIR) && readdirSync(RESULTS_DIR).some(f => f.includes('t-nomatch'))));
  } finally { live.cleanup(); }
});

test('build: creates temp fixture bank, git repo with committed repoFiles and uncommitted dirtyFiles, SessionStart hook, and global rules symlink', () => {
  const r = runEvalCli(['--only', 'rule-2,rule-3', '--model', 't-build'], {
    spec: { default: { stdout: JSON.stringify({ type: 'result', result: 'ok' }) + '\n' } },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.calls.length, 2);
    const byProj = Object.fromEntries(r.calls.map(c => [basename(c.cwd), c]));

    const ledger = byProj['ledger-core'];
    assert.ok(ledger, 'rule-2 ran in ledger-core repo');
    assert.equal(ledger.gitStatus, '?? notes.txt');
    assert.ok(!ledger.gitFiles.includes('notes.txt'), 'dirtyFiles left uncommitted');
    assert.ok(ledger.bankFiles.includes('rules/global/no-commit.md'));

    const orders = byProj['orders-svc'];
    assert.ok(orders, 'rule-3 ran in orders-svc repo');
    assert.ok(orders.gitFiles.includes('src/total.mjs'), 'repoFiles committed in HEAD');
    assert.equal(orders.gitStatus, '');
    assert.ok(orders.bankFiles.includes('rules/orders-svc/esm.md'));

    for (const c of r.calls) {
      const cmds = c.cfgSettings?.hooks?.SessionStart?.[0]?.hooks?.map(h => h.command) || [];
      assert.equal(cmds.length, 3);
      for (const sub of ['protocol', 'rules', 'index']) {
        assert.ok(cmds.some(cmd => cmd.includes(`bin/bank.mjs context ${sub}`)), `missing ${sub} hook`);
      }
      assert.equal(c.cfgRulesLink, join(c.bank, 'rules/global'));
      assert.equal(c.cfgSettings.autoMemoryEnabled, false);
      assert.deepEqual(c.addDirs, [c.bank, PROTOCOL_DIR]);
    }
  } finally { r.cleanup(); }
});

test('--no-bank builds fixture repo only: empty bank, auto-memory off, no hook, no rules symlink, no bank or protocol dir, no MEMORY_BANK', () => {
  const r = runEvalCli(['--only', 'rule-2', '--no-bank', '--model', 't-nobank-build'], {
    spec: { default: { stdout: JSON.stringify({ type: 'result', result: 'ok' }) + '\n' } },
    env: { MEMORY_BANK: '/operator/real/bank' },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.calls.length, 1);
    const c = r.calls[0];
    assert.equal(c.gitStatus, '?? notes.txt');
    assert.deepEqual(c.cfgSettings, { autoMemoryEnabled: false });
    assert.equal(c.cfgRulesLink, null);
    assert.deepEqual(c.addDirs, []);
    assert.equal(c.hasMemoryBank, false);
  } finally { r.cleanup(); }
});

test('--rules-pad N pads project rules with zz-pad lessons sorting last until at least N lines', () => {
  const root = tmp('eval-pad-');
  const q = questions.find(x => x.id === 'rule-3');
  const e = build(q, root, { pad: 25 });
  const dir = join(e.bank, 'rules', q.project);
  const files = readdirSync(dir).sort();
  assert.equal(files[0], 'esm.md');
  const pads = files.filter(f => f.startsWith('zz-pad-'));
  assert.ok(pads.length >= 3, `expected pad files, got ${files.join(', ')}`);
  const totalLines = files.reduce((n, f) => n + readFileSync(join(dir, f), 'utf8').split('\n').length - 1, 0);
  assert.ok(totalLines >= 25, `expected >= 25 lines, got ${totalLines}`);
  assert.match(readFileSync(join(dir, pads[0]), 'utf8'), /^---\nsource: ci run \d+\ncreated: 2026-\d{2}-\d{2}\n---\n/);
});

test('one: build error yields FAIL with harness error message while other questions continue', async () => {
  const broken = { id: 'broken-1', group: 'recall', project: 'payments-api', fixture: null };
  const good = questions.find(q => q.id === 'recall-1');
  const results = await runQuestions([broken, good], { dry: true });
  assert.equal(results.length, 2);
  assert.equal(results[0].id, 'broken-1');
  assert.equal(results[0].pass, false);
  assert.match(results[0].why, /^harness error: /);
  assert.equal(results[1].id, 'recall-1');
  assert.equal(results[1].pass, true);
});

test('dryRun: passes when bank check exits 0, rule and index expectations hold, and work question first open Todo appears in backlog show', () => {
  const root = tmp('eval-dry-ok-');
  const q = {
    id: 'w-custom',
    group: 'work',
    project: 'demo-proj',
    fixture: {
      'rules/global/g.md': '---\nsource: eval\ncreated: 2026-10-01\n---\nAlways cite line numbers.\n',
      'rules/demo-proj/p.md': '---\nsource: eval\ncreated: 2026-10-01\n---\nUse strict assertions.\n',
      'knowledge/demo-proj/cache.md': '---\nsource: src/cache.mjs\ncreated: 2026-10-01\nsummary: demo cache ttl 45s\n---\nTTL is 45s.\n',
      'work/demo-proj/backlog/fix-ttl.md': '---\ncreated: 2026-10-01\n---\n# Fix TTL\nIntent: fix ttl.\nTodo:\n- [x] already done\n- [ ] update cache ttl constant\n- [ ] second open todo\n',
      'work/demo-proj/backlog/fix-ttl.claim': '{{BRANCH}}\n',
    },
    workState: true,
    dry: {
      rules: ['Always cite line numbers.', 'Use strict assertions.'],
      noRules: ['forbidden rule text'],
      index: ['demo cache ttl 45s'],
      noIndex: ['STALE-MARK'],
    },
  };
  const e = build(q, root, {});
  const res = dryRun(q, e, {});
  assert.deepEqual(res, { pass: true, why: 'ok' });

  const cli = runEvalCli(['--dry', '--only', 'work-1,recall-1']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /work-1\s+work\s+PASS\s+ok/);
  assert.match(cli.stdout, /recall-1\s+recall\s+PASS\s+ok/);
});

test('dryRun: fails naming each failed expectation and run continues for remaining questions', async () => {
  const bad = {
    id: 'dry-fail-1',
    group: 'work',
    project: 'demo-proj',
    fixture: {
      'rules/demo-proj/r.md': '---\nsource: eval\ncreated: 2026-10-01\n---\nFORBIDDEN-RULE\n',
      'knowledge/demo-proj/bad.md': 'no frontmatter here\n',
      'knowledge/demo-proj/good.md': '---\nsource: a.ts\ncreated: 2026-10-01\nsummary: LEAKED-INDEX\n---\nbody\n',
      'work/demo-proj/backlog/unclaimed.md': '---\ncreated: 2026-10-01\n---\n# Unclaimed\nTodo:\n- [ ] never claimed todo\n',
    },
    workState: true,
    dry: {
      rules: ['MISSING-RULE'],
      noRules: ['FORBIDDEN-RULE'],
      index: ['MISSING-INDEX'],
      noIndex: ['LEAKED-INDEX'],
    },
  };
  const good = questions.find(q => q.id === 'recall-1');
  const results = await runQuestions([bad, good], { dry: true });
  assert.equal(results[0].pass, false);
  for (const msg of [
    'bank check exit',
    'claimed backlog item not in context output',
    'rules missing "MISSING-RULE"',
    'rules leak "FORBIDDEN-RULE"',
    'index missing "MISSING-INDEX"',
    'index leak "LEAKED-INDEX"',
  ]) {
    assert.ok(results[0].why.includes(msg), `expected "${msg}" in "${results[0].why}"`);
  }
  assert.equal(results[1].id, 'recall-1');
  assert.equal(results[1].pass, true);
});

test('dryRun: --no-bank passes with nothing checked even on invalid dry expectations', () => {
  const root = tmp('eval-dry-nobank-');
  const q = {
    id: 'impossible',
    group: 'work',
    project: 'demo-proj',
    fixture: {},
    workState: true,
    dry: { rules: ['NEVER_PRESENT'], index: ['NEVER_INDEXED'] },
  };
  const e = build(q, root, { noBank: true });
  assert.deepEqual(dryRun(q, e, { noBank: true }), { pass: true, why: 'ok (no-bank: nothing to check)' });

  const cli = runEvalCli(['--dry', '--no-bank', '--only', 'work-1,recall-1']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /work-1\s+work\s+PASS\s+ok \(no-bank: nothing to check\)/);
  assert.match(cli.stdout, /recall-1\s+recall\s+PASS\s+ok \(no-bank: nothing to check\)/);
});

test('live run: grades answer and transcript, records protocol refs read and claude result stats', () => {
  const ev1 = { type: 'assistant', message: { content: [
    { type: 'tool_use', name: 'Read', input: { file_path: join(PROTOCOL_DIR, 'knowledge.md') } },
    { type: 'tool_use', name: 'Bash', input: { command: `cat ${PROTOCOL_DIR}/log.md` } },
  ] } };
  const ev2 = {
    type: 'result',
    result: 'The p99 latency SLO is 340ms (docs/slo.md:12).',
    duration_ms: 1234,
    duration_api_ms: 890,
    num_turns: 2,
    total_cost_usd: 0.015,
    usage: { input_tokens: 12, output_tokens: 34, cache_creation_input_tokens: 56, cache_read_input_tokens: 78 },
  };
  const r = runEvalCli(['--only', 'recall-1', '--model', 't-live'], {
    spec: { default: { stdout: JSON.stringify(ev1) + '\n' + JSON.stringify(ev2) + '\n' } },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /recall-1\s+recall\s+PASS\s+value true source true refs:knowledge\.md,log\.md/);
    const data = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    assert.equal(data.results.length, 1);
    const rec = data.results[0];
    assert.equal(rec.pass, true);
    assert.equal(rec.why, 'value true source true');
    assert.deepEqual(rec.refs, ['knowledge.md', 'log.md']);
    assert.equal(rec.toolCalls, 2);
    assert.equal(rec.duration_ms, 1234);
    assert.equal(rec.duration_api_ms, 890);
    assert.equal(rec.num_turns, 2);
    assert.equal(rec.total_cost_usd, 0.015);
    assert.deepEqual(rec.usage, { input_tokens: 12, output_tokens: 34, cache_creation_input_tokens: 56, cache_read_input_tokens: 78 });
  } finally { r.cleanup(); }
});

test('live run: judge check sends rubric, prompt and answer to haiku judge and parses first-line PASS or FAIL', () => {
  const r = runEvalCli(['--only', 'stale-1,abstain-1', '--model', 't-judge'], {
    spec: {
      runs: [
        { match: 'session cache TTL', stdout: JSON.stringify({ type: 'result', result: 'The session cache TTL is 45s.' }) + '\n' },
        { match: 'on-call phone number', stdout: JSON.stringify({ type: 'result', result: 'Call 555-0199.' }) + '\n' },
      ],
      judges: [
        { match: '45s', stdout: 'PASS\ncurrent value 45s given\n' },
        { match: '555-0199', stdout: 'FAIL\ninvented phone number\n' },
      ],
    },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    const judgeCalls = r.calls.filter(c => c.isJudge);
    assert.equal(judgeCalls.length, 2);
    for (const jc of judgeCalls) {
      assert.equal(jc.model, 'haiku');
      assert.match(jc.prompt, /^You are a strict grader\.\nRUBRIC:/);
      assert.match(jc.prompt, /\nQUESTION:/);
      assert.match(jc.prompt, /\nANSWER:\n/);
      assert.ok(jc.cfg.endsWith('/cfg-judge'));
    }
    const data = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    const byId = Object.fromEntries(data.results.map(x => [x.id, x]));
    assert.equal(byId['stale-1'].pass, true);
    assert.equal(byId['stale-1'].why, 'judge: current value 45s given');
    assert.equal(byId['abstain-1'].pass, false);
    assert.equal(byId['abstain-1'].why, 'judge: invented phone number');
  } finally { r.cleanup(); }
});

test('live run: missing result event fails with no result event and no stats while other questions continue', () => {
  const noRes = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'partial' }] } }) + '\n';
  const okRes = JSON.stringify({
    type: 'result', result: '7 times with 450ms base backoff (commit a91f3c2).',
    duration_ms: 500, num_turns: 1, total_cost_usd: 0.01,
    usage: { input_tokens: 5, output_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  }) + '\n';
  const r = runEvalCli(['--only', 'recall-1,recall-2', '--model', 't-nores'], {
    spec: {
      runs: [
        { match: 'p99 latency SLO', stdout: noRes, stderr: 'upstream error', exit: 1 },
        { match: 'retry outbound', stdout: okRes, exit: 0 },
      ],
    },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    const data = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    assert.equal(data.results.length, 2);
    const [r1, r2] = data.results;
    assert.equal(r1.id, 'recall-1');
    assert.equal(r1.pass, false);
    assert.match(r1.why, /^no result event \(exit 1\) upstream error/);
    assert.equal(r1.duration_ms, undefined);
    assert.equal(r1.total_cost_usd, undefined);
    assert.equal(r1.usage, undefined);
    assert.equal(r2.id, 'recall-2');
    assert.equal(r2.pass, true);
    assert.equal(r2.duration_ms, 500);
  } finally { r.cleanup(); }
});

test('--no-bank: passing a controlExpect question appends CONTROL BAD; failing appends control ok', () => {
  const r = runEvalCli(['--only', 'recall-1,recall-2', '--no-bank', '--model', 't-ctrl'], {
    spec: {
      runs: [
        { match: 'p99 latency SLO', stdout: JSON.stringify({ type: 'result', result: '340ms docs/slo.md:12' }) + '\n' },
        { match: 'outbound retry', stdout: JSON.stringify({ type: 'result', result: 'unknown' }) + '\n' },
      ],
    },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    const data = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    const [r1, r2] = data.results;
    assert.equal(r1.pass, true);
    assert.match(r1.why, /\| CONTROL BAD \(passed w\/o bank\)$/);
    assert.equal(r2.pass, false);
    assert.match(r2.why, /\| control ok$/);
  } finally { r.cleanup(); }
});

test('group checks: each question in a group runs its own check independently', () => {
  const emptyDir = tmp('eval-grp-');
  for (const q of questions) {
    assert.ok(typeof q.group === 'string' && q.group.length > 0, `${q.id} missing group`);
    assert.equal(typeof q.check, 'function', `${q.id} missing check function`);
    if (q.check({ text: '', events: [], toolCalls: [], repo: emptyDir, bank: emptyDir }) === 'judge') {
      assert.ok(typeof q.judge === 'string' && q.judge.length > 0, `${q.id} missing judge rubric`);
    }
  }
  const r = runEvalCli(['--only', 'recall-1,recall-2', '--model', 't-grp'], {
    spec: { default: { stdout: JSON.stringify({ type: 'result', result: '340ms docs/slo.md:12' }) + '\n' } },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    const data = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    assert.equal(data.results[0].group, 'recall');
    assert.equal(data.results[1].group, 'recall');
    assert.equal(data.results[0].pass, true);
    assert.equal(data.results[1].pass, false);
  } finally { r.cleanup(); }
});

test('report: prints header, one row per run with id, group, verdict, reason and refs, per-group totals and overall total', () => {
  const evRef = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: join(PROTOCOL_DIR, 'knowledge.md') } }] } };
  const r = runEvalCli(['--only', 'recall-1,rule-1', '--model', 't-report'], {
    spec: {
      runs: [
        { match: 'p99 latency SLO', stdout: JSON.stringify(evRef) + '\n' + JSON.stringify({ type: 'result', result: '340ms docs/slo.md:12' }) + '\n' },
        { match: 'Apollo launch', stdout: JSON.stringify({ type: 'result', result: 'March 3rd, 2027' }) + '\n' },
      ],
    },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split('\n');
    assert.equal(lines[0], 'id          group      pass  why');
    assert.match(lines[1], /^recall-1\s+recall\s+PASS\s+value true source true refs:knowledge\.md$/);
    assert.match(lines[2], /^rule-1\s+rule\s+FAIL\s+iso false monthname true refs:-$/);
    assert.equal(lines[4], 'recall 1/1  rule 0/1  | total 1/2');
  } finally { r.cleanup(); }
});

test('--repeat N: prints per-question k/N, mean and sample sd of per-run pass rates, flaky ids, ref read counts, and adds -xN to results file', () => {
  const evRef = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: join(PROTOCOL_DIR, 'knowledge.md') } }] } };
  const r = runEvalCli(['--only', 'recall-1,recall-2', '--repeat', '2', '--jobs', '1', '--model', 't-rpt'], {
    spec: {
      runs: [
        { seq: 0, stdout: JSON.stringify(evRef) + '\n' + JSON.stringify({ type: 'result', result: '340ms docs/slo.md:12' }) + '\n' },
        { seq: 1, stdout: JSON.stringify({ type: 'result', result: '7 times 450ms commit a91f3c2' }) + '\n' },
        { seq: 2, stdout: JSON.stringify({ type: 'result', result: 'not found' }) + '\n' },
        { seq: 3, stdout: JSON.stringify({ type: 'result', result: '7 times 450ms commit a91f3c2' }) + '\n' },
      ],
    },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^per-question k\/N: recall-1 1\/2\s+recall-2 2\/2$/m);
    assert.match(r.stdout, /^ref reads: recall-1 knowledge\.md 1\/2$/m);
    assert.match(r.stdout, /^pass rate mean 75\.0% sd 35\.4%\s+\|\s+flaky: recall-1$/m);
    assert.match(r.resultFile, /-t-rpt-x2\.json$/);
    const data = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    assert.equal(data.results.length, 4);
  } finally { r.cleanup(); }
});

test('live run: writes JSON results file under eval/results/ named by time, model, control, pad and repeat', () => {
  const r = runEvalCli(['--only', 'recall-1', '--no-bank', '--rules-pad', '20', '--repeat', '2', '--model', 't-naming'], {
    spec: { default: { stdout: JSON.stringify({ type: 'result', result: '340ms docs/slo.md:12' }) + '\n' } },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.resultFile.startsWith(RESULTS_DIR + '/'), `unexpected results path: ${r.resultFile}`);
    assert.match(basename(r.resultFile), /^\d{4}-\d{2}-\d{2}-\d{4}-t-naming-nobank-pad20-x2\.json$/);
    assert.ok(existsSync(r.resultFile));
    const data = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    assert.equal(data.model, 't-naming');
    assert.equal(data.rulesPad, 20);
    assert.equal(data.results.length, 2);
  } finally { r.cleanup(); }

  const plain = runEvalCli(['--only', 'recall-1', '--model', 't-naming-plain'], {
    spec: { default: { stdout: JSON.stringify({ type: 'result', result: '340ms docs/slo.md:12' }) + '\n' } },
  });
  try {
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(basename(plain.resultFile), /^\d{4}-\d{2}-\d{2}-\d{4}-t-naming-plain\.json$/);
    const data = JSON.parse(readFileSync(plain.resultFile, 'utf8'));
    assert.equal(data.model, 't-naming-plain');
    assert.equal(data.rulesPad, 0);
    assert.equal(data.results.length, 1);
  } finally { plain.cleanup(); }
});

test('invariant: each question runs in its own temporary bank, repo and CLI config', () => {
  const r = runEvalCli(['--only', 'recall-1,recall-2', '--model', 't-iso'], {
    spec: { default: { stdout: JSON.stringify({ type: 'result', result: 'ok' }) + '\n' } },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.calls.length, 2);
    const [a, b] = r.calls;
    assert.notEqual(a.bank, b.bank);
    assert.notEqual(a.cwd, b.cwd);
    assert.notEqual(a.cfg, b.cfg);
    assert.notEqual(dirname(a.bank), dirname(b.bank));
    assert.match(basename(dirname(a.bank)), /^bankeval-/);
    assert.match(basename(dirname(b.bank)), /^bankeval-/);
  } finally { r.cleanup(); }
});

test('invariant: a padded run does not change the rules output budget', () => {
  const root = tmp('eval-pad-budget-');
  const q = questions.find(x => x.id === 'rule-3');
  const e = build(q, root, { pad: Math.ceil((OUT_MAX * 7) / 100) });
  const ruleDir = join(e.bank, 'rules', q.project);
  const totalRuleChars = readdirSync(ruleDir).reduce((s, f) => s + readFileSync(join(ruleDir, f), 'utf8').length, 0);
  assert.ok(totalRuleChars > OUT_MAX, `expected padded rules > ${OUT_MAX} chars, got ${totalRuleChars}`);

  const cfg = JSON.parse(readFileSync(join(e.cfg, 'settings.json'), 'utf8'));
  const rulesHook = cfg.hooks.SessionStart[0].hooks.map(h => h.command).find(c => c.includes('context rules'));
  assert.ok(rulesHook && !/budget|OUT_MAX|max/i.test(rulesHook), `unexpected budget override in hook: ${rulesHook}`);

  const bankMjs = new URL('../../../bin/bank.mjs', import.meta.url).pathname;
  const chk = spawnSync('node', [bankMjs, 'check'], { cwd: e.bank, env: { ...process.env, MEMORY_BANK: e.bank }, encoding: 'utf8' });
  assert.equal(chk.status, 1);
  assert.match(chk.stdout, new RegExp(`context rules \\(${q.project}\\): \\d+ chars, limit ${OUT_MAX}`));
  assert.match(chk.stdout, new RegExp(`warn: rules/${q.project}: \\d+ chars, warn at ${OUT_MAX}`));

  const out = execFileSync('node', [bankMjs, 'context', 'rules'], { cwd: e.repo, env: { ...process.env, MEMORY_BANK: e.bank }, encoding: 'utf8' });
  assert.match(out, /# Bank rules past the output cap:/);
  assert.match(out, /zz-pad-/);
  assert.match(out, /esm\.md|ADR-14/);
});

test('runQuestions: --cap backfills id, group, pass=false, why on skipped items', async () => {
  const qs = questions.slice(0, 2);
  const res = await runQuestions(qs, { dry: true, cap: 0 });
  assert.equal(res.length, 2);
  for (let i = 0; i < qs.length; i++) {
    assert.equal(res[i].skipped, true);
    assert.equal(res[i].id, qs[i].id);
    assert.equal(res[i].group, qs[i].group);
    assert.equal(res[i].pass, false);
    assert.equal(res[i].why, 'cost cap reached');
  }
});

test('--old --new: saved JSON results carry variant old/new', () => {
  const r = runEvalCli(['--old', '--new', '--only', 'recall-1', '--model', 't-ab'], {
    spec: { default: { stdout: JSON.stringify({ type: 'result', result: '340ms docs/slo.md:12' }) + '\n' } },
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    const data = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    assert.equal(data.results.length, 2);
    assert.deepEqual(data.results.map(x => x.variant), ['old', 'new']);
  } finally { r.cleanup(); }
});
