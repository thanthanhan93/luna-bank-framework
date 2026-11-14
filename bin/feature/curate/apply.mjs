// curate apply: inspect and apply rule and skill drafts to the bank.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { setFm, quoteDesc } from '../../infra/frontmatter.mjs';
import { BANK } from '../../infra/roots.mjs';
import { readJson, writeJson, one } from '../../infra/util.mjs';
import { fromProblem } from './verify.mjs';
import { lessonGroups, groupSrc, reportPath, reportSrc } from './reports.mjs';
import { staleLogs, dropUnits, safePath } from './stale.mjs';
import { WRITES } from './schema.mjs';
import { layerOf, skillName } from './target.mjs';
import { recordDecisions, LAYER } from '../../entity/ledger.mjs';
import { today } from '../../infra/time.mjs';

const noteRoot = R => R.staged ? join(R.dir, 'stage') : BANK;

// True when bank file `rel` differs from its state at R.startCommit (content, or present vs absent).
function changedSince(R, ctx, rel) {
  let before = true;
  try { ctx.git('cat-file', '-e', `${R.startCommit}:${rel}`); } catch { before = false; }
  if (before !== existsSync(join(BANK, rel))) return true;
  if (!before) return false;
  try { ctx.git('diff', '--quiet', R.startCommit, '--', rel); return false; } catch { return true; }
}

// Staged runs only: logs edited after prep drop with what they sourced (commit would stamp uncurated
// content), rule and skill drafts whose bank target changed since startCommit drop and release their units.
function reviewDrops(R, ctx) {
  if (!R.staged) return;
  const stale = staleLogs(R);
  if (stale.size) {
    const out = dropUnits(R, stale);
    for (const l of stale) console.log(`dropped ${l}: log-changed`);
    for (const t of out.notes) console.log(`dropped ${t}: log-changed`);
    for (const t of out.drafts) console.log(`dropped ${t}: log-changed`);
  }
  const df = join(R.dir, 'drafts.json');
  if (!existsSync(df)) return;
  const drafts = readJson(df);
  const gone = drafts.filter(d => !d.skip && layerOf(d.target, R.project) && changedSince(R, ctx, d.target));
  if (!gone.length) return;
  const keep = drafts.filter(d => !gone.includes(d));
  writeJson(df, keep);
  for (const d of gone) {
    const f = safePath(R.dir, d.target);
    if (f) rmSync(f, { force: true });
    console.log(`dropped ${d.target}: target-changed`);
  }
  if (R.dir) {
    const dropFile = join(R.dir, 'dropped.json');
    const prevDrops = existsSync(dropFile) ? readJson(dropFile) : [];
    const dropEntries = gone.map(d => ({ target: d.target, reason: 'target-changed', src: reportSrc(d) }));
    const dropMap = new Map([...(Array.isArray(prevDrops) ? prevDrops : []), ...dropEntries].map(r => [r.target, r]));
    writeJson(dropFile, [...dropMap.values()]);
  }
  const mf = join(R.dir, 'writer', 'manifest.json');
  const manifest = existsSync(mf) ? readJson(mf) : [];
  const keepSrc = new Set([
    ...keep.filter(d => !d.skip).flatMap(reportSrc),
    ...(Array.isArray(manifest) ? manifest : []).flatMap(e => (e && WRITES.includes(e.status) ? reportSrc(e) : [])),
  ]);
  dropUnits(R, new Set(gone.flatMap(reportSrc).filter(f => !keepSrc.has(f))), { cascade: false });
}

// Staged runs: copy each writer note (new|updated, not vetoed) from the stage dir into the bank.
// Refuse a note whose bank target exists (new) or moved since R.startCommit (updated): staged copy and
// manifest entry go, its units drop without cascade so a later run re-stages them.
// A byte-identical bank file counts as already promoted (rerun after a partial failure).
function promoteNotes(R, ctx, manifest, vetoTargets) {
  const promoted = [], refused = [];
  const mf = join(R.dir, 'writer', 'manifest.json');
  for (const e of Array.isArray(manifest) ? manifest : []) {
    if (!e?.target || !WRITES.includes(e.status) || vetoTargets.has(e.target)) continue;
    const rel = reportPath(e);
    const dest = safePath(BANK, rel), src = safePath(noteRoot(R), rel);
    let reason = '';
    if (!dest || !src) reason = 'bad-target';
    else if (!existsSync(src)) reason = 'staged-missing';
    else if (existsSync(dest) && readFileSync(dest).equals(readFileSync(src))) {
      promoted.push(e);
      continue;
    } else if (e.status === 'new') {
      if (existsSync(dest)) reason = 'exists';
    } else if (changedSince(R, ctx, rel)) reason = 'target-changed';
    if (reason) {
      if (src) rmSync(src, { force: true });
      const rest = readJson(mf).filter(x => x?.target !== e.target);
      writeJson(mf, rest);
      // a unit that also sources a note that still promotes stays
      const keepSrc = new Set(rest.flatMap(x => (x && WRITES.includes(x.status) && !vetoTargets.has(x.target) ? reportSrc(x) : [])));
      dropUnits(R, new Set(reportSrc(e).filter(f => !keepSrc.has(f))), { cascade: false });
      console.log(`refused ${e.target}: ${reason}; units re-staged by a later run`);
      refused.push({ target: e.target, reason });
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(src));
    promoted.push(e);
  }
  return { promoted, refused };
}

function showDrafts(R, ctx) {
  const { has } = ctx;
  reviewDrops(R, ctx);
  const draftsFile = join(R.dir, 'drafts.json');
  const drafts = existsSync(draftsFile) ? readJson(draftsFile) : [];
  // after reviewDrops: its `dropped` lines come first, the count is final
  console.log(`DRAFTS ${drafts.filter(d => !d.skip).length}`);
  if (!existsSync(draftsFile)) return 0;
  // writer manifest block (E3 lite): titles+summaries for review and veto
  const manifestFile = join(R.dir, 'writer', 'manifest.json');
  if (existsSync(manifestFile)) {
    const entries = readJson(manifestFile);
    if (Array.isArray(entries) && entries.length) {
      console.log('MANIFEST');
      for (const e of entries) {
        const claims = Array.isArray(e.claims) && e.claims.length ? e.claims.join(',') : '0';
        let line = `${e.target}  ${e.status}  claims=${claims}  ${e.summary || ''}`;
        if (e.reason) line += `  reason=${e.reason}`;
        if (e.skipped_before) line += `  skipped-before=${e.skipped_before.date} ${one(e.skipped_before.reason)}`;
        console.log(line);
      }
      console.log('---');
    }
  }
  const lg = lessonGroups(R);
  const skips = drafts.filter(d => d.skip);
  if (skips.length) {
    console.log(`SKIPPED ${skips.length}`);
    for (const d of skips) {
      const s = groupSrc(lg, d.target);
      console.log(`- ${d.skip} ${d.target}: ${d.reason || ''} (src: ${s === '?' ? '-' : s})`);
      if (d.decline_hint) console.log(`decline-hint: ${d.decline_hint}`);
    }
    console.log('---');
  }
  let i = 0;
  for (const d of drafts) {
    if (d.skip) continue;
    i++;
    const bankFile = join(BANK, d.target);
    const stagedFile = join(R.dir, d.target);
    const kind = d.from ? 'move' : has(d.target) ? 'EDIT' : 'NEW';
    const oldPath = has(d.target) ? bankFile : '/dev/null';
    console.log(`${i}. ${kind} ${d.target}`);
    if (d.from) console.log(`from: ${d.from}`);
    if (layerOf(d.target, R.project) === LAYER.skill && d.description) console.log(`description: ${d.description}`);
    if (d.quote) console.log(`quote: ${d.quote}`);
    if (lg.get(d.target)?.[0]) console.log(`src: ${groupSrc(lg, d.target)}`);
    if (d.declined_before) {
      const db = d.declined_before;
      console.log(`declined-before: ${db.date} run=${db.run} src=${db.src} summary=${db.summary}`);
    }
    let diffOut = '';
    try {
      diffOut = execFileSync(
        'git',
        ['diff', '--no-index', oldPath, stagedFile],
        { encoding: 'utf8' },
      );
    } catch (e) {
      diffOut = e.stdout || '';
    }
    if (diffOut) {
      process.stdout.write(diffOut.endsWith('\n') ? diffOut : diffOut + '\n');
    }
    if (d.decline_hint) console.log(`decline-hint: ${d.decline_hint}`);
  }
  return 0;
}

const USAGE = 'usage: bank curate apply --run <id> (--show | --yes <numbers|none> [--decline-reasons <json>] [--veto-notes <targets>])';

// --yes value -> Set of draft numbers; null when a token is not an integer in 0..max.
// `none` (and 0) apply nothing.
function parseYes(v, max) {
  if (v === true) return null;
  const s = String(v).trim();
  if (s === 'none') return new Set();
  const nums = [];
  for (const t of s.split(',').map(x => x.trim())) {
    if (!/^\d+$/.test(t) || Number(t) > max) return null;
    nums.push(Number(t));
  }
  return new Set(nums.filter(n => n >= 1));
}

function applyChosen(R, ctx) {
  const { o } = ctx;
  reviewDrops(R, ctx);
  const draftsFile = join(R.dir, 'drafts.json');
  // a staged run with no drafts.json (noise-only) still promotes notes and writes apply.json
  if (!existsSync(draftsFile) && !R.staged) return 0;
  const drafts = existsSync(draftsFile) ? readJson(draftsFile) : [];
  const nonSkip = drafts.filter(d => !d.skip);
  for (const d of nonSkip) {
    if (!d.target || !layerOf(d.target, R.project)) {
      console.error(
        `bank: curate apply: target path outside rules/ or skills/<scope>/<name>/SKILL.md: ${d.target}`,
      );
      return 1;
    }
  }
  // Task 18: --decline-reasons is one JSON object {"<n>": "<reason>"}, <n> = the draft's
  // 1-based number from apply --show. Malformed input is a usage error.
  let userReasons = null;
  if (o['decline-reasons'] !== undefined) {
    try {
      userReasons = JSON.parse(String(o['decline-reasons']));
      if (!userReasons || typeof userReasons !== 'object' || Array.isArray(userReasons)) {
        throw new Error('not an object');
      }
    } catch {
      console.error('bank: curate apply: --decline-reasons must be a JSON object {"<n>": "<reason>"}');
      return 2;
    }
  }
  // Task 18: note veto. The writer already wrote the notes into knowledge/; a veto undoes
  // that: new -> rm, updated -> restore from R.startCommit.
  const manifestFile = join(R.dir, 'writer', 'manifest.json');
  const manifest = existsSync(manifestFile) ? readJson(manifestFile) : [];
  // Validate everything that can fail before any write, delete or veto: a failed call
  // changes nothing and a retry with corrected flags works.
  const found = [];
  if (o['veto-notes'] !== undefined) {
    if (o['veto-notes'] === true) {
      console.error('bank: curate apply: --veto-notes needs a comma-separated list of note targets');
      return 2;
    }
    const byTarget = new Map(
      (Array.isArray(manifest) ? manifest : []).filter(e => e && e.target).map(e => [e.target, e]),
    );
    for (const t of String(o['veto-notes']).split(',').map(s => s.trim()).filter(Boolean)) {
      const e = byTarget.get(t);
      if (!e || (e.status !== 'new' && e.status !== 'updated')) {
        console.error(`bank: curate apply: --veto-notes: no vetoable note "${t}" in writer manifest`);
        return 1;
      }
      found.push(e);
    }
    for (const e of found) {
      if (R.staged || e.status !== 'updated') continue;
      const rel = join('knowledge', `${e.target}.md`);
      // refuse when the note changed after run start for another reason
      if (ctx.git('log', '--oneline', `${R.startCommit}..HEAD`, '--', rel).trim()) {
        console.error(`bank: curate apply: veto refused: ${rel} changed after run start`);
        return 1;
      }
    }
  }
  // --yes absent (veto only): drafts stay undecided for a later call.
  let chosen = null;
  if (o.yes !== undefined) {
    chosen = parseYes(o.yes, nonSkip.length);
    if (!chosen) {
      console.error(`bank: curate apply: --yes needs draft numbers 1..${nonSkip.length} (comma-separated) or none\n${USAGE}`);
      return 2;
    }
  }
  const now = today();
  const lg = lessonGroups(R);
  const plan = [];
  const noReason = [];
  if (chosen) {
    for (let i = 0; i < nonSkip.length; i++) {
      const d = nonSkip[i];
      const num = i + 1;
      if (chosen.has(num)) {
        // refuse before any write: from is deleted below, and a draft's from is untrusted
        const fp = d.from === undefined ? null : fromProblem(BANK, d.from, d.target);
        if (fp) {
          console.error(`bank: curate apply: draft ${d.target}: ${fp}`);
          return 1;
        }
        if (!existsSync(join(R.dir, d.target))) {
          console.error(`bank: curate apply: draft ${d.target}: staged file missing`);
          return 1;
        }
        plan.push({ d, accept: true });
      } else {
        const reason = userReasons ? String(userReasons[String(num)] ?? '').trim() : '';
        if (!reason) noReason.push(d.target);
        plan.push({ d, accept: false, reason });
      }
    }
  }
  if (noReason.length) {
    console.error(
      `bank: curate apply: declined without a reason (pass --decline-reasons): ${noReason.join(', ')}`,
    );
    return 1;
  }
  // From here on nothing validates; effects only.
  const vetoed = [];
  for (const e of found) {
    const rel = join('knowledge', `${e.target}.md`);
    // staged: the bank holds no run output yet, so a veto only discards the staged file
    if (R.staged) rmSync(join(noteRoot(R), rel), { force: true });
    else if (e.status === 'new') rmSync(join(BANK, rel), { force: true });
    else ctx.git('checkout', R.startCommit, '--', rel); // non-zero exit throws -> exit 1
    vetoed.push({ target: e.target, status: e.status });
  }
  // Task 18: apply.json pinned shape {"applied": [{"target", "kind", "status"}],
  // "declined": [{"target", "reason"}], "vetoed": [{"target", "status"}]}
  const applyLog = { applied: [], declined: [], vetoed };
  const declinedRows = [];
  for (const { d, accept, reason } of plan) {
    if (accept) {
      const stagedFile = join(R.dir, d.target);
      const raw = readFileSync(stagedFile, 'utf8');
      const dest = join(BANK, d.target);
      const existed = existsSync(dest);
      // an EDIT keeps the draft's creation date
      const oldCreated = existsSync(dest)
        ? readFileSync(dest, 'utf8').match(
            /^---\n[\s\S]*?^created:[ \t]*(.+?)[ \t]*$/m,
          )?.[1]
        : null;
      // an EDIT appends to the draft's source
      const oldSource = existsSync(dest)
        ? readFileSync(dest, 'utf8').match(
            /^---\n[\s\S]*?^source:[ \t]*(.+?)[ \t]*$/m,
          )?.[1]
        : null;
      const quote = d.quote || '';
      const source = !oldSource
        ? quote
        : (!quote || oldSource.includes(quote))
          ? oldSource
          : `${oldSource}; ${quote}`;
      const layer = layerOf(d.target, R.project);
      const content = setFm(raw, layer === LAYER.skill
        ? { name: skillName(d.target), description: quoteDesc(d.description || ''), source, created: oldCreated || now }
        : { source, created: oldCreated || now, summary: d.summary || '' });
      mkdirSync(join(dest, '..'), { recursive: true });
      writeFileSync(dest, content);
      if (d.from && existsSync(join(BANK, d.from))) {
        rmSync(join(BANK, d.from));
      }
      applyLog.applied.push({ target: d.target, kind: layer, status: existed ? 'updated' : 'new' });
    } else {
      applyLog.declined.push({ target: d.target, reason });
      declinedRows.push({
        layer: layerOf(d.target, R.project),
        target: d.target,
        kind: (existsSync(join(BANK, d.target)) || Boolean(d.from && existsSync(join(BANK, d.from)))) ? 'edit' : 'new',
        summary: d.summary || '',
        src: d.src || groupSrc(lg, d.target),
        run: R.run,
        date: now,
        reason,
        claims: d.claims || [],
      });
    }
  }
  if (declinedRows.length) recordDecisions(declinedRows); // merge key (R3) makes reruns idempotent
  // A later call merges into the earlier apply.json: vetoed is a union, applied/declined
  // are keyed by target and the later decision replaces the earlier one.
  const apFile = join(R.dir, 'apply.json');
  const prev = existsSync(apFile) ? readJson(apFile) : {};
  const vetoAll = new Map([...(prev.vetoed || []), ...vetoed].map(v => [v.target, v]));
  const vetoTargets = new Set(vetoAll.keys());
  let notes = Array.isArray(manifest) ? manifest : [];
  let refused = [];
  if (R.staged) ({ promoted: notes, refused } = promoteNotes(R, ctx, manifest, vetoTargets));
  // The writer applied every non-skip manifest note to knowledge/ itself; each entry not
  // vetoed lands in applied so the commit body reports notes from apply.json.
  for (const e of notes) {
    if (!e?.target || !WRITES.includes(e.status)) continue;
    if (vetoAll.has(e.target)) continue;
    applyLog.applied.push({ target: e.target, kind: LAYER.note, status: e.status });
  }
  const decided = new Set([...applyLog.applied, ...applyLog.declined].map(x => x.target));
  const mergeBy = (old, add) => new Map([...(old || []).filter(x => !decided.has(x.target)).map(x => [x.target, x]), ...add.map(x => [x.target, x])]).values();
  writeJson(apFile, {
    applied: [...mergeBy(prev.applied, applyLog.applied)].filter(x => !vetoAll.has(x.target)),
    declined: [...mergeBy(prev.declined, applyLog.declined)],
    vetoed: [...vetoAll.values()],
    ...(refused.length ? { refused } : {}),
  });
  if (refused.length && R.dir) {
    const refFile = join(R.dir, 'refused.json');
    const prevRef = existsSync(refFile) ? readJson(refFile) : [];
    const refEntries = refused.map(rf => {
      const orig = (Array.isArray(manifest) ? manifest : []).find(m => m?.target === rf.target);
      const src = orig ? reportSrc(orig) : [];
      return { ...rf, ...(src.length ? { src } : {}) };
    });
    const refMap = new Map([...(Array.isArray(prevRef) ? prevRef : []), ...refEntries].map(r => [r.target, r]));
    writeJson(refFile, [...refMap.values()]);
  }
  return 0;
}

export function apply(R, ctx) {
  const { o } = ctx;
  if (o.show) {
    return showDrafts(R, ctx);
  }
  if (o.yes !== undefined || o['veto-notes'] !== undefined) {
    return applyChosen(R, ctx);
  }
  console.error(`bank: curate apply: need --show, --yes or --veto-notes\n${USAGE}`);
  return 2;
}
