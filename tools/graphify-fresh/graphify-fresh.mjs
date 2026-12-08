#!/usr/bin/env node
// Tool: checks or stamps graphify-out freshness against HEAD. Run: node tools/graphify-fresh/graphify-fresh.mjs [--stamp]. Used by: owner.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gitMs } from '../../bin/infra/git.mjs';

const CODE_DIRS = ['bin/', 'adapters/', 'hooks/', 'tools/'];

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: gitMs() }).trim();
}

function gitRepoState(cwd) {
  try {
    const top = git(cwd, ['rev-parse', '--show-toplevel']);
    const head = git(cwd, ['rev-parse', 'HEAD']);
    return top && head ? { top, head } : null;
  } catch {
    return null;
  }
}

function codeChangedSince(top, fromSha, toSha) {
  if (typeof fromSha !== 'string' || !/^[0-9a-f]{4,64}$/i.test(fromSha)) return true;
  try {
    return git(top, ['diff', '--name-only', `${fromSha}..${toSha}`, '--', ...CODE_DIRS]).length > 0;
  } catch {
    return true;
  }
}

export function isGraphFresh(cwd = process.cwd()) {
  const repo = gitRepoState(cwd);
  if (!repo) return false;
  let meta;
  try {
    meta = JSON.parse(readFileSync(join(repo.top, 'graphify-out', 'meta.json'), 'utf8'));
  } catch {
    return false;
  }
  if (!meta || meta.ok !== true) return false;
  if (meta.head_sha === repo.head) return true;
  return !codeChangedSince(repo.top, meta.head_sha, repo.head);
}

/** Recompute head_sha and graph.json sha256 and write graphify-out/meta.json. */
export function stampGraph(cwd = process.cwd()) {
  const repo = gitRepoState(cwd);
  if (!repo) return false;
  const outDir = join(repo.top, 'graphify-out');
  const graphPath = join(outDir, 'graph.json');
  if (!existsSync(graphPath)) return false;
  let graphSha;
  try {
    graphSha = createHash('sha256').update(readFileSync(graphPath)).digest('hex');
  } catch {
    return false;
  }
  const stamp = {
    head_sha: repo.head,
    graph_sha256: graphSha,
    checked_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ok: true,
  };
  const metaPath = join(outDir, 'meta.json');
  const tmpPath = `${metaPath}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(stamp)}\n`);
  renameSync(tmpPath, metaPath);
  return true;
}

const isEntry = () => {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href;
  } catch {
    return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
  }
};

if (isEntry()) {
  const ok = process.argv.includes('--stamp') ? stampGraph(process.cwd()) : isGraphFresh(process.cwd());
  process.stdout.write(ok ? 'OK\n' : 'STALE\n');
  process.exit(ok ? 0 : 1);
}
