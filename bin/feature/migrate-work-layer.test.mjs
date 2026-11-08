import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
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
