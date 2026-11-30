// Infra: the one owner of spawning `gh`: PR list, PR view and repo default branch. Imports only node builtins and infra.
import { execFileSync } from 'node:child_process';
import { cfg } from './config.mjs';

export const ghMs = () => cfg('timeouts.gh_ms');
export const ghLongMs = () => cfg('timeouts.gh_long_ms');

/** @param {string} cwd @param {string[]} args @param {number} [timeout] */
const ghJson = (cwd, args, timeout = ghMs()) => {
  let out;
  try { out = JSON.parse(execFileSync('gh', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout, maxBuffer: 1 << 28 })); } catch {}
  return out;
};

/** @param {string} cwd @param {string} branch */
export const prsByHead = (cwd, branch) => {
  const fail = { ok: false, prs: [] };
  if (typeof branch !== 'string' || !branch || branch.startsWith('-')) return fail; // gh would read it as a flag
  const j = ghJson(cwd, ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'number,state,baseRefName,mergedAt']);
  if (!Array.isArray(j)) return fail;
  return { ok: true, prs: j.map(({ number, state, baseRefName, mergedAt }) => ({ number, state, baseRefName, mergedAt })) };
};

/** @param {string} cwd */
export const defaultBranch = (cwd) => {
  const name = ghJson(cwd, ['repo', 'view', '--json', 'defaultBranchRef'])?.defaultBranchRef?.name;
  return typeof name === 'string' && name ? { ok: true, name } : { ok: false };
};

/** @param {string} cwd @param {string[]} fields @param {number} [limit] */
export const mergedPrs = (cwd, fields, limit = cfg('gh.merged_prs_limit_count')) => {
  const j = ghJson(cwd, ['pr', 'list', '--state', 'merged', '--limit', String(limit), '--json', fields.join(',')], ghLongMs());
  return Array.isArray(j) ? j : null;
};

/** @param {number} pr @param {string} [cwd] */
export const prCommitCount = (pr, cwd = process.cwd()) => {
  if (!Number.isInteger(pr) || pr <= 0) return null;
  const j = ghJson(cwd, ['pr', 'view', String(pr), '--json', 'commits']);
  return Array.isArray(j?.commits) ? j.commits.length : null;
};

/** @param {string} cwd @param {number} number @param {string[]} [fields] */
export const prView = (cwd, number, fields = ['number', 'title', 'headRefName', 'mergedAt', 'state', 'files']) => {
  const n = Number(number);
  if (!Number.isInteger(n) || n < 1) return null;
  const j = ghJson(cwd, ['pr', 'view', String(n), '--json', fields.join(',')]);
  return j && typeof j === 'object' && !Array.isArray(j) ? j : null;
};
