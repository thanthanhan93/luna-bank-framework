// curate apply: inspect and apply rule and skill drafts to the bank.
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { quoteDesc } from '../../infra/frontmatter.mjs';
import { BANK } from '../../infra/roots.mjs';
import { readJson, one } from '../../infra/util.mjs';
import { safePath } from '../../infra/fs.mjs';
import { gitMs } from '../../infra/git.mjs';
import { fromProblem } from './verify.mjs';
import { lessonGroups, groupSrc, reportPath, reportSrc } from './reports.mjs';
import { writeReceipt } from './archive.mjs';
import { sha256, replaceFile, publishNew, removeIfSha } from './publish.mjs';
import { WRITES } from './schema.mjs';
import { layerOf, skillName, setDraftFm } from './target.mjs';
import { recordDecisions, LAYER } from '../../entity/ledger.mjs';
import { runFiles } from '../../entity/run.mjs';
import { appendFinding } from '../../entity/findings.mjs';

/**
 * @typedef {{ dir: string, staged?: boolean, project: string, run?: number | string, startCommit: string }} ApplyRun
 * @typedef {{ o: Record<string, unknown>, git: (...args: string[]) => string, has: (rel: string) => boolean }} ApplyCtx
 * @typedef {{ target: string, skip?: string, reason?: string, from?: string, description?: string, quote?: string, match_command?: string, summary?: string, src?: string, claims?: string[], decline_hint?: string, declined_before?: { date: string, run: string, src: string, summary: string } }} DraftEntry
 * @typedef {{ target: string, status: string, claims?: string[], summary?: string, reason?: string, skipped_before?: { date: string, reason: string } }} ManifestEntry
 * @typedef {{ target: string, kind: string | null, status: string, sha256: string, appliedAt: number, content?: string, from?: string, fromSha?: string | null }} WriteEntry
 * @typedef {{ target: string, kind?: string | null, status?: string, sha256?: string, from?: string, appliedAt?: number, shownAt?: number, reason?: string }} ApplyLogRow
 */

/** @param {ApplyRun} R */
const F = R => runFiles(R.dir);
import { today } from '../../infra/time.mjs';

/** @param {ApplyRun} R */
const noteRoot = R => R.staged ? F(R).stage : BANK;
/** @param {ApplyRun} R */
const tmpDir = R => F(R).tmp;
/** @param {ApplyRun} R */
const pendingFile = R => F(R).applyPending;
/** @param {ApplyRun} R */
const apFile = R => F(R).apply;
/** @param {ApplyRun} R */
const shownFile = R => F(R).shown;
/** @param {string} rel */
const bankSha = rel => { const f = join(BANK, rel); return existsSync(f) ? sha256(readFileSync(f)) : null; };

/** @param {ApplyRun} R */
function ownTargets(R) {
  const ap = existsSync(apFile(R)) ? readJson(apFile(R)) : {};
  const own = new Set();
  for (const a of ap.applied || []) if (a?.sha256 && bankSha(a.target) === a.sha256) own.add(a.target);
  return own;
}

/**
 * @param {ApplyRun} R
 * @param {WriteEntry[]} entries
 */
function finishMoves(R, entries) {
  /** @type {{ from: string, target: string, reason: string, copy?: string }[]} */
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
    appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'apply', severity: 'warn', message: msg, target: k.target })));
  }
  return kept;
}

/** @param {ApplyRun} R */
const shownAtOf = R => (existsSync(shownFile(R)) ? readJson(shownFile(R)).shownAt : undefined);
/** @param {ApplyRun} R @param {number} appliedAt */
const stamps = (R, appliedAt) => { const shownAt = shownAtOf(R); return { ...(shownAt ? { shownAt } : {}), appliedAt }; };
/** @param {ApplyRun} R @param {WriteEntry} e */
const appliedRow = (R, e) => ({ target: e.target, kind: e.kind, status: e.status, sha256: e.sha256, ...(e.from ? { from: e.from } : {}), ...stamps(R, e.appliedAt) });

/**
 * @param {ApplyRun} R
 * @param {{ applied?: ApplyLogRow[], declined?: ApplyLogRow[], vetoed?: { target: string, status: string }[], refused?: { target: string, reason: string }[], fromKept?: { from: string, target: string, reason: string, copy?: string }[] }} opts
 */
function mergeApplyLog(R, { applied = [], declined = [], vetoed = [], refused = [], fromKept = [] }) {
  const prev = existsSync(apFile(R)) ? readJson(apFile(R)) : {};
  const vetoAll = new Map([...(prev.vetoed || []), ...vetoed].map(v => [v.target, v]));
  const decided = new Set([...applied, ...declined].map(x => x.target));
  /** @param {ApplyLogRow[]} old @param {ApplyLogRow} x */
  const firstStamps = (old, x) => { const o = (old || []).find((/** @type {ApplyLogRow} */ p) => p.target === x.target); return o?.appliedAt ? { ...x, appliedAt: o.appliedAt, ...(o.shownAt ? { shownAt: o.shownAt } : {}) } : x; };
  /** @param {ApplyLogRow[]} old @param {ApplyLogRow[]} add */
  const mergeBy = (old, add) => new Map([...(old || []).filter((/** @type {ApplyLogRow} */ x) => !decided.has(x.target)).map((/** @type {ApplyLogRow} */ x) => /** @type {[string, ApplyLogRow]} */ ([x.target, x])), ...add.map((/** @type {ApplyLogRow} */ x) => /** @type {[string, ApplyLogRow]} */ ([x.target, firstStamps(old, x)]))]).values();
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

/** @param {ApplyRun} R */
export function recoverApply(R) {
  if (!R.dir || !existsSync(pendingFile(R))) return;
  const j = readJson(pendingFile(R));
  if (!j || !Array.isArray(j.entries)) throw new Error('invalid apply journal');
  const landed = j.entries.filter((/** @type {WriteEntry} */ e) => bankSha(e.target) === e.sha256);
  const fromKept = finishMoves(R, landed);
  if (landed.length) mergeApplyLog(R, { applied: landed.map((/** @type {WriteEntry} */ e) => appliedRow(R, e)), fromKept });
  rmSync(pendingFile(R));
}

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 * @param {string} rel
 */
function changedSince(R, ctx, rel) {
  let before = true;
  try { ctx.git('cat-file', '-e', `${R.startCommit}:${rel}`); } catch { before = false; }
  if (before !== existsSync(join(BANK, rel))) return true;
  if (!before) return false;
  try { ctx.git('diff', '--quiet', R.startCommit, '--', rel); return false; } catch { return true; }
}

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 */
function reviewDrops(R, ctx) {
  if (!R.staged) return;
  const df = F(R).drafts;
  if (!existsSync(df)) return;
  const drafts = readJson(df);
  const dropFile = F(R).dropped;
  const prevDrops = existsSync(dropFile) ? readJson(dropFile) : [];
  const priorTargets = new Set((Array.isArray(prevDrops) ? prevDrops : []).map((/** @type {{ target: string }} */ d) => d.target));
  const own = ownTargets(R);
  const gone = drafts.filter((/** @type {DraftEntry} */ d) => !d.skip && layerOf(d.target, R.project) && !own.has(d.target) && (priorTargets.has(d.target) || changedSince(R, ctx, d.target)));
  if (!gone.length) return;

  const dropMap = new Map((Array.isArray(prevDrops) ? prevDrops : []).map(r => [r.target, r]));
  for (const d of gone) {
    const prev = dropMap.get(d.target);
    const combinedSrc = prev ? [...new Set([...(prev.src || []), ...reportSrc(d)])] : reportSrc(d);
    dropMap.set(d.target, { target: d.target, reason: 'target-changed', src: combinedSrc });
  }
  writeReceipt(dropFile, [...dropMap.values()]);
  writeReceipt(df, drafts.filter((/** @type {DraftEntry} */ d) => !gone.includes(d)));
  for (const d of gone) {
    const f = safePath(F(R).draftDir, d.target);
    if (f) rmSync(f, { force: true });
    console.log(`dropped ${d.target}: target-changed`);
    appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'apply', severity: 'dropped', message: `dropped ${d.target}: target-changed`, target: d.target })));
  }
}

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 * @param {ManifestEntry[]} manifest
 * @param {Set<string>} vetoTargets
 */
function promoteNotes(R, ctx, manifest, vetoTargets) {
  /** @type {ManifestEntry[]} */
  const promoted = [];
  /** @type {{ target: string, reason: string }[]} */
  const refused = [];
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
        (e.status === 'new' ? publishNew : replaceFile)(/** @type {string} */ (dest), readFileSync(/** @type {string} */ (src)), tmpDir(R));
        promoted.push(e);
      } catch (err) {
        const error = /** @type {NodeJS.ErrnoException} */ (err);
        reason = error.code === 'EEXIST' ? 'exists' : 'write-failure';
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
      writeReceipt(mf, readJson(mf).filter((/** @type {ManifestEntry} */ x) => x?.target !== e.target));
      console.log(`refused ${e.target}: ${reason}; units re-staged by a later run`);
      appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'apply', severity: 'dropped', message: `refused ${e.target}: ${reason}`, target: e.target })));
      refused.push({ target: e.target, reason });
      continue;
    }
  }
  return { promoted, refused };
}

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 */
function showDrafts(R, ctx) {
  const { has } = ctx;
  reviewDrops(R, ctx);
  const draftsFile = F(R).drafts;
  const drafts = existsSync(draftsFile) ? readJson(draftsFile) : [];
  console.log(`DRAFTS ${drafts.filter((/** @type {DraftEntry} */ d) => !d.skip).length}`);
  if (!existsSync(draftsFile)) return 0;
  writeReceipt(shownFile(R), { targets: drafts.filter((/** @type {DraftEntry} */ d) => !d.skip).map((/** @type {DraftEntry} */ d) => d.target), shownAt: Date.now() });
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
  const skips = drafts.filter((/** @type {DraftEntry} */ d) => d.skip);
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
        { encoding: 'utf8', timeout: gitMs() },
      );
    } catch (e) {
      diffOut = /** @type {{ stdout?: string }} */ (e).stdout || '';
    }
    if (diffOut) {
      process.stdout.write(diffOut.endsWith('\n') ? diffOut : diffOut + '\n');
    }
    if (d.decline_hint) console.log(`decline-hint: ${d.decline_hint}`);
  }
  return 0;
}

const USAGE = 'usage: bank curate apply --run <id> (--show | --yes <numbers|none> [--decline-reasons <json>] [--veto-notes <targets>])';

/**
 * @param {unknown} v
 * @param {number} max
 */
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

/**
 * @param {ApplyRun} R
 * @param {string} draftsFile
 */
function loadDrafts(R, draftsFile) {
  const drafts = existsSync(draftsFile) ? readJson(draftsFile) : [];
  /** @type {DraftEntry[]} */
  const nonSkip = drafts.filter((/** @type {DraftEntry} */ d) => !d.skip);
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

/** @param {Record<string, unknown>} o */
function parseDeclineReasons(o) {
  if (o['decline-reasons'] === undefined) return { userReasons: null };
  try {
    const userReasons = JSON.parse(String(o['decline-reasons']));
    if (!userReasons || typeof userReasons !== 'object' || Array.isArray(userReasons)) {
      throw new Error('not an object');
    }
    return { userReasons: /** @type {Record<string, unknown>} */ (userReasons) };
  } catch {
    console.error('bank: curate apply: --decline-reasons must be a JSON object {"<n>": "<reason>"}');
    return { code: 2 };
  }
}

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 * @param {Record<string, unknown>} o
 * @param {ManifestEntry[]} manifest
 */
function checkVetoes(R, ctx, o, manifest) {
  /** @type {ManifestEntry[]} */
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
    if (ctx.git('log', '--oneline', `${R.startCommit}..HEAD`, '--', rel).trim()) {
      console.error(`bank: curate apply: veto refused: ${rel} changed after run start`);
      return { code: 1 };
    }
  }
  return { found };
}

/**
 * @param {ApplyRun} R
 * @param {Record<string, unknown>} o
 * @param {DraftEntry[]} nonSkip
 */
function checkYes(R, o, nonSkip) {
  if (o.yes === undefined) return { chosen: null };
  const chosen = parseYes(o.yes, nonSkip.length);
  if (!chosen) {
    console.error(`bank: curate apply: --yes needs draft numbers 1..${nonSkip.length} (comma-separated) or none\n${USAGE}`);
    return { code: 2 };
  }
  const shown = existsSync(shownFile(R)) ? readJson(shownFile(R)).targets : null;
  if (shown && JSON.stringify(shown) !== JSON.stringify(nonSkip.map(d => d.target))) {
    console.error('bank: curate apply: drafts changed since --show; rerun --show');
    return { code: 1 };
  }
  return { chosen };
}

/**
 * @param {ApplyRun} R
 * @param {DraftEntry[]} nonSkip
 * @param {Set<number> | null | undefined} chosen
 * @param {Record<string, unknown> | null | undefined} userReasons
 */
function buildPlan(R, nonSkip, chosen, userReasons) {
  const own = ownTargets(R);
  /** @type {{ d: DraftEntry, accept: boolean, reason?: string }[]} */
  const plan = [];
  const noReason = [];
  if (chosen) {
    for (let i = 0; i < nonSkip.length; i++) {
      const d = nonSkip[i];
      const num = i + 1;
      if (chosen.has(num)) {
        if (own.has(d.target)) continue;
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

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 * @param {ManifestEntry[]} found
 */
function applyVetoes(R, ctx, found) {
  /** @type {{ target: string, status: string }[]} */
  const vetoed = [];
  for (const e of found) {
    const rel = join('knowledge', `${e.target}.md`);
    if (R.staged) rmSync(join(noteRoot(R), rel), { force: true });
    else if (e.status === 'new') rmSync(join(BANK, rel), { force: true });
    else ctx.git('checkout', R.startCommit, '--', rel);
    vetoed.push({ target: e.target, status: e.status });
  }
  return vetoed;
}

/**
 * @param {ApplyRun} R
 * @param {WriteEntry[]} writes
 */
function writeDrafts(R, writes) {
  if (!writes.length) return;
  writeReceipt(pendingFile(R), { entries: writes.map(w => { const e = { ...w }; delete e.content; return e; }) });
  try {
    for (const w of writes) {
      try { (w.status === 'new' ? publishNew : replaceFile)(join(BANK, w.target), /** @type {string} */ (w.content), tmpDir(R)); }
      catch (e) {
        if (/** @type {NodeJS.ErrnoException} */ (e).code === 'EEXIST') throw new Error(`draft ${w.target}: target created by another writer after the check; rerun --show`);
        throw e;
      }
    }
  } finally { recoverApply(R); }
}

/**
 * @param {ApplyRun} R
 * @param {{ d: DraftEntry, accept: boolean, reason?: string }[]} plan
 * @param {Map<string, string[]>} lg
 * @param {string} now
 */
function recordDeclines(R, plan, lg, now) {
  /** @type {ApplyLogRow[]} */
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
  if (declinedRows.length) recordDecisions(/** @type {Parameters<typeof recordDecisions>[0]} */ (declinedRows));
  return declined;
}

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 * @param {ManifestEntry[]} manifest
 * @param {{ target: string, status: string }[]} vetoed
 * @param {ApplyLogRow[]} declined
 */
function logApply(R, ctx, manifest, vetoed, declined) {
  const prevVetoed = existsSync(apFile(R)) ? readJson(apFile(R)).vetoed || [] : [];
  const vetoTargets = new Set([...prevVetoed, ...vetoed].map(v => v.target));
  let notes = Array.isArray(manifest) ? manifest : [];
  /** @type {{ target: string, reason: string }[]} */
  let refused = [];
  if (R.staged) ({ promoted: notes, refused } = promoteNotes(R, ctx, manifest, vetoTargets));
  const noteRows = notes
    .filter(e => e?.target && WRITES.includes(e.status) && !vetoTargets.has(e.target))
    .map(e => ({ target: e.target, kind: LAYER.note, status: e.status }));
  mergeApplyLog(R, { applied: noteRows, declined, vetoed, refused });
}

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 */
function applyChosen(R, ctx) {
  const { o } = ctx;
  reviewDrops(R, ctx);
  const draftsFile = F(R).drafts;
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
  const yes = checkYes(R, o, /** @type {DraftEntry[]} */ (nonSkip));
  if (yes.code) return yes.code;
  const now = today();
  const lg = lessonGroups(R);
  const planned = buildPlan(R, /** @type {DraftEntry[]} */ (nonSkip), yes.chosen, reasons.userReasons);
  if (planned.code) return planned.code;
  const writes = /** @type {NonNullable<typeof planned.plan>} */ (planned.plan).filter(p => p.accept).map(({ d }) => draftWrite(R, ctx, d, now));
  const vetoed = applyVetoes(R, ctx, /** @type {ManifestEntry[]} */ (vetoes.found));
  writeDrafts(R, writes);
  const declined = recordDeclines(R, /** @type {NonNullable<typeof planned.plan>} */ (planned.plan), lg, now);
  logApply(R, ctx, manifest, vetoed, declined);
  return 0;
}

/** @param {string} v */
const quoteMatchCommand = v => (v.includes("'") ? `"${v}"` : `'${v}'`);

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 * @param {DraftEntry} d
 * @param {string} now
 */
function draftWrite(R, ctx, d, now) {
  const raw = readFileSync(F(R).draftFile(d.target), 'utf8');
  const dest = join(BANK, d.target);
  const existed = existsSync(dest);
  const old = existed ? readFileSync(dest, 'utf8') : '';
  const kind = layerOf(d.target, R.project);
  const content = setDraftFm(raw, old, kind === LAYER.skill
    ? { name: skillName(d.target), description: quoteDesc(d.description || ''), source: d.quote || '', ...(d.match_command ? { 'match-command': quoteMatchCommand(d.match_command) } : {}) }
    : { source: d.quote || '', summary: d.summary || '' }, now);
  const w = { target: d.target, kind, status: existed ? 'updated' : 'new', sha256: sha256(Buffer.from(content)), appliedAt: Date.now(), content };
  if (d.from) {
    let before = null;
    try { before = ctx.git('show', `${R.startCommit}:${d.from}`); } catch { }
    Object.assign(w, { from: d.from, fromSha: before === null ? null : sha256(Buffer.from(before)) });
  }
  return w;
}

/**
 * @param {ApplyRun} R
 * @param {ApplyCtx} ctx
 */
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
