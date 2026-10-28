// curate verify: check writer reports, false receipts, staged draft rule files, and claim id invariants.
import { existsSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from './frontmatter.mjs';
import { BANK } from './paths.mjs';
import {
  WRITES,
  DRAFT_SKIPS,
  readJson,
  closedTargets,
  readReports,
  unitProblems,
  validateReport,
  reportPath,
  reportSlug,
  summaryLines,
  claimText,
} from './curate-lib.mjs';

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

  // Input fact claims source: claims-fact-grepped.json (Task 14) else claims-fact.json (Task 13)
  const greppedFile = join(R.dir, 'claims-fact-grepped.json');
  const factFile = join(R.dir, 'claims-fact.json');
  const inputClaimsFile = existsSync(greppedFile) ? greppedFile : factFile;
  const inputClaims = existsSync(inputClaimsFile) ? readJson(inputClaimsFile) : [];
  const expectedClaimIds = new Set(inputClaims.map(c => c.id));

  // Check writer reports schema and partition of claim ids
  const seenClaimIds = new Set();
  const okReports = [];

  for (const r of reports) {
    const pr = validateReport(r);
    if (pr.length) {
      bad.push(`bad writer report ${r?.target ?? '?'}: ${pr.join('; ')}`);
    } else {
      if (r.status === 'skip' && (typeof r.summary !== 'string' || !r.summary.startsWith('off-topic: '))) {
        bad.push(`skip report ${r.target} summary must start with 'off-topic: '`);
      }
      okReports.push(r);
      for (const id of r.claims || []) {
        if (!expectedClaimIds.has(id)) {
          bad.push(`invented claim id '${id}' in writer report ${r.target}`);
        } else if (seenClaimIds.has(id)) {
          bad.push(`duplicate claim id '${id}' in writer report ${r.target}`);
        } else {
          seenClaimIds.add(id);
        }
      }
    }
  }

  for (const id of expectedClaimIds) {
    if (!seenClaimIds.has(id)) {
      bad.push(`claim id '${id}' missing from writer manifest`);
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
    if (WRITES.includes(r.status)) {
      if (m === null || m < R.started) {
        bad.push(`false receipt: ${r.status} ${slug} but ${path} not written during run`);
      } else {
        // Validate note frontmatter
        try {
          const content = readFileSync(join(BANK, path), 'utf8');
          const { fm } = parse(content);
          if (!fm || typeof fm !== 'object') {
            bad.push(`note frontmatter missing in ${path}`);
          } else {
            if (!fm.source || typeof fm.source !== 'string' || !fm.source.trim()) {
              bad.push(`note frontmatter source missing in ${path}`);
            }
            if (!fm.created || typeof fm.created !== 'string' || !fm.created.trim()) {
              bad.push(`note frontmatter created missing in ${path}`);
            }
            if (!fm.summary || typeof fm.summary !== 'string' || !fm.summary.trim()) {
              bad.push(`note frontmatter summary missing in ${path}`);
            } else if (fm.summary.length > 80) {
              bad.push(`note frontmatter summary exceeds 80 chars in ${path}`);
            }
          }
        } catch (e) {
          bad.push(`failed reading note ${path}: ${e.message}`);
        }
      }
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
            if (typeof d.decline_hint !== 'string' || !d.decline_hint.trim()) {
              bad.push(`draft ${d.target}: decline_hint missing`);
            }
            if (typeof d.quote !== 'string' || !d.quote.trim()) {
              bad.push(`draft ${d.target}: quote missing`);
            } else {
              const q = d.quote.trim();
              const isUser = /^user \d{4}-\d{2}-\d{2} ".+"$/.test(q);
              const isCommit = /^commit [0-9a-fA-F]+$/.test(q);
              const pathLineMatch = q.match(/^([^:\s]+):(\d+)$/);
              const isNonLogPathLine = pathLineMatch !== null && !pathLineMatch[1].startsWith('work/') && !pathLineMatch[1].includes('/log/');
              const isEvidence = (isUser || isCommit || isNonLogPathLine) && !q.startsWith('log ');
              if (!isEvidence) {
                bad.push(`draft ${d.target}: quote is a log line, not evidence`);
              }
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

  const claimSourceFile = existsSync(inputClaimsFile) ? inputClaimsFile : join(R.dir, 'dedup-in-fact.json');
  const sum = summaryLines(reports, todos, closed, claimText(claimSourceFile));
  writeFileSync(join(R.dir, 'summary.txt'), sum.join('\n') + (sum.length ? '\n' : ''));
  if (sum.length) console.log(sum.join('\n'));
  else console.log('(no knowledge or todo changes)');
  console.log(`verified ${reports.length} reports`);
  return 0;
}
