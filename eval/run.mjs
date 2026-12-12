#!/usr/bin/env node
// Unified eval runner: discovers eval/suites/**/suite.mjs, maps flags/modes, and lists --changed suites. Used by: CLI, eval/run.test.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, matchesGlob, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gitMs } from '../bin/infra/git.mjs';
import { createOldCheckout } from '../bin/infra/checkout.mjs';

const REPO = resolve(new URL('..', import.meta.url).pathname);
const VALID_MODES = new Set(['baseline', 'compare', 'fails-on']);
const VALID_CLIS = new Set(['agy', 'claude', 'opencode']);
const VALID_EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
const VALUE_FLAGS = new Set(['mode', 'cli', 'only', 'repeat', 'cap', 'jobs', 'model', 'effort']);

export async function discoverSuites(suitesRoot = join(REPO, 'eval/suites')) {
  if (!existsSync(suitesRoot)) return [];
  const found = [];
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile() && ent.name === 'suite.mjs') found.push(p);
    }
  };
  walk(suitesRoot);
  found.sort();
  const suites = [];
  for (const manifestPath of found) {
    const mod = await import(pathToFileURL(manifestPath).href);
    suites.push({
      name: mod.name,
      method: mod.method,
      owns: mod.owns || [],
      cases: mod.cases || [],
      cli: mod.cli ?? null,
      supportedClis: mod.supportedClis || null,
      acceptsModelEffort: mod.acceptsModelEffort === true,
      manifestPath,
      dir: relative(REPO, resolve(manifestPath, '..')),
    });
  }
  return suites;
}

export function parseRunArgs(argv = []) {
  let suite = null;
  let changed = false;
  let dry = false;
  let mode = 'baseline';
  let cli = null;
  let only = null;
  let repeat = null;
  let cap = null;
  let jobs = null;
  let model = null;
  let effort = null;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--changed') { changed = true; continue; }
    if (a === '--dry') { dry = true; continue; }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (!VALUE_FLAGS.has(key)) throw new Error(`unknown flag: ${a}`);
      const val = argv[i + 1];
      if (val === undefined || val.startsWith('--')) throw new Error(`missing value for ${a}`);
      i += 1;
      if (key === 'mode') mode = val;
      else if (key === 'cli') cli = val;
      else if (key === 'only') only = val.split(',').map((s) => s.trim()).filter(Boolean);
      else if (key === 'repeat') repeat = Number(val);
      else if (key === 'cap') cap = Number(val);
      else if (key === 'jobs') jobs = Number(val);
      else if (key === 'model') model = val;
      else if (key === 'effort') effort = val;
      continue;
    }
    if (!suite) suite = a;
    else throw new Error(`unexpected argument: ${a}`);
  }

  if (!VALID_MODES.has(mode)) throw new Error(`invalid --mode: ${mode}`);
  if (cli !== null && !VALID_CLIS.has(cli)) throw new Error(`invalid --cli: ${cli}`);
  if (repeat !== null && (!Number.isFinite(repeat) || repeat < 1)) throw new Error(`invalid --repeat: ${repeat}`);
  if (cap !== null && (!Number.isFinite(cap) || cap <= 0)) throw new Error(`invalid --cap: ${cap}`);
  if (jobs !== null && (!Number.isFinite(jobs) || jobs < 1)) throw new Error(`invalid --jobs: ${jobs}`);

  if (effort !== null && !VALID_EFFORTS.has(effort)) throw new Error(`invalid --effort: ${effort} (low|medium|high|xhigh|max)`);

  return { suite, changed, mode, cli, only, repeat, cap, jobs, model, effort, dry };
}

export function resolveSuite(suites, target) {
  if (!target) return null;
  const norm = target
    .replace(/^\.\//, '')
    .replace(/\/suite\.mjs$/, '')
    .replace(/\/+$/, '');
  const byName = suites.find((s) => s.name === norm);
  if (byName) return byName;
  const byDir = suites.find((s) => s.dir === norm || `eval/suites/${s.name}` === norm);
  return byDir || null;
}

export function gitChangedFiles(repoRoot = REPO) {
  const out = execFileSync('git', ['diff', '--name-only', 'origin/main...HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: gitMs(),
  });
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}

export function findChangedSuites(suites, files) {
  return suites.filter((s) =>
    files.some((f) => s.owns.some((pat) => matchesGlob(f, pat))),
  );
}

function appendCommonFlags(argv, opts) {
  if (opts.only && opts.only.length > 0) argv.push('--only', opts.only.join(','));
  if (opts.repeat !== null && opts.repeat !== undefined) argv.push('--repeat', String(opts.repeat));
  if (opts.cap !== null && opts.cap !== undefined) argv.push('--cap', String(opts.cap));
  if (opts.jobs !== null && opts.jobs !== undefined) argv.push('--jobs', String(opts.jobs));
  if (opts.model) argv.push('--model', opts.model);
  if (opts.effort) argv.push('--effort', opts.effort);
  if (opts.dry) argv.push('--dry');
}

export function buildInvocations(suite, opts) {
  const mode = opts.mode || 'baseline';
  if (typeof suite.method === 'string') {
    const argv = [];
    if (suite.cli === null) {
      if (mode === 'compare') argv.push('--old', '--new');
      return [{ script: suite.method, argv }];
    }
    if (mode === 'compare') argv.push('--old', '--new');
    if (opts.cli && suite.supportedClis?.length > 1) argv.push('--cli', opts.cli);
    appendCommonFlags(argv, opts);
    return [{ script: suite.method, argv }];
  }

  const invocations = [];
  const onlySet = opts.only && opts.only.length > 0 ? new Set(opts.only) : null;
  for (const [methodName, cfg] of Object.entries(suite.method || {})) {
    const methodCases = suite.cases.filter((c) => c.method === methodName);
    const matchedIds = onlySet
      ? methodCases.filter((c) => onlySet.has(c.id)).map((c) => c.id)
      : null;
    if (onlySet && matchedIds.length === 0) continue;

    const argv = [];
    if (cfg.skill) argv.push('--skill', cfg.skill);
    if (cfg.cases) argv.push('--cases', cfg.cases);
    if (mode === 'compare') argv.push('--old');
    appendCommonFlags(argv, { ...opts, only: matchedIds });
    invocations.push({ script: cfg.runner, argv });
  }
  return invocations;
}

const defaultSpawn = (scriptPath, argv, cwd) => {
  const res = spawnSync(process.execPath, [scriptPath, ...argv], { cwd, stdio: 'inherit' });
  return res.error ? null : res.status;
};

export async function runEval({
  argv = [],
  repoRoot = REPO,
  suites: injectedSuites = null,
  changedFiles: injectedChangedFiles = null,
  spawn = defaultSpawn,
  checkout = createOldCheckout,
  log = console.log,
  error = console.error,
} = {}) {
  let opts;
  try {
    opts = parseRunArgs(argv);
  } catch (err) {
    error(`usage: node eval/run.mjs <suite|--changed> [--mode baseline|compare|fails-on] [--cli agy|claude|opencode] [--model name] [--effort low|medium|high|xhigh|max] [--only ids] [--repeat N] [--cap usd] [--jobs N] [--dry]\n${err.message}`);
    return { ok: false, exitCode: 2 };
  }

  const suites = injectedSuites || await discoverSuites(join(repoRoot, 'eval/suites'));

  if (opts.changed) {
    const files = injectedChangedFiles ? injectedChangedFiles() : gitChangedFiles(repoRoot);
    const matched = findChangedSuites(suites, files);
    for (const s of matched) log(s.name);
    return { ok: true, exitCode: 0, matched: matched.map((s) => s.name) };
  }

  const suite = resolveSuite(suites, opts.suite);
  if (!suite) {
    const names = suites.map((s) => s.name).join(', ');
    error(`unknown or missing suite${opts.suite ? `: ${opts.suite}` : ''} (available: ${names})`);
    return { ok: false, exitCode: 2 };
  }

  const effectiveCli = opts.cli ?? suite.cli;
  const supported = Array.isArray(suite.supportedClis) && suite.supportedClis.length > 0
    ? suite.supportedClis
    : (suite.cli ? [suite.cli] : []);
  if (suite.cli !== null && !supported.includes(effectiveCli)) {
    error(`cli '${effectiveCli}' is not implemented yet for suite '${suite.name}' (supported: ${supported.join(', ')})`);
    return { ok: false, exitCode: 2 };
  }

  if ((opts.model || opts.effort) && !suite.acceptsModelEffort) {
    error(`suite '${suite.name}' does not accept --model or --effort`);
    return { ok: false, exitCode: 2 };
  }
  if ((opts.model || opts.effort) && effectiveCli !== 'claude') {
    error(`--model and --effort apply to cli 'claude' only (effective cli: ${effectiveCli ?? 'none'})`);
    return { ok: false, exitCode: 2 };
  }
  opts = { ...opts, cli: effectiveCli };

  if (opts.mode === 'fails-on') {
    const onlySet = opts.only && opts.only.length > 0 ? new Set(opts.only) : null;
    const failsOnCases = suite.cases.filter((c) => c.failsOn && (!onlySet || onlySet.has(c.id)));
    if (failsOnCases.length === 0) {
      log('no fails-on cases');
      return { ok: true, exitCode: 0, invocations: [] };
    }
    const invocations = [];
    for (const c of failsOnCases) {
      const co = opts.dry ? null : checkout(repoRoot, c.failsOn);
      try {
        const cwd = co ? co.path : repoRoot;
        for (const inv of buildInvocations(suite, { ...opts, mode: 'baseline', only: [c.id] })) {
          invocations.push({ ...inv, ref: c.failsOn });
          const scriptPath = resolve(repoRoot, inv.script);
          if (!existsSync(scriptPath)) {
            error(`fails-on infra failure (missing script): ${scriptPath}`);
            return { ok: false, exitCode: 1, invocations };
          }
          const status = spawn(scriptPath, inv.argv, cwd);
          if (!opts.dry) {
            if (status === 0) {
              error(`fails-on check failed: ${c.id} passed on ${c.failsOn}`);
              return { ok: false, exitCode: 1, invocations };
            }
            if (status !== 1) {
              error(`fails-on infra failure (not a valid fail): ${c.id} on ${c.failsOn} exited with status ${status}`);
              return { ok: false, exitCode: 1, invocations };
            }
          }
        }
      } finally {
        co?.remove();
      }
    }
    return { ok: true, exitCode: 0, invocations };
  }

  const invocations = buildInvocations(suite, opts);
  let exitCode = 0;
  for (const inv of invocations) {
    const status = spawn(resolve(repoRoot, inv.script), inv.argv, repoRoot);
    if (status !== 0 && exitCode === 0) exitCode = status || 1;
  }
  return { ok: exitCode === 0, exitCode, invocations };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await runEval({ argv: process.argv.slice(2) });
  process.exit(res.exitCode);
}
