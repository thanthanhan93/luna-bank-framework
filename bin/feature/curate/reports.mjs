// Curate run reports, group resolution, and commit summary lines.
import { runFiles } from '../../entity/run.mjs';
import { readFindings, CLASSES } from '../../entity/findings.mjs';
import { existsSync } from 'node:fs';
import { readJson, tryJson } from '../../infra/util.mjs';
import { logOf } from '../../entity/log.mjs';
import { projectList } from '../../entity/project.mjs';
import { BANK } from '../../infra/roots.mjs';
import { skillName } from './target.mjs';

/**
 * @typedef {{ src: string, path: string, outcome: string }} CurateDraft
 * @typedef {{ dir?: string, units?: Array<{ log: string, stub?: string | null }>, noise?: string[] }} CurateRunState
 */

/**
 * Scopes of this run's lesson claims that are real bank projects; layerOf allows
 * `global` and the run project on its own, so they are never emitted here.
 * @param {{ dir: string }} R
 * @param {string} [bank]
 * @returns {string[]}
 */
export function claimScopes(R, bank = BANK) {
  const claims = tryJson(runFiles(R.dir).claimsLesson);
  if (!Array.isArray(claims)) return [];
  const projects = new Set(projectList(bank));
  return [...new Set(claims.map(c => c?.scope).filter(s => typeof s === 'string' && projects.has(s)))];
}

/**
 * @param {Map<string, unknown>} lg
 * @param {string} target
 */
export const groupSrc = (lg, target) => /** @type {string[] | undefined} */ (lg.get(target))?.[0] ? logOf(/** @type {string[]} */ (lg.get(target))[0]) : '?';
/** @param {{ claims?: unknown[] }} r */
export const reportSrc = r => [...new Set(/** @type {unknown[]} */ ([]).concat(/** @type {never[]} */ (r.claims || [])).filter(c => typeof c === 'string').map(logOf))];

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
 * @param {CurateDraft[]} drafts
 */
export function outcomeLines(R, drafts) {
  const { units, noise } = R;
  /** @type {<T>(list: T[], f: (x: T) => unknown) => T[]} */
  const by = (list, f) => list.filter(f);
  /** @type {string[]} */
  const outs = [];
  for (const u of /** @type {Array<{ log: string, stub?: string | null }>} */ (units)) {
    const o = by(drafts, r => r.src === u.log || (u.stub && r.src === u.stub)).map(r => skillName(r.path)
      ? `skills:${skillName(r.path)}(${r.outcome})` : `rules:${r.path.split('/').pop()}(${r.outcome})`);
    outs.push(`- ${u.log} -> ${[...new Set(o)].join(', ') || 'none'}`);
  }
  for (const n of /** @type {string[]} */ (noise)) outs.push(`- ${n} -> noise`);
  return outs;
}

/** @param {string} id */
export const omissionMessage = id => `claim ${id} not in any draft`;

/**
 * One line per lesson claim that verify accepted as an omission and that no draft covers; empty until verify passes.
 * @param {string} dir
 * @returns {string[]}
 */
export function omittedLines(dir) {
  const F = runFiles(dir);
  if (!existsSync(F.summary)) return [];
  const claims = tryJson(F.claimsLesson), drafts = tryJson(F.drafts);
  const omissions = new Set(readFindings(dir).filter(f => f.class === CLASSES.omission).map(f => f.message));
  const covered = new Set((Array.isArray(drafts) ? drafts : []).flatMap(d => Array.isArray(d?.claims) ? d.claims : []));
  return (Array.isArray(claims) ? claims : []).filter(c => c?.id && !covered.has(c.id) && omissions.has(omissionMessage(c.id))).map(c => `omitted ${omissionMessage(c.id)}: ${c.claim}`);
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
      for (const g of parsed) {
        if (g && typeof g.target === 'string' && Array.isArray(g.claims)) {
          m.set(g.target, [...(m.get(g.target) || []), ...g.claims]);
        }
      }
    } catch (e) {
      const err = /** @type {Error} */ (e);
      console.error(`bank: curate: drafts.json malformed: ${err.message}`);
      return /** @type {Map<string, string[]>} */ (new Map());
    }
  }
  return m;
}
