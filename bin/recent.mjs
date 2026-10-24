import { statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { BANK, git, dirs, mds, load2, project, clip, cap } from './paths.mjs';
import { parse, isCuratedText, curatedTokens } from './frontmatter.mjs';
import { isStub, closedMs, OUTCOME_RE } from './bank.mjs';
const RECENT_MAX = 400, RECENT_GIT = 15, DAY = 864e5;
const logSlug = f => f.replace(/^\d{4}-\d\d-\d\d-\d{4}-/, '').replace(/\.md$/, '');
const hhmm = t => { const d = new Date(t); const z = n => String(n).padStart(2, '0'); return `${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
export function recentData(days, deep = true) {
  const since = Date.now() - days * DAY, byProj = {}, add = (p, e) => (byProj[p] ||= []).push(e);
  const onDisk = new Set();
  for (const p of dirs(join(BANK, 'work'))) for (const f of mds(join(BANK, 'work', p, 'log'))) {
    const file = join(BANK, 'work', p, 'log', f); onDisk.add(`work/${p}/log/${f}`);
    let t = 0, approx = false;
    if (!isStub(f)) t = closedMs(load2(file));
    if (!t) { try { t = statSync(file).mtimeMs; } catch { continue; } approx = true; }
    const ft = load2(file), cur = isCuratedText(ft) ? curatedTokens(parse(ft).fm)[0] : '';
    if (t >= since) add(p, { t, approx, f, stub: isStub(f), state: cur ? 'curated' : 'uncurated', open: file, run: cur });
  }
  const snap = {}; // rel path -> newest snapshot {sha, t}
  const out = git('-C', BANK, 'log', `--since=${new Date(since).toISOString()}`, '--grep=^logs: snapshot', '--name-only', '--format=%x01%h %ct');
  let cur = null;
  for (const l of out.split('\n')) {
    if (l.startsWith('\x01')) { const [sha, ct] = l.slice(1).split(' '); cur = { sha, t: Number(ct) * 1000 }; continue; }
    if (cur && /^work\/[^/]+\/log\/[^/]+\.md$/.test(l) && !onDisk.has(l) && !snap[l]) snap[l] = cur;
  }
  let outcomes = {};
  const anyCur = Object.values(byProj).some(es => es.some(e => e.run));
  if (deep && (Object.keys(snap).length || anyCur)) for (const b of git('-C', BANK, 'log', `--since=${new Date(since).toISOString()}`, '--grep=^curate:', '--format=%x01%B').split('\x01').reverse())
    for (const l of b.split('\n')) { const m = l.match(OUTCOME_RE); if (m) outcomes[basename(m[1])] = m[2].trim(); }
  for (const es of Object.values(byProj)) for (const e of es) if (e.run) e.outcome = outcomes[e.f] || `run ${e.run}`;
  for (const [rel, { sha, t: ct }] of Object.entries(snap)) {
    const [, p, , f] = rel.split('/'); let t = ct, approx = true;
    if (!isStub(f)) { const c = closedMs(git('-C', BANK, 'show', `${sha}:${rel}`)); if (c) { t = c; approx = false; } }
    if (t >= since) add(p, { t, approx, f, stub: isStub(f), state: `snapshot ${sha}`, open: `git -C ${BANK} show ${sha}:${rel}`, outcome: outcomes[f] });
  }
  const me = project(), names = Object.keys(byProj).sort((a, b) => (b === me) - (a === me) || a.localeCompare(b));
  return names.map(p => ({ proj: p, entries: byProj[p].sort((a, b) => b.t - a.t) }));
}
export function recentLine(days = 2) {
  const head = `recent (${days}d): `; let stubs = 0, s = '', dropped = 0, full = true;
  for (const { proj, entries } of recentData(days, false)) {
    stubs += entries.filter(e => e.stub).length;
    const sl = entries.filter(e => !e.stub).map(e => logSlug(e.f)), shown = sl.slice(0, 5);
    shown.forEach((x, i) => {
      const piece = `${i ? ', ' : (s ? '; ' : '') + proj + ': '}${x}`;
      if (!full || head.length + s.length + piece.length > RECENT_MAX - 60) { full = false; dropped++; } else s += piece;
    });
    if (sl.length > 5) { if (full) s += `, +${sl.length - 5}`; else dropped += sl.length - 5; }
  }
  if (!s) return '';
  return `${head}${s}${dropped ? `; +${dropped} more` : ''}${stubs ? `; +${stubs} stubs` : ''} (bank recent)`;
}
export function recent(days) {
  const L = [`recent (${days}d; ~ = approx time):`];
  for (const { proj, entries } of recentData(days)) {
    L.push(`${proj}:`);
    const st = entries.filter(e => e.stub);
    for (const e of entries.filter(e => !e.stub)) {
      L.push(`  ${e.approx ? '~' : ''}${hhmm(e.t)} ${logSlug(e.f)}  [${e.state}]  ${e.open}`);
      if (e.outcome) L.push(`    curated: ${clip(e.outcome, 200)}`);
    }
    if (st.length) L.push(`  stubs (pointer): ${st.length}, newest ${st[0].open}`);
  }
  if (L.length === 1) L.push('no sessions logged');
  if (git('rev-parse', '--git-dir')) {
    const c = git('log', `--since=${days} days ago`, `-n${RECENT_GIT}`, '--format=%h %s').split('\n').filter(Boolean);
    if (c.length) L.push(`repo commits (${project()}, last ${days}d):`, ...c.map(x => '  ' + clip(x, 100)));
  }
  console.log(cap(L.join('\n')));
}

