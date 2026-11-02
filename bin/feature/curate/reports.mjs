// Curate run reports, group resolution, and commit summary lines.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { unitHash } from '../../infra/frontmatter.mjs';
import { BANK } from '../../infra/roots.mjs';
import { one, readJson } from '../../infra/util.mjs';
import { skillName, guardId } from './target.mjs';
import { WRITES } from './schema.mjs';

// Writer report `{target, status, summary}` (docs/proposals/2026-10-26-curate-simplify.md Writer);
// `claims` = the entry's claim ids, carried by the writer manifest itself (writer/manifest.json;
// legacy per-writer report files fall back to dedup-fact.json groups attached by the script).
// Derived: slug = last segment of target, path = knowledge/<target>.md, src = log names of the claim ids.
export const logOf = id => String(id).replace(/:\d+:\d+$/, '');
export const groupSrc = (lg, target) => lg.get(target)?.[0] ? logOf(lg.get(target)[0]) : '?';
export const reportSlug = r => String(r.target).split('/').pop();
export const reportPath = r => `knowledge/${r.target}.md`;
export const reportSrc = r => [...new Set([].concat(r.claims || []).map(logOf))];

// Writer manifest entries -> summary lines (also the commit body notes section).
// Writes print one line each; skips print one count line per reason.
export function summaryLines(reports) {
  const lines = [], skips = new Map();
  for (const r of reports) {
    if (r?.status === 'skip') skips.set(r.reason, (skips.get(r.reason) || 0) + 1);
    else lines.push(`${r.status} ${reportSlug(r)}: ${one(r.summary || '')} (src: ${reportSrc(r).join(', ')})`);
  }
  for (const [reason, n] of skips) lines.push(`skip ${reason}: ${n}`);
  return lines;
}

// Append `line` to the Todo: section of a backlog item (idempotent: exact line already present -> unchanged).
export function appendTodo(content, line) {
  if (content.split('\n').includes(line)) return content;
  const ls = content.split('\n'), i = ls.findIndex(l => /^Todo:\s*$/.test(l));
  if (i < 0) return content.replace(/\n*$/, '\n') + `Todo:\n${line}\n`;
  let j = i + 1; while (j < ls.length && /^(\s*-\s|\s+\S)/.test(ls[j])) j++;
  ls.splice(j, 0, line);
  return ls.join('\n');
}

// Commit body outcome lines: one per unit log (`<file>.md -> <outcome>`) + noise stubs.
// Reports attribute by claim log; rule and skill decisions by their src log.
export function outcomeLines(R, reports, drafts = []) {
  const { units, noise } = R;
  const by = (list, f) => list.filter(f), outs = [];
  for (const u of units) {
    const o = [
      ...by(reports, r => reportSrc(r).some(x => x === u.log || (u.stub && x === u.stub)))
        .map(r => `${WRITES.includes(r.status) ? 'knowledge' : r.status}:${reportSlug(r)}`),
      ...by(drafts, r => r.src === u.log || (u.stub && r.src === u.stub)).map(r => skillName(r.path)
        ? `skills:${skillName(r.path)}(${r.outcome})` : guardId(r.path)
          ? `guards:${guardId(r.path)}(${r.outcome})` : `rules:${r.path.split('/').pop()}(${r.outcome})`),
    ];
    outs.push(`- ${u.log} -> ${[...new Set(o)].join(', ') || 'none'}`);
  }
  for (const n of noise) outs.push(`- ${n} -> noise`);
  return outs;
}

function readManifest(R) {
  const mf = join(R.dir, 'writer', 'manifest.json');
  if (!existsSync(mf)) return null;
  try {
    const parsed = readJson(mf);
    if (!Array.isArray(parsed)) {
      console.error('bank: curate: writer/manifest.json malformed: not a JSON array');
      return [];
    }
    return parsed;
  } catch (e) {
    console.error(`bank: curate: writer/manifest.json malformed: ${e.message}`);
    return [];
  }
}

function mergeGroups(list, m = new Map()) {
  for (const g of list) {
    if (g && typeof g.target === 'string' && Array.isArray(g.claims)) {
      m.set(g.target, [...(m.get(g.target) || []), ...g.claims]);
    }
  }
  return m;
}

export function readReportFiles(R) {
  const parsed = readManifest(R);
  if (parsed !== null) return parsed;
  const d = join(R.dir, 'writer');
  if (!existsSync(d)) return [];
  return readdirSync(d)
    .filter(f => f.endsWith('.json') && f !== 'manifest.json')
    .sort()
    .map(f => [].concat(readJson(join(d, f))));
}

// dedup-fact.json -> Map target -> claim ids (a repeated target merges)
export function factGroups(R) {
  const f = join(R.dir, 'dedup-fact.json'), m = new Map();
  if (existsSync(f)) {
    mergeGroups(readJson(f), m);
  }
  return m;
}

// drafts.json -> Map target -> claim ids (a repeated target merges)
export function lessonGroups(R) {
  const f = join(R.dir, 'drafts.json'), m = new Map();
  if (existsSync(f)) {
    try {
      const parsed = readJson(f);
      if (!Array.isArray(parsed)) {
        console.error('bank: curate: drafts.json malformed: not a JSON array');
        return m;
      }
      mergeGroups(parsed, m);
    } catch (e) {
      console.error(`bank: curate: drafts.json malformed: ${e.message}`);
      return new Map();
    }
  }
  return m;
}

// Problem text when writer/manifest.json exists but is not a JSON array, else null (readReports itself reads such a file as []).
export function manifestProblem(R) {
  const mf = join(R.dir, 'writer', 'manifest.json');
  if (!existsSync(mf)) return null;
  try {
    return Array.isArray(readJson(mf)) ? null : 'writer manifest: not a JSON array';
  } catch (e) {
    return `writer manifest: not a JSON array (${e.message})`;
  }
}

// writer reports with `claims` attached (from manifest or dedup-fact.json);
// a mixed target: a skip report's claims = the ids it lists, a non-skip report loses the target's skipped ids
export function readReports(R) {
  const parsed = readManifest(R);
  if (parsed !== null) return parsed;
  const gs = factGroups(R);
  const raw = readReportFiles(R).flat();
  const rs = raw.map(r => {
    if (!r || typeof r !== 'object') return r;
    const claims = Array.isArray(r.claims) ? r.claims : (gs.get(r.target) || []);
    return { ...r, claims };
  });
  const skipped = new Map();
  for (const r of rs) {
    if (r && typeof r === 'object' && r.status === 'skip') {
      const s = skipped.get(r.target) || new Set();
      const ids = Array.isArray(r.claims) ? r.claims : [];
      for (const id of ids) s.add(id);
      skipped.set(r.target, s);
    }
  }
  return rs.map(r => {
    if (!r || typeof r !== 'object') return r;
    const claims = r.status === 'skip'
      ? (Array.isArray(r.claims) ? r.claims : [])
      : (r.claims || []).filter(id => !skipped.get(r.target)?.has(id));
    return { ...r, claims };
  });
}

// Unit files (logs + stubs + noise stubs) must still exist and match their prep hash (commit's own curated: line ignored).
export function unitProblems(R) {
  const out = [];
  for (const [f, h] of Object.entries(R.files || {})) {
    const rel = `work/${R.project}/log/${f}`;
    const p = join(BANK, rel);
    if (!existsSync(p)) {
      out.push(`unit file missing: ${rel}`);
    } else if (unitHash(readFileSync(p, 'utf8')) !== h) {
      out.push(`unit file edited during run: ${rel}`);
    }
  }
  return out;
}

// Id-set check for verify --dedup:
// out is an array of {target, claims:[id]}, every id of `want` exactly once, none invented.
// each(g, e) runs per well-formed group. Returns messages.
export function groupErrors(want, out, each = () => {}) {
  if (!Array.isArray(out)) return ['not an array'];
  const bad = [], e = m => bad.push(m), seen = new Set();
  for (const g of out) {
    if (!g || typeof g.target !== 'string' || !Array.isArray(g.claims)) {
      e(`bad group ${JSON.stringify(g)}`);
      continue;
    }
    for (const id of g.claims) {
      if (seen.has(id)) e(`duplicate id ${id}`);
      else if (!want.has(id)) e(`invented id ${id}`);
      seen.add(id);
    }
    each(g, e);
  }
  for (const id of want) {
    if (!seen.has(id)) e(`lost id ${id}`);
  }
  return bad;
}
