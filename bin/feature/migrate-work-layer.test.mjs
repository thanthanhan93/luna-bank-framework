import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync, mkdirSync, writeFileSync, readFileSync, realpathSync, utimesSync, chmodSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { tmp, mkbank, run, put, g, mkrepo, mkEnv, runEnv, bin, BASE } from '../testkit.mjs';
import { realOrSelf } from '../infra/fs.mjs';
import { today } from '../infra/time.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { linkText } from '../entity/backlog.mjs';
import * as mig from './migrate-work-layer.mjs';
const kindFromPrefix = id => mig.kindFromPrefix(id);

const SECTIONS = ['kind-needed', 'handoff-unmapped', 'map-item-missing', 'ticket-resolution-added', 'link-backfill'];
// .git is skipped: mkbank's detached git maintenance races the stat.
const snap = root => readdirSync(root, { recursive: true }).map(String).filter(f => !f.startsWith('.git')).sort().map(f => `${f}:${statSync(join(root, f)).mtimeMs}`);
const bodies = out => Object.fromEntries(SECTIONS.map(s => [s, out.split(new RegExp(`^## ${s} \\(\\d+\\)$`, 'm'))[1].split(/^## /m)[0].trim()]));

test('dry-run on an empty fixture bank: header, five sections in order, "none", exit 0, writes nothing', () => {
  const b = mkbank();
  mkdirSync(join(b, 'work/p/backlog'), { recursive: true });
  const before = snap(b);
  const r = run(b, tmp(), 'migrate-work-layer', '--wayfinder', tmp(), '--repos', tmp());
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split('\n')[0], 'migrate-work-layer: dry-run, nothing written');
  assert.deepEqual(r.stdout.match(/^## (\S+) \((\d+)\)$/gm), [...SECTIONS, 'item-edits'].map(s => `## ${s} (0)`));
  for (const body of Object.values(bodies(r.stdout))) assert.equal(body, 'none');
  assert.deepEqual(snap(b), before);
});

test('unknown flag exits 2 and names the usage', () => {
  const r = run(mkbank(), tmp(), 'migrate-work-layer', '--bogus');
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('usage: bank migrate-work-layer'), r.stderr);
});

test('flag missing its value exits 2', () => {
  for (const f of ['--repos', '--wayfinder', '--map-project']) {
    const r = run(mkbank(), tmp(), 'migrate-work-layer', f);
    assert.equal(r.status, 2, f);
    assert.ok(r.stderr.includes('usage: bank migrate-work-layer'), r.stderr);
  }
});

test('no bank exits 2 NO_BANK', () => {
  const r = run(join(tmp(), 'missing'), tmp(), 'migrate-work-layer');
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('no bank at'), r.stderr);
});

test('empty and absent inputs: bank without work/, wayfinder dir missing, empty and CRLF files present', () => {
  const b = mkbank();
  const r = run(b, tmp(), 'migrate-work-layer', '--wayfinder', join(tmp(), 'missing'), '--repos', join(tmp(), 'missing'));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.match(/^## (\S+) \((\d+)\)$/gm), [...SECTIONS, 'item-edits'].map(s => `## ${s} (0)`));
  for (const body of Object.values(bodies(r.stdout))) assert.equal(body, 'none');
  const wf = tmp();
  writeFileSync(join(wf, 'map.md'), '');
  put(b, 'work/p/backlog/stray.txt', '');
  put(b, 'work/p/backlog/x.md', '\r\n');
  const r2 = run(b, tmp(), 'migrate-work-layer', '--wayfinder', wf, '--repos', tmp());
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(r2.stdout.split('\n')[0], 'migrate-work-layer: dry-run, nothing written');
});

const lines = (out, name) => bodies(out)[name].split('\n').filter(Boolean);
const NEEDED = 'kind needed, proposed none (pick one of fix|feat|chore|decision)';

test('kindFromPrefix: exact prefixes only', () => {
  assert.equal(kindFromPrefix('fix-a'), 'fix');
  assert.equal(kindFromPrefix('feat-a'), 'feat');
  assert.equal(kindFromPrefix('chore-a'), 'chore');
  assert.equal(kindFromPrefix('discuss-a'), 'decision');
  for (const id of ['spec-a', 'decision-a', 'plain-slug', 'fixes-a', 'fixture-a', 'fix', 'fix-', '']) assert.equal(kindFromPrefix(id), null, id);
});

test('dry-run kind-needed lists spec-/no-prefix items and skips items with a kind', () => {
  const b = mkbank();
  for (const id of ['fix-a', 'feat-b', 'chore-c', 'discuss-d', 'spec-e', 'plain-f']) put(b, `work/p/backlog/${id}.md`, `# T ${id}\n`);
  put(b, 'work/p/backlog/kinded-g.md', '---\nkind: feat\n---\n# G\n');
  put(b, 'work/p/backlog/h-with-bad-kind.md', '---\nkind: bogus\n---\n# H\n');
  put(b, `work/p/backlog/done/fix-z-${today()}.md`, '# Z\n');
  put(b, 'work/p/backlog/README.md', '# R\n');
  put(b, 'work/p/backlog/stray.txt', 'x');
  mkdirSync(join(b, 'work/p/backlog/sub.md'), { recursive: true });
  const r = run(b, tmp(), 'migrate-work-layer', '--wayfinder', tmp(), '--repos', tmp());
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(lines(r.stdout, 'kind-needed'), ['h-with-bad-kind', 'plain-f', 'spec-e'].map(id => `- p/${id}: ${NEEDED}`));
  assert.match(r.stdout, /^## kind-needed \(3\)$/m);
  assert.ok(r.stdout.includes('plan: kind from prefix: 4 items'), r.stdout);
});

test('kind parsing edge rows', () => {
  const b = mkbank();
  put(b, 'work/p/backlog/crlf-quoted.md', '---\r\nkind: "feat"\r\n---\r\n# T\r\n');
  put(b, 'work/p/backlog/chore-x.md', '# T\n');
  put(b, 'work/p/backlog/fix-empty.md', '');
  put(b, 'work/p/backlog/spec-unicode.md', '# Đổi tên\n');
  const r = run(b, tmp(), 'migrate-work-layer', '--wayfinder', tmp(), '--repos', tmp());
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(lines(r.stdout, 'kind-needed'), [`- p/spec-unicode: ${NEEDED}`]);
  assert.ok(r.stdout.includes('plan: kind from prefix: 2 items'), r.stdout);
});

const dl = (out, name) => name === 'item-edits' ? out.split(/^## item-edits \(\d+\)$/m)[1].split('\n').filter(Boolean) : lines(out, name);
const HO = 'handoff target';
const slurp = (b, rel) => readFileSync(join(b, rel), 'utf8');

test('handoff-unmapped: unlisted doc and open item pointing at a dropped or foreign doc', () => {
  const b = mkbank();
  put(b, 'work/cds-morpheus/handoff/master.md', 'folded text\n');
  put(b, 'work/cds-morpheus/backlog/spec-cds-3730-v2-reps-estimate.md', '# S\n\nHandoff: work/cds-morpheus/handoff/master.md\n');
  put(b, 'work/luna-bank-framework/handoff/main.md', 'dropped\n');
  put(b, 'work/luna-bank-framework/backlog/chore-derive-x.md', '# C\n\nHandoff: work/luna-bank-framework/handoff/main.md\n');
  put(b, 'work/luna-bank-framework/handoff/new-unlisted.md', 'x\n');
  put(b, 'work/p/backlog/empty-handoff.md', '# E\n\nHandoff:\n');
  const doneRel = `work/p/backlog/done/old-${today()}.md`;
  const doneText = '# Old\n\nHandoff: work/p/handoff/gone.md\n';
  put(b, doneRel, doneText);
  for (const id of ['fix-a', 'feat-b', 'chore-c', 'discuss-d']) put(b, `work/p/backlog/${id}.md`, `# T ${id}\n`);
  const r = run(b, tmp(), 'migrate-work-layer', '--wayfinder', tmp(), '--repos', tmp());
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(dl(r.stdout, 'handoff-unmapped'), [
    `- luna-bank-framework/chore-derive-x: ${HO} work/luna-bank-framework/handoff/main.md not folded into this item (pointer kept)`,
    '- work/luna-bank-framework/handoff/new-unlisted.md: doc not in table',
  ].sort());
  assert.ok(r.stdout.includes('plan: handoff docs: 1 fold, 1 drop, 0 move'), r.stdout);
  assert.ok(r.stdout.includes('plan: done items carrying Handoff: 1, left untouched (user to confirm)'), r.stdout);
  const edits = dl(r.stdout, 'item-edits');
  for (const [id, k] of [['fix-a', 'fix'], ['feat-b', 'feat'], ['chore-c', 'chore'], ['discuss-d', 'decision']]) assert.ok(edits.includes(`- p/${id}: kind ${k} from prefix`), edits.join('\n'));
  assert.ok(edits.some(l => l.startsWith('- cds-morpheus/spec-cds-3730-v2-reps-estimate:') && l.includes('strip Handoff') && l.includes('fold work/cds-morpheus/handoff/master.md')), edits.join('\n'));
  assert.ok(edits.includes('- p/empty-handoff: strip Handoff'), edits.join('\n'));
  assert.ok(!edits.some(l => l.includes('chore-derive-x: ') && l.includes('strip')), edits.join('\n'));
  assert.ok(!r.stdout.includes('p/old'), r.stdout);
  assert.equal(slurp(b, doneRel), doneText);
});

test('handoff parsing edge rows', () => {
  const b = mkbank();
  const doc = 'work/x/handoff/a.md';
  put(b, 'work/x/handoff/a.md', '');
  put(b, 'work/x/backlog/crlf.md', `---\r\ntitle: t\r\n---\r\n# C\r\nHandoff: ${doc}\r\n`);
  put(b, 'work/x/backlog/after-todo.md', `# A\n\nIntent: i\n\n- [ ] one\n- [ ] see Handoff: foo\n\nHandoff: work/x/handoff/ünï"q.md\n`);
  put(b, 'work/x/backlog/after-intent.md', '# I\n\nIntent: i\nHandoff: work/x/handoff/b.md\n- [ ] t\n');
  put(b, 'work/x/backlog/todo-only.md', '# T\n\n- [ ] see Handoff: foo\n');
  put(b, 'work/x/backlog/bare.md', 'no frontmatter\nHandoff: work/x/handoff/c.md\n');
  put(b, 'work/hermes-agent/handoff/main.md', 'orient\n');
  const r = run(b, tmp(), 'migrate-work-layer', '--wayfinder', tmp(), '--repos', tmp());
  assert.equal(r.status, 0, r.stderr);
  const un = dl(r.stdout, 'handoff-unmapped');
  const T = p => `- x/${p === 'crlf' ? 'crlf' : p}: ${HO}`;
  assert.ok(un.includes(`${T('crlf')} ${doc} not folded into this item (pointer kept)`), un.join('\n'));
  assert.ok(un.includes(`${T('after-todo')} work/x/handoff/ünï"q.md not folded into this item (pointer kept)`), un.join('\n'));
  assert.ok(un.includes(`${T('after-intent')} work/x/handoff/b.md not folded into this item (pointer kept)`), un.join('\n'));
  assert.ok(un.includes(`${T('bare')} work/x/handoff/c.md not folded into this item (pointer kept)`), un.join('\n'));
  assert.ok(!un.some(l => l.includes('todo-only')), un.join('\n'));
  assert.ok(un.includes(`- ${doc}: doc not in table`), un.join('\n'));
  assert.ok(r.stdout.includes(`plan: move work/hermes-agent/handoff/main.md to work/hermes-agent/docs/${today()}-project-orientation-design.md`), r.stdout);
  assert.ok(r.stdout.includes('plan: handoff docs: 0 fold, 0 drop, 1 move'), r.stdout);
});

// Link fixtures. Expected checkout is realpath'd: worktrees()/rev-parse may report /private/var vs /var on macOS, so compare after realpath on both sides.
const reposWith = (name, branch) => {
  const repo = mkrepo(name);
  g(repo, 'worktree', 'add', '-q', join(tmp(), 'wt'), '-b', branch);
  return { repos: dirname(repo), common: realpathSync(join(repo, '.git')) };
};
const claim = (b, proj, id, text, iso, withItem = true) => {
  if (withItem) put(b, `work/${proj}/backlog/${id}.md`, `# ${id}\n`);
  put(b, `work/${proj}/backlog/${id}.claim`, text);
  if (iso) { const t = new Date(iso); utimesSync(join(b, `work/${proj}/backlog/${id}.claim`), t, t); }
};
const realLines = (out, common) => lines(out, 'link-backfill').map(l => l.replace(/checkout (\S+),/, (_, c) => `checkout ${realOrSelf(c)},`)).map(l => l.replaceAll(common, '<common>'));

test('link-backfill: resolves from git worktree list, lists the rest', () => {
  const { repos, common } = reposWith('px', 'feat-s');
  const b = mkbank();
  claim(b, 'px', 'a', 'feat-s\n', '2026-11-01T00:00:00Z');
  claim(b, 'px', 'b', 'gone-branch\n');
  claim(b, 'px', 'c', `feat-s\ncheckout: ${common}\nlinked: 2026-11-02T00:00:00.000Z\n`);
  claim(b, 'px', 'd', 'feat-s\n', null, false);
  claim(b, 'nope', 'e', 'x\n');
  const r = run(b, tmp(), 'migrate-work-layer', '--wayfinder', tmp(), '--repos', repos);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^## link-backfill \(4\)$/m);
  assert.deepEqual(realLines(r.stdout, common), [
    '- px/a: feat-s -> checkout <common>, linked 2026-11-01T00:00:00.000Z',
    '- nope/e: unresolved: repo missing: ' + join(repos, 'nope'),
    '- px/b: unresolved: no worktree on branch gone-branch',
    '- px/d: unresolved: no open item',
  ]);
  assert.ok(!lines(r.stdout, 'link-backfill').some(l => l.includes('px/c')), r.stdout);
});

test('link parsing edge rows', () => {
  const { repos, common } = reposWith('px', 'feat-s');
  const b = mkbank();
  const iso = '2026-11-01T00:00:00.000Z';
  claim(b, 'px', 'crlf', 'feat-s\r\n', iso);
  claim(b, 'px', 'empty', '', iso);
  claim(b, 'px', 'emptyco', `feat-s\ncheckout:\nlinked: 2026-11-03T00:00:00.000Z\n`, iso);
  claim(b, 'px', 'partial', 'feat-s\ncheckout: /kept/as/is\n', iso);
  claim(b, 'px', 'uni', 'ünï"q\n', iso);
  const r = run(b, tmp(), 'migrate-work-layer', '--wayfinder', tmp(), '--repos', repos);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(realLines(r.stdout, common).sort(), [
    '- px/crlf: feat-s -> checkout <common>, linked ' + iso,
    '- px/empty: unresolved: no worktree on branch ?',
    '- px/emptyco: feat-s -> checkout <common>, linked 2026-11-03T00:00:00.000Z',
    '- px/partial: feat-s -> checkout /kept/as/is, linked ' + iso,
    '- px/uni: unresolved: no worktree on branch ünï"q',
  ].sort());
});

test('git runs only in the project repo', () => {
  const { repos } = reposWith('p', 'feat-s');
  const b = mkbank(), home = tmp(), shim = tmp(), log = join(tmp(), 'git.log');
  writeFileSync(log, '');
  writeFileSync(join(shim, 'git'), `#!/bin/sh\necho "$PWD $*" >> "$GIT_LOG"\nexec ${join(bin('git'), 'git')} "$@"\n`);
  chmodSync(join(shim, 'git'), 0o755);
  claim(b, 'p', 'a', 'feat-s\n');
  claim(b, 'p', 'z', 'other\n');
  const env = mkEnv(home, { MEMORY_BANK: b, GIT_LOG: log, BANK_REPOS_DIR: repos }, shim + ':' + BASE);
  const r = runEnv(env, 'migrate-work-layer', '--map-project', 'p', '--wayfinder', tmp());
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^## link-backfill \(2\)$/m);
  const cwds = readFileSync(log, 'utf8').split('\n').filter(Boolean).map(l => l.split(' ')[0]);
  assert.ok(cwds.length > 0);
  for (const c of cwds) { assert.ok(realpathSync(c).startsWith(realpathSync(repos)), c); assert.ok(!realpathSync(c).startsWith(realpathSync(b)), c); }
});

// Wayfinder fixtures: a topic dir holds map.md plus ticket files (and a tickets/ subdir).
const REAL = process.cwd();
const wfBank = () => {
  const b = mkbank();
  put(b, 'work/p/backlog/real-item.md', '# Real\n');
  put(b, `work/p/backlog/done/old-item-${today()}.md`, '# Old\n');
  return b;
};
const wfPut = (wf, rel, text) => { mkdirSync(dirname(join(wf, rel)), { recursive: true }); writeFileSync(join(wf, rel), text); };
const wfRun = (b, wf) => run(b, tmp(), 'migrate-work-layer', '--wayfinder', wf, '--map-project', 'p', '--repos', tmp());
const RES = '# T\n\n## Resolution (closed 2026-11-06)\n\ndone\n';

test('map-item-missing and ticket-resolution-added on fixture maps', () => {
  const b = wfBank(), wf = tmp();
  wfPut(wf, 'ok-open/map.md', '# M\n\n- Item: real-item\n');
  wfPut(wf, 'ok-open/02-a.md', '---\nstatus: resolved\n---\n# T\n');
  wfPut(wf, 'ok-open/03-b.md', '---\nstatus: open\n---\n# T\n');
  wfPut(wf, 'ok-done/map.md', '# M\n\n- Item: old-item\n');
  wfPut(wf, 'no-item/map.md', '# M\n\nno bullets\n');
  wfPut(wf, 'ghost/map.md', '# M\n\n- Backlog item: `feat-ghost-item` (branch x)\n\n## Out of scope\n\n- [x](06-x.md)\n\n## Other\n');
  wfPut(wf, 'ghost/01-r.md', RES);
  wfPut(wf, 'ghost/04-routing.md', '# T\n');
  wfPut(wf, 'ghost/05-draft.md', '# T\n');
  wfPut(wf, 'ghost/06-x.md', '# T\n');
  wfPut(wf, 'gone/map.md', '# M\n\n- Item: missing-one\n');
  wfPut(wf, 'gone/tickets/07-t.md', RES);
  const before = snap(wf);
  const r = wfRun(b, wf);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(lines(r.stdout, 'map-item-missing'), [
    '- ghost: item feat-ghost-item not in open or done backlog (item feat-ghost-item)',
    '- gone: item missing-one not in open or done backlog (item missing-one)',
    '- no-item: no Item line (item -)',
  ]);
  assert.deepEqual(lines(r.stdout, 'ticket-resolution-added'), [
    '- ghost/04-routing.md: needs user decision',
    '- ghost/05-draft.md: needs user decision',
    '- ok-open/02-a.md: needs Resolution (status resolved, no ## Resolution)',
  ]);
  assert.deepEqual(snap(wf), before);
});

test('map parsing edge rows', () => {
  const b = wfBank(), wf = tmp();
  wfPut(wf, 'crlf/map.md', '---\r\ntitle: m\r\n---\r\n# M\r\n- Item: real-item\r\n');
  wfPut(wf, 'crlf/01-c.md', '---\r\nstatus: closed\r\n---\r\n# T\r\n');
  wfPut(wf, 'ticks/map.md', '# M\n- Item: `real-item`\n- Item: real-item trailing\n');
  wfPut(wf, 'empty/map.md', '');
  wfPut(wf, 'bản-đồ/map.md', '# Đổi\n- Item: old-item\n');
  wfPut(wf, 'bản-đồ/01-bare.md', 'no frontmatter\n');
  wfPut(wf, 'bản-đồ/02-res.md', '---\nstatus: superseded\n---\n# T\n\n## Resolution\n');
  wfPut(wf, 'nomap/01-x.md', '# T\n');
  const r = wfRun(b, wf);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(lines(r.stdout, 'map-item-missing'), ['- empty: no Item line (item -)', '- ticks: no Item line (item -)']);
  assert.deepEqual(lines(r.stdout, 'ticket-resolution-added'), ['- crlf/01-c.md: needs Resolution (status closed, no ## Resolution)']);
  const r2 = wfRun(b, join(tmp(), 'missing'));
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(bodies(r2.stdout)['map-item-missing'], 'none');
  assert.equal(bodies(r2.stdout)['ticket-resolution-added'], 'none');
});

test('legacy and missing Item cases on a fixture wayfinder dir (no text of the real maps pinned)', () => {
  const b = wfBank(), wf = tmp();
  wfPut(wf, 'reserved-shape/map.md', '# M\n\n- Backlog item: `feat-extract-graph-on-worktree-create` (branch x)\n');
  wfPut(wf, 'reserved-shape/04-routing.md', '# T\n');
  wfPut(wf, 'reserved-shape/05-draft.md', '# T\n');
  const wfBefore = snap(wf), bankBefore = snap(b);
  const r = wfRun(b, wf);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(lines(r.stdout, 'map-item-missing'), ['- reserved-shape: item feat-extract-graph-on-worktree-create not in open or done backlog (item feat-extract-graph-on-worktree-create)']);
  assert.deepEqual(lines(r.stdout, 'ticket-resolution-added'), ['- reserved-shape/04-routing.md: needs user decision', '- reserved-shape/05-draft.md: needs user decision']);
  assert.deepEqual(snap(wf), wfBefore);
  assert.deepEqual(snap(b), bankBefore);
});

test('default --wayfinder is this repo docs/wayfinder: exit 0, five section headers', () => {
  const b = mkbank();
  mkdirSync(join(b, 'work/p/backlog'), { recursive: true });
  const r = run(b, tmp(), 'migrate-work-layer', '--map-project', 'p', '--repos', tmp());
  assert.equal(r.status, 0, r.stderr);
  const heads = r.stdout.match(/^## (\S+) \(\d+\)$/gm).map(h => h.replace(/ \(\d+\)$/, ''));
  assert.deepEqual(heads, [...SECTIONS, 'item-edits'].map(s => `## ${s}`));
  assert.equal(g(REAL, 'status', '--porcelain', 'docs/wayfinder').trim(), '');
});

// Task 6: --apply. Fixture banks only; the dry-run and apply both go through run() (child process, MEMORY_BANK = fixture).
const full = root => readdirSync(root, { recursive: true }).map(String).filter(f => !f.startsWith('.git')).sort().map(f => { const p = join(root, f), s = statSync(p); return `${f}:${s.mtimeMs}:${s.isFile() ? createHash('sha1').update(readFileSync(p)).digest('hex') : 'dir'}`; });
const HERMES = 'orient ünï\n';
const richBank = () => {
  const { repos, common } = reposWith('px', 'feat-s');
  const b = mkbank();
  put(b, 'work/p/backlog/fix-a.md', '# T fix-a\n\nHandoff:\n');
  for (const id of ['feat-b', 'chore-c', 'discuss-d', 'spec-e']) put(b, `work/p/backlog/${id}.md`, `# T ${id}\n`);
  put(b, 'work/p/backlog/real-parent.md', '# P\n');
  put(b, 'work/p/backlog/feat-child.md', '# C\r\n\r\nSlice: real-parent\r\n- [ ] Slice: x\r\n');
  put(b, 'work/p/backlog/feat-pathslice.md', '# S\n\nSlice: docs/x.md\n');
  put(b, `work/p/backlog/done/old-${today()}.md`, '# Old\n\nHandoff: work/p/handoff/gone.md\n');
  put(b, 'work/p/log/2026-11-01-0100-a.md', 'log\n');
  put(b, 'work/cds-morpheus/handoff/master.md', 'folded text\n---\nmore\n');
  put(b, 'work/cds-morpheus/backlog/spec-cds-3730-v2-reps-estimate.md', '# S\n\n- [ ] t\n\nHandoff: work/cds-morpheus/handoff/master.md\n');
  put(b, 'work/luna-bank-framework/handoff/main.md', 'dropped\n');
  put(b, 'work/luna-bank-framework/handoff/fix-paths-inject-routes-1106.md', 'dropped too\n');
  put(b, 'work/hermes-agent/handoff/main.md', HERMES);
  claim(b, 'px', 'a', 'feat-s\n', '2026-11-01T00:00:00Z');
  claim(b, 'px', 'b', 'gone-branch\n');
  claim(b, 'px', 'c', `feat-s\ncheckout: ${common}\nlinked: 2026-11-02T00:00:00.000Z\n`);
  return { b, repos, common };
};
const mig6 = (b, repos, ...extra) => run(b, tmp(), 'migrate-work-layer', '--wayfinder', tmp(), '--map-project', 'p', '--repos', repos, ...extra);

test('dry-run writes nothing: full-bank snapshot and repo snapshot identical', () => {
  const { b, repos } = richBank();
  const before = full(b), repoBefore = g(REAL, 'status', '--porcelain');
  const r = mig6(b, repos);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split('\n')[0], 'migrate-work-layer: dry-run, nothing written');
  assert.deepEqual(full(b), before);
  assert.equal(g(REAL, 'status', '--porcelain'), repoBefore);
});

test('--apply on the fixture bank writes only what the plan lists, then a second apply writes nothing', () => {
  const { b, repos, common } = richBank();
  const keep = ['work/p/backlog/spec-e.md', `work/p/backlog/done/old-${today()}.md`, 'work/p/log/2026-11-01-0100-a.md', 'work/px/backlog/b.claim', 'work/px/backlog/c.claim'];
  const kept = Object.fromEntries(keep.map(k => [k, slurp(b, k)]));
  const r = mig6(b, repos, '--apply');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split('\n')[0], 'migrate-work-layer: apply');
  const fixA = slurp(b, 'work/p/backlog/fix-a.md');
  assert.ok(fixA.includes('kind: fix') && !fixA.includes('Handoff:'), fixA);
  assert.equal(slurp(b, 'work/p/backlog/feat-pathslice.md'), '---\nkind: feat\n---\n# S\n\nSlice: docs/x.md\n');
  assert.ok(slurp(b, 'work/p/backlog/discuss-d.md').includes('kind: decision'));
  for (const k of keep) assert.equal(slurp(b, k), kept[k], k);
  assert.equal(slurp(b, 'work/p/backlog/feat-child.md'), '---\r\nkind: feat\r\n---\r\n# C\r\n\r\nParent: real-parent\r\n- [ ] Slice: x\r\n');
  const spec = slurp(b, 'work/cds-morpheus/backlog/spec-cds-3730-v2-reps-estimate.md');
  assert.ok(spec.includes('## Notes\n\nfolded text\n---\nmore\n') && !spec.includes('Handoff:'), spec);
  for (const gone of ['work/cds-morpheus/handoff/master.md', 'work/luna-bank-framework/handoff/main.md', 'work/luna-bank-framework/handoff/fix-paths-inject-routes-1106.md', 'work/hermes-agent/handoff/main.md']) assert.ok(!existsSync(join(b, gone)), gone);
  assert.equal(slurp(b, `work/hermes-agent/docs/${today()}-project-orientation-design.md`), HERMES);
  const co = r.stdout.match(/^- px\/a: feat-s -> checkout (\S+), linked/m)[1];
  assert.equal(realOrSelf(co), common);
  assert.equal(slurp(b, 'work/px/backlog/a.claim'), linkText('feat-s', co, '2026-11-01T00:00:00.000Z'));
  assert.match(r.stdout, /^written: \d+ files$/m);
  const after = full(b);
  const r2 = mig6(b, repos, '--apply');
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /^written: 0 files$/m);
  assert.deepEqual(full(b), after);
});

test('rewriteItem edge rows', () => {
  const rw = mig.rewriteItem;
  assert.equal(rw('# T\n\n## Notes\n\nold\n', { notes: ['new\n'] }), '# T\n\n## Notes\n\nold\n\nnew\n');
  assert.equal(rw('# T\n\n## Notes\n\nold\n\n## Other\n\nx\n', { notes: ['new'] }), '# T\n\n## Notes\n\nold\n\nnew\n\n## Other\n\nx\n');
  assert.equal(rw('# T\n', { notes: ['n'] }), '# T\n\n## Notes\n\nn\n');
  assert.equal(rw('', { kind: 'fix' }), '---\nkind: fix\n---\n');
  assert.equal(rw('# T\n', { kind: 'chore' }), '---\nkind: chore\n---\n# T\n');
  assert.equal(rw('---\nkind: "feat"\n---\n# T\n', { kind: 'fix' }), '---\nkind: "feat"\n---\n# T\n');
  assert.equal(rw('---\r\ntitle: t\r\n---\r\n# T\r\nHandoff: x\r\n', { kind: 'feat', stripHandoff: true }), '---\r\ntitle: t\r\nkind: feat\r\n---\r\n# T\r\n');
  assert.equal(rw('# T\n\n- [ ] a\nHandoff: p.md\n', { stripHandoff: true }), '# T\n\n- [ ] a\n');
  assert.equal(rw('# T\n\n- [ ] see Handoff: foo\n', { stripHandoff: true }), '# T\n\n- [ ] see Handoff: foo\n');
  assert.equal(rw('# T\nHandoff: a\n- [ ] t\n', { stripHandoff: true }), '# T\n- [ ] t\n');
  // Slice -> Parent: id value renamed, path value kept (option off), Todo text untouched, CRLF kept
  assert.equal(rw('# T\n\nSlice: real-parent\n- [ ] Slice: x\n', { parent: true }), '# T\n\nParent: real-parent\n- [ ] Slice: x\n');
  assert.equal(rw('# T\n\nSlice: docs/x.md\n', {}), '# T\n\nSlice: docs/x.md\n');
  assert.equal(rw('# T\r\nSlice: a-b\r\n', { parent: true }), '# T\r\nParent: a-b\r\n');
  assert.equal(rw('# Đổi tên\n', { notes: ['ünï'] }), '# Đổi tên\n\n## Notes\n\nünï\n');
  const out = rw('---\ntitle: t\n---\n# T\n', { kind: 'feat', notes: ['a\n---\n---\nb\n'] });
  assert.equal(parse(out).fm.kind, 'feat');
  assert.ok(out.endsWith('## Notes\n\na\n---\n---\nb\n'), out);
});

test('a failed write is reported, run continues, exit 1', () => {
  const b = mkbank();
  put(b, 'work/p/backlog/fix-a.md', '# A\n');
  put(b, 'work/p/backlog/fix-blocked.md', '# B\n');
  mkdirSync(join(b, 'work/p/backlog/fix-blocked.md.migrate-tmp'));
  put(b, 'work/cds-morpheus/handoff/master.md', 'folded\n');
  const specRel = 'work/cds-morpheus/backlog/spec-cds-3730-v2-reps-estimate.md', specText = '# S\n\nHandoff: work/cds-morpheus/handoff/master.md\n';
  put(b, specRel, specText);
  mkdirSync(join(b, specRel + '.migrate-tmp'));
  put(b, 'work/hermes-agent/handoff/main.md', HERMES);
  put(b, 'work/hermes-agent/docs', 'i am a file');
  const r = mig6(b, tmp(), '--apply');
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stderr.includes(join(b, 'work/p/backlog/fix-blocked.md')), r.stderr);
  assert.ok(r.stderr.includes(join(b, specRel)), r.stderr);
  assert.ok(r.stderr.includes(join(b, 'work/hermes-agent/docs')), r.stderr);
  assert.match(r.stdout, /^errors: /m);
  assert.ok(slurp(b, 'work/p/backlog/fix-a.md').includes('kind: fix'));
  assert.equal(slurp(b, 'work/p/backlog/fix-blocked.md'), '# B\n');
  assert.equal(slurp(b, specRel), specText);
  assert.equal(slurp(b, 'work/cds-morpheus/handoff/master.md'), 'folded\n');
  assert.equal(slurp(b, 'work/hermes-agent/handoff/main.md'), HERMES);
});

test('read-errors: an unreadable item is listed, dry-run exits 0 with the rest intact, --apply skips it and exits 1', { skip: process.getuid?.() === 0 }, () => {
  const b = mkbank();
  put(b, 'work/p/backlog/fix-a.md', '# A\n');
  put(b, 'work/p/backlog/fix-locked.md', '# L\n');
  const locked = join(b, 'work/p/backlog/fix-locked.md');
  chmodSync(locked, 0);
  try {
    const r = mig6(b, tmp());
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^## read-errors \(1\)$/m);
    assert.ok(r.stdout.split('## read-errors')[1].includes(`- ${locked}: `), r.stdout);
    assert.ok(r.stderr.includes(locked), r.stderr);
    assert.match(r.stdout, /^- p\/fix-a: kind fix from prefix$/m);
    const a = mig6(b, tmp(), '--apply');
    assert.equal(a.status, 1, a.stderr);
    assert.match(a.stdout, /^errors: .*fix-locked\.md: skipped, read failed/m);
    assert.ok(slurp(b, 'work/p/backlog/fix-a.md').includes('kind: fix'));
  } finally { chmodSync(locked, 0o644); }
});

test('read-errors: absent optional dirs and a clean bank print no read-errors section', () => {
  const b = mkbank();
  put(b, 'work/p/backlog/fix-a.md', '# A\n');
  const r = mig6(b, tmp());
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!r.stdout.includes('read-errors'), r.stdout);
});
