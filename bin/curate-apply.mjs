// curate apply: inspect and apply rule drafts to the bank.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { setFm } from './frontmatter.mjs';
import { BANK } from './paths.mjs';
import { readJson, writeJson, one } from './util.mjs';
import { lessonGroups, groupSrc, noteRoot, reportPath, reportSrc, safePath, WRITES } from './curate-lib.mjs';
import { recordDecisions } from './curate-ledger.mjs';
import { today } from './time.mjs';
import { staleLogs, dropUnits } from './curate-stale.mjs';

// Staged runs only: units whose log changed since prep must not be reviewed or stamped.
// show: drop them (and what they sourced) and print it; otherwise refuse when anything went stale since --show.
function reviewStale(R, { show }) {
  if (!R.staged) return true;
  const stale = staleLogs(R);
  if (!stale.size) return true;
  if (!show) {
    console.error('bank: curate apply: units went stale since --show; rerun --show');
    return false;
  }
  const out = dropUnits(R, stale);
  for (const l of out.units) console.log(`dropped stale: ${l}`);
  for (const t of out.notes) console.log(`dropped note: ${t}`);
  for (const t of out.partial) console.log(`kept note ${t}: partly stale`);
  for (const t of out.drafts) console.log(`dropped draft: ${t}`);
  return true;
}

// Drafts of the run, or null when there is nothing to do: a staged run with no drafts.json (e.g. noise-only) still promotes notes and writes apply.json.
function loadDrafts(R) {
  const draftsFile = join(R.dir, 'drafts.json');
  if (!existsSync(draftsFile) && !R.staged) return null;
  return existsSync(draftsFile) ? readJson(draftsFile) : [];
}

function showDrafts(R, ctx) {
  const { has } = ctx;
  reviewStale(R, { show: true });
  const drafts = loadDrafts(R);
  if (!drafts) return 0;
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

// Staged runs: copy each writer note (new|updated, not vetoed) from the stage dir into the bank.
// Refuse a note whose bank target exists (new) or moved since R.startCommit (updated); the refused
// entry's units are dropped without cascade so they are not stamped and a later run re-stages them.
function promoteNotes(R, ctx, manifest, vetoTargets) {
  const promoted = [], refused = [];
  const mf = join(R.dir, 'writer', 'manifest.json');
  for (const e of Array.isArray(manifest) ? manifest : []) {
    if (!e?.target || !WRITES.includes(e.status) || vetoTargets.has(e.target)) continue;
    const rel = reportPath(e);
    const dest = safePath(BANK, rel), src = safePath(noteRoot(R), rel);
    let reason = '';
    if (!dest || !src) reason = 'bad-target';
    else if (existsSync(dest) && existsSync(src) && readFileSync(dest).equals(readFileSync(src))) {
      promoted.push(e); // rerun after a partial failure: already in the bank byte for byte
      continue;
    } else if (e.status === 'new') {
      if (existsSync(dest)) reason = 'exists';
    } else if (!existsSync(dest)) reason = 'target-changed';
    else {
      try { ctx.git('diff', '--quiet', R.startCommit, '--', rel); } catch { reason = 'target-changed'; }
    }
    if (reason) {
      if (src) rmSync(src, { force: true });
      writeJson(mf, readJson(mf).filter(x => x?.target !== e.target));
      // units that also source a note that still promotes stay: only units with no promoted note drop
      const keepSrc = new Set(readJson(mf).flatMap(x => (x && WRITES.includes(x.status) && !vetoTargets.has(x.target) ? reportSrc(x) : [])));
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

function applyChosen(R, ctx) {
  const { o } = ctx;
  if (!reviewStale(R, { show: false })) return 1;
  const drafts = loadDrafts(R);
  if (!drafts) return 0;
  const nonSkip = drafts.filter(d => !d.skip);
  for (const d of nonSkip) {
    if (
      typeof d.target !== 'string' ||
      !d.target.startsWith('rules/') ||
      !safePath(BANK, d.target) ||
      !safePath(R.dir, d.target)
    ) {
      console.error(
        `bank: curate apply: target path outside rules/ or escaping the run or bank dir: ${d.target}`,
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
  // Task 18: note veto. Non-staged: the writer already wrote the notes into knowledge/; a veto undoes
  // that: new -> rm, updated -> restore from R.startCommit. Staged: delete the staged file only.
  const manifestFile = join(R.dir, 'writer', 'manifest.json');
  const manifest = existsSync(manifestFile) ? readJson(manifestFile) : [];
  const vetoed = [];
  if (o['veto-notes'] !== undefined) {
    if (o['veto-notes'] === true) {
      console.error('bank: curate apply: --veto-notes needs a comma-separated list of note targets');
      return 2;
    }
    const byTarget = new Map(
      (Array.isArray(manifest) ? manifest : []).filter(e => e && e.target).map(e => [e.target, e]),
    );
    const found = [];
    for (const t of String(o['veto-notes']).split(',').map(s => s.trim()).filter(Boolean)) {
      const e = byTarget.get(t);
      if (!e || !WRITES.includes(e.status)) {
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
    for (const e of found) {
      const rel = join('knowledge', `${e.target}.md`);
      // staged: the bank holds no run output yet, so a veto only discards the staged file
      if (R.staged) rmSync(join(noteRoot(R), rel), { force: true });
      else if (e.status === 'new') rmSync(join(BANK, rel));
      else ctx.git('checkout', R.startCommit, '--', rel); // non-zero exit throws -> exit 1
      vetoed.push({ target: e.target, status: e.status });
    }
  }
  const chosen = new Set(
    String(o.yes)
      .split(',')
      .map(s => Number(s.trim()))
      .filter(n => Number.isInteger(n) && n >= 1),
  );
  const now = today();
  // Task 18: apply.json pinned shape {"applied": [{"target", "kind", "status"}],
  // "declined": [{"target", "reason"}], "vetoed": [{"target", "status"}]}
  const applyLog = { applied: [], declined: [], vetoed };
  const lg = lessonGroups(R);
  const declinedRows = [];
  for (let i = 0; i < nonSkip.length; i++) {
    const d = nonSkip[i];
    const num = i + 1;
    if (chosen.has(num)) {
      const stagedFile = join(R.dir, d.target);
      const raw = readFileSync(stagedFile, 'utf8');
      const dest = join(BANK, d.target);
      const existed = existsSync(dest);
      // an EDIT keeps the rule's creation date
      const oldCreated = existsSync(dest)
        ? readFileSync(dest, 'utf8').match(
            /^---\n[\s\S]*?^created:[ \t]*(.+?)[ \t]*$/m,
          )?.[1]
        : null;
      // an EDIT appends to the rule's source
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
      const content = setFm(raw, {
        source,
        created: oldCreated || now,
        summary: d.summary || '',
      });
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, content);
      if (d.from && existsSync(join(BANK, d.from))) {
        rmSync(join(BANK, d.from));
      }
      applyLog.applied.push({ target: d.target, kind: 'rule', status: existed ? 'updated' : 'new' });
    } else {
      const ur = userReasons ? String(userReasons[String(num)] ?? '').trim() : '';
      const reason = ur;
      applyLog.declined.push({ target: d.target, reason });
      declinedRows.push({
        layer: 'rule',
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
  if (declinedRows.length) {
    const noReason = declinedRows.filter(r => !r.reason);
    if (noReason.length) {
      console.error(
        `bank: curate apply: declined without a reason (pass --decline-reasons): ${noReason.map(r => r.target).join(', ')}`,
      );
      return 1;
    }
  }
  if (declinedRows.length) recordDecisions(declinedRows); // merge key (R3) makes reruns idempotent
  // Non-staged: the writer already wrote every non-skip manifest note into knowledge/.
  // Staged: promote them from the stage dir. Each entry not vetoed or refused lands in applied
  // so the commit body reports notes from apply.json.
  const vetoTargets = new Set(vetoed.map(v => v.target));
  let notes = Array.isArray(manifest) ? manifest : [];
  if (R.staged) {
    const { promoted, refused } = promoteNotes(R, ctx, manifest, vetoTargets);
    notes = promoted;
    if (refused.length) applyLog.refused = refused;
  }
  for (const e of notes) {
    if (!e?.target || !WRITES.includes(e.status)) continue;
    if (vetoTargets.has(e.target)) continue;
    applyLog.applied.push({ target: e.target, kind: 'note', status: e.status });
  }
  writeJson(join(R.dir, 'apply.json'), applyLog);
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
  return 0;
}
