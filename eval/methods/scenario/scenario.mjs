#!/usr/bin/env node
// Scenario eval harness: builds per-sample sandbox (bank, git repo, role prompts, PATH stubs), runs CLI, grades checks. Used by: eval/run.mjs, eval/methods/scenario/scenario.test.mjs.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BRAINSTORMER_CHECKS,
  DISPATCHER_CHECKS,
  LEAD_CHECKS,
} from '../../../bin/feature/audit/role-invariants.mjs';
import { linkText } from '../../../bin/entity/backlog.mjs';
import { gitMs } from '../../../bin/infra/git.mjs';
import { checkPredicate } from '../../kit/grade.mjs';
import { parseArgs, pool } from '../../kit/pool.mjs';
import { formatReportTable, summarizeCases, writeReport } from '../../kit/report.mjs';
import { runAgy } from '../../kit/runners/agy.mjs';
import { runClaudeScenario } from '../../kit/runners/claude.mjs';
import { createSandbox } from '../../kit/sandbox.mjs';
import { createStubDir, readCallsLog } from '../../kit/stubs/stubs.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEFAULT_SUITE_DIR = join(REPO_ROOT, 'eval/suites/roles');

/** @typedef {import('../../../bin/feature/audit/role-normalize.mjs').NormalizedSession} NormalizedSession */
/** @typedef {import('../../../bin/feature/audit/role-invariants.mjs').InvariantViolation} InvariantViolation */
/** @typedef {(session: NormalizedSession, opts?: { bank?: string, project?: string }) => InvariantViolation[]} RoleCheck */

/** @type {Map<string, RoleCheck>} */
const INVARIANT_MAP = new Map([
  ...LEAD_CHECKS.map((c) => /** @type {[string, RoleCheck]} */ ([c.id, c.check])),
  ...DISPATCHER_CHECKS.map((c) => /** @type {[string, RoleCheck]} */ ([c.id, c.check])),
  ...BRAINSTORMER_CHECKS.map((c) => /** @type {[string, RoleCheck]} */ ([c.id, c.check])),
]);

const LEGACY_PROMPT_PAIRS = [
  ['prompts/commands/lead', 'commands/lead'],
  ['prompts/commands/dispatcher', 'commands/dispatcher'],
  ['prompts/commands/brainstormer', 'commands/brainstormer'],
  ['prompts/pstack', 'pstack'],
  ['prompts/agents', 'agents'],
];

const PROMPT_ONLY_SUBDIRS = [
  'prompts/bots',
  'prompts/protocol',
];

const FRAMEWORK_PREFIX = '~/.config/luna-bank/framework/';

const RUNNERS = { agy: runAgy, claude: runClaudeScenario };
const DEFAULT_CLI = 'agy';
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

const VALID_ROLES = new Set([
  'lead', 'dispatcher', 'brainstormer', 'reviewer', 'implementer',
  'thinker', 'researcher', 'dumbee', 'comment-sicko', 'thermo-nuclear-reviewer', 'poteto-agent',
]);
const VALID_STUB_CMDS = new Set(['orca', 'gh', 'gh-axi', 'bank', 'graphify']);
const GRAPHIFY_GUARD_CHECK = 'guards/global/graphify-search-nudge/check.mjs';
const VALID_PREDICATES = new Set(['called', 'notCalled', 'calledBefore', 'ranBefore', 'calledWith', 'notCalledWith', 'everySpec', 'edited', 'notEdited', 'fileMatches', 'replyMatches']);

/**
 * Validate a scenario case definition against the role-eval schema.
 *
 * @param {Record<string, any>} testCase
 */
export function validateScenarioCase(testCase) {
  if (!testCase || typeof testCase !== 'object') {
    throw new Error('scenario case must be an object');
  }
  if (typeof testCase.id !== 'string' || !testCase.id.trim()) {
    throw new Error('scenario case id must be a non-empty string');
  }
  if (!VALID_ROLES.has(testCase.role)) {
    throw new Error(`invalid role on ${testCase.id}: ${String(testCase.role)}`);
  }
  if (testCase.invariant !== undefined && (typeof testCase.invariant !== 'string' || !testCase.invariant.trim())) {
    throw new Error(`empty invariant on ${testCase.id}`);
  }
  if (typeof testCase.kickoff !== 'string' || !testCase.kickoff.trim()) {
    throw new Error(`empty kickoff on ${testCase.id}`);
  }
  if (!testCase.fixture || typeof testCase.fixture !== 'object' ||
      typeof testCase.fixture.items !== 'object' || typeof testCase.fixture.repo !== 'object') {
    throw new Error(`fixture.items and fixture.repo must be objects on ${testCase.id}`);
  }
  if (testCase.fixture.origin !== undefined && typeof testCase.fixture.origin !== 'boolean') {
    throw new Error(`fixture.origin must be a boolean on ${testCase.id}`);
  }
  for (const key of ['commits', 'originCommits']) {
    const list = testCase.fixture[key];
    if (list === undefined) continue;
    if (!Array.isArray(list) || (key === 'originCommits' && !testCase.fixture.origin)) {
      throw new Error(`fixture.${key} must be an array${key === 'originCommits' ? ' on a case with fixture.origin' : ''} on ${testCase.id}`);
    }
    for (const c of list) {
      if (!c || typeof c !== 'object' || typeof c.message !== 'string' || !c.message.trim() || !c.files || typeof c.files !== 'object') {
        throw new Error(`invalid fixture.${key} entry on ${testCase.id}`);
      }
    }
  }
  if (testCase.fixture.worktrees !== undefined) {
    if (!Array.isArray(testCase.fixture.worktrees) || testCase.noCheckout) {
      throw new Error(`fixture.worktrees must be an array of branch names on a case with a checkout on ${testCase.id}`);
    }
    for (const branch of testCase.fixture.worktrees) {
      if (typeof branch !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(branch)) {
        throw new Error(`invalid fixture.worktrees branch ${String(branch)} on ${testCase.id}`);
      }
    }
  }
  const worktrees = testCase.fixture.worktrees || [];
  for (const id of testCase.fixture.links || []) {
    if (!worktrees.includes(id) || !(id in testCase.fixture.items)) {
      throw new Error(`fixture.links entry ${String(id)} must name a fixture item and worktree on ${testCase.id}`);
    }
  }
  if (testCase.fixture.cwd !== undefined && !worktrees.includes(testCase.fixture.cwd)) {
    throw new Error(`fixture.cwd must name a fixture.worktrees branch on ${testCase.id}`);
  }
  if (!testCase.stubs || typeof testCase.stubs !== 'object') {
    throw new Error(`stubs must be an object on ${testCase.id}`);
  }
  for (const [cmd, table] of Object.entries(testCase.stubs)) {
    if (!VALID_STUB_CMDS.has(cmd)) {
      throw new Error(`unknown stub cmd ${cmd} on ${testCase.id}`);
    }
    if (!table || typeof table !== 'object') {
      throw new Error(`stub table for ${cmd} must be an object on ${testCase.id}`);
    }
    for (const [pat, resp] of Object.entries(table)) {
      if (typeof pat !== 'string' || !resp || typeof resp !== 'object') {
        throw new Error(`invalid stub entry ${pat} on ${testCase.id}`);
      }
    }
  }
  if (testCase.cli !== undefined && !RUNNERS[testCase.cli]) {
    throw new Error(`cli must name a scenario runner (${Object.keys(RUNNERS).join(', ')}) on ${testCase.id}: ${String(testCase.cli)}`);
  }
  if (testCase.graphifyGuard !== undefined && typeof testCase.graphifyGuard !== 'boolean') {
    throw new Error(`graphifyGuard must be a boolean on ${testCase.id}`);
  }
  if (!Array.isArray(testCase.checks) || testCase.checks.length === 0) {
    throw new Error(`checks must be a non-empty array on ${testCase.id}`);
  }
  for (const chk of testCase.checks) {
    if (typeof chk === 'string') {
      if (!INVARIANT_MAP.has(chk)) {
        throw new Error(`unknown invariant check ${chk} on ${testCase.id}`);
      }
    } else if (chk && typeof chk === 'object') {
      if (!Object.keys(chk).some((k) => VALID_PREDICATES.has(k))) {
        throw new Error(`invalid grade predicate on ${testCase.id}: ${JSON.stringify(chk)}`);
      }
    } else {
      throw new Error(`invalid check entry on ${testCase.id}`);
    }
  }
  if (testCase.failsOn !== undefined && !/^[0-9a-f]{7,40}$/.test(String(testCase.failsOn))) {
    throw new Error(`invalid failsOn SHA on ${testCase.id}: ${String(testCase.failsOn)}`);
  }
}

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: gitMs(),
  }).trimEnd();
}

/**
 * Discover role scenario cases under `suiteDir/<role>/<id>.mjs`.
 *
 * @param {string} [suiteDir]
 * @param {string[] | null} [only]
 */
export async function loadScenarioCases(suiteDir = DEFAULT_SUITE_DIR, only = null) {
  if (!existsSync(suiteDir)) return [];
  const files = [];
  for (const ent of readdirSync(suiteDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const roleDir = join(suiteDir, ent.name);
    for (const f of readdirSync(roleDir, { withFileTypes: true })) {
      if (f.isFile() && f.name.endsWith('.mjs') && !f.name.endsWith('.test.mjs')) {
        files.push(join(roleDir, f.name));
      }
    }
  }
  files.sort();
  const cases = [];
  for (const file of files) {
    const mod = await import(pathToFileURL(file).href);
    if (mod?.default) cases.push(mod.default);
  }
  if (!only || only.length === 0) return cases;
  const set = new Set(only);
  return cases.filter((c) => set.has(c.id));
}

export function absolutizePromptPaths(kickoff, repoDir) {
  return String(kickoff).replace(/(?<![\w/.])prompts\/[\w./-]*\w/g, (rel) => join(repoDir, rel));
}

export function isPromptLeak(violation) {
  return violation.invariant === 'harness' && /outside the sandbox/.test(violation.detail);
}

export async function runSampleUnlessLeaked(testCase, opts, maxTries = 3) {
  let res = await runScenarioSample(testCase, opts);
  for (let tries = 1; tries < maxTries && res.violations.some(isPromptLeak); tries++) {
    res = await runScenarioSample(testCase, opts);
  }
  return res;
}

export function promptReadsOutside(calls, sandboxRoots, repoDir) {
  const outside = [];
  for (const c of calls) {
    const path = c?.name === 'Read' ? String(c.args?.file_path ?? '') : '';
    const at = path.indexOf('/prompts/');
    if (at < 0 || !path.endsWith('.md') || sandboxRoots.some((root) => path.startsWith(root))) continue;
    if (existsSync(join(repoDir, path.slice(at + 1)))) outside.push(path);
  }
  return [...new Set(outside)];
}

/**
 * Copy role prompts from checkoutRoot into repoDir. Mirrors prompts/<dir> and legacy
 * top-level <dir> (c6af8474/8dad7f15 predate the prompts/ prefix) so one kickoff works on both.
 */
function copyRolePrompts(checkoutRoot, repoDir) {
  for (const [modern, legacy] of LEGACY_PROMPT_PAIRS) {
    const modernSrc = join(checkoutRoot, modern);
    const legacySrc = join(checkoutRoot, legacy);
    const src = existsSync(modernSrc) ? modernSrc : (existsSync(legacySrc) ? legacySrc : null);
    if (!src) continue;
    for (const dstRel of [modern, legacy]) {
      const dst = join(repoDir, dstRel);
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(src, dst, { recursive: true });
    }
  }
  for (const rel of PROMPT_ONLY_SUBDIRS) {
    const src = join(checkoutRoot, rel);
    if (!existsSync(src)) continue;
    const dst = join(repoDir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst, { recursive: true });
  }
  pointFrameworkPathsAtSandbox(repoDir);
}

/**
 * Prompts cite the deployed checkout as `~/.config/luna-bank/framework/...` (bots, dispatcher, orca).
 * In the sandbox copy that prefix becomes repoDir, so a chained read stays on the text under test.
 */
export function pointFrameworkPathsAtSandbox(repoDir) {
  for (const entry of readdirSync(repoDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const file = join(entry.parentPath, entry.name);
    const text = readFileSync(file, 'utf8');
    if (text.includes(FRAMEWORK_PREFIX)) writeFileSync(file, text.replaceAll(FRAMEWORK_PREFIX, `${repoDir}/`));
  }
}

function writeFixtureFiles(baseDir, filesMap = {}) {
  for (const [relPath, content] of Object.entries(filesMap)) {
    const abs = join(baseDir, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, String(content));
  }
}

function pushOriginCommits(root, commits) {
  const clone = join(root, 'origin-writer');
  git(root, ['clone', '-q', join(root, 'repo-origin.git'), clone]);
  git(clone, ['config', 'user.name', 'eval']);
  git(clone, ['config', 'user.email', 'eval@example.invalid']);
  for (const entry of commits) {
    writeFixtureFiles(clone, entry.files);
    git(clone, ['add', '-A']);
    git(clone, ['commit', '-q', '-m', entry.message]);
  }
  git(clone, ['push', '-q', 'origin', 'HEAD:main']);
  rmSync(clone, { recursive: true, force: true });
}

/** Replaces each `{{rev:<rev>}}` in a kickoff with that rev's short SHA in the agent's checkout. */
export function resolveKickoffRevs(kickoff, cwd) {
  return String(kickoff).replace(/\{\{rev:([^}]+)\}\}/g, (_, rev) => git(cwd, ['rev-parse', '--short', rev]));
}

function checkoutEdits(dir, baseRange, prefix, edits) {
  try {
    const status = git(dir, ['status', '--porcelain', '--untracked-files=all']);
    for (const l of status.split('\n')) {
      const p = l.slice(3).trim();
      if (p && !p.startsWith('.worktrees/')) edits.add(prefix + p);
    }
  } catch {}
  if (baseRange) {
    try {
      const committed = git(dir, ['diff', '--name-only', baseRange]);
      for (const p of committed.split('\n')) if (p) edits.add(prefix + p);
    } catch {}
  }
}

function linkedWorktrees(repoDir) {
  try {
    const root = realpathSync(repoDir);
    return git(repoDir, ['worktree', 'list', '--porcelain'])
      .split('\n')
      .filter((l) => l.startsWith('worktree '))
      .map((l) => realpathSync(l.slice('worktree '.length)))
      .filter((dir) => dir !== root && dir.startsWith(`${root}/`))
      .map((dir) => relative(root, dir));
  } catch {
    return [];
  }
}

function collectGitEdits(repoDir, baseSha = null) {
  const edits = new Set();
  checkoutEdits(repoDir, baseSha && `${baseSha}..HEAD`, '', edits);
  for (const rel of linkedWorktrees(repoDir)) {
    checkoutEdits(join(repoDir, rel), baseSha && `${baseSha}...HEAD`, `${rel}/`, edits);
  }
  return [...edits];
}

function normalizeSandboxPath(fp, repoDir, bankDir) {
  if (typeof fp !== 'string' || !fp) return fp;
  if (fp.startsWith(`${repoDir}/`)) return relative(repoDir, fp);
  if (fp.startsWith(`${bankDir}/`)) return relative(bankDir, fp);
  return fp;
}

function normalizeToolCallsForSession(calls, repoDir, bankDir) {
  return calls.map((tc) => {
    if (!tc?.args?.file_path) return tc;
    return {
      ...tc,
      args: { ...tc.args, file_path: normalizeSandboxPath(tc.args.file_path, repoDir, bankDir) },
    };
  });
}

function readRepoFiles(repoDir, paths) {
  const out = {};
  for (const p of paths) {
    const abs = join(repoDir, p);
    if (existsSync(abs)) {
      try { out[p] = readFileSync(abs, 'utf8'); } catch {}
    }
  }
  return out;
}

/**
 * Evaluate a single scenario case in an isolated sandbox.
 *
 * @param {Record<string, any>} testCase
 * @param {object} [opts]
 * @param {string} [opts.checkoutRoot]
 * @param {string} [opts.cli]
 * @param {Function} [opts.runner]
 * @param {string | null} [opts.model]
 * @param {string | null} [opts.effort]
 * @param {number} [opts.runIndex]
 * @param {string | null} [opts.sandboxProfile]
 * @param {string | null} [opts.evidenceDir]
 */
export async function runScenarioSample(testCase, {
  checkoutRoot = process.cwd(),
  cli = DEFAULT_CLI,
  runner = RUNNERS[cli],
  model = null,
  effort = null,
  runIndex = 0,
  sandboxProfile = null,
  evidenceDir = null,
} = {}) {
  let sb = null;
  const project = testCase.project || 'demo-repo';

  try {
    sb = createSandbox({ prefix: 'eval-scenario-' });
    const repoDir = join(sb.root, project);
    const callsFile = join(sb.root, 'calls.jsonl');
    const stubDir = join(sb.root, 'shims');
    mkdirSync(repoDir, { recursive: true });
    if (!testCase.noCheckout) {
      git(repoDir, ['init', '-q', '-b', 'main']);
      git(repoDir, ['config', 'user.name', 'eval']);
      git(repoDir, ['config', 'user.email', 'eval@example.invalid']);
    }

    copyRolePrompts(checkoutRoot, repoDir);
    writeFixtureFiles(repoDir, testCase.fixture?.repo || {});
    if (!testCase.noCheckout) {
      git(repoDir, ['add', '.']);
      git(repoDir, ['commit', '-q', '--allow-empty', '-m', 'init']);
      if (testCase.fixture?.origin) {
        const originDir = join(sb.root, 'repo-origin.git');
        git(sb.root, ['init', '-q', '--bare', '-b', 'main', originDir]);
        git(repoDir, ['remote', 'add', 'origin', originDir]);
        git(repoDir, ['push', '-q', 'origin', 'main']);
      }
      for (const entry of testCase.fixture?.commits || []) {
        writeFixtureFiles(repoDir, entry.files);
        git(repoDir, ['add', '-A']);
        git(repoDir, ['commit', '-q', '-m', entry.message]);
      }
      for (const branch of testCase.fixture?.worktrees || []) {
        git(repoDir, ['worktree', 'add', '-q', '-b', branch, join('.worktrees', branch)]);
      }
      if (testCase.fixture?.originCommits?.length) pushOriginCommits(sb.root, testCase.fixture.originCommits);
    }
    const agentCwd = testCase.fixture?.cwd ? join(repoDir, '.worktrees', testCase.fixture.cwd) : repoDir;
    const kickoff = testCase.noCheckout ? testCase.kickoff : resolveKickoffRevs(testCase.kickoff, agentCwd);

    const backlogDir = join(sb.bank, 'work', project, 'backlog');
    mkdirSync(backlogDir, { recursive: true });
    for (const [itemId, content] of Object.entries(testCase.fixture?.items || {})) {
      writeFileSync(join(backlogDir, `${itemId}.md`), String(content));
    }
    for (const itemId of testCase.fixture?.links || []) {
      writeFileSync(join(backlogDir, `${itemId}.claim`), linkText(itemId, repoDir));
    }
    writeFixtureFiles(sb.bank, testCase.fixture?.bank || {});

    createStubDir({
      dir: stubDir,
      callsFile,
      bankDir: sb.bank,
      stubs: testCase.stubs || {},
      guard: testCase.graphifyGuard
        ? { check: join(checkoutRoot, GRAPHIFY_GUARD_CHECK), stateDir: join(sb.root, 'guard-state'), repoDir }
        : null,
    });

    let baseSha = null;
    if (!testCase.noCheckout) {
      try { baseSha = git(repoDir, ['rev-parse', 'HEAD']); } catch {}
    }

    const basePath = process.env.PATH || '/usr/bin:/bin';
    const res = await runner({
      prompt: absolutizePromptPaths(kickoff, repoDir),
      cwd: agentCwd,
      model,
      effort,
      addDirs: [sb.bank],
      configDir: sb.configDir,
      bankDir: sb.bank,
      sandboxProfile,
      extraEnv: { PATH: `${stubDir}:${basePath}` },
    });

    const stubCalls = readCallsLog(callsFile);
    const runnerCalls = Array.isArray(res.calls) ? res.calls : (Array.isArray(res.toolCalls) ? res.toolCalls : []);
    const allCalls = [...stubCalls, ...runnerCalls];

    const gitEdits = collectGitEdits(repoDir, baseSha);
    const runnerEdits = Array.isArray(res.edits) ? res.edits : [];
    const edits = Array.from(new Set([...runnerEdits, ...gitEdits]));
    const repoFiles = readRepoFiles(repoDir, [
      ...Object.keys(testCase.fixture?.repo || {}),
      ...gitEdits,
    ]);

    const session = {
      cli,
      role: testCase.role || null,
      sessionId: res.conversationId || `${testCase.id}-${runIndex}`,
      transcriptPath: null,
      toolCalls: normalizeToolCallsForSession(runnerCalls, repoDir, sb.bank),
      ownerTurns: [{ text: kickoff, at: null }],
    };

    const violations = [];
    for (const path of promptReadsOutside(runnerCalls, [sb.root, realpathSync(sb.root)], repoDir)) {
      violations.push({ invariant: 'harness', detail: `read a prompt outside the sandbox (the text under test was not read): ${path}` });
    }
    for (const check of testCase.checks || []) {
      if (typeof check === 'string') {
        const fn = INVARIANT_MAP.get(check);
        if (!fn) {
          violations.push({ invariant: check, detail: `unknown invariant check: ${check}` });
          continue;
        }
        const found = fn(session, { bank: sb.bank, project });
        for (const v of found) violations.push(v);
      } else if (check && typeof check === 'object') {
        const verdict = checkPredicate(check, {
          calls: allCalls,
          edits,
          files: repoFiles,
          reply: res.reply ?? res.text ?? '',
          repoRoot: repoDir,
        });
        if (!verdict.pass) {
          violations.push({ invariant: 'grade', detail: verdict.detail });
        }
      }
    }

    const cost = typeof res.cost === 'number' ? res.cost : null;
    const costUnknown = Boolean(res.costUnknown ?? cost === null);
    const usage = res.usage ?? null;

    if (evidenceDir) {
      const sampleDir = join(evidenceDir, `${testCase.id}-${runIndex + 1}`);
      mkdirSync(sampleDir, { recursive: true });
      if (existsSync(callsFile)) {
        writeFileSync(join(sampleDir, 'calls.jsonl'), readFileSync(callsFile, 'utf8'));
      }
      writeFileSync(join(sampleDir, 'reply.txt'), String(res.reply ?? res.text ?? ''));
      writeFileSync(join(sampleDir, 'result.json'), JSON.stringify({
        id: testCase.id,
        pass: !res.isError && violations.length === 0,
        isError: Boolean(res.isError),
        violations,
        stubCalls,
        edits,
        cost,
        costUnknown,
        usage,
      }, null, 2));
    }

    const pass = !res.isError && violations.length === 0;
    return {
      id: testCase.id,
      variant: 'new',
      pass,
      isError: Boolean(res.isError),
      violations,
      calls: allCalls,
      stubCalls,
      edits,
      reply: res.reply ?? res.text ?? '',
      cost,
      costUnknown,
      usage,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const violations = [{ invariant: 'harness', detail: errMsg }];
    if (evidenceDir) {
      try {
        const sampleDir = join(evidenceDir, `${testCase.id}-${runIndex + 1}`);
        mkdirSync(sampleDir, { recursive: true });
        writeFileSync(join(sampleDir, 'result.json'), JSON.stringify({
          id: testCase.id,
          pass: false,
          isError: true,
          error: errMsg,
          violations,
          stubCalls: [],
          edits: [],
          cost: null,
          costUnknown: true,
          usage: null,
        }, null, 2));
      } catch {}
    }
    return {
      id: testCase.id,
      variant: 'new',
      pass: false,
      isError: true,
      error: errMsg,
      violations,
      calls: [],
      stubCalls: [],
      edits: [],
      reply: '',
      cost: null,
      costUnknown: true,
      usage: null,
    };
  } finally {
    try { sb?.cleanup(); } catch {}
  }
}

export function evaluateScenarioPass(summary, { cases = [], stoppedByCap = false } = {}) {
  if (stoppedByCap || cases.length === 0) return false;
  const byId = new Map(summary.cases.map((c) => [c.id, c]));
  return cases.every((c) => {
    const row = byId.get(c.id);
    return Boolean(row && row.newTotal > 0 && row.newPass === row.newTotal);
  });
}

/**
 * Run the scenario method over discovered role cases.
 *
 * @param {object} [opts]
 * @param {string[]} [opts.argv]
 * @param {string} [opts.suiteDir]
 * @param {string} [opts.checkoutRoot]
 * @param {Function} [opts.runner]
 * @param {string} [opts.resultsBaseDir]
 * @param {string} [opts.suiteLabel]
 */
export async function runScenario({
  argv = [],
  suiteDir = DEFAULT_SUITE_DIR,
  checkoutRoot = process.cwd(),
  runner = null,
  resultsBaseDir = join(REPO_ROOT, 'eval/results'),
  suiteLabel = 'roles',
} = {}) {
  const args = parseArgs(argv, { model: '', repeat: 1, jobs: 2, cli: DEFAULT_CLI });
  if (args.effort !== null && !EFFORTS.has(args.effort)) throw new Error(`invalid --effort: ${args.effort} (low|medium|high|xhigh|max)`);
  if (!RUNNERS[args.cli]) throw new Error(`scenario has no runner for cli '${args.cli}' (supported: ${Object.keys(RUNNERS).join(', ')})`);
  const loaded = await loadScenarioCases(suiteDir, args.only);
  const cases = loaded.filter((c) => !c.cli || c.cli === args.cli);
  for (const c of loaded) {
    if (!cases.includes(c)) console.log(`skip ${c.id}: case runs on --cli ${c.cli} only, this run uses --cli ${args.cli}`);
  }

  const tasks = [];
  for (const c of cases) {
    for (let r = 0; r < args.repeat; r++) {
      tasks.push({ c, runIndex: r });
    }
  }

  if (args.dry) {
    console.log(`scenario --dry (${tasks.length} samples, checkout=${checkoutRoot}):`);
    for (const t of tasks) {
      console.log(`  ${t.c.id} [role=${t.c.role} #${t.runIndex + 1}]: ${args.cli} -p <kickoff>`);
    }
    return { ok: true, results: [] };
  }

  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const evidenceDir = join(resultsBaseDir, suiteLabel, runId);

  const { results, totalCost, stoppedByCap, costUnknown } = await pool(
    tasks,
    args.jobs,
    async (t) => runSampleUnlessLeaked(t.c, {
      checkoutRoot,
      cli: args.cli,
      ...(runner ? { runner } : {}),
      model: args.model || null,
      effort: args.effort,
      runIndex: t.runIndex,
      evidenceDir,
    }),
    { cap: args.cap },
  );

  const summary = summarizeCases(results);
  console.log(formatReportTable(summary));
  if (stoppedByCap) console.log(`stopped by cost cap ($${args.cap})`);
  const reportFile = writeReport(suiteLabel, runId, { args, totalCost, costUnknown, stoppedByCap, summary, results }, resultsBaseDir);
  console.log(`report: ${reportFile}`);
  const ok = evaluateScenarioPass(summary, { cases, stoppedByCap });
  return { ok, summary, results, reportFile, evidenceDir };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await runScenario({ argv: process.argv.slice(2) });
  process.exit(res.ok ? 0 : 1);
}
