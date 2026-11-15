// curate apply: inspect and apply rule and skill drafts to the bank.
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { quoteDesc } from '../../infra/frontmatter.mjs';
import { BANK } from '../../infra/roots.mjs';
import { readJson, one } from '../../infra/util.mjs';
import { safePath } from '../../infra/fs.mjs';
import { fromProblem } from './verify.mjs';
import { lessonGroups, groupSrc, reportPath, reportSrc } from './reports.mjs';
import { writeReceipt } from './archive.mjs';
import { sha256, replaceFile, publishNew, removeIfSha } from './publish.mjs';
import { WRITES } from './schema.mjs';
import { layerOf, skillName, setDraftFm } from './target.mjs';
import { recordDecisions, LAYER } from '../../entity/ledger.mjs';
import { runFiles } from '../../entity/run.mjs';
import { appendFinding } from '../../entity/findings.mjs';

const F = R => runFiles(R.dir);
import { today } from '../../infra/time.mjs';

const noteRoot = R => R.staged ? F(R).stage : BANK;
const tmpDir = R => F(R).tmp;
const pendingFile = R => F(R).applyPending;
const apFile = R => F(R).apply;
const shownFile = R => F(R).shown;
const bankSha = rel => { const f = join(BANK, rel); return existsSync(f) ? sha256(readFileSync(f)) : null; };

// Targets whose bank bytes are this run's own recorded output (apply.json applied sha256).
function ownTargets(R) {
  const ap = existsSync(apFile(R)) ? readJson(apFile(R)) : {};
  const own = new Set();
  for (const a of ap.applied || []) if (a?.sha256 && bankSha(a.target) === a.sha256) own.add(a.target);
  return own;
}

// Take each landed move's from out of the bank: private name under the run dir, unlinked only
// when its bytes are the startCommit bytes; else put back (or kept when the name was re-created).
function finishMoves(R, entries) {
  const kept = [];
  for (const e of entries) {
    if (!e.from) continue;
    const priv = join(F(R).moving, e.from);
    const res = removeIfSha(join(BANK, e.from), e.fromSha, priv);
    if (res === 'changed') kept.push({ from: e.from, target: e.target, reason: 'changed' });
    if (res === 'conflict') kept.push({ from: e.from, target: e.target, reason: 'conflict', copy: priv });
  }
  for (const k of kept) {
    const msg = `from-kept ${k.from}: ${k.reason}${k.copy ? `; copy at ${k.copy}` : ''}`;
    console.log(msg);
    appendFinding(R.dir, { step: 'apply', severity: 'warn', message: msg, target: k.target });
  }
  return kept;
}

// Review time of a draft = appliedAt - shownAt (epoch ms): shownAt is the last `--show` that listed it, appliedAt the moment its decision was first written (a rerun with the same outcome keeps both stamps).
const shownAtOf = R => (existsSync(shownFile(R)) ? readJson(shownFile(R)).shownAt : undefined);
const stamps = (R, appliedAt) => { const shownAt = shownAtOf(R); return { ...(shownAt ? { shownAt } : {}), appliedAt }; };
const appliedRow = (R, e) => ({ target: e.target, kind: e.kind, status: e.status, sha256: e.sha256, ...(e.from ? { from: e.from } : {}), ...stamps(R, e.appliedAt) });

// Merge rows into apply.json: keyed by target, a later row replaces an earlier one.
function mergeApplyLog(R, { applied = [], declined = [], vetoed = [], refused = [], fromKept = [] }) {
  const prev = existsSync(apFile(R)) ? readJson(apFile(R)) : {};
  const vetoAll = new Map([...(prev.vetoed || []), ...vetoed].map(v => [v.target, v]));
  const decided = new Set([...applied, ...declined].map(x => x.target));
  const firstStamps = (old, x) => { const o = (old || []).find(p => p.target === x.target); return o?.appliedAt ? { ...x, appliedAt: o.appliedAt, ...(o.shownAt ? { shownAt: o.shownAt } : {}) } : x; };
  const mergeBy = (old, add) => new Map([...(old || []).filter(x => !decided.has(x.target)).map(x => [x.target, x]), ...add.map(x => [x.target, firstStamps(old, x)])]).values();
  const allRefused = [...new Map([...(prev.refused || []), ...refused].map(r => [r.target, r])).values()];
  const allKept = [...new Map([...(prev.fromKept || []), ...fromKept].map(k => [k.from, k])).values()];
  writeReceipt(apFile(R), {
    applied: [...mergeBy(prev.applied, applied)].filter(x => !vetoAll.has(x.target)),
    declined: [...mergeBy(prev.declined, declined)],
    vetoed: [...vetoAll.values()],
    ...(allRefused.length ? { refused: allRefused } : {}),
    ...(allKept.length ? { fromKept: allKept } : {}),
  });
}

// A crashed --yes left apply-pending.json: record every journaled target whose bank bytes match
// its sha as applied, finish its move, drop the journal. A target that never landed stays undecided.
export function recoverApply(R) {
  if (!R.dir || !existsSync(pendingFile(R))) return;
  const j = readJson(pendingFile(R));
  if (!j || !Array.isArray(j.entries)) throw new Error('invalid apply journal');
  const landed = j.entries.filter(e => bankSha(e.target) === e.sha256);
  const fromKept = finishMoves(R, landed);
  if (landed.length) mergeApplyLog(R, { applied: landed.map(e => appliedRow(R, e)), fromKept });
  rmSync(pendingFile(R));
}

// True when bank file `rel` differs from its state at R.startCommit (content, or present vs absent).
function changedSince(R, ctx, rel) {
  let before = true;
  try { ctx.git('cat-file', '-e', `${R.startCommit}:${rel}`); } catch { before = false; }
  if (before !== existsSync(join(BANK, rel))) return true;
  if (!before) return false;
  try { ctx.git('diff', '--quiet', R.startCommit, '--', rel); return false; } catch { return true; }
}

// Staged runs only: rule and skill drafts whose bank target changed since startCommit drop; their source files
// stay in log/ through the archive proof (dropped.json).
function reviewDrops(R, ctx) {
  if (!R.staged) return;
  const df = F(R).drafts;
  if (!existsSync(df)) return;
  const drafts = readJson(df);
  const dropFile = F(R).dropped;
  const prevDrops = existsSync(dropFile) ? readJson(dropFile) : [];
  const priorTargets = new Set((Array.isArray(prevDrops) ? prevDrops : []).map(d => d.target));
  const own = ownTargets(R);
  const gone = drafts.filter(d => !d.skip && layerOf(d.target, R.project) && !own.has(d.target) && (priorTargets.has(d.target) || changedSince(R, ctx, d.target)));
  if (!gone.length) return;

  const dropMap = new Map((Array.isArray(prevDrops) ? prevDrops : []).map(r => [r.target, r]));
  for (const d of gone) {
    const prev = dropMap.get(d.target);
    const combinedSrc = prev ? [...new Set([...(prev.src || []), ...reportSrc(d)])] : reportSrc(d);
    dropMap.set(d.target, { target: d.target, reason: 'target-changed', src: combinedSrc });
  }
  writeReceipt(dropFile, [...dropMap.values()]);
  writeReceipt(df, drafts.filter(d => !gone.includes(d)));
  for (const d of gone) {
    const f = safePath(F(R).draftDir, d.target);
    if (f) rmSync(f, { force: true });
    console.log(`dropped ${d.target}: target-changed`);
    appendFinding(R.dir, { step: 'apply', severity: 'dropped', message: `dropped ${d.target}: target-changed`, target: d.target });
  }
}

// Staged runs: copy each writer note (new|updated, not vetoed) from the stage dir into the bank.
// Refuse a note whose bank target exists (new), moved since R.startCommit (updated), or failed to write:
// staged copy and manifest entry go; refused.json keeps its source files in log/ for a later run.
// A byte-identical bank file counts as already promoted (rerun after a partial failure).
function promoteNotes(R, ctx, manifest, vetoTargets) {
  const promoted = [], refused = [];
  const mf = F(R).manifest;

  const refFile = F(R).refused;
  const previous = existsSync(refFile) ? readJson(refFile) : [];
  const refMap = new Map((Array.isArray(previous) ? previous : []).map(r => [r.target, r]));

  for (const e of Array.isArray(manifest) ? manifest : []) {
    if (!e?.target || !WRITES.includes(e.status) || vetoTargets.has(e.target)) continue;
    const rel = reportPath(e);
    const dest = safePath(BANK, rel), src = safePath(noteRoot(R), rel);
    let reason = refMap.get(e.target)?.reason || '';
    if (!reason) {
      if (!dest || !src) reason = 'bad-target';
      else if (!existsSync(src)) reason = 'staged-missing';
      else if (existsSync(dest) && readFileSync(dest).equals(readFileSync(src))) {
        promoted.push(e);
        continue;
      } else if (e.status === 'new') {
        if (existsSync(dest)) reason = 'exists';
      } else if (changedSince(R, ctx, rel)) reason = 'target-changed';
    }

    if (!reason) {
      try {
        (e.status === 'new' ? publishNew : replaceFile)(dest, readFileSync(src), tmpDir(R));
        promoted.push(e);
      } catch (err) {
        reason = err.code === 'EEXIST' ? 'exists' : 'write-failure';
      }
    }

    if (reason) {
      const prev = refMap.get(e.target);
      const combinedSrc = prev ? [...new Set([...(prev.src || []), ...reportSrc(e)])] : reportSrc(e);
      const finalReason = (prev?.reason && prev.reason !== 'staged-missing') ? prev.reason : reason;
      const entry = { target: e.target, reason: finalReason, src: combinedSrc };
      refMap.set(e.target, entry);
      writeReceipt(refFile, [...refMap.values()]);
      if (src) rmSync(src, { force: true });
      writeReceipt(mf, readJson(mf).filter(x => x?.target !== e.target));
      console.log(`refused ${e.target}: ${reason}; units re-staged by a later run`);
      appendFinding(R.dir, { step: 'apply', severity: 'dropped', message: `refused ${e.target}: ${reason}`, target: e.target });
      refused.push({ target: e.target, reason });
      continue;
    }
  }
  return { promoted, refused };
}

function showDrafts(R, ctx) {
  const { has } = ctx;
  reviewDrops(R, ctx);
  const draftsFile = F(R).drafts;
  const drafts = existsSync(draftsFile) ? readJson(draftsFile) : [];
  // after reviewDrops: its `dropped` lines come first, the count is final
  console.log(`DRAFTS ${drafts.filter(d => !d.skip).length}`);
  if (!existsSync(draftsFile)) return 0;
  // --yes and --decline-reasons numbers map through this list, the order printed below
  writeReceipt(shownFile(R), { targets: drafts.filter(d => !d.skip).map(d => d.target), shownAt: Date.now() });
  // writer manifest block (E3 lite): titles+summaries for review and veto
  const manifestFile = F(R).manifest;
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
    const stagedFile = F(R).draftFile(d.target);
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

// The drafts that need a decision; {code} when a target lies outside rules/ and skills/<scope>/<name>/SKILL.md.
function loadDrafts(R, draftsFile) {
  const drafts = existsSync(draftsFile) ? readJson(draftsFile) : [];
  const nonSkip = drafts.filter(d => !d.skip);
  for (const d of nonSkip) {
    if (!d.target || !layerOf(d.target, R.project)) {
      console.error(
        `bank: curate apply: target path outside rules/ or skills/<scope>/<name>/SKILL.md: ${d.target}`,
      );
      return { code: 1 };
    }
  }
  return { nonSkip };
}

// Task 18: --decline-reasons is one JSON object {"<n>": "<reason>"}, <n> = the draft's
// 1-based number from apply --show. Malformed input is a usage error.
function parseDeclineReasons(o) {
  if (o['decline-reasons'] === undefined) return { userReasons: null };
  try {
    const userReasons = JSON.parse(String(o['decline-reasons']));
    if (!userReasons || typeof userReasons !== 'object' || Array.isArray(userReasons)) {
      throw new Error('not an object');
    }
    return { userReasons };
  } catch {
    console.error('bank: curate apply: --decline-reasons must be a JSON object {"<n>": "<reason>"}');
    return { code: 2 };
  }
}

// Task 18: note veto. The writer already wrote the notes into knowledge/; a veto undoes
// that: new -> rm, updated -> restore from R.startCommit. Returns the manifest entries to veto
// after the checks that can refuse; {code} on a refusal.
function checkVetoes(R, ctx, o, manifest) {
  const found = [];
  if (o['veto-notes'] === undefined) return { found };
  if (o['veto-notes'] === true) {
    console.error('bank: curate apply: --veto-notes needs a comma-separated list of note targets');
    return { code: 2 };
  }
  const byTarget = new Map(
    (Array.isArray(manifest) ? manifest : []).filter(e => e && e.target).map(e => [e.target, e]),
  );
  for (const t of String(o['veto-notes']).split(',').map(s => s.trim()).filter(Boolean)) {
    const e = byTarget.get(t);
    if (!e || (e.status !== 'new' && e.status !== 'updated')) {
      console.error(`bank: curate apply: --veto-notes: no vetoable note "${t}" in writer manifest`);
      return { code: 1 };
    }
    found.push(e);
  }
  for (const e of found) {
    if (R.staged || e.status !== 'updated') continue;
    const rel = join('knowledge', `${e.target}.md`);
    // refuse when the note changed after run start for another reason
    if (ctx.git('log', '--oneline', `${R.startCommit}..HEAD`, '--', rel).trim()) {
      console.error(`bank: curate apply: veto refused: ${rel} changed after run start`);
      return { code: 1 };
    }
  }
  return { found };
}

// --yes absent (veto only): chosen is null and the drafts stay undecided for a later call.
function checkYes(R, o, nonSkip) {
  if (o.yes === undefined) return { chosen: null };
  const chosen = parseYes(o.yes, nonSkip.length);
  if (!chosen) {
    console.error(`bank: curate apply: --yes needs draft numbers 1..${nonSkip.length} (comma-separated) or none\n${USAGE}`);
    return { code: 2 };
  }
  // numbers are the ones --show printed: refuse when the list changed under them
  const shown = existsSync(shownFile(R)) ? readJson(shownFile(R)).targets : null;
  if (shown && JSON.stringify(shown) !== JSON.stringify(nonSkip.map(d => d.target))) {
    console.error('bank: curate apply: drafts changed since --show; rerun --show');
    return { code: 1 };
  }
  return { chosen };
}

// One {d, accept, reason} per draft: chosen drafts are accepted after their from and staged file check,
// the rest are declined and each needs a reason. {code} when a check refuses.
function buildPlan(R, nonSkip, chosen, userReasons) {
  const own = ownTargets(R);
  const plan = [];
  const noReason = [];
  if (chosen) {
    for (let i = 0; i < nonSkip.length; i++) {
      const d = nonSkip[i];
      const num = i + 1;
      if (chosen.has(num)) {
        if (own.has(d.target)) continue; // applied by an earlier call of this run
        // refuse before any write: a draft's from is untrusted
        const fp = d.from === undefined ? null : fromProblem(BANK, d.from, d.target);
        if (fp) {
          console.error(`bank: curate apply: draft ${d.target}: ${fp}`);
          return { code: 1 };
        }
        if (!existsSync(F(R).draftFile(d.target))) {
          console.error(`bank: curate apply: draft ${d.target}: staged file missing`);
          return { code: 1 };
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
    return { code: 1 };
  }
  return { plan };
}

// Undoes the writer's notes: staged discards the staged file, new is removed, updated is restored from R.startCommit.
function applyVetoes(R, ctx, found) {
  const vetoed = [];
  for (const e of found) {
    const rel = join('knowledge', `${e.target}.md`);
    // staged: the bank holds no run output yet, so a veto only discards the staged file
    if (R.staged) rmSync(join(noteRoot(R), rel), { force: true });
    else if (e.status === 'new') rmSync(join(BANK, rel), { force: true });
    else ctx.git('checkout', R.startCommit, '--', rel); // non-zero exit throws -> exit 1
    vetoed.push({ target: e.target, status: e.status });
  }
  return vetoed;
}

// Journal every write by content hash before the first one: a crash or a refused write
// leaves landed targets recognisable as this run's output (recoverApply), never as changed.
function writeDrafts(R, writes) {
  if (!writes.length) return;
  writeReceipt(pendingFile(R), { entries: writes.map(({ content, ...e }) => e) });
  try {
    for (const w of writes) {
      try { (w.status === 'new' ? publishNew : replaceFile)(join(BANK, w.target), w.content, tmpDir(R)); }
      catch (e) {
        if (e.code === 'EEXIST') throw new Error(`draft ${w.target}: target created by another writer after the check; rerun --show`);
        throw e;
      }
    }
  } finally { recoverApply(R); }
}

// Records the declined drafts in the decisions ledger; returns their apply.json entries.
function recordDeclines(R, plan, lg, now) {
  const declined = [];
  const declinedRows = [];
  for (const { d, accept, reason } of plan) {
    if (accept) continue;
    declined.push({ target: d.target, reason, ...stamps(R, Date.now()) });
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
  if (declinedRows.length) recordDecisions(declinedRows); // merge key (R3) makes reruns idempotent
  return declined;
}

// Promotes the staged notes and merges applied, declined, vetoed and refused into apply.json.
function logApply(R, ctx, manifest, vetoed, declined) {
  const prevVetoed = existsSync(apFile(R)) ? readJson(apFile(R)).vetoed || [] : [];
  const vetoTargets = new Set([...prevVetoed, ...vetoed].map(v => v.target));
  let notes = Array.isArray(manifest) ? manifest : [];
  let refused = [];
  if (R.staged) ({ promoted: notes, refused } = promoteNotes(R, ctx, manifest, vetoTargets));
  // each promoted (or, unstaged, writer-applied) note not vetoed lands in applied so the
  // commit body reports notes from apply.json
  const noteRows = notes
    .filter(e => e?.target && WRITES.includes(e.status) && !vetoTargets.has(e.target))
    .map(e => ({ target: e.target, kind: LAYER.note, status: e.status }));
  mergeApplyLog(R, { applied: noteRows, declined, vetoed, refused });
}

// Validates everything that can fail before any write, delete or veto (a failed call changes
// nothing and a retry with corrected flags works), then applies the effects.
function applyChosen(R, ctx) {
  const { o } = ctx;
  reviewDrops(R, ctx);
  const draftsFile = F(R).drafts;
  // a staged run with no drafts.json (noise-only) still promotes notes and writes apply.json
  if (!existsSync(draftsFile) && !R.staged) return 0;
  const loaded = loadDrafts(R, draftsFile);
  if (loaded.code) return loaded.code;
  const { nonSkip } = loaded;
  const reasons = parseDeclineReasons(o);
  if (reasons.code) return reasons.code;
  const manifestFile = F(R).manifest;
  const manifest = existsSync(manifestFile) ? readJson(manifestFile) : [];
  const vetoes = checkVetoes(R, ctx, o, manifest);
  if (vetoes.code) return vetoes.code;
  const yes = checkYes(R, o, nonSkip);
  if (yes.code) return yes.code;
  const now = today();
  const lg = lessonGroups(R);
  const planned = buildPlan(R, nonSkip, yes.chosen, reasons.userReasons);
  if (planned.code) return planned.code;
  const writes = planned.plan.filter(p => p.accept).map(({ d }) => draftWrite(R, ctx, d, now));
  // From here on nothing validates; effects only.
  const vetoed = applyVetoes(R, ctx, vetoes.found);
  writeDrafts(R, writes);
  const declined = recordDeclines(R, planned.plan, lg, now);
  logApply(R, ctx, manifest, vetoed, declined);
  return 0;
}

// The bank bytes of one approved draft: frontmatter set, an EDIT keeps created and appends
// the quote to source. A move also carries the startCommit hash of its from.
function draftWrite(R, ctx, d, now) {
  const raw = readFileSync(F(R).draftFile(d.target), 'utf8');
  const dest = join(BANK, d.target);
  const existed = existsSync(dest);
  const old = existed ? readFileSync(dest, 'utf8') : '';
  const kind = layerOf(d.target, R.project);
  const content = setDraftFm(raw, old, kind === LAYER.skill
    ? { name: skillName(d.target), description: quoteDesc(d.description || ''), source: d.quote || '' }
    : { source: d.quote || '', summary: d.summary || '' }, now);
  const w = { target: d.target, kind, status: existed ? 'updated' : 'new', sha256: sha256(Buffer.from(content)), appliedAt: Date.now(), content };
  if (d.from) {
    let before = null;
    try { before = ctx.git('show', `${R.startCommit}:${d.from}`); } catch { /* from absent at run start: never removed */ }
    Object.assign(w, { from: d.from, fromSha: before === null ? null : sha256(Buffer.from(before)) });
  }
  return w;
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
