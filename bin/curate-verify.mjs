// curate verify / verify --dedup: check writer reports, false receipts, staged draft rule files, and dedup id sets.
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from './paths.mjs';
import { readJson } from './util.mjs';
import { closedTargets } from './backlog.mjs';
import {
  WRITES,
  readReports,
  factGroups,
  unitProblems,
  groupErrors,
  validateReport,
  reportSlug,
  summaryLines,
  skipIds,
  claimText,
} from './curate-lib.mjs';

const DRAFT_SKIPS = ['no-evidence', 'user-ordered'];
const reportPath = r => `knowledge/${r.target}.md`;

export function verify(R, _ctx) {
  const p = R.project;
  if (!Number.isFinite(R.started)) {
    console.error('bank: curate verify: run predates verify; rerun curate prep');
    return 1;
  }
  const todosDoneFile = join(R.dir, 'todos-done.json');
  const todos = existsSync(todosDoneFile) ? readJson(todosDoneFile) : [];
  const closed = closedTargets(p, todos);
  const reports = readReports(R);
  const bad = [];
  const gs = factGroups(R);
  const fin = join(R.dir, 'dedup-in-fact.json');
  if (!existsSync(join(R.dir, 'dedup-fact.json')) && existsSync(fin) && readJson(fin).length) {
    bad.push('dedup-fact.json missing');
  }

  const okReports = [];
  for (const r of reports) {
    const pr = validateReport(r);
    if (pr.length) {
      bad.push(`bad writer report ${r?.target ?? '?'}: ${pr.join('; ')}`);
    } else if (!gs.has(r.target)) {
      bad.push(`bad writer report ${r.target}: target not in dedup-fact.json`);
    } else {
      okReports.push(r);
    }
  }

  const reported = new Set(okReports.map(r => r.target));
  for (const [t, ids] of gs) {
    if (!reported.has(t)) {
      for (const id of ids) {
        bad.push(`fact id ${id} in no writer report (target ${t})`);
      }
    }
  }
  for (const r of okReports) {
    if (r.status !== 'skip') continue;
    if (typeof r.summary !== 'string' || !r.summary.startsWith('off-topic:')) {
      bad.push(`skip report ${r.target} summary must start with 'off-topic: '`);
      continue;
    }
    const ids = skipIds(r.summary);
    if (!ids) {
      bad.push(`skip report ${r.target} has no claim ids`);
      continue;
    }
    const group = new Set(gs.get(r.target) || []);
    for (const id of ids) {
      if (!group.has(id)) bad.push(`skip report ${r.target} names claim ${id} not in target's group`);
    }
  }
  const byTarget = new Map();
  for (const r of okReports) {
    const list = byTarget.get(r.target) || [];
    list.push(r);
    byTarget.set(r.target, list);
  }
  for (const [t, list] of byTarget) {
    if (list.every(r => r.status === 'skip')) {
      const group = gs.get(t) || [];
      const listed = new Set(list.flatMap(r => skipIds(r.summary) || []));
      const unlisted = group.filter(id => !listed.has(id));
      if (unlisted.length) bad.push(`skip-only target ${t} unlisted claims: ${unlisted.join(', ')}`);
    }
  }
  bad.push(...unitProblems(R));

  const mt = rel => {
    try {
      return statSync(join(BANK, rel)).mtimeMs;
    } catch {
      return null;
    }
  }; // null: missing
  const written = new Set(okReports.filter(r => WRITES.includes(r.status)).map(reportPath));
  for (const r of okReports) {
    const path = reportPath(r);
    const m = mt(path);
    const slug = reportSlug(r);
    if (WRITES.includes(r.status) && (m === null || m < R.started)) {
      bad.push(`false receipt: ${r.status} ${slug} but ${path} not written during run`);
    } else if (!WRITES.includes(r.status) && m !== null && m >= R.started && !written.has(path)) {
      bad.push(`false receipt: ${r.status} ${slug} but ${path} changed during run`);
    }
  }

  const dff = join(R.dir, 'drafts.json');
  const dlf = join(R.dir, 'dedup-lesson.json');
  if (existsSync(dff) || existsSync(dlf)) {
    const lessonTargets = new Set(
      (existsSync(dlf) ? readJson(dlf) : []).map(x => x?.target).filter(Boolean),
    );
    if (!existsSync(dff)) {
      if (lessonTargets.size) bad.push('drafts.json missing');
    } else {
      const drafts = readJson(dff);
      if (!Array.isArray(drafts)) {
        bad.push('drafts.json is not an array');
      } else {
        const draftTargets = new Set();
        for (const d of drafts) {
          if (!d || typeof d.target !== 'string') {
            bad.push(`bad draft entry: ${JSON.stringify(d)}`);
            continue;
          }
          if (draftTargets.has(d.target)) {
            bad.push(`duplicate draft target ${d.target}`);
          }
          draftTargets.add(d.target);
          if (!lessonTargets.has(d.target)) {
            bad.push(`draft target ${d.target} not in dedup-lesson.json`);
          }
          if (d.skip !== undefined) {
            if (!DRAFT_SKIPS.includes(d.skip)) {
              bad.push(`draft ${d.target}: bad skip reason '${d.skip}'`);
            } else if (typeof d.reason !== 'string' || !d.reason.trim()) {
              bad.push(`draft ${d.target}: skip ${d.skip} needs reason`);
            }
          } else {
            if (!existsSync(join(R.dir, d.target))) {
              bad.push(`draft ${d.target}: staged file missing`);
            }
            if (d.declined_before !== undefined) {
              const db = d.declined_before;
              const ok = db && typeof db === 'object' && !Array.isArray(db) &&
                ['summary', 'src', 'run', 'date'].every(k => typeof db[k] === 'string' && db[k].trim());
              if (!ok) {
                bad.push(`draft ${d.target}: bad declined_before`);
              }
            }
          }
        }
        for (const t of lessonTargets) {
          if (!draftTargets.has(t)) {
            bad.push(`missing draft for target ${t}`);
          }
        }
      }
    }
  }

  if (bad.length) {
    for (const m of bad) console.log(m);
    console.log('verify failed');
    return 1;
  }

  const sum = summaryLines(reports, todos, closed, claimText(fin));
  writeFileSync(join(R.dir, 'summary.txt'), sum.join('\n') + (sum.length ? '\n' : ''));
  if (sum.length) console.log(sum.join('\n'));
  else console.log('(no knowledge or todo changes)');
  console.log(`verified ${reports.length} reports`);
  return 0;
}

// verify --dedup: per kind (fact, lesson) dedup-<kind>.json vs dedup-in-<kind>.json:
// id set equal, each id once, target/scope_changed scope is `global` or an existing project.
export function verifyDedup(R, ctx) {
  const { has } = ctx;
  const bad = [];
  const okScope = s =>
    s === 'global' ||
    (/^\w[\w.-]*$/.test(s) && (has(`knowledge/${s}`) || has(`work/${s}`)));

  for (const kind of ['fact', 'lesson']) {
    const fin = join(R.dir, `dedup-in-${kind}.json`);
    const fout = join(R.dir, `dedup-${kind}.json`);
    const pre = m => `dedup-${kind}: ${m}`;
    if (!existsSync(fin)) continue;
    const want = new Set(readJson(fin).map(x => x.id));
    if (!existsSync(fout)) {
      if (want.size) bad.push(pre(`dedup-${kind}.json missing`));
      continue;
    }
    bad.push(
      ...groupErrors(want, readJson(fout), (g, e) => {
        const parts = g.target.split('/');
        const scope = kind === 'lesson'
          ? (parts[0] === 'rules' ? parts[1] : undefined)
          : parts[0];
        if (!scope || !okScope(scope)) {
          e(`unknown scope '${scope ?? ''}' in target ${g.target}`);
        }
        if (g.scope_changed !== undefined) {
          const dest = typeof g.scope_changed === 'string'
            ? g.scope_changed.split('->')[1]?.trim()
            : undefined;
          if (!dest || !okScope(dest)) {
            e(`unknown scope '${dest ?? ''}' in scope_changed ${JSON.stringify(g.scope_changed)}`);
          }
        }
      }).map(pre),
    );
  }
  if (bad.length) {
    for (const m of bad) console.log(m);
    return 1;
  }
  console.log('dedup ok');
  return 0;
}
