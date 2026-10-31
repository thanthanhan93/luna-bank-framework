// Recent activity summary (logs, git) for session start and `bank recent`. Used by: bin/bank.mjs `recent`, bin/context.mjs.
import { statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { BANK, git, dirs, mds, load2, project, clip, cap } from './paths.mjs';
import { parse, isCuratedText, curatedTokens } from './frontmatter.mjs';
import { isStub, closedMs, stubTranscript, OUTCOME_RE } from './logs.mjs';
import { optTag } from './tokens.mjs';
const RECENT_MAX = 400, RECENT_GIT = 15, DAY = 864e5;
const logSlug = f => f.replace(/^\d{4}-\d\d-\d\d-\d{4}-/, '').replace(/\.md$/, '');
const hhmm = t => { const d = new Date(t); const z = n => String(n).padStart(2, '0'); return `${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
export function recentData(days, deep = true, stat = statSync) { // stat injectable for tests
  const since = Date.now() - days * DAY, byProj = {}, add = (p, e) => (byProj[p] ||= []).push(e);
  for (const p of dirs(join(BANK, 'work'))) for (const f of mds(join(BANK, 'work', p, 'log'))) {
    const file = join(BANK, 'work', p, 'log', f);
    let t = 0, approx = false, st;
    if (!isStub(f)) t = closedMs(load2(file));
    if (deep || !t) try { st = stat(file); } catch { /* stat failed: keep the entry (closed time known), no size tag */ } // hook path (deep=false) stats only when the time needs mtime
    if (!t) { if (!st) continue; t = st.mtimeMs; approx = true; }
    const ft = load2(file), cur = isCuratedText(ft) ? curatedTokens(parse(ft).fm)[0] : '';
    if (t >= since) add(p, { t, approx, bytes: st?.size, f, stub: isStub(f), state: cur ? 'curated' : 'uncurated', open: file, run: cur, raw: deep && isStub(f) ? ft : '' }); // raw: stub text for the transcript size (deep only, no second read); pruned to the newest stub below
  }
  let outcomes = {};
  const anyCur = Object.values(byProj).some(es => es.some(e => e.run));
  if (deep && anyCur) for (const b of git('-C', BANK, 'log', `--since=${new Date(since).toISOString()}`, '--grep=^curate:', '--format=%x01%B').split('\x01').reverse())
    for (const l of b.split('\n')) { const m = l.match(OUTCOME_RE); if (m) outcomes[basename(m[1])] = m[2].trim(); }
  for (const es of Object.values(byProj)) for (const e of es) if (e.run) e.outcome = outcomes[e.f] || `run ${e.run}`;
  const me = project(), names = Object.keys(byProj).sort((a, b) => (b === me) - (a === me) || a.localeCompare(b));
  const res = names.map(p => ({ proj: p, entries: byProj[p].sort((a, b) => b.t - a.t) }));
  if (deep) for (const { entries } of res) { // newest stub's raw transcript size in bytes; all file I/O stays here, recent() formats the tags
    const s = entries.find(e => e.stub), tr = s && stubTranscript(s.raw);
    for (const e of entries) if (e !== s) e.raw = ''; // only the newest stub keeps its text
    if (tr) try { s.trBytes = stat(tr).size; } catch { /* missing transcript: no tag */ }
  }
  return res;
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
      L.push(`  ${e.approx ? '~' : ''}${hhmm(e.t)} ${logSlug(e.f)}  [${e.state}]  ${e.open}${optTag(e.bytes)}`);
      if (e.outcome) L.push(`    curated: ${clip(e.outcome, 200)}`);
    }
    if (st.length) L.push(`  stubs (pointer): ${st.length}, newest ${st[0].open}${optTag(st[0].trBytes)}`);
  }
  if (L.length === 1) L.push('no sessions logged');
  if (git('rev-parse', '--git-dir')) {
    const c = git('log', `--since=${days} days ago`, `-n${RECENT_GIT}`, '--format=%h %s').split('\n').filter(Boolean);
    if (c.length) L.push(`repo commits (${project()}, last ${days}d):`, ...c.map(x => '  ' + clip(x, 100)));
  }
  console.log(cap(L.join('\n')));
}

