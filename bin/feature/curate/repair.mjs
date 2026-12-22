// curate repair: fix pure mechanical role-output syntax in code (a code fence or trailing text after the JSON value, repeated draft targets) so no role retry is paid for it.
import { runFiles } from '../../entity/run.mjs';
import { appendFinding } from '../../entity/findings.mjs';
/** @param {{ dir: string }} R */
const F = R => runFiles(R.dir);
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readJson } from '../../infra/util.mjs';

/** @param {string} t */
function valueEnd(t) {
  let depth = 0, str = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) return i + 1;
  }
  return -1;
}

/** @param {string} text */
export function cleanJson(text) {
  const fences = [...text.matchAll(/```(?:json)?[ \t]*\r?\n([\s\S]*?)```/g)];
  if (fences.length > 1) return null;
  let t = (fences.length ? fences[0][1] : text).trim();
  if (!/^[[{]/.test(t)) return null;
  try { JSON.parse(t); } catch {
    const end = valueEnd(t);
    if (end < 0 || /[[{]/.test(t.slice(end))) return null;
    t = t.slice(0, end);
    try { JSON.parse(t); } catch { return null; }
  }
  return t === text.trim() ? null : t + '\n';
}

/** @param {Array<{ target?: unknown, claims?: unknown, skip?: unknown }>} drafts */
function mergeDraftTargets(drafts) {
  /** @type {Array<{ target?: unknown, claims?: unknown[], skip?: unknown }>} */
  const out = [];
  /** @type {Map<string, number>} */
  const at = new Map();
  /** @type {string[]} */
  const merged = [];
  for (const d of drafts) {
    const ok = d && typeof d === 'object' && typeof d.target === 'string' && Array.isArray(d.claims);
    const i = ok ? at.get(/** @type {string} */ (d.target)) : undefined;
    if (i === undefined) {
      if (ok) at.set(/** @type {string} */ (d.target), out.length);
      out.push(/** @type {{ target?: unknown, claims?: unknown[], skip?: unknown }} */ (d));
      continue;
    }
    const keep = out[i].skip === undefined || d.skip !== undefined ? out[i] : d;
    out[i] = { ...keep, claims: [...new Set([.../** @type {unknown[]} */ (out[i].claims), .../** @type {unknown[]} */ (d.claims)])] };
    merged.push(/** @type {string} */ (d.target));
  }
  return { drafts: out, merged };
}

/** @param {{ dir: string }} R */
export function repair(R) {
  /**
   * @param {string} message
   * @param {unknown} [target]
   */
  const said = (message, target) => { console.log(message); appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'verify', severity: 'repaired', message, target }))); };
  const df = F(R).drafts;
  if (existsSync(df)) {
    let drafts;
    try { drafts = readJson(df); } catch (e) {
      const err = /** @type {Error} */ (e);
      console.error(`bank: ${df}: ${err.message}`);
      return 0;
    }
    if (Array.isArray(drafts)) {
      const { drafts: next, merged } = mergeDraftTargets(drafts);
      if (merged.length) {
        writeFileSync(df, JSON.stringify(next, null, 2) + '\n');
        for (const t of new Set(merged)) said(`repaired: merged repeated draft target ${t}`, t);
      }
    }
  }
  return 0;
}
