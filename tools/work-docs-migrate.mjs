#!/usr/bin/env node
// Classifies every entry of bank work/<p>/docs/ into a manifest (src, class, dest, citers, reason). Read-only except manifest.tsv.
// Usage: node tools/work-docs-migrate.mjs --project <p> --repo <checkout> [--repo-docs yes|no] [--apply]  (repo-docs default: yes when <checkout>/docs exists)
// --apply moves every non-`?` row of the existing manifest.tsv, rewrites citers (mtimes kept), appends work/<p>/RENAMES.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK } from '../bin/infra/roots.mjs';
import { today, sessionDir } from '../bin/infra/time.mjs';

const USAGE = 'node tools/work-docs-migrate.mjs --project <p> --repo <checkout> [--repo-docs yes|no] [--apply]';
const TYPE_RE = /-(plan|proposal|spec|report|design|eval|audit)$/;
const PROPOSAL_TYPES = ['proposal', 'design', 'spec'];
const WORK_DIR = 'work-docs-cleanup';
const REPO_SCAN = ['docs', 'protocol', 'agent-skills', 'agents'], BANK_SCAN = ['knowledge', 'rules', 'skills'];
const REPO_REWRITE = [...REPO_SCAN, 'eval'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'graphify-out']);

const stemOf = name => name.split('.')[0].replace(TYPE_RE, '');
const typeOf = name => name.split('.')[0].match(TYPE_RE)?.[1] || 'other';
const dateOf = name => name.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';

const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// True when text cites file: bare basename not inside a longer name (`x-plan.md.txt`, `y-x-plan.md`); a `work/<p>/docs/<rel>` path ends in the basename, so it matches too.
export function citedIn(text, file) {
  if (!text.includes(file)) return false;
  return new RegExp(`(?<![\\w.-])${esc(file)}(?![\\w-])(?!\\.\\w)`).test(text);
}

// log-name citers -> folder: earliest named log, else null
function sessionOf(logCiters) {
  const named = logCiters.filter(l => !/-stub-/.test(l)).sort();
  if (!named.length) return null;
  const m = named[0].match(/^(\d{4}-\d{2}-\d{2})-\d{4}-(.+?)(?:\.md)?$/);
  return m ? sessionDir(m[1], m[2]) : null;
}

export function classify(file, facts) {
  const { repoCiters = 0, durableCiters = 0, itemCiters = [], planOwners = [], logCiters = [], repoDocs = true, project = '', isDir = false, companion = null } = facts;
  const type = facts.type || typeOf(file), slash = isDir ? '/' : '';
  const into = (id, reason) => ({ class: id, dest: `${id.split(':')[1]}/${file}${slash}`, reason });
  if (PROPOSAL_TYPES.includes(type) || repoCiters > 0 || durableCiters > 0) {
    const dest = `docs/${PROPOSAL_TYPES.includes(type) ? 'proposals' : 'reports'}/${file}${slash}`;
    const reason = PROPOSAL_TYPES.includes(type) ? `type ${type}` : repoCiters > 0 ? 'cited from repo' : 'cited from bank knowledge/rules/skills';
    return repoDocs ? { class: `repo:${dest}`, dest, reason } : { class: `bank:docs/${project}/${dest.slice(5)}`, dest: `docs/${project}/${dest.slice(5)}`, reason };
  }
  if (planOwners.length === 1) return into(`item:${planOwners[0]}`, 'Plan: owner');
  if (itemCiters.length === 1) return into(`item:${itemCiters[0]}`, 'one citing item');
  if (itemCiters.length > 1) return { class: '?', dest: '', reason: `${itemCiters.length} citing items, no single Plan: owner` };
  if (logCiters.length) {
    const s = sessionOf(logCiters);
    if (s) return into(`session:${s}`, 'earliest named citing log');
    const d = dateOf(file), own = d && sessionDir(d, stemOf(file).slice(d.length + 1));
    if (!own) return { class: '?', dest: '', reason: 'stub logs only and the doc name has no leading date and slug' };
    return into(`session:${own}`, 'stub logs only: doc slug');
  }
  if (companion) {
    const dir = path.posix.dirname(companion.dest), dest = dir === '.' ? file : `${dir}/${file}`;
    const c = companion.class, cls = /^(repo|bank):/.test(c) ? `${c.split(':')[0]}:${dest}` : c;
    return { class: cls, dest, reason: 'companion of a classified doc' };
  }
  return { class: '?', dest: '', reason: 'no citer' };
}

function walk(dir, out = []) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.isFile()) out.push(p);
  }
  return out;
}
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const corpus = files => files.map(f => ({ name: path.basename(f), text: read(f) }));

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error('bad arg ' + a + '\n' + USAGE);
    if (a === '--apply') { o.apply = true; continue; }
    o[a.slice(2)] = argv[++i];
  }
  if (!o.project || !o.repo) throw new Error(USAGE);
  if (o['repo-docs'] && !['yes', 'no'].includes(o['repo-docs'])) throw new Error(USAGE);
  return o;
}

export function buildManifest({ bank, project, repo, repoDocs }) {
  const docs = path.join(bank, 'work', project, 'docs');
  const units = fs.readdirSync(docs, { withFileTypes: true })
    .filter(e => !e.name.startsWith('.') && e.name !== WORK_DIR && (e.isFile() || e.isDirectory()))
    .map(e => ({ name: e.name, isDir: e.isDirectory() }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const bd = path.join(bank, 'work', project, 'backlog');
  const items = [...walk(bd)].filter(f => f.endsWith('.md') && !f.endsWith('README.md')).map(f => {
    const rel = path.relative(bd, f), base = path.basename(f, '.md');
    const id = rel.startsWith('done' + path.sep) ? base.replace(/-\d{4}-\d{2}-\d{2}$/, '') : base;
    return { id, text: read(f) };
  });
  const logs = corpus(walk(path.join(bank, 'work', project, 'log')));
  const repoC = corpus(REPO_SCAN.flatMap(d => walk(path.join(repo, d))));
  const bankC = corpus(BANK_SCAN.flatMap(d => walk(path.join(bank, d))));

  const factsOf = u => {
    const planRe = text => text.split('\n').filter(l => /^Plan:/.test(l)).some(l => citedIn(l, u.name));
    const itemHits = items.filter(i => citedIn(i.text, u.name));
    return {
      type: typeOf(u.name), isDir: u.isDir, repoDocs, project,
      repoCiters: repoC.filter(c => citedIn(c.text, u.name)).length,
      durableCiters: bankC.filter(c => citedIn(c.text, u.name)).length,
      itemCiters: [...new Set(itemHits.map(i => i.id))],
      planOwners: [...new Set(items.filter(i => planRe(i.text)).map(i => i.id))],
      logCiters: logs.filter(l => citedIn(l.text, u.name)).map(l => l.name),
    };
  };
  const rows = units.map(u => { const f = factsOf(u); return { u, f, r: classify(u.name, f) }; });
  // rule 5: a non-md entry with no class of its own follows the md doc whose date-slug stem prefixes its name (longest stem)
  const docsOk = rows.filter(x => x.u.name.endsWith('.md') && x.r.class !== '?');
  for (const x of rows) {
    if (x.r.class !== '?' || x.u.name.endsWith('.md')) continue;
    const cands = docsOk.filter(d => x.u.name.startsWith(stemOf(d.u.name) + '-') || x.u.name.startsWith(stemOf(d.u.name) + '.'));
    cands.sort((a, b) => stemOf(b.u.name).length - stemOf(a.u.name).length);
    if (cands[0]) x.r = classify(x.u.name, { ...x.f, companion: cands[0].r });
  }
  const cite = f => [f.itemCiters.length && `items:${f.itemCiters.join('+')}`, f.logCiters.length && `logs:${f.logCiters.length}`, f.repoCiters && `repo:${f.repoCiters}`, f.durableCiters && `bank:${f.durableCiters}`].filter(Boolean).join(' ');
  return ['src\tclass\tdest\tciters\treason',
    ...rows.map(x => [x.u.name, x.r.class, x.r.dest, cite(x.f), x.r.reason].join('\t'))];
}

// Where a manifest row lands: item/session folders sit under work/<p>/docs/, `bank:` dests are bank-relative, `repo:` dests are repo-relative.
function placeOf(row, { bank, repo, project }) {
  const kind = row.class.split(':')[0], dest = row.dest.replace(/\/$/, '');
  const from = path.join(bank, 'work', project, 'docs', row.src);
  if (kind === 'repo') return { from, to: path.join(repo, dest), shown: `repo:${dest}`, cited: dest, dropsPrefix: true };
  if (kind === 'bank') return { from, to: path.join(bank, dest), shown: dest, cited: dest, dropsPrefix: true };
  return { from, to: path.join(bank, 'work', project, 'docs', dest), shown: `work/${project}/docs/${dest}`, cited: dest, dropsPrefix: false };
}

// Rewrites old -> new in one text. A match is `work/<p>/docs/<old>` or a bare <old> bounded as in citedIn; a bare match preceded by `/` is already a path in the new place, so a rerun changes nothing.
function rewriteText(text, moves, project) {
  let out = text;
  for (const m of moves) {
    if (!out.includes(m.src)) continue;
    const re = new RegExp(`(?:(?<![\\w.-])(work/${esc(project)}/docs/)|(?<![\\w./-]))${esc(m.src)}(?![\\w-])(?!\\.\\w)`, 'g');
    out = out.replace(re, (_, prefix) => (prefix && !m.dropsPrefix ? prefix : '') + m.cited);
  }
  return out;
}

function rewriteFile(f, moves, project) {
  let buf; try { buf = fs.readFileSync(f); } catch { return; }
  if (buf.includes(0)) return;
  const text = buf.toString('utf8'), next = rewriteText(text, moves, project);
  if (next === text) return;
  const st = fs.statSync(f);
  fs.writeFileSync(f, next);
  fs.utimesSync(f, st.atime, st.mtime);
}

// Moves manifest rows; a row whose dest exists is skipped (done earlier, or a conflict: never overwritten). Returns counts.
export function applyManifest({ bank, project, repo }) {
  const docs = path.join(bank, 'work', project, 'docs');
  const lines = fs.readFileSync(path.join(docs, WORK_DIR, 'manifest.tsv'), 'utf8').split('\n').slice(1).filter(Boolean);
  const rows = lines.map(l => { const [src, cls, dest] = l.split('\t'); return { src, class: cls, dest }; });
  const n = { moved: 0, skipped: 0, unresolved: 0 }, moves = [], renames = [];
  for (const row of rows) {
    if (row.class === '?') { n.unresolved++; continue; }
    const p = placeOf(row, { bank, repo, project });
    if (!fs.existsSync(p.from)) { n.skipped++; if (fs.existsSync(p.to)) moves.push({ src: row.src, cited: p.cited, dropsPrefix: p.dropsPrefix }); continue; } // done earlier: finish its citer rewrite, no RENAMES line
    if (fs.existsSync(p.to)) { n.skipped++; continue; } // conflict: never overwrite
    fs.mkdirSync(path.dirname(p.to), { recursive: true });
    if (row.class.startsWith('repo:')) { fs.cpSync(p.from, p.to, { recursive: true }); fs.rmSync(p.from, { recursive: true }); } else fs.renameSync(p.from, p.to);
    moves.push({ src: row.src, cited: p.cited, dropsPrefix: p.dropsPrefix });
    renames.push(`work/${project}/docs/${row.src} -> ${p.shown} (${today()})`);
    n.moved++;
  }
  if (moves.length) {
    const wp = path.join(bank, 'work', project);
    const files = [...['log', 'backlog'].flatMap(d => walk(path.join(wp, d))), ...walk(docs).filter(f => !f.startsWith(path.join(docs, WORK_DIR) + path.sep)),
      ...BANK_SCAN.flatMap(d => walk(path.join(bank, d))), path.join(bank, 'curate', 'decisions.jsonl'),
      ...REPO_REWRITE.flatMap(d => walk(path.join(repo, d)))];
    for (const f of files) rewriteFile(f, moves, project);
    if (renames.length) fs.appendFileSync(path.join(wp, 'RENAMES.md'), renames.join('\n') + '\n');
  }
  return n;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const o = parseArgs(process.argv.slice(2));
    const repo = path.resolve(o.repo);
    if (o.apply) {
      const n = applyManifest({ bank: BANK, project: o.project, repo });
      console.log(`moved ${n.moved}, skipped ${n.skipped}, unresolved ${n.unresolved}`);
      process.exit(0);
    }
    const repoDocs = o['repo-docs'] ? o['repo-docs'] === 'yes' : fs.existsSync(path.join(repo, 'docs'));
    const lines = buildManifest({ bank: BANK, project: o.project, repo, repoDocs });
    const out = path.join(BANK, 'work', o.project, 'docs', WORK_DIR, 'manifest.tsv');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, lines.join('\n') + '\n');
    const counts = {};
    for (const l of lines.slice(1)) { const c = l.split('\t')[1].split(':')[0]; counts[c] = (counts[c] || 0) + 1; }
    console.log(`${out}: ${lines.length - 1} rows ${JSON.stringify(counts)}`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
