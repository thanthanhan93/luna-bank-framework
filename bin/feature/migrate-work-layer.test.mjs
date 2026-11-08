import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, run, put } from '../testkit.mjs';
import { today } from '../infra/time.mjs';
import * as mig from './migrate-work-layer.mjs';
const kindFromPrefix = id => mig.kindFromPrefix(id);

const SECTIONS = ['kind-needed', 'handoff-unmapped', 'map-item-missing', 'ticket-resolution-added', 'link-backfill'];
const snap = root => readdirSync(root, { recursive: true }).map(String).sort().map(f => `${f}:${statSync(join(root, f)).mtimeMs}`);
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
