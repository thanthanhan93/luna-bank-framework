// Shared helpers for bin/feature/setup*.test.mjs. Not a *.test.mjs file, so `node --test` does not run it directly.
import { mkdirSync, writeFileSync, chmodSync, symlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gitMs } from '../../infra/git.mjs';
import { tmp as kitTmp, bin, BASE, mkEnv, runEnv, SCRIPT, PSTACK_PIN, pstackGitFixture, mkrepo } from '../../testkit.mjs';

export { bin, BASE, SCRIPT, PSTACK_PIN, pstackGitFixture };
export const ROOT_DIR = join(dirname(SCRIPT), '..');
export const tmp = () => kitTmp('setup-t-');
export const mk = mkEnv;
export const run = runEnv;

let cleanPathDir = '';
export const cleanPath = () => {
  if (cleanPathDir) return cleanPathDir;
  const d = tmp();
  for (const n of ['node', 'git']) symlinkSync(join(bin(n), n), join(d, n));
  return (cleanPathDir = d);
};

let claudeDirCache = '';
export const claudeBin = () => {
  if (claudeDirCache) return claudeDirCache;
  const d = tmp();
  const f = join(d, 'claude');
  writeFileSync(f, [
    '#!/bin/sh',
    '[ -n "$STUB_CLAUDE_LOG" ] && echo "$@" >> "$STUB_CLAUDE_LOG"',
    '[ "$1 $2" = "plugin list" ] && [ -n "$STUB_CLAUDE_LIST" ] && printf \'%s\\n\' "$STUB_CLAUDE_LIST"',
    '[ -n "$STUB_CLAUDE_FAIL" ] && [ "$1 $2" = "$STUB_CLAUDE_FAIL" ] && exit 1',
    'exit 0',
  ].join('\n') + '\n');
  chmodSync(f, 0o755);
  return (claudeDirCache = d);
};

let agyDirCache = '';
export const agyBin = () => {
  if (agyDirCache) return agyDirCache;
  const d = tmp();
  const f = join(d, 'agy');
  writeFileSync(f, [
    '#!/bin/sh',
    '[ -n "$STUB_AGY_LOG" ] && echo "$@" >> "$STUB_AGY_LOG"',
    'if [ "$1 $2 $3" = "plugin list --json" ]; then',
    '  [ "$STUB_AGY_FAIL_LIST" = "1" ] && exit 1',
    '  printf \'%s\\n\' "${STUB_AGY_LIST:-[]}"',
    '  exit 0',
    'fi',
    'if [ -n "$STUB_AGY_STATE_LOG" ] && [ "$1 $2" = "plugin install" ]; then',
    '  if [ -e "$3/.in_use" ] || [ -e "$3/.git" ]; then echo "leaked" > "$STUB_AGY_STATE_LOG"; else echo "clean" > "$STUB_AGY_STATE_LOG"; fi',
    'fi',
    '[ -n "$STUB_AGY_FAIL" ] && [ "$1 $2" = "$STUB_AGY_FAIL" ] && exit 1',
    'exit 0',
  ].join('\n') + '\n');
  chmodSync(f, 0o755);
  return (agyDirCache = d);
};

let graphifyDirCache = '';
export const graphifyBin = () => {
  if (graphifyDirCache) return graphifyDirCache;
  const d = tmp();
  const f = join(d, 'graphify');
  writeFileSync(f, [
    '#!/bin/sh',
    'case "$STUB_GRAPHIFY_MODE" in',
    '  log)',
    '    echo "$@" >> "$STUB_GRAPHIFY_LOG"',
    '    ;;',
    '  fail-install)',
    '    [ "$1 $2" = "install --platform" ] && exit 1',
    '    exit 0',
    '    ;;',
    '  fail-claude)',
    '    echo "$@" >> "$STUB_GRAPHIFY_LOG"',
    '    [ "$1 $2 $3" = "install --platform claude" ] && exit 1',
    '    exit 0',
    '    ;;',
    '  sync-marker)',
    '    sleep 0.2',
    '    echo "$@" > "$STUB_GRAPHIFY_MARKER"',
    '    ;;',
    '  fail-log)',
    '    echo "$@" >> "$STUB_GRAPHIFY_LOG"',
    '    exit 1',
    '    ;;',
    '  update)',
    '    if [ "$1" = "--help" ]; then echo "  update  incremental"; exit 0; fi',
    '    echo "$@" >> "$STUB_GRAPHIFY_LOG"',
    '    grep -q main graphify-out/graph.json && echo "copied-first" >> "$STUB_GRAPHIFY_LOG"',
    '    printf \'{"nodes":["updated"]}\\n\' > graphify-out/graph.json',
    '    ;;',
    '  extract-copied)',
    '    if [ "$1" = "--help" ]; then echo "  extract  full"; exit 0; fi',
    '    echo "$@" >> "$STUB_GRAPHIFY_LOG"',
    '    grep -q main graphify-out/graph.json && echo "copied-first" >> "$STUB_GRAPHIFY_LOG"',
    '    printf \'{"nodes":["extracted"]}\\n\' > graphify-out/graph.json',
    '    ;;',
    '  extract-fresh)',
    '    echo "$@" >> "$STUB_GRAPHIFY_LOG"',
    '    mkdir -p graphify-out',
    '    printf \'{"nodes":[]}\\n\' > graphify-out/graph.json',
    '    ;;',
    '  post-merge)',
    '    echo "$@" >> "$STUB_GRAPHIFY_LOG"',
    '    if [ "$1" = "extract" ]; then mkdir -p graphify-out; printf \'{"nodes":[2]}\\n\' > graphify-out/graph.json; exit 0; fi',
    '    exit 1',
    '    ;;',
    '  exit2)',
    '    exit 2',
    '    ;;',
    '  write-empty)',
    '    mkdir -p graphify-out',
    '    printf "{}" > graphify-out/graph.json',
    '    ;;',
    '  sleep)',
    '    exec sleep 5',
    '    ;;',
    'esac',
  ].join('\n') + '\n');
  chmodSync(f, 0o755);
  return (graphifyDirCache = d);
};

/** @param {string} home */
export const seedSystemTdd = home => {
  const dir = join(home, '.agents/skills/tdd');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), '---\nname: tdd\ndescription: Test-driven development\n---\n# TDD\n');
};

/**
 * @param {string} home
 * @param {{ log?: string, list?: string, fail?: string, tdd?: boolean, agy?: { log?: string, list?: string, fail?: string, failList?: boolean, stateLog?: string } | null, graphify?: { mode: string, log?: string, marker?: string } | null, extra?: Record<string, string>, base?: string }} [opts]
 */
export const claudeEnv = (home, { log = '', list = '', fail = '', tdd = true, agy = null, graphify = null, extra = {}, base = BASE } = {}) => {
  if (tdd) seedSystemTdd(home);
  const dirs = [];
  /** @type {Record<string, string>} */
  const envExtra = {
    STUB_CLAUDE_LOG: log,
    STUB_CLAUDE_LIST: list,
    STUB_CLAUDE_FAIL: fail,
  };
  if (graphify) {
    dirs.push(graphifyBin());
    envExtra.STUB_GRAPHIFY_MODE = graphify.mode;
    if (graphify.log !== undefined) envExtra.STUB_GRAPHIFY_LOG = graphify.log;
    if (graphify.marker !== undefined) envExtra.STUB_GRAPHIFY_MARKER = graphify.marker;
  }
  dirs.push(claudeBin());
  if (agy) {
    dirs.push(agyBin());
    envExtra.STUB_AGY_LOG = agy.log ?? '';
    envExtra.STUB_AGY_LIST = agy.list ?? '[]';
    envExtra.STUB_AGY_FAIL = agy.fail ?? '';
    envExtra.STUB_AGY_FAIL_LIST = agy.failList ? '1' : '';
    envExtra.STUB_AGY_STATE_LOG = agy.stateLog ?? '';
  }
  if (base) dirs.push(base);
  return mk(home, { ...envExtra, ...extra }, dirs.join(':'));
};

/** @param {string} home */
export const seedPinnedPstack = (home, ver = PSTACK_PIN, scriptBody = 'console.log("ok");\n', claudeDir = join(home, '.claude')) => {
  const cacheDir = join(claudeDir, 'plugins/cache/pstack-claude/pstack', ver);
  const scriptDir = join(cacheDir, 'skills/poteto-mode/scripts');
  mkdirSync(scriptDir, { recursive: true });
  writeFileSync(join(scriptDir, 'check-playbooks.mjs'), scriptBody);
  mkdirSync(join(claudeDir, 'plugins'), { recursive: true });
  writeFileSync(join(claudeDir, 'plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'user', version: ver, installPath: cacheDir }] },
  }));
  return cacheDir;
};

/** @param {string} home */
export const seedMarketplace = (home, source = { source: 'git', url: 'https://github.com/michael-denyer/pstack-claude.git', ref: `v${PSTACK_PIN}` }) => {
  mkdirSync(join(home, '.claude/plugins'), { recursive: true });
  writeFileSync(join(home, '.claude/plugins/known_marketplaces.json'), JSON.stringify({
    'pstack-claude': { source, installLocation: join(home, '.claude/plugins/marketplaces/pstack-claude') },
  }));
};

export const setupEnv = () => {
  const home = tmp();
  seedPinnedPstack(home);
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  return { home, env: claudeEnv(home) };
};

/** @param {string} home */
export const oldLinks = home => {
  const l = [
    [join(home, '.claude/skills/handoff'), join(ROOT_DIR, 'agent-skills/handoff')],
    [join(home, '.claude/agents/curate-extractor.md'), join(ROOT_DIR, 'agent-skills/curate/agents/curate-extractor.md')],
    [join(home, '.config/opencode/commands/handoff.md'), join(ROOT_DIR, 'agent-skills/handoff/SKILL.md')],
  ];
  for (const [p, t] of l) { mkdirSync(dirname(p), { recursive: true }); symlinkSync(t, p); }
  return l;
};

/** @param {string} hookName */
export const gitRepoWithHook = (hookName) => {
  const main = mkrepo('main', 'main'), root = dirname(main), log = join(root, 'g.log');
  /** @param {string} cwd @param {...string} a */
  const g = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', timeout: gitMs() });
  mkdirSync(join(main, '.git/hooks'), { recursive: true });
  symlinkSync(join(ROOT_DIR, 'hooks/git', hookName), join(main, '.git/hooks', hookName));
  return { root, main, log, g };
};
