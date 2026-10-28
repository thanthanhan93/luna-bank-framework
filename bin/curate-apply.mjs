// curate apply: inspect and apply rule drafts to the bank.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { setFm } from './frontmatter.mjs';
import { BANK } from './paths.mjs';
import { readJson, writeJson, lessonGroups, groupSrc } from './curate-lib.mjs';

function showDrafts(R, ctx) {
  const { has } = ctx;
  const draftsFile = join(R.dir, 'drafts.json');
  if (!existsSync(draftsFile)) return 0;
  const drafts = readJson(draftsFile);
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

function applyChosen(R, ctx) {
  const { o } = ctx;
  const draftsFile = join(R.dir, 'drafts.json');
  if (!existsSync(draftsFile)) return 0;
  const drafts = readJson(draftsFile);
  const nonSkip = drafts.filter(d => !d.skip);
  for (const d of nonSkip) {
    if (
      !d.target ||
      !d.target.startsWith('rules/') ||
      d.target.split('/').some(s => s === '..')
    ) {
      console.error(
        `bank: curate apply: target path outside rules/ or containing '..': ${d.target}`,
      );
      return 1;
    }
  }
  const chosen = new Set(
    String(o.yes)
      .split(',')
      .map(s => Number(s.trim()))
      .filter(n => Number.isInteger(n) && n >= 1),
  );
  const today = new Date().toISOString().slice(0, 10);
  const applyLog = [];
  const lg = lessonGroups(R);
  const declinedRows = [];
  for (let i = 0; i < nonSkip.length; i++) {
    const d = nonSkip[i];
    const num = i + 1;
    if (chosen.has(num)) {
      const stagedFile = join(R.dir, d.target);
      const raw = readFileSync(stagedFile, 'utf8');
      const dest = join(BANK, d.target);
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
        created: oldCreated || today,
        summary: d.summary || '',
      });
      mkdirSync(join(dest, '..'), { recursive: true });
      writeFileSync(dest, content);
      let outcome = 'written';
      if (d.from && existsSync(join(BANK, d.from))) {
        rmSync(join(BANK, d.from));
        outcome = 'moved';
      }
      applyLog.push({ target: d.target, outcome });
    } else {
      applyLog.push({ target: d.target, outcome: 'declined' });
      declinedRows.push({
        target: d.target,
        kind: (existsSync(join(BANK, d.target)) || Boolean(d.from && existsSync(join(BANK, d.from)))) ? 'edit' : 'new',
        summary: d.summary || '',
        src: d.src || groupSrc(lg, d.target),
        run: R.run,
        date: today,
      });
    }
  }
  if (declinedRows.length) {
    const ledger = join(BANK, 'rules', 'declined.jsonl');
    const seen = new Set();
    if (existsSync(ledger)) {
      for (const l of readFileSync(ledger, 'utf8').split('\n')) {
        if (!l.trim()) continue;
        const row = JSON.parse(l);
        seen.add(`${row.run}\0${row.target}`);
      }
    }
    const fresh = declinedRows.filter(r => !seen.has(`${r.run}\0${r.target}`));
    if (fresh.length) {
      mkdirSync(join(ledger, '..'), { recursive: true });
      appendFileSync(ledger, fresh.map(r => JSON.stringify(r) + '\n').join(''));
    }
  }
  writeJson(join(R.dir, 'apply.json'), applyLog);
  return 0;
}

export function apply(R, ctx) {
  const { o } = ctx;
  if (o.show) {
    return showDrafts(R, ctx);
  }
  if (o.yes !== undefined) {
    return applyChosen(R, ctx);
  }
  return 0;
}
