import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, run, put } from '../testkit.mjs';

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
