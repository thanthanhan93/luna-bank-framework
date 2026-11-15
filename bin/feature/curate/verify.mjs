// curate verify: check writer reports, staged rule and skill draft files, and claim id invariants, per role. Result {writer, drafter, warnings}: the errors of each role as {class, message, target?} (a non-empty list gets that role's retry) and lines for summary.txt only (summary over 80 chars, false receipt, staged file missing).
import { runFiles } from '../../entity/run.mjs';
import { appendFinding, CLASSES } from '../../entity/findings.mjs';
import { dropItems } from './drop.mjs';
import { repair } from './repair.mjs';
import { existsSync, mkdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, isAbsolute, normalize, relative, resolve } from 'node:path';
import { parse, bodyOf, FM_RE, canQuoteDesc } from '../../infra/frontmatter.mjs';
import { ruleProblems } from '../../entity/rule.mjs';
import { archivedLog } from '../../entity/log.mjs';
import { SKILL_DESC_MAX } from '../../entity/skill.mjs';
import { BANK } from '../../infra/roots.mjs';
import { readJson } from '../../infra/util.mjs';
import { DRAFT_SKIPS, LAYER } from '../../entity/ledger.mjs';
import { WRITES, validateReport } from './schema.mjs';
import { NO_REPO_PATH, resolveRepoPath } from './repo-grep.mjs';
import { execFileSync } from 'node:child_process';
import { layerOf, setDraftFm } from './target.mjs';
import {
  manifestProblem,
  readReports,
  reportSlug,
  reportPath,
  summaryLines,
} from './reports.mjs';

// Problem text when a rule draft's `from` may not be deleted by apply, else null. The one check
// shared by verify and apply: bank-relative path inside the bank, an existing file under rules/
// or skills/, and not the draft's own target.
export function fromProblem(bank, from, target) {
  if (typeof from !== 'string' || !from.trim()) return 'from must be a non-empty string';
  if (isAbsolute(from)) return `from ${from} is absolute, not bank-relative`;
  const rel = relative(bank, resolve(bank, from));
  if (rel === '..' || rel.startsWith('..') || isAbsolute(rel)) return `from ${from} escapes the bank`;
  if (!/^(rules|skills)\//.test(rel.split('\\').join('/'))) return `from ${from} is not under rules/ or skills/`;
  if (rel === normalize(target)) return `from ${from} equals the draft target`;
  let st;
  try { st = statSync(join(bank, rel)); } catch { return `from ${from} does not exist in the bank`; }
  if (!st.isFile()) return `from ${from} is not a file`;
  // a case-only rename on a case-insensitive volume: from and target are one file
  try {
    const t = statSync(join(bank, target));
    if (t.dev === st.dev && t.ino === st.ino) return `from ${from} is the same file as the draft target`;
  } catch { /* target absent: a plain move */ }
  return null;
}

const squash = t => t.replace(/\\"/g, '"').replace(/\s+/g, ' '); // a log line stores an inner quote as \" ; the drafter copies it as "
const readLog = (p, name) => [join('log', name), join('log', 'archive', name)].map(r => { try { return readFileSync(join(BANK, 'work', p, r), 'utf8'); } catch { return null; } }).find(t => t !== null) ?? null;

// Problem text when a `user <date> "<text>"` quote is not in any claim's log, or a `commit <sha>` is not in the claims' repo (an unresolvable repo cannot be checked), else null.
function witnessProblem(quote, claims, project) {
  const user = quote.match(/^user [0-9]{4}-[0-9]{2}-[0-9]{2} "(.+)"$/);
  if (user) {
    const text = squash(user[1].trim());
    const found = claims.some(c => { const t = c.log ? readLog(project, c.log) : null; return t !== null && squash(t).includes(text); });
    return found ? null : `user quote not found in the cited log: "${user[1]}"`;
  }
  const sha = quote.match(/^commit ([0-9a-fA-F]+)$/)?.[1];
  if (!sha) return null;
  for (const scope of new Set(claims.map(c => c.scope))) {
    const repo = resolveRepoPath(scope);
    if (!repo) continue;
    try { execFileSync('git', ['-C', repo, 'cat-file', '-e', `${sha}^{commit}`], { stdio: 'ignore' }); return null; } catch { /* not in this repo */ }
    return `commit ${sha} not found in the cited repo ${repo}`;
  }
  return null;
}

const nonEmptyLineCount = t => t.split('\n').filter(l => l.trim()).length;

// Draft summary: a non-blank string is required; over 80 chars only warns (clean-rules shortens it later). Rule and skill drafts both use it.
function summaryProblem(d, problem, warn) {
  if (typeof d.summary !== 'string' || !d.summary.trim()) problem('summary missing');
  else if (d.summary.length > 80) warn(`summary over 80 chars (${d.summary.length})`);
}

// Problems (blocking) and warnings for one non-skip skill draft: description, from, staged body.
function skillDraftProblems(R, d) {
  const problems = [];
  const warnings = [];
  const problem = m => problems.push(`skill draft ${d.target}: ${m}`);
  const desc = d.description;
  if (typeof desc !== 'string' || !desc.trim()) problem('description missing');
  else if (/[\x00-\x1f\u2028\u2029]/.test(desc)) problem('description must be one line, no control characters or line separators');
  else if (desc.length > SKILL_DESC_MAX) problem(`description over ${SKILL_DESC_MAX} chars`);
  else if (!canQuoteDesc(desc)) problem('description has a double quote or backslash');
  summaryProblem(d, problem, m => warnings.push(`warn: skill draft ${d.target}: ${m}`));
  if (d.from !== undefined) problem('from not allowed');
  const staged = runFiles(R.dir).draftFile(d.target);
  const existing = join(BANK, d.target);
  if (existsSync(staged) && FM_RE.test(readFileSync(staged, 'utf8'))) problem('staged body has frontmatter');
  if (existsSync(staged) && existsSync(existing)) {
    const m = nonEmptyLineCount(bodyOf(readFileSync(existing, 'utf8')));
    const n = nonEmptyLineCount(readFileSync(staged, 'utf8'));
    if (n < m / 2) warnings.push(`warn: skill edit ${d.target} removes ${m - n} of ${m} lines`);
  }
  return { problems, warnings };
}


// Collects the findings of one check pass: each error is {class, message, target?}; target is the item the checks are on when it was found (set by mark).
function makeSink() {
  const errs = { writer: [], drafter: [] };
  const warns = [], warnTargets = [];
  let cur;
  const mark = target => { cur = target; };
  const add = (role, cls) => message => errs[role].push({ class: cls, message, ...(cur && { target: cur }) });
  const warn = m => { warns.push(m); warnTargets.push(cur); };
  return {
    errs, warns, warnTargets, mark, warn,
    wFormat: add('writer', CLASSES.format), wItem: add('writer', CLASSES.item), wOmit: add('writer', CLASSES.omission),
    dFormat: add('drafter', CLASSES.format), dItem: add('drafter', CLASSES.item), dOmit: add('drafter', CLASSES.omission),
  };
}

// Fact claims of the run (grepped file, else the raw one): their ids and scopes, plus the drop and repo-path warnings.
function checkInputClaims(R, { warn }) {
  // Input fact claims source: claims-fact-grepped.json (Task 14) else claims-fact.json (Task 13)
  const greppedFile = runFiles(R.dir).claimsGrepped;
  const factFile = runFiles(R.dir).claimsFact;
  const inputClaimsFile = existsSync(greppedFile) ? greppedFile : factFile;
  const inputClaims = existsSync(inputClaimsFile) ? readJson(inputClaimsFile) : [];
  const expectedClaimIds = new Set(inputClaims.map(c => c.id));
  const factScopes = new Map(inputClaims.map(c => [c.id, c.scope]));
  const dropsFile = runFiles(R.dir).drops;
  const drops = existsSync(dropsFile) ? readJson(dropsFile) : [];
  for (const x of drops) {
    if (typeof x?.reason === 'string' && x.reason.startsWith('unknown-project:')) warn(`warn: dropped ${x.reason} ${x.id}: ${x.claim}`);
  }
  for (const scope of new Set(inputClaims.filter(c => c.gap === NO_REPO_PATH).map(c => c.scope))) {
    warn(`warn: project ${scope} has no ## Repo path in knowledge/${scope}/overview.md: its fact claims were not checked against a repo`);
  }
  return { expectedClaimIds, factScopes };
}

// Writer reports: schema, summary length, claim scope and the partition of claim ids. Returns the usable reports and the claim ids they cover.
function checkWriterReports(R, { mark, warn, wItem, wFormat }, reports, { expectedClaimIds, factScopes }) {
  const p = R.project;
  // Check writer reports schema and partition of claim ids
  const seenClaimIds = new Set();
  const okReports = [];

  for (const r of reports) {
    mark(typeof r?.target === 'string' ? r.target : undefined);
    const pr = validateReport(r);
    if (pr.length) {
      // a report with a string target is one usable item: drop it; with none, nothing names what to drop
      (typeof r?.target === 'string' && r.target ? wItem : wFormat)(`bad writer report ${r?.target ?? '?'}: ${pr.join('; ')}`);
    } else {
      okReports.push(r);
      if (r.summary.length > 80) warn(`warn: writer report ${r.target}: summary over 80 chars (${r.summary.length})`);
      const targetScope = r.target.split('/')[0];
      if (WRITES.includes(r.status) && targetScope !== 'global' && targetScope !== p && !r.claims.some(id => factScopes.get(id) === targetScope)) {
        wItem(`scope of claims does not match writer target ${r.target}`);
      }
      for (const id of r.claims || []) {
        if (!expectedClaimIds.has(id)) {
          wItem(`invented claim id '${id}' in writer report ${r.target}`);
        } else if (seenClaimIds.has(id)) {
          wItem(`duplicate claim id '${id}' in writer report ${r.target}`);
        } else {
          seenClaimIds.add(id);
        }
      }
    }
  }
  return { okReports, seenClaimIds };
}

// The writer manifest parses, and every input claim id appears in a writer report.
function checkManifest(R, { mark, wFormat, wOmit }, expectedClaimIds, seenClaimIds) {
  mark();
  const mp = manifestProblem(R);
  if (mp) wFormat(mp);
  for (const id of mp ? [] : expectedClaimIds) {
    if (!seenClaimIds.has(id)) {
      wOmit(`claim id '${id}' missing from writer manifest`);
    }
  }
}

// Receipts against the notes: a written status needs a note touched during the run with valid frontmatter; any other status needs none changed.
function checkWrittenNotes(R, { mark, warn, wItem }, okReports) {
  // Staged run: writer notes live under <run>/stage/knowledge/<target>.md; else in the bank.
  const noteRoot = R.staged ? runFiles(R.dir).stage : BANK;
  const mt = rel => {
    try {
      return statSync(join(noteRoot, rel)).mtimeMs;
    } catch {
      return null;
    }
  }; // null: missing
  const written = new Set(okReports.filter(r => WRITES.includes(r.status)).map(reportPath));
  for (const r of okReports) {
    mark(r.target);
    const path = reportPath(r);
    const m = mt(path);
    const slug = reportSlug(r);
    if (WRITES.includes(r.status)) {
      if (m === null || m < R.started) {
        warn(`warn: false receipt: ${r.status} ${slug} but ${path} not written during run`);
      } else {
        // Validate note frontmatter
        try {
          const content = readFileSync(join(noteRoot, path), 'utf8');
          const { fm } = parse(content);
          if (!fm || typeof fm !== 'object') {
            wItem(`note frontmatter missing in ${path}`);
          } else {
            if (!fm.source || typeof fm.source !== 'string' || !fm.source.trim()) {
              wItem(`note frontmatter source missing in ${path}`);
            }
            if (typeof fm.source === 'string' && /^work\/[^/]+\/log\//.test(fm.source.trim())) {
              wItem(`note frontmatter source is a log path (not re-checkable) in ${path}`);
            }
            if (!fm.created || typeof fm.created !== 'string' || !fm.created.trim()) {
              wItem(`note frontmatter created missing in ${path}`);
            }
            if (!fm.summary || typeof fm.summary !== 'string' || !fm.summary.trim()) {
              wItem(`note frontmatter summary missing in ${path}`);
            } else if (fm.summary.length > 80) {
              warn(`warn: note frontmatter summary over 80 chars in ${path}`);
            }
          }
        } catch (e) {
          wItem(`failed reading note ${path}: ${e.message}`);
        }
      }
    } else if (!WRITES.includes(r.status) && m !== null && m >= R.started && !written.has(path)) {
      warn(`warn: false receipt: ${r.status} ${slug} but ${path} changed during run`);
    }
  }

}

// One verify pass over the run files: {errs: {writer, drafter}, warns, warnTargets, reports}.
function check(R) {
  const p = R.project;
  const reports = readReports(R);
  const S = makeSink();
  const { mark, warn, dFormat, dItem, dOmit } = S;
  const input = checkInputClaims(R, S);
  const { okReports, seenClaimIds } = checkWriterReports(R, S, reports, input);
  checkManifest(R, S, input.expectedClaimIds, seenClaimIds);
  checkWrittenNotes(R, S, okReports);

  mark();
  const dff = runFiles(R.dir).drafts;
  const dlf = runFiles(R.dir).claimsLesson;
  if (existsSync(dff) || existsSync(dlf)) {
    const lessonClaims = existsSync(dlf) ? readJson(dlf) : [];
    const lessonClaimIds = new Set(lessonClaims.map(x => x?.id).filter(Boolean));
    const lessonScopes = new Map(lessonClaims.map(c => [c.id, c.scope]));
    if (!existsSync(dff)) {
      if (lessonClaimIds.size) dFormat('drafts.json missing');
    } else {
      let drafts = null, parseErr = null;
      try { drafts = readJson(dff); } catch (e) { parseErr = e.message; }
      if (parseErr) {
        dFormat(`drafts.json: not JSON (${parseErr})`);
      } else if (!Array.isArray(drafts)) {
        dFormat('drafts.json is not an array');
      } else {
        const draftTargets = new Set();
        const seenLessonIds = new Set();
        for (const d of drafts) {
          mark(typeof d?.target === 'string' ? d.target : undefined);
          if (!d || typeof d.target !== 'string') {
            dFormat(`bad draft entry: ${JSON.stringify(d)}`);
            continue;
          }
          if (draftTargets.has(d.target)) {
            dItem(`duplicate draft target ${d.target}`);
          }
          draftTargets.add(d.target);
          if (!Array.isArray(d.claims) || !d.claims.length || !d.claims.every(c => typeof c === 'string' && c.trim())) {
            dItem(`draft ${d.target}: claims must be a non-empty array of strings`);
          } else {
            for (const id of d.claims) {
              if (!lessonClaimIds.has(id)) {
                dItem(`claim ${id} not in claims-lesson.json`);
              }
              if (seenLessonIds.has(id)) {
                dItem(`claim ${id} in more than one draft`);
              } else {
                seenLessonIds.add(id);
              }
            }
          }
          if (typeof d.decline_hint !== 'string' || !d.decline_hint.trim()) {
            dOmit(`draft ${d.target}: decline_hint missing`);
          }
          const layer = layerOf(d.target, p);
          if (layer === null) {
            dItem(`target ${d.target} not under rules/ or skills/<scope>/<name>/SKILL.md`);
            continue;
          }
          if (d.skip === undefined && layer === LAYER.rule && Array.isArray(d.claims)) {
            const targetScope = d.target.split('/')[1];
            if (targetScope !== 'global' && targetScope !== p && !d.claims.some(id => lessonScopes.get(id) === targetScope)) {
              dItem(`scope of claims does not match draft target ${d.target}`);
            }
          }
          if (d.skip !== undefined) {
            if (!DRAFT_SKIPS.includes(d.skip)) {
              dItem(`draft ${d.target}: bad skip reason '${d.skip}'`);
            } else if (typeof d.reason !== 'string' || !d.reason.trim()) {
              dItem(`draft ${d.target}: skip ${d.skip} needs reason`);
            }
          } else {
            if (!existsSync(runFiles(R.dir).draftFile(d.target))) {
              warn(`warn: ${layer === LAYER.skill ? 'skill draft' : 'draft'} ${d.target}: staged file missing`);
            }
            if (typeof d.quote !== 'string' || !d.quote.trim()) {
              dItem(`draft ${d.target}: quote missing`);
            } else {
              const q = d.quote.trim();
              const isUser = /^user [0-9]{4}-[0-9]{2}-[0-9]{2} ".+"$/.test(q);
              const isCommit = /^commit [0-9a-fA-F]+$/.test(q);
              const pathLineMatch = q.match(/^([^:\s]+):(\d+)$/);
              let isEvidence = (isUser || isCommit) && !q.startsWith('log ');
              if (!isEvidence && pathLineMatch !== null && !q.startsWith('log ')) {
                const [, pth, lineStr] = pathLineMatch;
                const logLine = Number(lineStr);
                const claims = Array.isArray(d.claims) ? d.claims : [];
                const ownLogLine = new Set(claims.map(id => { const m = String(id).match(/^(.+):(\d+):\d+$/); return m ? `${m[1]}:${m[2]}` : ''; }));
                const inWork = pth.startsWith('work/');
                const cited = inWork ? normalize(pth) : pth;
                const base = cited.split('/').pop();
                const isLog = inWork ? /^work\/[^/]+\/log\//.test(cited) : pth.includes('/log/') || existsSync(join(BANK, 'work', p, 'log', pth)) || existsSync(join(BANK, 'work', p, 'log', 'archive', pth));
                if (inWork && cited.split('/')[0] === '..') {
                  dItem(`draft ${d.target}: cited path outside the bank: ${pth}:${logLine}`);
                } else if (ownLogLine.has(`${base}:${logLine}`)) {
                  dItem(`draft ${d.target}: quote cites the claim's own log line — not a witness`);
                } else if (inWork && !isLog) {
                  try {
                    const n = readFileSync(join(BANK, cited), 'utf8').replace(/\n$/, '').split('\n').length;
                    if (logLine >= 1 && logLine <= n) isEvidence = true;
                    else dItem(`draft ${d.target}: cited line out of range: ${pth}:${logLine}`);
                  } catch {
                    dItem(`draft ${d.target}: cited line unreadable: ${pth}:${logLine}`);
                  }
                } else if (isLog) {
                  let rel = inWork ? cited : join('work', p, 'log', pth);
                  // a cited log already archived by an earlier run resolves to log/archive/
                  if (!existsSync(join(BANK, rel)) && existsSync(join(BANK, archivedLog(rel)))) rel = archivedLog(rel);
                  try {
                    const line = readFileSync(join(BANK, rel), 'utf8').split('\n')[logLine - 1] || '';
                    if (line.includes('(source: ')) isEvidence = true;
                    else dItem(`draft ${d.target}: cited log line has no (source: …) — not a recorded miss`);
                  } catch {
                    dItem(`draft ${d.target}: cited log line unreadable: ${rel}:${logLine}`);
                  }
                } else {
                  isEvidence = true;
                }
              }
              if (!isEvidence) {
                dItem(`draft ${d.target}: quote is a log line, not evidence`);
              } else if (isUser || isCommit) {
                const own = lessonClaims.filter(c => Array.isArray(d.claims) && d.claims.includes(c.id));
                const wp = own.length ? witnessProblem(q, own, p) : null;
                if (wp) dItem(`draft ${d.target}: ${wp}`);
              }
            }
            if (layer === LAYER.rule) {
              summaryProblem(d, m => dItem(`draft ${d.target}: ${m}`), m => warn(`warn: draft ${d.target}: ${m}`));
              const staged = runFiles(R.dir).draftFile(d.target);
              if (existsSync(staged)) {
                const raw = readFileSync(staged, 'utf8');
                const dest = join(BANK, d.target);
                const old = existsSync(dest) ? readFileSync(dest, 'utf8') : '';
                const { fm } = parse(setDraftFm(raw, old, { source: d.quote || '', summary: d.summary || '' }, 'pending'));
                const existingProblems = new Set(ruleProblems(d.target, parse(old).fm));
                ruleProblems(d.target, fm).filter(problem => !old || !existingProblems.has(problem)).forEach(dItem);
              }
            }
            if (layer === LAYER.rule && d.from !== undefined) {
              const fp = fromProblem(BANK, d.from, d.target);
              if (fp) dItem(`draft ${d.target}: ${fp}`);
            }
            if (layer === LAYER.skill) {
              const check = skillDraftProblems(R, d);
              check.problems.forEach(dItem);
              check.warnings.forEach(warn);
            }
            if (d.declined_before !== undefined) {
              const db = d.declined_before;
              const ok = db && typeof db === 'object' && !Array.isArray(db) &&
                ['summary', 'src', 'run', 'date'].every(k => typeof db[k] === 'string' && db[k].trim());
              if (!ok) {
                dItem(`draft ${d.target}: bad declined_before`);
              }
            }
          }
        }
        mark();
        for (const id of lessonClaimIds) {
          if (!seenLessonIds.has(id)) {
            dOmit(`claim ${id} not in any draft`);
          }
        }
      }
    }
  }

  return { errs: S.errs, warns: S.warns, warnTargets: S.warnTargets, reports };
}

// One `warn: dropped <target>: <error>` line per item verify --final dropped this run (apply/dropped.json `reason: verify: ...`), for the reviewer's report.
const verifyDropLines = R => {
  const f = runFiles(R.dir).dropped;
  const list = existsSync(f) ? readJson(f) : [];
  return (Array.isArray(list) ? list : []).filter(x => typeof x?.reason === 'string' && x.reason.startsWith('verify: ')).map(x => `warn: dropped ${x.target}: ${x.reason.slice('verify: '.length)}`);
};

// Strict (default): any error exits 1 so the driver's retry sees it. --final (the driver's call after the retry): format errors exit 1; omission errors are accepted; each item error drops its item (dropItems) and the run is checked once more, where anything but an omission exits 1.
export function verify(R, ctx) {
  if (!Number.isFinite(R.started)) {
    console.error('bank: curate verify: run predates verify; rerun curate prep');
    return 1;
  }
  const final = ctx?.o?.final === true;
  if (final && !R.staged) {
    console.error('bank: curate verify: --final drops items from a staged run only; this run is not staged');
    return 2;
  }
  let c = check(R);
  const record = c2 => {
    for (const role of ['writer', 'drafter']) for (const e of c2.errs[role]) appendFinding(R.dir, { step: 'verify', role, severity: 'error', class: e.class, message: e.message, target: e.target });
    c2.warns.forEach((message, i) => appendFinding(R.dir, { step: 'verify', severity: 'warn', message, target: c2.warnTargets[i] }));
  };
  record(c);
  const all = c2 => [...c2.errs.writer, ...c2.errs.drafter];
  const isFormat = e => e.class === CLASSES.format || (e.class === CLASSES.item && !e.target);
  if (final && !all(c).some(isFormat) && all(c).some(e => e.class === CLASSES.item)) {
    dropItems(R, c.errs);
    repair(R);
    c = check(R);
    record(c);
  }
  const blocking = all(c).filter(e => !final || e.class !== CLASSES.omission);
  const blocks = role => c.errs[role].filter(e => blocking.includes(e)).map(e => e.message);
  const result = { writer: blocks('writer'), drafter: blocks('drafter'), warnings: c.warns };
  for (const w of c.warns) console.log(w);
  if (blocking.length) {
    for (const e of all(c)) console.log(e.message);
    console.log('verify failed');
    if (ctx?.o?.json) console.log(JSON.stringify(result));
    return 1;
  }
  const reports = c.reports;
  const drops = verifyDropLines(R);
  for (const l of drops) console.log(l);
  const warns = [...drops, ...c.warns];

  const sum = summaryLines(reports);
  mkdirSync(dirname(runFiles(R.dir).summary), { recursive: true });
  writeFileSync(runFiles(R.dir).summary, [...sum, ...warns].map(l => l + '\n').join(''));
  if (sum.length) console.log(sum.join('\n'));
  else console.log('(no knowledge changes)');
  console.log(`verified ${reports.length} reports`);
  if (ctx?.o?.json) console.log(JSON.stringify(result));
  return 0;
}
