// Curate helpers and constants: schemas, validation, reporting, and unit pairing.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { unitHash } from '../../infra/frontmatter.mjs';
import { BANK } from '../../infra/roots.mjs';
import { one, readJson } from '../../infra/util.mjs';
import { DATE_RE } from '../../infra/time.mjs';
import { SKIP_REASONS, LAYER, norm } from '../../entity/ledger.mjs';
import { isProjectName } from '../../entity/project.mjs';

export const LABELS = ['fact', 'lesson'];
export const DROP = 'drop';
export const STATUSES = ['new', 'updated', 'skip'];
export const WRITES = ['new', 'updated'];
const SKILL_SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*'; // lowercase slug; stricter than lintSkills (which only compares frontmatter name to folder name)
const skillRe = scope => new RegExp(`^skills/(${scope})/(${SKILL_SLUG})/SKILL\\.md$`);
function skillTargetRe(project) {
  return skillRe(['global', ...(project ? [project.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')] : [])].join('|'));
}
// Layer a staged target belongs to: learned rule, learned skill (global or this project), or neither.
export function layerOf(target, project) {
  if (typeof target !== 'string') return null;
  if (target.startsWith('rules/') && !target.split('/').includes('..')) return LAYER.rule;
  return skillTargetRe(project).test(target) ? LAYER.skill : null;
}
// Folder name of a skill target in any scope (callers guard the scope with layerOf).
const ANY_SKILL_RE = skillRe('[^/]+');
export const skillName = target => (typeof target === 'string' && ANY_SKILL_RE.exec(target)?.[2]) || null;
export const sameText = (a, b) => norm(a) === norm(b);
export const numbered = t => t.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');

// ---- pure helpers (exported for tests) ----

// Slices text into lines belonging to allowed sections.
// Returns [{ section, line, text }] where line is 1-based original line number.
export function sliceSections(text, allowedSections) {
  const allowed = new Set(allowedSections);
  const lines = text.split('\n');
  const result = [];
  let currentSection = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headingMatch = line.match(/^([A-Za-z][A-Za-z ]*):(\s|$)/);
    if (headingMatch) {
      const headingName = headingMatch[1];
      currentSection = allowed.has(headingName) ? headingName : null;
      if (currentSection) {
        result.push({ section: currentSection, line: i + 1, text: line });
      }
      continue;
    }

    if (currentSection && line.trim().length > 0) {
      result.push({ section: currentSection, line: i + 1, text: line });
    }
  }

  return result;
}

// True when the allowed sections hold at least one real line: heading lines and `- none` placeholders
// (case-insensitive, optional trailing period, as protocol/log.md writes them) do not count.
const NONE_LINE = /^(?:-\s*)?none\.?$/i;
export function hasCuratable(text, allowedSections) {
  return sliceSections(text, allowedSections).some(({ text: t }) => {
    const body = t.replace(/^[A-Za-z][A-Za-z ]*:(\s|$)/, '').trim();
    return body.length > 0 && !NONE_LINE.test(body);
  });
}

// Slices markdown content under matching headings (levels 1-6) outside fenced blocks.
export function sliceMarkdownSections(content, headings) {
  const lines = content.split('\n');
  const sections = new Map();
  let inFence = false;
  const stack = [];

  const flushToLevel = (level) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      const top = stack.pop();
      while (top.lines.length > 0 && top.lines[top.lines.length - 1].trim() === '') {
        top.lines.pop();
      }
      if (!sections.has(top.name)) {
        sections.set(top.name, top.lines.join('\n'));
      }
    }
  };

  for (const line of lines) {
    if (line.startsWith('```')) {
      inFence = !inFence;
      for (const item of stack) {
        item.lines.push(line);
      }
      continue;
    }

    if (!inFence) {
      const headingMatch = line.match(/^(#{1,6}) (.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const name = headingMatch[2].trim();
        flushToLevel(level);
        for (const item of stack) {
          item.lines.push(line);
        }
        stack.push({ level, name, lines: [line] });
        continue;
      }
    }

    for (const item of stack) {
      item.lines.push(line);
    }
  }

  flushToLevel(1);

  const collected = [];
  for (const heading of headings) {
    if (sections.has(heading)) {
      collected.push(sections.get(heading));
    }
  }

  return collected.join('\n\n');
}

// Pair each log with the stub of the same session:; stubs left over are orphans. logs/stubs: [{f, session}].
export function pairUnits(logs, stubs) {
  const used = new Set(), units = [];
  for (const l of logs) {
    const st = l.session ? stubs.find(s => s.session === l.session) : null;
    if (st) used.add(st.f);
    units.push({ log: l.f, stub: st?.f || null });
  }
  return { units, orphans: stubs.filter(s => !used.has(s.f)).map(s => s.f) };
}

// Default max characters of unit text per extractor batch (about 10k tokens); `curate prep --budget N` overrides.
export const BATCH_BUDGET = 40000;
export const EXTRACT_SECTIONS = { log: ['Lessons', 'Failures', 'Facts'], stub: ['signals'] };

const renderSliced = (text, sections) => {
  const items = sliceSections(text, sections);
  return items.length ? items.map(it => `${it.line}: ${it.text}`).join('\n') + '\n' : '';
};

// Unit text as the extractor reads it, sliced to EXTRACT_SECTIONS.
export const unitText = (u, logText, stubText) => {
  const logSections = u.orphan ? EXTRACT_SECTIONS.stub : EXTRACT_SECTIONS.log;
  return `=== UNIT ${u.log} ===\n--- log ${u.log} (line-numbered) ---\n${renderSliced(logText, logSections)}` +
    (u.stub ? `--- stub ${u.stub} (line-numbered) ---\n${renderSliced(stubText, EXTRACT_SECTIONS.stub)}` : '');
};

// Validate one batch object. unitsInfo: [{log, lines, stub?, stubLines?}];
// a candidate may set `log` to the unit's stub (line checked against stubLines); has(rel): bank-relative file exists.
// Extractor schema: {line, section, claim, label, scope, keep, quote?}; label in fact|lesson, keep boolean; `target`/`match` rejected.
// `keep: false` candidates normalize to {label: 'drop', reason: 'not-durable'}.
// Every cand gets id `<log>:<line>:<k>` (k = order among claims on one line).
// Returns {errors: ['<log>: <problem>'], cands}.
export function validateBatch(obj, unitsInfo, proj, has) {
  const errors = [], cands = [], seen = new Map();
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { errors: ['(batch): not a JSON object keyed by log file'], cands };
  const logs = new Set(unitsInfo.map(u => u.log));
  for (const k of Object.keys(obj)) if (!logs.has(k)) errors.push(`${k}: key is not a unit of this batch`);
  for (const u of unitsInfo) {
    const arr = obj[u.log];
    if (!Array.isArray(arr)) { errors.push(`${u.log}: no key or candidate list is not an array`); continue; }
    arr.forEach((c, i) => {
      const bad = m => errors.push(`${u.log}: #${i + 1}: ${m}`);
      if (!c || typeof c !== 'object') return bad('not an object');
      if (!LABELS.includes(c.label)) return bad(`label '${c.label}' not in ${LABELS.join('|')}`);
      if (typeof c.section !== 'string' || !c.section.trim()) bad('empty or non-string section');
      if (typeof c.keep !== 'boolean') bad('keep must be a boolean');
      if (c.quote != null && typeof c.quote !== 'string') bad('quote must be a string');
      const fromStub = c.log != null && u.stub && c.log === u.stub, max = fromStub ? u.stubLines : u.lines, clog = fromStub ? u.stub : u.log;
      if (c.log != null && c.log !== u.log && !fromStub) return bad(`log '${c.log}' is not this unit's log or stub`);
      const lineOk = Number.isInteger(c.line) && c.line >= 1 && c.line <= max;
      if (!lineOk) bad(`line ${JSON.stringify(c.line)} not an integer in 1..${max}`);
      if (typeof c.claim !== 'string' || !c.claim.trim()) bad('empty claim');
      for (const key of ['target', 'match']) if (key in c) bad(`'${key}' is not allowed`);
      let out = { ...c, log: clog };
      delete out.quote;
      const q = typeof c.quote === 'string' ? one(c.quote) : '';
      if (q) out.quote = q;
      if (c.keep === false) {
        out = { ...out, label: DROP, reason: 'not-durable' };
      } else {
        const s = c.scope;
        if (typeof s !== 'string' || !(s === proj || s === 'global' || isProjectName(s))) bad(`${c.label} scope '${s}' must be <project>|global`);
        // D4: another project's point goes to that project when it exists; otherwise dropped, run goes on.
        else if (s !== proj && s !== 'global' && !has(`knowledge/${s}`) && !has(`work/${s}`)) {
          out = { ...out, label: DROP, reason: `unknown-project:${s}` };
        }
      }
      if (lineOk) { const key = `${clog}:${c.line}`, n = (seen.get(key) || 0) + 1; seen.set(key, n); out.id = `${key}:${n}`; }
      cands.push(out);
    });
  }
  return { errors, cands };
}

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

// Writer report schema: WriterReportEntry {target: <scope>/<slug>, status: new|updated|skip, claims: string[], summary: string (<=80 chars), reason?: 'in-repo'|'dup-note'|'thin'|'pointer'|'unstable'|'procedure'|'user-ordered', ungrepped?: boolean, note?: string, skipped_before?: {date: 'YYYY-MM-DD', reason: string} (R5)}. Returns problems ([] = ok).
export function validateReport(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['not an object'];
  const tOk = typeof r.target === 'string' && /^[^/]+\/[^/]+$/.test(r.target) && !r.target.split('/').some(s => s === '.' || s === '..');
  if (!tOk) e.push(`target '${r.target}' must be <scope>/<slug>`);
  if (!STATUSES.includes(r.status)) e.push(`status '${r.status}' not in ${STATUSES.join('|')}`);
  if (typeof r.summary !== 'string' || !r.summary.trim()) {
    e.push('summary missing');
  } else if (r.summary.length > 80) {
    e.push('summary exceeds 80 chars');
  }
  if (!Array.isArray(r.claims) || r.claims.length === 0 || !r.claims.every(id => typeof id === 'string' && id.trim())) {
    e.push('claims must be a non-empty array');
  }
  if (r.status === 'skip') {
    if (!r.reason || !SKIP_REASONS.includes(r.reason)) {
      e.push(`skip needs reason in ${SKIP_REASONS.join('|')}`);
    }
  }
  if (r.ungrepped !== undefined && typeof r.ungrepped !== 'boolean') {
    e.push('ungrepped must be boolean');
  }
  if (r.skipped_before !== undefined) {
    const sb = r.skipped_before;
    const ok = sb && typeof sb === 'object' && !Array.isArray(sb)
      && typeof sb.date === 'string' && DATE_RE.test(sb.date)
      && typeof sb.reason === 'string' && sb.reason.trim() !== '';
    if (!ok) e.push('skipped_before must be {date, reason}');
  }
  return e;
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
        ? `skills:${skillName(r.path)}(${r.outcome})` : `rules:${r.path.split('/').pop()}(${r.outcome})`),
    ];
    outs.push(`- ${u.log} -> ${[...new Set(o)].join(', ') || 'none'}`);
  }
  for (const n of noise) outs.push(`- ${n} -> noise`);
  return outs;
}

export function readReportFiles(R) {
  const mf = join(R.dir, 'writer', 'manifest.json');
  const d = join(R.dir, 'writer');
  if (existsSync(mf)) {
    try {
      const parsed = readJson(mf);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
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
    for (const g of readJson(f)) {
      if (g && typeof g.target === 'string' && Array.isArray(g.claims)) {
        m.set(g.target, [...(m.get(g.target) || []), ...g.claims]);
      }
    }
  }
  return m;
}

// drafts.json -> Map target -> claim ids (a repeated target merges)
export function lessonGroups(R) {
  const f = join(R.dir, 'drafts.json'), m = new Map();
  if (existsSync(f)) {
    try {
      for (const g of readJson(f)) {
        if (g && typeof g.target === 'string' && Array.isArray(g.claims)) {
          m.set(g.target, [...(m.get(g.target) || []), ...g.claims]);
        }
      }
    } catch {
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
  const mf = join(R.dir, 'writer', 'manifest.json');
  if (existsSync(mf)) {
    try {
      const parsed = readJson(mf);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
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

export const ROLE_SECTIONS = {
  extractor: [
    { file: 'protocol/log.md', headings: ['Failures', 'Lessons', 'Facts'] },
    { file: 'protocol/glossary.md', headings: ['Scope', 'Lesson', 'Pointer', 'Fact'] }
  ],
  writer: [
    { file: 'protocol/knowledge.md', headings: ['Note format', 'The knowledge test'] },
    { file: 'protocol/glossary.md', headings: ['Knowledge note', 'Explaining fact', 'Pointer', 'INDEX', 'Invalidate', 'Slug', '`summary:`', 'Scope'] }
  ],
  drafter: [
    { file: 'protocol/protocol.md', headings: ['Rules'] },
    { file: 'protocol/rule-skill.md', headings: ['Body'] },
    { file: 'protocol/glossary.md', headings: ['Lesson', 'Learned skill', 'Skill: outside the bank', '`source:` on a rule'] }
  ]
};

export function buildRolePrompt(role, frameworkDir) {
  const entries = ROLE_SECTIONS[role];
  if (!entries) {
    throw new Error(`unknown role: ${role}`);
  }

  const parts = [];
  for (const entry of entries) {
    const filePath = join(frameworkDir, entry.file);
    const content = readFileSync(filePath, 'utf8');
    const sliced = sliceMarkdownSections(content, entry.headings);
    parts.push(`<!-- ${entry.file} -->\n${sliced}`);
  }

  return parts.join('\n\n');
}

