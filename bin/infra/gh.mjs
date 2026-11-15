// Infra: the one owner of spawning `gh`: PR list by head branch and repo default branch. Imports only node builtins and infra.
import { execFileSync } from 'node:child_process';
import { cfg } from './config.mjs';

export const ghMs = () => cfg('timeouts.gh_ms');
export const ghLongMs = () => cfg('timeouts.gh_long_ms');

// Runs gh in cwd; returns parsed JSON or undefined on any failure (error, nonzero exit, timeout, missing binary, bad JSON).
const ghJson = (cwd, args, timeout = ghMs()) => {
  let out;
  try { out = JSON.parse(execFileSync('gh', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout, maxBuffer: 1 << 28 })); } catch { /* fail-open: out stays undefined */ }
  return out;
};

export const prsByHead = (cwd, branch) => {
  const fail = { ok: false, prs: [] };
  if (typeof branch !== 'string' || !branch || branch.startsWith('-')) return fail; // gh would read it as a flag
  const j = ghJson(cwd, ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'number,state,baseRefName,mergedAt,headRefOid']);
  if (!Array.isArray(j)) return fail;
  return { ok: true, prs: j.map(({ number, state, baseRefName, mergedAt, headRefOid }) => ({ number, state, baseRefName, mergedAt, headRefOid })) };
};

export const defaultBranch = (cwd) => {
  const name = ghJson(cwd, ['repo', 'view', '--json', 'defaultBranchRef'])?.defaultBranchRef?.name;
  return typeof name === 'string' && name ? { ok: true, name } : { ok: false };
};

// Merged PRs of the repo at cwd with the given `--json` fields; null on any failure.
export const mergedPrs = (cwd, fields, limit = 1000) => {
  const j = ghJson(cwd, ['pr', 'list', '--state', 'merged', '--limit', String(limit), '--json', fields.join(',')], ghLongMs());
  return Array.isArray(j) ? j : null;
};
