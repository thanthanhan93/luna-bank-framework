// Curate run reports, group resolution, and commit summary lines.
import { runFiles } from '../../entity/run.mjs';
import { existsSync } from 'node:fs';
import { one, readJson } from '../../infra/util.mjs';
import { logOf } from '../../entity/log.mjs';
import { skillName } from './target.mjs';
import { WRITES } from './schema.mjs';

/**
 * @typedef {{ target: string, status?: string, summary?: string, claims?: unknown[], reason?: string }} CurateReport
 * @typedef {{ src: string, path: string, outcome: string }} CurateDraft
 * @typedef {{ dir?: string, units?: Array<{ log: string, stub?: string | null }>, noise?: string[] }} CurateRunState
 */

/**
 * @param {Map<string, unknown>} lg
 * @param {string} target
 */
export const groupSrc = (lg, target) => {
  const items = /** @type {string[] | undefined} */ (lg.get(target));
  return items?.[0] ? logOf(items[0]) : '?';
};
/** @param {{ target: string }} r */
export const reportSlug = r => String(r.target).split('/').pop();
/** @param {{ target: string }} r */
export const reportPath = r => `knowledge/${r.target}.md`;
/** @param {{ claims?: unknown[] }} r */
export const reportSrc = r => [...new Set(/** @type {unknown[]} */ ([]).concat(/** @type {never[]} */ (r.claims || [])).filter(c => typeof c === 'string').map(logOf))];

/** @param {CurateReport[]} reports */
export function summaryLines(reports) {
  /** @type {string[]} */
  const lines = [];
  const skips = new Map();
  for (const r of reports) {
    if (r?.status === 'skip') skips.set(r.reason, (skips.get(r.reason) || 0) + 1);
    else lines.push(`${r.status} ${reportSlug(r)}: ${one(r.summary || '')} (src: ${reportSrc(r).join(', ')})`);
  }
  for (const [reason, n] of skips) lines.push(`skip ${reason}: ${n}`);
  return lines;
}

/**
 * @param {string} content
 * @param {string} line
 */
export function appendTodo(content, line) {
  if (content.split('\n').includes(line)) return content;
  const ls = content.split('\n'), i = ls.findIndex(l => /^Todo:\s*$/.test(l));
  if (i < 0) return content.replace(/\n*$/, '\n') + `Todo:\n${line}\n`;
  let j = i + 1; while (j < ls.length && /^(\s*-\s|\s+\S)/.test(ls[j])) j++;
  ls.splice(j, 0, line);
  return ls.join('\n');
}

/**
 * @param {CurateRunState} R
 * @param {CurateReport[]} reports
 * @param {CurateDraft[]} [drafts]
 */
export function outcomeLines(R, reports, drafts = []) {
  const { units, noise } = R;
  /** @type {<T>(list: T[], f: (x: T) => unknown) => T[]} */
  const by = (list, f) => list.filter(f);
  /** @type {string[]} */
  const outs = [];
  for (const u of /** @type {Array<{ log: string, stub?: string | null }>} */ (units)) {
    const o = [
      ...by(reports, r => reportSrc(r).some(x => x === u.log || (u.stub && x === u.stub)))
        .map(r => `${WRITES.includes(/** @type {string} */ (r.status)) ? 'knowledge' : r.status}:${reportSlug(r)}`),
      ...by(drafts, r => r.src === u.log || (u.stub && r.src === u.stub)).map(r => skillName(r.path)
        ? `skills:${skillName(r.path)}(${r.outcome})` : `rules:${r.path.split('/').pop()}(${r.outcome})`),
    ];
    outs.push(`- ${u.log} -> ${[...new Set(o)].join(', ') || 'none'}`);
  }
  for (const n of /** @type {string[]} */ (noise)) outs.push(`- ${n} -> noise`);
  return outs;
}

/** @param {{ dir: string }} R */
function readManifest(R) {
  const mf = runFiles(R.dir).manifest;
  if (!existsSync(mf)) return null;
  try {
    const parsed = readJson(mf);
    if (!Array.isArray(parsed)) {
      console.error('bank: curate: write/manifest.json malformed: not a JSON array');
      return [];
    }
    return parsed;
  } catch (e) {
    const err = /** @type {Error} */ (e);
    console.error(`bank: curate: write/manifest.json malformed: ${err.message}`);
    return [];
  }
}

/**
 * @param {Array<{ target?: unknown, claims?: unknown }>} list
 * @param {Map<string, string[]>} [m]
 */
function mergeGroups(list, m = new Map()) {
  for (const g of list) {
    if (g && typeof g.target === 'string' && Array.isArray(g.claims)) {
      m.set(g.target, [...(m.get(g.target) || []), ...g.claims]);
    }
  }
  return m;
}

/** @param {{ dir: string }} R */
export function lessonGroups(R) {
  const f = runFiles(R.dir).drafts;
  /** @type {Map<string, string[]>} */
  const m = new Map();
  if (existsSync(f)) {
    try {
      const parsed = readJson(f);
      if (!Array.isArray(parsed)) {
        console.error('bank: curate: drafts.json malformed: not a JSON array');
        return m;
      }
      mergeGroups(parsed, m);
    } catch (e) {
      const err = /** @type {Error} */ (e);
      console.error(`bank: curate: drafts.json malformed: ${err.message}`);
      return /** @type {Map<string, string[]>} */ (new Map());
    }
  }
  return m;
}

/** @param {{ dir: string }} R */
export function manifestProblem(R) {
  const mf = runFiles(R.dir).manifest;
  if (!existsSync(mf)) return null;
  try {
    return Array.isArray(readJson(mf)) ? null : 'writer manifest: not a JSON array';
  } catch (e) {
    const err = /** @type {Error} */ (e);
    return `writer manifest: not a JSON array (${err.message})`;
  }
}

/** @param {{ dir: string }} R */
export function readReports(R) {
  return readManifest(R) ?? [];
}
