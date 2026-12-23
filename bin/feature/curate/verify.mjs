// curate verify: check staged rule and skill draft files and claim id invariants. Result {drafter, warnings}: the drafter's errors as {class, message, target?} (a non-empty list gets a retry) and lines for summary.txt only (summary over 80 chars, false receipt, staged file missing).
import { runFiles } from '../../entity/run.mjs';
import { SUMMARY_MAX } from '../../entity/note.mjs';
import { appendFinding, CLASSES } from '../../entity/findings.mjs';
import { dropItems } from './drop.mjs';
import { repair } from './repair.mjs';
import { omissionMessage } from './reports.mjs';
import { existsSync, mkdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, isAbsolute, normalize, relative, resolve } from 'node:path';
import { parse, bodyOf, FM_RE, canQuoteDesc } from '../../infra/frontmatter.mjs';
import { ruleProblems } from '../../entity/rule.mjs';
import { archivedLog } from '../../entity/log.mjs';
import { SKILL_DESC_MAX, matchCommandProblem } from '../../entity/skill.mjs';
import { BANK } from '../../infra/roots.mjs';
import { readJson } from '../../infra/util.mjs';
import { resolveRepoPath } from '../../entity/note.mjs';
import { projectList } from '../../entity/project.mjs';
import { execFileSync } from 'node:child_process';
import { gitMs } from '../../infra/git.mjs';
import { layerOf, setDraftFm } from './target.mjs';
import { DRAFT_SKIPS, LAYER } from '../../entity/ledger.mjs';

/**
 * @typedef {{ dir: string, project: string, started: number }} VerifyRun
 * @typedef {{ o?: { final?: boolean, json?: boolean } }} VerifyCtx
 * @typedef {{ class: string, message: string, target?: string }} VerifyErr
 * @typedef {{ errs: { drafter: VerifyErr[] }, warns: string[], warnTargets: (string | undefined)[], mark: (target?: string) => void, warn: (m: string) => void, dFormat: (m: string) => void, dItem: (m: string) => void, dOmit: (m: string) => void }} VerifySink
 * @typedef {{ target: string, claims?: string[], decline_hint?: string, skip?: string, reason?: string, quote?: string, summary?: string, from?: string, description?: string, match_command?: string, declined_before?: Record<string, unknown> }} VerifyDraft
 * @typedef {{ id: string, scope: string, log?: string }} LessonClaim
 */

/**
 * @param {string} bank
 * @param {string} from
 * @param {string} target
 */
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
  try {
    const t = statSync(join(bank, target));
    if (t.dev === st.dev && t.ino === st.ino) return `from ${from} is the same file as the draft target`;
  } catch {}
  return null;
}

/** @param {string} t */
const squash = t => t.replace(/\\"/g, '"').replace(/\s+/g, ' ');
/** @param {string} p @param {string} name */
const readLog = (p, name) => [join('log', name), join('log', 'archive', name)].map(r => { try { return readFileSync(join(BANK, 'work', p, r), 'utf8'); } catch { return null; } }).find(t => t !== null) ?? null;

/**
 * @param {string} quote
 * @param {LessonClaim[]} claims
 * @param {string} project
 */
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
    try { execFileSync('git', ['-C', repo, 'cat-file', '-e', `${sha}^{commit}`], { stdio: 'ignore', timeout: gitMs() }); return null; } catch {}
    return `commit ${sha} not found in the cited repo ${repo}`;
  }
  return null;
}

/** @param {string} t */
const nonEmptyLineCount = t => t.split('\n').filter(l => l.trim()).length;

/**
 * @param {VerifyDraft} d
 * @param {(m: string) => void} problem
 * @param {(m: string) => void} warn
 */
function summaryProblem(d, problem, warn) {
  if (typeof d.summary !== 'string' || !d.summary.trim()) problem('summary missing');
  else if (d.summary.length > SUMMARY_MAX) warn(`summary over ${SUMMARY_MAX} chars (${d.summary.length})`);
}

/**
 * @param {VerifyRun} R
 * @param {VerifyDraft} d
 */
function skillDraftProblems(R, d) {
  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const warnings = [];
  /** @param {string} m */
  const problem = m => problems.push(`skill draft ${d.target}: ${m}`);
  const desc = d.description;
  if (typeof desc !== 'string' || !desc.trim()) problem('description missing');
  // eslint-disable-next-line no-control-regex -- rejects ASCII control chars in skill descriptions
  else if (/[\x00-\x1f\u2028\u2029]/.test(desc)) problem('description must be one line, no control characters or line separators');
  else if (desc.length > SKILL_DESC_MAX) problem(`description over ${SKILL_DESC_MAX} chars`);
  else if (!canQuoteDesc(desc)) problem('description has a double quote or backslash');
  summaryProblem(d, problem, m => warnings.push(`warn: skill draft ${d.target}: ${m}`));
  if (d.from !== undefined) problem('from not allowed');
  const mcp = matchCommandProblem({ 'match-command': d.match_command });
  if (mcp) problem(mcp);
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


/** @returns {VerifySink} */
function makeSink() {
  /** @type {{ drafter: VerifyErr[] }} */
  const errs = { drafter: [] };
  /** @type {string[]} */
  const warns = [];
  /** @type {(string | undefined)[]} */
  const warnTargets = [];
  /** @type {string | undefined} */
  let cur;
  /** @param {string} [target] */
  const mark = target => { cur = target; };
  /** @param {string} cls */
  const add = cls => (/** @type {string} */ message) => errs.drafter.push({ class: cls, message, ...(cur && { target: cur }) });
  /** @param {string} m */
  const warn = m => { warns.push(m); warnTargets.push(cur); };
  return {
    errs, warns, warnTargets, mark, warn,
    dFormat: add(CLASSES.format), dItem: add(CLASSES.item), dOmit: add(CLASSES.omission),
  };
}

/**
 * @param {VerifyRun} R
 * @param {VerifySink} S
 */
function checkInputDrops(R, { warn }) {
  const dropsFile = runFiles(R.dir).drops;
  const drops = existsSync(dropsFile) ? readJson(dropsFile) : [];
  for (const x of drops) {
    if (typeof x?.reason === 'string' && x.reason.startsWith('unknown-project:')) warn(`warn: dropped ${x.reason} ${x.id}: ${x.claim}`);
  }
}

/**
 * @param {VerifyRun} R
 * @param {VerifySink} S
 * @param {VerifyDraft} d
 * @param {{ draftTargets: Set<string>, seenLessonIds: Set<string>, lessonClaimIds: Set<string>, lessonClaims: LessonClaim[], lessonScopes: Map<string, string>, bankProjects: Set<string> }} state
 */
function checkDraft(R, S, d, { draftTargets, seenLessonIds, lessonClaimIds, lessonClaims, lessonScopes, bankProjects }) {
  const p = R.project;
  const { mark, warn, dFormat, dItem, dOmit } = S;
  mark(typeof d?.target === 'string' ? d.target : undefined);
  if (!d || typeof d.target !== 'string') {
    dFormat(`bad draft entry: ${JSON.stringify(d)}`);
    return;
  }
  const draftScopes = /** @type {string[]} */ ([...new Set((Array.isArray(d.claims) ? d.claims : [])
    .map(id => lessonScopes.get(id)).filter(s => typeof s === 'string' && bankProjects.has(s)))]);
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
  const layer = layerOf(d.target, p, draftScopes);
  if (layer === null) {
    dItem(`target ${d.target} not under rules/ or skills/<scope>/<name>/SKILL.md`);
    return;
  }
  if (d.skip === undefined && layer === LAYER.rule && Array.isArray(d.claims)) {
    const targetScope = d.target.split('/')[1];
    if (targetScope !== 'global' && targetScope !== p && !d.claims.some((/** @type {string} */ id) => lessonScopes.get(id) === targetScope)) {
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
    checkQuote(R, S, d, lessonClaims);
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

/**
 * @param {VerifyRun} R
 * @param {VerifySink} S
 * @param {VerifyDraft} d
 * @param {LessonClaim[]} lessonClaims
 */
function checkQuote(R, S, d, lessonClaims) {
  const p = R.project;
  const { dItem } = S;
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
      const ownLogLine = new Set(claims.map((/** @type {string} */ id) => { const m = String(id).match(/^(.+):(\d+):\d+$/); return m ? `${m[1]}:${m[2]}` : ''; }));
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
      const own = lessonClaims.filter((/** @type {LessonClaim} */ c) => Array.isArray(d.claims) && d.claims.includes(c.id));
      const wp = own.length ? witnessProblem(q, own, p) : null;
      if (wp) dItem(`draft ${d.target}: ${wp}`);
    }
  }
}


/**
 * @param {VerifyRun} R
 * @param {VerifySink} S
 */
function checkDrafts(R, S) {
  const { mark, dFormat, dOmit } = S;
  mark();
  const dff = runFiles(R.dir).drafts;
  const dlf = runFiles(R.dir).claimsLesson;
  if (existsSync(dff) || existsSync(dlf)) {
    const lessonClaims = existsSync(dlf) ? readJson(dlf) : [];
    const lessonClaimIds = new Set(lessonClaims.map((/** @type {LessonClaim} */ x) => x?.id).filter(Boolean));
    const lessonScopes = new Map(lessonClaims.map((/** @type {LessonClaim} */ c) => [c.id, c.scope]));
    const bankProjects = new Set(projectList(BANK));
    if (!existsSync(dff)) {
      if (lessonClaimIds.size) dFormat('drafts.json missing');
    } else {
      let drafts = null, parseErr = null;
      try { drafts = readJson(dff); } catch (e) { parseErr = /** @type {Error} */ (e).message; }
      if (parseErr) {
        dFormat(`drafts.json: not JSON (${parseErr})`);
      } else if (!Array.isArray(drafts)) {
        dFormat('drafts.json is not an array');
      } else {
        const draftTargets = new Set();
        const seenLessonIds = new Set();
        for (const d of drafts) checkDraft(R, S, d, { draftTargets, seenLessonIds, lessonClaimIds, lessonClaims, lessonScopes, bankProjects });
        mark();
        for (const id of lessonClaimIds) {
          if (!seenLessonIds.has(id)) {
            dOmit(omissionMessage(id));
          }
        }
      }
    }
  }
}

/** @param {VerifyRun} R */
function check(R) {
  const S = makeSink();
  checkInputDrops(R, S);
  checkDrafts(R, S);
  return { errs: S.errs, warns: S.warns, warnTargets: S.warnTargets };
}

/** @param {VerifyRun} R */
const verifyDropLines = R => {
  const f = runFiles(R.dir).dropped;
  const list = existsSync(f) ? readJson(f) : [];
  return (Array.isArray(list) ? list : []).filter(x => typeof x?.reason === 'string' && x.reason.startsWith('verify: ')).map(x => `warn: dropped ${x.target}: ${x.reason.slice('verify: '.length)}`);
};

/**
 * @param {VerifyRun} R
 * @param {VerifyCtx} ctx
 */
export function verify(R, ctx) {
  if (!Number.isFinite(R.started)) {
    console.error('bank: curate verify: run predates verify; rerun curate prep');
    return 1;
  }
  const final = ctx?.o?.final === true;
  let c = check(R);
  /** @param {ReturnType<typeof check>} c2 */
  const record = c2 => {
    for (const e of c2.errs.drafter) appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'verify', role: 'drafter', severity: 'error', class: e.class, message: e.message, target: e.target })));
    c2.warns.forEach((message, i) => appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'verify', severity: 'warn', message, target: c2.warnTargets[i] }))));
  };
  record(c);
  /** @param {VerifyErr} e */
  const isFormat = e => e.class === CLASSES.format || (e.class === CLASSES.item && !e.target);
  if (final && !c.errs.drafter.some(isFormat) && c.errs.drafter.some(e => e.class === CLASSES.item)) {
    dropItems(R, c.errs);
    repair(R);
    c = check(R);
    record(c);
  }
  const blocking = c.errs.drafter.filter(e => !final || e.class !== CLASSES.omission);
  const result = { drafter: blocking.map(e => e.message), warnings: c.warns };
  for (const w of c.warns) console.log(w);
  if (blocking.length) {
    for (const e of c.errs.drafter) console.log(e.message);
    console.log('verify failed');
    if (ctx?.o?.json) console.log(JSON.stringify(result));
    return 1;
  }
  const drops = verifyDropLines(R);
  for (const l of drops) console.log(l);
  const warns = [...drops, ...c.warns];

  mkdirSync(dirname(runFiles(R.dir).summary), { recursive: true });
  writeFileSync(runFiles(R.dir).summary, [...warns].map(l => l + '\n').join(''));
  console.log('verified drafts');
  if (ctx?.o?.json) console.log(JSON.stringify(result));
  return 0;
}
