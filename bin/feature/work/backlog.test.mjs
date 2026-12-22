import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, unlinkSync, realpathSync, mkdirSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { spawnProc } from '../../testkit/proc.mjs';
import { SCRIPT, tmp, mkput, g, mkrepo, BASE, runEnv, spawnBank, waitUntil } from '../../testkit.mjs';
import { today as localToday } from '../../infra/time.mjs';
const SHARED_BANK = tmp('bl-bank-');
process.env.MEMORY_BANK = SHARED_BANK;
const ORCA_STUB = tmp('bl-orca-');
writeFileSync(join(ORCA_STUB, 'orca'), '#!/bin/sh\nexit 1\n');
chmodSync(join(ORCA_STUB, 'orca'), 0o755);
process.env.PATH = `${ORCA_STUB}:${process.env.PATH}`;
const { backlogMain } = await import('./backlog.mjs');
const backlogEntity = await import('../../entity/backlog.mjs');
const { writeRoleEntry, roleMissLogPath } = await import('../../entity/role-map.mjs');
const { itemRel, bdirRel, backlogOf } = backlogEntity;

async function bl(/** @type {string} */ cwd, /** @type {string[]} */ ...args) {
  const origCwd = process.cwd();
  const origLog = console.log, origErr = console.error, origWrite = process.stdout.write;
  let stdout = '', stderr = '';
  console.log = (...a) => { stdout += a.map(String).join(' ') + '\n'; };
  console.error = (...a) => { stderr += a.map(String).join(' ') + '\n'; };
  process.stdout.write = /** @type {typeof process.stdout.write} */ ((chunk, enc, cb) => {
    if (typeof chunk !== 'string') return origWrite.call(process.stdout, chunk, /** @type {any} */ (enc), /** @type {any} */ (cb));
    stdout += chunk;
    if (typeof enc === 'function') /** @type {(err?: Error) => void} */ (enc)(); else cb?.();
    return true;
  });
  process.chdir(cwd);
  try {
    const status = await backlogMain(args);
    return { status: status ?? 0, stdout, stderr };
  } finally {
    process.chdir(origCwd);
    console.log = origLog;
    console.error = origErr;
    process.stdout.write = origWrite;
  }
}


const put = mkput(0);
const setPrefix = (/** @type {string} */ bank, /** @type {string} */ proj, prefix = 'TT') => put(bank, `knowledge/${proj}/overview.md`, `---\nsource: test\ncreated: 2026-11-01\nsummary: x\n---\n## Aliases\nKey prefix: ${prefix}\n`);
const stripTouched = (/** @type {string} */ s) => s.replace(/^touched: .*\r?\n/m, '');

test('palette exhaustion rejects a new group without changing parent or creating a child', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blexhaust'), proj = 'blexhaust';
  setPrefix(bank, proj, 'BE');
  for (const [i, color] of backlogEntity.COLORS.entries()) {
    put(bank, `work/${proj}/backlog/p${i}.md`, `---\ncolor: ${color}\n---\n# Parent\n`);
    put(bank, `work/${proj}/backlog/c${i}.md`, `# Child\nParent: p${i}\n`);
  }
  const parent = join(bank, 'work', proj, 'backlog', 'new-parent.md');
  put(bank, `work/${proj}/backlog/new-parent.md`, '# New parent\n');
  const result = await bl(repo, 'add', 'New child', '--kind', 'feat', '--id', 'new-child', '--parent', 'new-parent', '--project', proj);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /palette exhausted/);
  assert.equal(readFileSync(parent, 'utf8'), '# New parent\n');
  assert.equal(existsSync(join(bank, 'work', proj, 'backlog', 'new-child.md')), false);
});

test('a done parent with an open child keeps its color in use for a new group', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bldoneheld'), proj = 'bldoneheld';
  setPrefix(bank, proj, 'BD');
  const colors = backlogEntity.COLORS, last = colors[colors.length - 1];
  for (const [i, color] of colors.slice(0, -1).entries()) {
    put(bank, `work/${proj}/backlog/p${i}.md`, `---\ncolor: ${color}\n---\n# Parent\n`);
    put(bank, `work/${proj}/backlog/c${i}.md`, `# Child\nParent: p${i}\n`);
  }
  put(bank, `work/${proj}/backlog/done/closed-2026-01-01.md`, `---\ncolor: ${last}\n---\n# Closed parent\n`);
  put(bank, `work/${proj}/backlog/open-child.md`, '# Child\nParent: closed\n');
  put(bank, `work/${proj}/backlog/new-parent.md`, '# New parent\n');
  const result = await bl(repo, 'add', 'New child', '--kind', 'feat', '--id', 'new-child', '--parent', 'new-parent', '--project', proj);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /palette exhausted/);
  assert.equal(readFileSync(join(bank, 'work', proj, 'backlog/new-parent.md'), 'utf8'), '# New parent\n');
});

test('migration handles open and done parents across projects and is idempotent', async () => {
  const repo = mkrepo('blmigrate'), bank = tmp('migration-bank-');
  for (const proj of ['blmigrate', 'other-project']) {
    put(bank, `work/${proj}/backlog/active.md`, '---\nkind: feat\nsource: retained\n---\n# Active\n');
    put(bank, `work/${proj}/backlog/done/closed-2026-01-01.md`, '---\nkind: feat\n---\n# Closed\n');
    put(bank, `work/${proj}/backlog/child.md`, '# Child\nParent: closed\n');
    put(bank, `work/${proj}/backlog/done/old-2026-01-01.md`, '# Old\nParent: active\n');
  }
  const run = () => execFileSync(process.execPath, [SCRIPT, 'backlog', 'migrate-colors'], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  const result = run();
  assert.match(result, /blmigrate\/closed:/);
  for (const proj of ['blmigrate', 'other-project']) {
    const active = readFileSync(join(bank, 'work', proj, 'backlog/active.md'), 'utf8');
    const closed = readFileSync(join(bank, 'work', proj, 'backlog/done/closed-2026-01-01.md'), 'utf8');
    assert.match(active, /^source: retained$/m);
    assert.match(active, /^color: [a-z]+$/m);
    assert.match(closed, /^color: [a-z]+$/m);
  }
  assert.equal(run(), '');
});

test('migration assigns closed groups when the open palette is full', async () => {
  const repo = mkrepo('blclosedpalette'), bank = tmp('closed-palette-'), proj = 'blclosedpalette';
  for (const [i, color] of backlogEntity.COLORS.entries()) {
    put(bank, `work/${proj}/backlog/p${i}.md`, `---\ncolor: ${color}\n---\n# Parent\n`);
    put(bank, `work/${proj}/backlog/c${i}.md`, `# Child\nParent: p${i}\n`);
  }
  put(bank, `work/${proj}/backlog/done/closed-2026-01-01.md`, '# Closed\n');
  put(bank, `work/${proj}/backlog/done/child-2026-01-01.md`, '# Child\nParent: closed\n');
  execFileSync(process.execPath, [SCRIPT, 'backlog', 'migrate-colors'], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.match(readFileSync(join(bank, 'work', proj, 'backlog/done/closed-2026-01-01.md'), 'utf8'), /^color: /m);
});

const snapshot = (/** @type {string} */ root) => {
  /** @type {Record<string, string>} */
  const out = {};
  const walk = (/** @type {string} */ d) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : (out[join(d, e.name).slice(root.length)] = readFileSync(join(d, e.name), 'utf8')); };
  walk(root);
  return out;
};
const migrate = (/** @type {string} */ repo, /** @type {string} */ bank) => spawnSync(process.execPath, [SCRIPT, 'backlog', 'migrate-colors'], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });

test('migration rejects colliding colors of active parent groups, names them, and writes nothing in any project', async () => {
  const repo = mkrepo('blmigconflict'), bank = tmp('migration-conflict-');
  put(bank, 'work/aaa-clean/backlog/parent.md', '# Uncolored parent\n');
  put(bank, 'work/aaa-clean/backlog/child.md', '# Child\nParent: parent\n');
  put(bank, 'work/bbb-clash/backlog/one.md', '---\ncolor: teal\n---\n# One\n');
  put(bank, 'work/bbb-clash/backlog/one-child.md', '# Child\nParent: one\n');
  put(bank, 'work/bbb-clash/backlog/done/two-2026-01-01.md', '---\ncolor: teal\n---\n# Two\n');
  put(bank, 'work/bbb-clash/backlog/two-child.md', '# Child\nParent: two\n');
  put(bank, 'work/bbb-clash/backlog/fresh.md', '# Uncolored parent\n');
  put(bank, 'work/bbb-clash/backlog/fresh-child.md', '# Child\nParent: fresh\n');
  const before = snapshot(join(bank, 'work'));
  const result = migrate(repo, bank);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /bbb-clash.*teal.*\bone\b.*\btwo\b/);
  assert.deepEqual(snapshot(join(bank, 'work')), before);
});

test('migration stopped by a later project error writes nothing in earlier projects', async () => {
  const repo = mkrepo('blmigpartial'), bank = tmp('migration-partial-');
  put(bank, 'work/aaa-clean/backlog/parent.md', '# Uncolored parent\n');
  put(bank, 'work/aaa-clean/backlog/child.md', '# Child\nParent: parent\n');
  put(bank, 'work/zzz-broken/backlog/orphan.md', '# Child\nParent: missing\n');
  const before = snapshot(join(bank, 'work'));
  const result = migrate(repo, bank);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /zzz-broken/);
  assert.match(result.stderr, /\bmissing\b/);
  assert.deepEqual(snapshot(join(bank, 'work')), before);
});

test('migration with the palette exhausted by active groups exits 2, names the project, and writes nothing', async () => {
  const repo = mkrepo('blmigexhaust'), bank = tmp('migration-exhaust-'), proj = 'blmigexhaust';
  for (const [i, color] of backlogEntity.COLORS.entries()) {
    put(bank, `work/${proj}/backlog/p${i}.md`, `---\ncolor: ${color}\n---\n# Parent\n`);
    put(bank, `work/${proj}/backlog/c${i}.md`, `# Child\nParent: p${i}\n`);
  }
  put(bank, `work/${proj}/backlog/fresh.md`, '# Uncolored parent\n');
  put(bank, `work/${proj}/backlog/fresh-child.md`, '# Child\nParent: fresh\n');
  const before = snapshot(join(bank, 'work'));
  const result = migrate(repo, bank);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, new RegExp(`palette exhausted in ${proj}`));
  assert.deepEqual(snapshot(join(bank, 'work')), before);
});

test('migration colors every open and done record of a repeated parent id, keeps existing colors, and reruns as a no-op', async () => {
  const repo = mkrepo('blmigrepeat'), bank = tmp('migration-repeat-'), proj = 'blmigrepeat';
  const file = (/** @type {string} */ rel) => join(bank, 'work', proj, 'backlog', rel);
  const colorIn = (/** @type {string} */ rel) => readFileSync(file(rel), 'utf8').match(/^color: (\S+)$/m)?.[1];
  put(bank, `work/${proj}/backlog/reused.md`, '# Reused open\n');
  put(bank, `work/${proj}/backlog/done/reused-2026-01-01.md`, '# Reused done\n');
  put(bank, `work/${proj}/backlog/done/reused-2025-06-01.md`, '---\ncolor: violet\n---\n# Reused older\n');
  put(bank, `work/${proj}/backlog/reused-child.md`, '# Child\nParent: reused\n');
  put(bank, `work/${proj}/backlog/kept.md`, '---\ncolor: rose\n---\n# Kept open\n');
  put(bank, `work/${proj}/backlog/done/kept-2026-02-02.md`, '# Kept done\n');
  put(bank, `work/${proj}/backlog/done/kept-child-2026-02-02.md`, '# Child\nParent: kept\n');
  const first = migrate(repo, bank);
  assert.equal(first.status, 0, first.stderr);
  assert.match(colorIn('reused.md') || '', /^[a-z]+$/);
  assert.equal(colorIn('done/reused-2026-01-01.md'), colorIn('reused.md'));
  assert.equal(colorIn('done/reused-2025-06-01.md'), 'violet');
  assert.equal(colorIn('kept.md'), 'rose');
  assert.equal(colorIn('done/kept-2026-02-02.md'), 'rose');
  const before = snapshot(join(bank, 'work'));
  const rerun = migrate(repo, bank);
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.equal(rerun.stdout, '');
  assert.deepEqual(snapshot(join(bank, 'work')), before);
});

test('a parent closed between color planning and writing gets its color on the done record', () => {
  const bank = SHARED_BANK, proj = 'blcloserace';
  put(bank, `work/${proj}/backlog/parent.md`, '# Parent\n');
  put(bank, `work/${proj}/backlog/child.md`, '# Child\nParent: parent\n');
  const { assignments, errors } = backlogEntity.planParentColors(proj, null, bank);
  assert.deepEqual(errors, []);
  assert.equal(backlogEntity.closeItem(proj, 'parent', { date: '2026-03-03', evidence: 'test', force: true }).ok, true);
  backlogEntity.writeParentColors(proj, assignments, bank);
  assert.match(readFileSync(join(bank, 'work', proj, 'backlog/done/parent-2026-03-03.md'), 'utf8'), /^color: [a-z]+$/m);
});

test('migration lets closed groups share a color', async () => {
  const repo = mkrepo('blmigclosed'), bank = tmp('migration-closed-'), proj = 'blmigclosed';
  for (const id of ['one', 'two']) {
    put(bank, `work/${proj}/backlog/done/${id}-2026-01-01.md`, '---\ncolor: teal\n---\n# Closed\n');
    put(bank, `work/${proj}/backlog/done/${id}-child-2026-01-01.md`, `# Child\nParent: ${id}\n`);
  }
  const result = migrate(repo, bank);
  assert.equal(result.status, 0, result.stderr);
});

test('adding a child rejects reopening a closed group with a conflicting permanent color', async () => {
  const repo = mkrepo('blclash'), proj = 'blclash';
  setPrefix(SHARED_BANK, proj, 'BX');
  put(SHARED_BANK, `work/${proj}/backlog/active.md`, '---\ncolor: teal\n---\n# Active\n');
  put(SHARED_BANK, `work/${proj}/backlog/active-child.md`, '# Child\nParent: active\n');
  const file = join(SHARED_BANK, 'work', proj, 'backlog/done/closed-2026-01-01.md');
  put(SHARED_BANK, `work/${proj}/backlog/done/closed-2026-01-01.md`, '---\ncolor: teal\n---\n# Closed\n');
  const before = readFileSync(file, 'utf8');
  const result = await bl(repo, 'add', 'New child', '--kind', 'feat', '--id', 'new-child', '--parent', 'closed', '--project', proj);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /color.*(?:conflict|clash)/i);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(existsSync(join(SHARED_BANK, 'work', proj, 'backlog/new-child.md')), false);
});

test('concurrent reopening of conflicting closed groups admits only one', async () => {
  const repo = mkrepo('blcolorrace'), bank = tmp('color-race-'), proj = 'blcolorrace';
  setPrefix(bank, proj, 'BR');
  for (const id of ['one', 'two']) put(bank, `work/${proj}/backlog/done/${id}-2026-01-01.md`, `---\ncolor: teal\n---\n# ${id}\n`);
  const run = (/** @type {string} */ id) => spawnProc(process.execPath, [SCRIPT, 'backlog', 'add', id, '--kind', 'feat', '--id', `child-${id}`, '--parent', id, '--project', proj], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank } }).done.then(r => r.code);
  const results = await Promise.all(['one', 'two'].map(run));
  assert.deepEqual(results.sort(), [0, 2]);
  assert.equal(['one', 'two'].filter(id => existsSync(join(bank, 'work', proj, 'backlog', `child-${id}.md`))).length, 1);
});

test('tags can be added and removed on done items by key', async () => {
  const repo = mkrepo('bldonetics'), proj = 'bldonetics';
  const file = join(SHARED_BANK, 'work', proj, 'backlog/done/item-2026-01-01.md');
  put(SHARED_BANK, `work/${proj}/backlog/done/item-2026-01-01.md`, '---\nkey: BT-1\ncolor: teal\n---\n# Item\n');
  assert.equal((await bl(repo, 'tag', 'add', 'BT-1', 'review', '--project', proj)).status, 0);
  assert.match(readFileSync(file, 'utf8'), /^tags: review$/m);
  assert.equal((await bl(repo, 'tag', 'rm', 'item', 'review', '--project', proj)).status, 0);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /^tags:/m);
});

test('tagging by key changes only the matched archived item when an open item and other archives share its id', async () => {
  const repo = mkrepo('bltagident'), proj = 'bltagident', dir = join(SHARED_BANK, 'work', proj, 'backlog');
  put(SHARED_BANK, `work/${proj}/backlog/item.md`, '---\nkey: BI-3\n---\n# Open item\n');
  put(SHARED_BANK, `work/${proj}/backlog/done/item-2026-01-01.md`, '---\nkey: BI-1\n---\n# First archive\n');
  put(SHARED_BANK, `work/${proj}/backlog/done/item-2026-02-01.md`, '---\nkey: BI-2\n---\n# Second archive\n');
  const files = ['item.md', 'done/item-2026-01-01.md', 'done/item-2026-02-01.md'];
  const tagsByFile = () => Object.fromEntries(files.map(f => [f, readFileSync(join(dir, f), 'utf8').match(/^tags: (.*)$/m)?.[1] || '']));
  assert.equal((await bl(repo, 'tag', 'add', 'BI-1', 'first', '--project', proj)).status, 0);
  assert.deepEqual(tagsByFile(), { 'item.md': '', 'done/item-2026-01-01.md': 'first', 'done/item-2026-02-01.md': '' });
  assert.equal((await bl(repo, 'tag', 'add', 'bi-2', 'second', '--project', proj)).status, 0);
  assert.equal((await bl(repo, 'tag', 'add', 'item', 'open', '--project', proj)).status, 0);
  assert.deepEqual(tagsByFile(), { 'item.md': 'open', 'done/item-2026-01-01.md': 'first', 'done/item-2026-02-01.md': 'second' });
  assert.equal((await bl(repo, 'tag', 'rm', 'BI-1', 'first', '--project', proj)).status, 0);
  assert.deepEqual(tagsByFile(), { 'item.md': 'open', 'done/item-2026-01-01.md': '', 'done/item-2026-02-01.md': 'second' });
});

test('tagging by id with several archives and no open item changes only the latest archive', async () => {
  const repo = mkrepo('bltaglatest'), proj = 'bltaglatest', dir = join(SHARED_BANK, 'work', proj, 'backlog', 'done');
  put(SHARED_BANK, `work/${proj}/backlog/done/item-2026-01-01.md`, '# Old\n');
  put(SHARED_BANK, `work/${proj}/backlog/done/item-2026-03-01.md`, '# Latest\n');
  put(SHARED_BANK, `work/${proj}/backlog/done/item-x-2026-04-01.md`, '# Other id\n');
  assert.equal((await bl(repo, 'tag', 'add', 'item', 'late', '--project', proj)).status, 0);
  assert.equal(readFileSync(join(dir, 'item-2026-01-01.md'), 'utf8'), '# Old\n');
  assert.equal(readFileSync(join(dir, 'item-x-2026-04-01.md'), 'utf8'), '# Other id\n');
  assert.match(readFileSync(join(dir, 'item-2026-03-01.md'), 'utf8'), /^tags: late$/m);
});

test('tagging an unknown key or id exits 2 and changes no item', async () => {
  const repo = mkrepo('bltagunknown'), proj = 'bltagunknown';
  put(SHARED_BANK, `work/${proj}/backlog/item.md`, '---\nkey: BU-1\n---\n# Item\n');
  put(SHARED_BANK, `work/${proj}/backlog/done/old-2026-01-01.md`, '---\nkey: BU-2\n---\n# Old\n');
  const before = snapshot(join(SHARED_BANK, 'work', proj));
  for (const ref of ['BU-9', 'no-such-item']) {
    const r = await bl(repo, 'tag', 'add', ref, 'x', '--project', proj);
    assert.equal(r.status, 2);
    assert.match(r.stderr, new RegExp(`^unknown item ${ref}; run backlog list`));
  }
  assert.deepEqual(snapshot(join(SHARED_BANK, 'work', proj)), before);
});

test('tags require explicit valid slugs and preserve unrelated fields', async () => {
  const repo = mkrepo('bltags'), proj = 'bltags';
  const file = join(SHARED_BANK, 'work', proj, 'backlog', 'item.md');
  put(SHARED_BANK, `work/${proj}/backlog/item.md`, '---\nkind: feat\ncolor: teal\n---\n# Item\n');
  assert.equal((await bl(repo, 'tag', 'add', 'item', 'bad-Tag', '--project', proj)).status, 2);
  assert.equal((await bl(repo, 'tag', 'add', 'item', 'design-review', '--project', proj)).status, 0);
  assert.equal((await bl(repo, 'tag', 'add', 'item', 'design-review', '--project', proj)).status, 0);
  assert.match(readFileSync(file, 'utf8'), /^tags: design-review$/m);
  const absent = await bl(repo, 'tag', 'rm', 'item', 'absent', '--project', proj);
  assert.match(absent.stdout, /not present/);
  assert.equal((await bl(repo, 'tag', 'rm', 'item', 'design-review', '--project', proj)).status, 0);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /^tags:/m);
  assert.match(readFileSync(file, 'utf8'), /^color: teal$/m);
});

test('adding a child assigns its parent a persistent color', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blcolors'), proj = 'blcolors';
  setPrefix(bank, proj, 'BC');
  const parent = join(bank, 'work', proj, 'backlog', 'parent.md');
  put(bank, `work/${proj}/backlog/parent.md`, '---\nkind: feat\n---\n# Parent\n');
  const first = await bl(repo, 'add', 'First', '--kind', 'feat', '--parent', 'parent', '--project', proj);
  assert.equal(first.status, 0, first.stderr);
  const before = readFileSync(parent, 'utf8');
  assert.match(before, /^color: [a-z]+$/m);
  const second = await bl(repo, 'add', 'Second', '--kind', 'feat', '--parent', 'parent', '--project', proj);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(readFileSync(parent, 'utf8'), before);
});

test('backlog add: without --intent creates triage; with --intent creates ready (no assignee required); --waits-on creates todo', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blint'), f = join(bank, 'work/blint/backlog/gate.md');
  setPrefix(bank, 'blint', 'BI');
  for (const extra of [['--intent', ''], ['--intent', '  '], ['--intent']]) {
    const r = await bl(repo, 'add', '--kind', 'fix', 'Gate', ...extra, '--project', 'blint');
    assert.equal(r.status, 2); assert.match(r.stderr, /^bank: backlog add: --intent needs/); assert.equal(r.stderr.trim().split('\n').length, 1);
    assert.equal(existsSync(f), false);
  }
  const tri = await bl(repo, 'add', '--kind', 'fix', 'Gate', '--id', 'gate', '--project', 'blint');
  assert.equal(tri.status, 0); assert.equal(tri.stdout.trim(), 'gate');
  const triTxt = readFileSync(f, 'utf8');
  assert.match(triTxt, /^status: triage$/m);
  assert.doesNotMatch(triTxt, /^Intent:/m);

  const rdyNoAssignee = await bl(repo, 'add', '--kind', 'feat', 'Ready Plain', '--id', 'ready-plain', '--intent', 'rdy plain done', '--project', 'blint');
  assert.equal(rdyNoAssignee.status, 0, rdyNoAssignee.stderr);
  const rdyPlainTxt = readFileSync(join(bank, 'work/blint/backlog/ready-plain.md'), 'utf8');
  assert.match(rdyPlainTxt, /^status: ready$/m);
  assert.doesNotMatch(rdyPlainTxt, /^assignee:/m);

  const rdy = await bl(repo, 'add', '--kind', 'feat', 'Ready Task', '--id', 'ready-task', '--intent', 'rdy done', '--assignee', 'antigravity', '--project', 'blint');
  assert.equal(rdy.status, 0);
  const rdyTxt = readFileSync(join(bank, 'work/blint/backlog/ready-task.md'), 'utf8');
  assert.match(rdyTxt, /^status: ready\nassignee: antigravity$/m);

  const td = await bl(repo, 'add', '--kind', 'feat', 'Todo Task', '--id', 'todo-task', '--intent', 'td done', '--waits-on', 'gate', '--project', 'blint');
  assert.equal(td.status, 0);
  assert.match(readFileSync(join(bank, 'work/blint/backlog/todo-task.md'), 'utf8'), /^status: todo\nwaits-on: gate$/m);
  const tdCond = await bl(repo, 'add', '--kind', 'feat', 'Cond Task', '--id', 'cond-task', '--intent', 'cond done', '--waits-on', 'CI is green', '--assignee', 'claude', '--project', 'blint');
  assert.equal(tdCond.status, 0);
  assert.match(readFileSync(join(bank, 'work/blint/backlog/cond-task.md'), 'utf8'), /^status: todo\nassignee: claude\nwaits-on: CI is green$/m);

  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Bad Wait', '--waits-on', 'gate', '--project', 'blint')).status, 2);
  put(bank, 'work/blint/backlog/done/finished-2026-11-01.md', '# F\n');
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Wait Done', '--intent', 'x', '--waits-on', 'finished', '--project', 'blint')).status, 2);

  const ok = await bl(repo, 'add', '--kind', 'fix', 'Other', '--id', 'fix-gate2', '--intent', 'gate rejects empty intent', '--project', 'blint');
  assert.equal(ok.status, 0); assert.equal(ok.stdout.trim(), 'fix-gate2');
  assert.match(readFileSync(join(bank, 'work/blint/backlog/fix-gate2.md'), 'utf8'), /^Intent: gate rejects empty intent$/m);
});

test('backlog done: prints one log reminder after the done line', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blrem');
  setPrefix(bank, 'blrem', 'BR');
  assert.equal((await bl(repo, 'add', '--kind', 'fix', 'Rem', '--id', 'rem', '--intent', 'x done')).stdout.trim(), 'rem');
  const today = localToday();
  const dn = await bl(repo, 'done', 'rem');
  const sameDay = localToday() === today;
  assert.equal(dn.status, 0);
  const lines = dn.stdout.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^done rem -> done\//);
  assert.equal(lines[1], 'reminder: update the session log in place; run log-close <logfile> if the user says the session is finished');
  put(bank, 'work/blrem/backlog/rem.md', '# Rem\n');
  const dn2 = await bl(repo, 'done', 'rem');
  if (sameDay && localToday() === today) {
    assert.equal(dn2.status, 2); assert.match(dn2.stderr, /already marked done/); assert.doesNotMatch(dn2.stdout, /reminder:/);
  }
});

test('backlog done: a parent with an open child refuses and lists it; --force closes; a parent whose children are all done closes', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blpar');
  setPrefix(bank, 'blpar', 'BP');
  await bl(repo, 'add', 'Goal', '--kind', 'feat', '--id', 'goal', '--intent', 'goal done', '--project', 'blpar');
  await bl(repo, 'add', 'Kid One', '--kind', 'feat', '--id', 'kid-one', '--parent', 'goal', '--intent', 'k1 done', '--project', 'blpar');
  await bl(repo, 'add', 'Kid Two', '--kind', 'feat', '--id', 'kid-two', '--parent', 'goal', '--intent', 'k2 done', '--project', 'blpar');
  const refused = await bl(repo, 'done', 'goal', '--evidence', 'ok', '--project', 'blpar');
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /^goal has open children: kid-one, kid-two; close them first or --force$/m);
  assert.equal(existsSync(join(bank, 'work/blpar/backlog/goal.md')), true);
  assert.equal((await bl(repo, 'done', 'kid-one', '--evidence', 'ok', '--project', 'blpar')).status, 0);
  const refused2 = await bl(repo, 'done', 'goal', '--evidence', 'ok', '--project', 'blpar');
  assert.equal(refused2.status, 1);
  assert.match(refused2.stdout, /^goal has open children: kid-two; close them first or --force$/m);
  const forced = await bl(repo, 'done', 'goal', '--force', '--project', 'blpar');
  assert.equal(forced.status, 0, forced.stdout + forced.stderr);
  assert.equal(existsSync(join(bank, 'work/blpar/backlog/done', `goal-${localToday()}.md`)), true);

  await bl(repo, 'add', 'Goal Two', '--kind', 'feat', '--id', 'goal-two', '--intent', 'g2 done', '--project', 'blpar');
  await bl(repo, 'add', 'Kid Three', '--kind', 'feat', '--id', 'kid-three', '--parent', 'goal-two', '--intent', 'k3 done', '--project', 'blpar');
  assert.equal((await bl(repo, 'done', 'kid-three', '--evidence', 'ok', '--project', 'blpar')).status, 0);
  const ok = await bl(repo, 'done', 'goal-two', '--evidence', 'ok', '--project', 'blpar');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
});

test('backlog rename: removed verb exits 2 with usage; item, claim and logs untouched', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blren'), bd = join(bank, 'work/blren/backlog');
  put(bank, 'work/blren/backlog/old-topic.md', '# Old topic\nIntent: x done\nTodo:\n');
  put(bank, 'work/blren/backlog/old-topic.claim', 'other-branch\ncheckout: /nonexistent\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/blren/log/2026-11-14-1000-s.md', '# L\nOpen:\n- thing (backlog old-topic)\n');
  const r = await bl(repo, 'rename', 'old-topic', 'new-topic');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: bank backlog <list\|show\|add\|tag\|migrate-colors\|status\|assign\|comment\|todo\|claim\|start\|done\|release\|drop\|backfill-keys\|sync>/);
  assert.equal(r.stdout, '');
  assert.equal(existsSync(join(bd, 'old-topic.md')), true);
  assert.equal(existsSync(join(bd, 'new-topic.md')), false);
  assert.match(readFileSync(join(bank, 'work/blren/log/2026-11-14-1000-s.md'), 'utf8'), /\(backlog old-topic\)/);
});

test('backlog: add, duplicate exit 2, claim, release, drop, done, bad id', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl1');
  setPrefix(bank, 'bl1', 'BL');
  assert.equal((await bl(repo, 'claim', '../x')).status, 2);
  assert.equal((await bl(repo, 'add', '--kind', 'fix', 'Title', '--id', '../x', '--intent', 'x done')).status, 2);
  assert.equal((await bl(repo, 'add', '--kind', 'fix', 'T', '--project', '.', '--intent', 'x done')).status, 2);
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Đồng bộ hoá', '--intent', 'x done')).stdout.trim(), 'bl-1-dong-bo-hoa');
  put(bank, 'work/bl1/backlog/evil.claim', 'gone-branch\n');
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Evil\nTodo:\n- [ ] injected', '--intent', 'x done')).stdout.trim(), 'bl-2-evil-todo-injected');
  assert.doesNotMatch(readFileSync(join(bank, 'work/bl1/backlog/bl-2-evil-todo-injected.md'), 'utf8'), /^- \[ \] injected/m);
  await bl(repo, 'add', '--kind', 'feat', 'Evil', '--id', 'evil', '--intent', 'x done');
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/evil.claim')), false);

  const a = await bl(repo, 'add', '--kind', 'fix', 'Do X', '--id', 'do-x', '--intent', 'x done');
  assert.equal(a.status, 0); assert.equal(a.stdout.trim(), 'do-x');

  const file = join(bank, 'work/bl1/backlog/do-x.md');
  const orig = readFileSync(file, 'utf8');
  assert.doesNotMatch(orig, /^source:/m);
  const a2 = await bl(repo, 'add', '--kind', 'fix', 'Do X', '--id', 'do-x', '--intent', 'x done');
  assert.equal(a2.status, 2); assert.match(a2.stderr, /exists/);
  assert.equal(readFileSync(file, 'utf8'), orig);
  const a3 = await bl(repo, 'add', '--kind', 'fix', 'Do X', '--intent', 'x done');
  assert.equal(a3.status, 0); assert.match(a3.stdout.trim(), /^bl-\d+-do-x$/);

  assert.equal((await bl(repo, 'add', '--kind', 'fix', 'With Source', '--id', 'with-source', '--source', 'work/bl1/log/session.md', '--intent', 'x done')).status, 0);
  const srcFile = readFileSync(join(bank, 'work/bl1/backlog/with-source.md'), 'utf8');
  assert.match(srcFile, /^created: \d{4}-\d{2}-\d{2}\nkind: fix\nstatus: ready\nsource: work\/bl1\/log\/session\.md\n---/m);

  const pagoBank = tmp();
  setPrefix(pagoBank, 'blpago', 'BP');
  const pagoProc = execFileSync('node', [SCRIPT, 'backlog', 'add', '--kind', 'feat', 'Pago Task', '--project', 'blpago', '--intent', 'x done'], {
    env: { ...process.env, MEMORY_BANK: pagoBank, TZ: 'Pacific/Pago_Pago' },
    encoding: 'utf8',
  });
  assert.equal(pagoProc.trim(), 'bp-1-pago-task');
  const pagoExpected = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Pago_Pago' }).format(new Date());
  const pagoContent = readFileSync(join(pagoBank, 'work/blpago/backlog/bp-1-pago-task.md'), 'utf8');
  assert.match(pagoContent, new RegExp(`^created: ${pagoExpected}$`, 'm'));
  assert.equal((await bl(repo, 'add', '--kind', 'fix', 'Src Inject', '--id', 'src-inject', '--source', 'work/bl1/log/session.md\ninjected: true', '--intent', 'x done')).status, 0);
  const injFile = readFileSync(join(bank, 'work/bl1/backlog/src-inject.md'), 'utf8');
  assert.doesNotMatch(injFile, /^injected:/m);
  assert.match(injFile, /^source: work\/bl1\/log\/session\.md injected: true\n---/m);

  const wt = join(tmp(), 'wt'), wt2 = join(tmp(), 'wt2'), br = 'feat', bd = join(bank, 'work/bl1/backlog');
  g(repo, 'worktree', 'add', '-q', wt, '-b', br); g(repo, 'worktree', 'add', '-q', wt2, '-b', 'other');
  const mb = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  const rf = await bl(repo, 'claim', 'do-x');
  assert.equal(rf.status, 1); assert.match(rf.stderr, /do-x.*worktree.*then claim do-x/);
  assert.equal(existsSync(join(bd, 'do-x.claim')), false);
  assert.deepEqual(readdirSync(bd).filter(n => n.startsWith('.tmp-')), []);
  put(bank, 'work/bl1/backlog/do-x.claim', mb + '\n');
  assert.equal((await bl(repo, 'claim', 'do-x')).status, 1);
  unlinkSync(join(bd, 'do-x.claim'));
  const dm = mkrepo('dm'); g(dm, 'checkout', '-q', '--detach');
  assert.equal((await bl(dm, 'claim', 'do-x', '--project', 'bl1')).status, 1);
  assert.equal((await bl(wt, 'claim', 'do-x')).status, 0);
  assert.equal((await bl(wt, 'claim', 'do-x')).status, 0);

  const late = await bl(wt2, 'claim', 'do-x');
  assert.equal(late.status, 1); assert.match(late.stdout, new RegExp(`do-x taken by ${br}`));

  assert.equal((await bl(wt2, 'release', 'do-x')).status, 1);
  assert.equal((await bl(wt2, 'drop', 'do-x')).status, 1);
  assert.equal((await bl(wt2, 'done', 'do-x')).status, 1);
  const dr = await bl(wt2, 'release', 'do-x', '--force');
  assert.equal(dr.status, 0); assert.match(dr.stdout, /released do-x/);
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.claim')), false);
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.md')), true);
  await bl(wt, 'claim', 'do-x');
  assert.equal((await bl(wt2, 'drop', 'do-x')).status, 1);
  const dd = await bl(wt, 'drop', 'do-x');
  assert.equal(dd.status, 0); assert.match(dd.stdout, /dropped do-x/);
  for (const f of ['backlog/do-x.md', 'backlog/do-x.claim']) assert.equal(existsSync(join(bank, 'work/bl1', f)), false);
  put(bank, 'work/bl1/backlog/do-x.md', '# do x\n');

  await bl(wt, 'claim', 'do-x');
  const today = localToday();
  const dn = await bl(wt, 'done', 'do-x');
  const sameDay = localToday() === today;
  assert.equal(dn.status, 0); if (sameDay) assert.match(dn.stdout, new RegExp(`done do-x -> done/do-x-${today}\\.md`));
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.claim')), false);
  if (sameDay) assert.equal(existsSync(join(bank, 'work/bl1/backlog/done', `do-x-${today}.md`)), true);

  await bl(repo, 'add', '--kind', 'fix', 'Sl', '--id', 'sl', '--intent', 'x done'); put(bank, 'work/bl1/backlog/sl.claim', 'feat/x');
  assert.equal((await bl(repo, 'done', 'sl', '--force')).status, 0);

  put(bank, 'work/bl1/backlog/do-x.md', 're-created\n');
  const dn2 = await bl(wt, 'done', 'do-x');
  if (sameDay && localToday() === today) { assert.equal(dn2.status, 2); assert.match(dn2.stderr, /already marked done/); }
});

test('backlog clean: removed verb exits 2 with usage; item and claim files untouched', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blgone');
  put(bank, 'work/blgone/backlog/keep-item.md', '# Keep Item\n');
  put(bank, 'work/blgone/backlog/keep-item.claim', 'br-keep\n');
  const before = readdirSync(join(bank, 'work/blgone/backlog')).sort();
  for (const args of [['clean'], ['clean', '--apply']]) {
    const r = await bl(repo, ...args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /usage: bank backlog <list\|show\|add\|tag\|migrate-colors\|status\|assign\|comment\|todo\|claim\|start\|done\|release\|drop\|backfill-keys\|sync>/);
    assert.equal(r.stdout, '');
  }
  assert.deepEqual(readdirSync(join(bank, 'work/blgone/backlog')).sort(), before);
  assert.equal(readFileSync(join(bank, 'work/blgone/backlog/keep-item.claim'), 'utf8'), 'br-keep\n');
  assert.equal(readFileSync(join(bank, 'work/blgone/backlog/keep-item.md'), 'utf8'), '# Keep Item\n');
});

test('backlog claim: link file has branch, checkout and linked lines; a one-line legacy link is ignored by linkOf', async () => {
  const bank = SHARED_BANK, repo = mkrepo('lk1'), wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-lk');
  put(bank, 'work/lk1/backlog/the-item.md', '# The item\nIntent: x done\nTodo:\n');
  assert.equal((await bl(wt, 'claim', 'the-item', '--project', 'lk1')).status, 0);
  const [l1, l2, l3] = readFileSync(join(bank, 'work/lk1/backlog/the-item.claim'), 'utf8').split('\n');
  assert.equal(l1, 'feat-lk');
  assert.equal(l2, `checkout: ${realpathSync(join(repo, '.git'))}`);
  assert.match(l3, /^linked: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/);
  assert.match((await bl(wt, 'list', '--project', 'lk1')).stdout, /the-item \[drift: in worktree\] feat-lk/);
  assert.match((await bl(wt, 'claim', 'the-item', '--project', 'lk1')).stdout, /claimed the-item by feat-lk/);
  put(bank, 'work/lk1/backlog/old-item.md', '# Old\nIntent: x done\nTodo:\n');
  put(bank, 'work/lk1/backlog/old-item.claim', 'feat-old\n');
  assert.doesNotMatch((await bl(wt, 'list', '--project', 'lk1')).stdout, /old-item.*checkout missing/);
  assert.match((await bl(wt, 'claim', 'old-item', '--project', 'lk1')).stdout, /old-item taken by feat-old/);
  put(bank, 'work/lk1/backlog/miss-item.md', '# Miss\nIntent: x done\nTodo:\n');
  put(bank, 'work/lk1/backlog/miss-item.claim', 'feat-miss\ncheckout: /nonexistent\nlinked: 2026-11-01T00:00:00.000Z\n');
  assert.match((await bl(wt, 'list', '--project', 'lk1')).stdout, /miss-item.*\[drift: checkout missing\] feat-miss/);
});

test('backlog claim: detached HEAD and non-git cwd are refused, no link written', async () => {
  const bank = SHARED_BANK, repo = mkrepo('lk2'), dwt = join(tmp(), 'dwt');
  g(repo, 'worktree', 'add', '-q', '--detach', dwt);
  put(bank, 'work/lk2/backlog/the-item.md', '# T\nIntent: x done\nTodo:\n');
  const r = await bl(dwt, 'claim', 'the-item', '--project', 'lk2');
  assert.equal(r.status, 1); assert.match(r.stderr, /detached HEAD/);
  assert.equal(existsSync(join(bank, 'work/lk2/backlog/the-item.claim')), false);
  assert.equal((await bl(tmp(), 'claim', 'the-item', '--project', 'lk2')).status, 1);
});

test('backlog: concurrent claimants, context output, sort, tags, cap, unavailable', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl2');

  put(bank, 'work/bl2/backlog/race-item.md', '# Race\n');
  const cwds = Array.from({ length: 8 }, (_, i) => { const wt = join(tmp(), 'wt'); g(repo, 'worktree', 'add', '-q', wt, '-b', `feat-r${i}`); return wt; });
  const outs = tmp();
  const sh = cwds.map((cwd, i) => `(cd '${cwd}' && node '${SCRIPT}' backlog claim race-item --project bl2 > '${outs}/out${i}' 2>&1; echo $? > '${outs}/rc${i}') &`).join(' ') + ' wait';
  execFileSync('sh', ['-c', sh], { env: { ...process.env, MEMORY_BANK: bank } });
  const procs = cwds.map((_, i) => ({ status: Number(readFileSync(join(outs, `rc${i}`), 'utf8')), stdout: readFileSync(join(outs, `out${i}`), 'utf8') }));
  assert.equal(procs.filter(p => p.status === 0).length, 1);
  const lost = procs.filter(p => p.status === 1);
  assert.equal(lost.length, 7);
  for (const l of lost) assert.match(l.stdout, /race-item taken by feat-r/);
  const lateWt = join(tmp(), 'wt'); g(repo, 'worktree', 'add', '-q', lateWt, '-b', 'feat-late');
  const late = await bl(lateWt, 'claim', 'race-item', '--project', 'bl2');
  assert.equal(late.status, 1);
  assert.match(late.stdout, /race-item taken by feat-r/);

  const br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/bl2/backlog/own-task.md', '# Own Task\nIntent: finish it\nTodo:\n- [ ] do step 1\n');
  put(bank, 'work/bl2/backlog/own-task.claim', `${br}\n`);
  put(bank, 'work/bl2/backlog/taken-item.md', '---\nstatus: running\nassignee: antigravity\n---\n# Taken Item\nIntent: run\n');
  put(bank, 'work/bl2/backlog/taken-item.claim', 'feat/other\ncheckout: /nonexistent\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/bl2/backlog/blocked-item.md', '---\nstatus: blocked\nassignee: dispatcher\n---\n# Blocked Item\nIntent: pick\n## Comments\n- 2026-11-21 10:00 dispatcher: user picks\n');
  put(bank, 'work/bl2/backlog/parked-item.md', '---\nstatus: todo\nwaits-on: CI is green\n---\n# Parked Item\nIntent: deploy\n');
  put(bank, 'work/bl2/backlog/open-item.md', '---\nstatus: ready\nassignee: claude\n---\n# Open Item\nIntent: go\nTodo:\n- [ ] wait (blocked: false positive)\n- [ ] run when ready\n');

  const listOut = (await bl(repo, 'list')).stdout;
  assert.match(listOut, /- taken-item \[running\] \[drift: checkout missing\] @antigravity feat\/other/);
  assert.match(listOut, /- blocked-item \[blocked\] @dispatcher/);
  assert.match(listOut, /- parked-item \[todo\] \[waits-on: CI is green\]/);
  assert.match(listOut, /- open-item \[ready\] @claude/);
  assert.doesNotMatch(listOut, /\[parked:/);

  const posTaken = listOut.indexOf('- taken-item');
  const posBlocked = listOut.indexOf('- blocked-item');
  const posOpen = listOut.indexOf('- open-item');
  const posParked = listOut.indexOf('- parked-item');
  assert.ok(posTaken >= 0 && posBlocked >= 0 && posOpen >= 0 && posParked >= 0);
  assert.ok(posTaken < posBlocked && posBlocked < posOpen && posOpen < posParked, 'sorted by explicit status lane');

  const capBank = SHARED_BANK, capRepo = mkrepo('blcap');
  for (let i = 0; i < 35; i++) put(capBank, `work/blcap/backlog/item-${String(i).padStart(2, '0')}.md`, `# Item ${i}\n`);
  const capList = (await bl(capRepo, 'list')).stdout;
  assert.equal(capList.split('\n').filter(l => l.startsWith('- item-')).length, 35);
});

test('backlog list: long title clipped, explicit status/drift tags whole; missing title says why', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl9');
  put(bank, 'work/bl9/backlog/long-one.md', `---\nstatus: running\nassignee: antigravity\n---\n# ${'long title '.repeat(20)}\n\nTodo:\n- [ ] x (blocked: y)\n`);
  put(bank, 'work/bl9/backlog/long-one.claim', 'some-branch-name\ncheckout: /nonexistent\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/bl9/backlog/pk.md', `---\nstatus: todo\nwaits-on: the trigger fires soon\n---\n# ${'park title '.repeat(20)}\n\nTodo:\n- [ ] x when the trigger fires soon\n`);
  const out = (await bl(repo, 'list')).stdout.trim().split('\n');
  assert.ok(out.every(l => l.length <= 110), out.join('\n'));
  assert.ok(out.some(l => l.endsWith('[running] [drift: checkout missing] @antigravity some-branch-name')), out.join('\n'));
  assert.ok(out.some(l => l.endsWith('[todo] [waits-on: the trigger fires soon]')), out.join('\n'));
  for (const a of [['add'], ['add', '--weird']]) {
    const r = await bl(repo, ...a);
    assert.equal(r.status, 2); assert.match(r.stderr, /missing <id\|title>/);
  }
});

test('backlog list: parent and blocked comment print under the item; Todo text never triggers blocked', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl12');
  put(bank, 'work/bl12/backlog/par.md', '---\nstatus: triage\n---\n# Par\n');
  put(bank, 'work/bl12/backlog/kid.md', '---\nstatus: blocked\nassignee: dispatcher\n---\n# Kid\nIntent: x\nParent: par\nTodo:\n- [ ] step\n## Comments\n- 2026-11-21 10:00 dispatcher: user picks\n');
  put(bank, 'work/bl12/backlog/orphan.md', '---\nstatus: ready\nassignee: claude\n---\n# Orphan\nIntent: x\nParent: gone\nTodo:\n- [ ] wait (blocked: false)\n- [ ] deploy when green\n');
  const out = (await bl(repo, 'list')).stdout.split('\n');
  const at = (/** @type {string} */ id) => out.findIndex(l => l.startsWith(`- ${id}`));
  assert.equal(out[at('kid') + 1], '    parent: par (open)');
  assert.equal(out[at('kid') + 2], '    blocked: 2026-11-21 10:00 dispatcher: user picks');
  assert.equal(out[at('orphan') + 1], '    parent: gone (closed)');
  assert.doesNotMatch(out[at('orphan')], /\[blocked\]|\[parked/);
  assert.ok(!out[at('orphan') + 2]?.startsWith('    '), 'Todo (blocked: does not print blocked sub-line');
  assert.ok(!out[at('par') + 1]?.startsWith('    '), 'no sub-line without parent or blocked');
});

test('backlog list: status lanes and drift combinations across worktrees and PR cache', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bld1', 'main'), cd = realpathSync(join(repo, '.git'));
  const wtRun = join(tmp(), 'wt-run'), wtRunFix = join(tmp(), 'wt-run-fix'), wtRev = join(tmp(), 'wt-rev'), wtReady = join(tmp(), 'wt-rdy');
  g(repo, 'worktree', 'add', '-q', wtRun, '-b', 'feat-run');
  g(repo, 'worktree', 'add', '-q', wtRunFix, '-b', 'feat-run-fix');
  g(repo, 'worktree', 'add', '-q', wtRev, '-b', 'feat-rev');
  g(repo, 'worktree', 'add', '-q', wtReady, '-b', 'feat-rdy');

  put(bank, 'work/bld1/backlog/run-ok.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# Run Ok\nIntent: ok\n');
  put(bank, 'work/bld1/backlog/run-ok.claim', `feat-run\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/bld1/backlog/run-fix.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# Run Fix\nIntent: fix loop\n');
  put(bank, 'work/bld1/backlog/run-fix.claim', `feat-run-fix\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/bld1/backlog/run-pr-nowt.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# Run Pr Nowt\nIntent: missing wt\n');
  put(bank, 'work/bld1/backlog/run-pr-nowt.claim', `feat-run-nowt\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/bld1/backlog/run-nolink.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# Run No Link\nIntent: x\n');
  put(bank, 'work/bld1/backlog/rev-closed.md', '---\nkind: fix\nstatus: review\nassignee: claude\n---\n# Rev Closed\nIntent: x\n');
  put(bank, 'work/bld1/backlog/rev-closed.claim', `feat-rev\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/bld1/backlog/rdy-wt.md', '---\nkind: feat\nstatus: ready\nassignee: opencode\n---\n# Rdy Wt\nIntent: x\n');
  put(bank, 'work/bld1/backlog/rdy-wt.claim', `feat-rdy\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, '.cache/backlog-sync.json', JSON.stringify({
    'bld1/rev-closed': { pr: 12, prState: 'CLOSED', base: 'main', at: '2026-11-21T00:00:00.000Z', ghOk: true },
    'bld1/run-fix': { pr: 15, prState: 'OPEN', base: 'main', at: '2026-11-21T00:00:00.000Z', ghOk: true },
    'bld1/run-pr-nowt': { pr: 16, prState: 'OPEN', base: 'main', at: '2026-11-21T00:00:00.000Z', ghOk: true },
  }));

  try {
    const out = (await bl(repo, 'list')).stdout.trim().split('\n');
    assert.deepEqual(out, [
      '- rev-closed [fix] [review] [drift: closed PR] @claude feat-rev PR 12',
      '- run-fix [feat] [running] @antigravity feat-run-fix PR 15',
      '- run-nolink: Run No Link [feat] [running] [drift: no worktree] @antigravity',
      '- run-ok [feat] [running] @antigravity feat-run',
      '- run-pr-nowt [feat] [running] [drift: worktree missing] @antigravity feat-run-nowt PR 16',
      '- rdy-wt [feat] [ready] [drift: in worktree] @opencode feat-rdy',
    ]);
  } finally { rmSync(join(bank, '.cache/backlog-sync.json'), { force: true }); }
});

test('backlog: legacy prio line ignored by list and sort (taken first, then id)', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl10');
  put(bank, 'work/bl10/backlog/zeta.md', '---\nprio: 1\n---\n# Zeta\n');
  put(bank, 'work/bl10/backlog/alpha.md', '---\nprio: 3\n---\n# Alpha\n');
  put(bank, 'work/bl10/backlog/mid.md', '---\nprio: 1\n---\n# Mid\n');
  put(bank, 'work/bl10/backlog/mid.claim', 'feat/x\ncheckout: /nonexistent\nlinked: 2026-11-01T00:00:00.000Z\n');
  const out = (await bl(repo, 'list')).stdout.trim().split('\n');
  assert.deepEqual(out, [
    '- mid [drift: checkout missing] feat/x',
    '- alpha',
    '- zeta',
    '',
    'Cleanup (commands in the protocol):',
    'idle link: mid [checkout missing] feat/x (backlog release mid)',
  ]);
});

test('backlog add: --intent newline does not inject a line', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl13');
  setPrefix(bank, 'bl13', 'BT');
  assert.equal((await bl(repo, 'add', '--kind', 'chore', 'Intent Inject', '--intent', 'first line\nTodo:\n- [ ] injected')).status, 0);
  const txt = readFileSync(join(bank, 'work/bl13/backlog/bt-1-intent-inject.md'), 'utf8');
  assert.doesNotMatch(txt, /^- \[ \] injected/m);
  assert.match(txt, /^created: \d{4}-\d{2}-\d{2}\nkind: (fix|feat|chore)\nstatus: ready\n---\n# Intent Inject\nIntent: first line Todo: - \[ \] injected\nTodo:\n$/m);
});

test('backlog add: title required, <=5 word title, --id override', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl14');
  setPrefix(bank, 'bl14', 'BF');
  const noTitle = await bl(repo, 'add', '--kind', 'fix', '--project', 'bl14');
  assert.equal(noTitle.status, 2); assert.match(noTitle.stderr, /missing <id\|title>/);
  const long = await bl(repo, 'add', '--kind', 'fix', 'One Two Three Four Five Six', '--project', 'bl14');
  assert.equal(long.status, 2); assert.match(long.stderr, /title too long: <=5 words; put the sentence in --intent/);
  const a = await bl(repo, 'add', '--kind', 'fix', 'Do X', '--intent', 'x done', '--project', 'bl14');
  assert.equal(a.status, 0); assert.equal(a.stdout.trim(), 'bf-1-do-x');
  const b = await bl(repo, 'add', '--kind', 'feat', 'Override Me', '--id', 'custom-id', '--intent', 'x done', '--project', 'bl14');
  assert.equal(b.status, 0); assert.equal(b.stdout.trim(), 'custom-id');
  assert.equal(existsSync(join(bank, 'work/bl14/backlog/custom-id.md')), true);
});

test('backlog add: --id over 60 chars exits 2 and writes no file; 60 chars works', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl15');
  setPrefix(bank, 'bl15', 'BV');
  const long = 'a'.repeat(61);
  const r = await bl(repo, 'add', '--kind', 'fix', 'Long', '--id', long);
  assert.equal(r.status, 2); assert.match(r.stderr, /bad id/);
  assert.equal(existsSync(join(bank, `work/bl15/backlog/${long}.md`)), false);
  const ok = 'b'.repeat(60);
  const k = await bl(repo, 'add', '--kind', 'fix', 'Ok', '--id', ok, '--intent', 'x done');
  assert.equal(k.status, 0); assert.equal(k.stdout.trim(), ok);
});

test('backlog add: long title default id fits 60 chars, no trailing dash', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl16');
  setPrefix(bank, 'bl16', 'BS');
  const r = await bl(repo, 'add', '--kind', 'feat', 'internationalization infrastructure modernization experimentation observability', '--intent', 'x done');
  assert.equal(r.status, 0, r.stderr);
  const id = r.stdout.trim();
  assert.ok(id.length <= 60, id); assert.match(id, /^bs-1-internationalization-infrastructure-.*[a-z0-9]$/);
  assert.equal(existsSync(join(bank, `work/bl16/backlog/${id}.md`)), true);
});

test('backlog: lookup of an existing item with a 70-char id still resolves (length is not checked)', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bl17');
  const id = 'c'.repeat(70);
  put(bank, `work/bl17/backlog/${id}.md`, '# long\n');
  const r = await bl(repo, 'drop', id);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^dropped c{70}/);
  assert.equal(existsSync(join(bank, `work/bl17/backlog/${id}.md`)), false);
});


test('backlog layout: paths, open, done, claimedBy, backlogOf', async () => {
  const bank = SHARED_BANK, p = 'layoutp';
  put(bank, `work/${p}/backlog/a.md`, '# a\n'); put(bank, `work/${p}/backlog/a.claim`, 'feat-a\n');
  put(bank, `work/${p}/backlog/b.claim`, 'feat-b\n');
  put(bank, `work/${p}/backlog/done/c-2026-10-01.md`, 'closed\n'); put(bank, `work/${p}/backlog/done/d.md`, 'undated\n');
  const b = backlogEntity;
  assert.equal(b.itemPath(p, 'a'), join(bank, `work/${p}/backlog/a.md`));
  assert.equal(b.claimPath(p, 'a'), join(bank, `work/${p}/backlog/a.claim`));
  assert.deepEqual([b.isOpen(p, 'a'), b.isOpen(p, 'c'), b.isOpen('q', 'a')], [true, false, false]);
  const d = b.doneChecker(p);
  assert.deepEqual([d('c'), d('a'), d('d'), d('c-2026')], [true, false, false, false]);
  assert.equal(b.doneChecker('none')('c'), false);
  assert.deepEqual([...b.closedTargets(p, [{ target: 'c' }, { target: 'a' }, { target: 'ghost' }, { target: 'd' }])], ['c']);
  assert.deepEqual([...b.closedTargets('none', [{ target: 'c' }])], []);
  assert.deepEqual([b.claimedBy(p, 'feat-a'), b.claimedBy(p, 'feat-b'), b.claimedBy(p, 'x'), b.claimedBy('none', 'feat-a')], ['a', '', '', '']);
  assert.equal(itemRel('p', 'a'), 'work/p/backlog/a.md');
  assert.equal(bdirRel('p'), 'work/p/backlog/');
  assert.deepEqual(backlogOf('work/p/backlog/a.md'), { proj: 'p', done: false });
  assert.deepEqual(backlogOf('work/p/backlog/done/c-2026-10-01.md'), { proj: 'p', done: true });
  assert.equal(backlogOf('work/p/log/x.md'), null);
  assert.equal(backlogOf('knowledge/p/backlog/x.md'), null);
});

test('backlog add: --kind required, frontmatter kind, --parent writes Parent:', async () => {
  const bank = SHARED_BANK, repo = mkrepo('ak1');
  setPrefix(bank, 'ak1', 'AK');
  const noKind = await bl(repo, 'add', 'Do X', '--intent', 'x done', '--project', 'ak1');
  assert.equal(noKind.status, 2);
  assert.match(noKind.stderr, /--kind <fix\|feat\|chore\|decision>/);
  assert.equal((await bl(repo, 'add', 'Do X', '--kind', 'discuss', '--intent', 'x done', '--project', 'ak1')).status, 2);
  assert.equal((await bl(repo, 'add', 'Do X', '--kind', 'spec', '--intent', 'x done', '--project', 'ak1')).status, 2);
  assert.equal((await bl(repo, 'add', 'Do X', '--kind', '', '--intent', 'x done', '--project', 'ak1')).status, 2);
  assert.equal((await bl(repo, 'add', 'Do X', '--intent', 'x done', '--kind', '--project', 'ak1')).status, 2);
  const ok = await bl(repo, 'add', 'Do X', '--kind', 'decision', '--id', 'do-x', '--intent', 'x done', '--project', 'ak1');
  assert.equal(ok.status, 0); assert.equal(ok.stdout.trim(), 'do-x');
  const t = readFileSync(join(bank, 'work/ak1/backlog/do-x.md'), 'utf8');
  assert.match(t, /^---\nkey: AK-1\ncreated: \d{4}-\d\d-\d\d\nkind: decision\nstatus: ready\n---\n# Do X\nIntent: x done\nTodo:\n$/);
  const child = await bl(repo, 'add', 'Child Y', '--kind', 'feat', '--id', 'child-y', '--parent', 'do-x', '--intent', 'y done', '--project', 'ak1');
  assert.equal(child.status, 0, child.stderr);
  assert.match(readFileSync(join(bank, 'work/ak1/backlog/child-y.md'), 'utf8'), /^# Child Y\nIntent: y done\nParent: do-x\nTodo:\n/m);
  assert.equal((await bl(repo, 'add', 'Z', '--kind', 'fix', '--parent', 'nope', '--intent', 'z done', '--project', 'ak1')).status, 2);
  assert.equal(existsSync(join(bank, 'work/ak1/backlog/z.md')), false);
  put(bank, 'work/ak1/backlog/done/old-parent-2026-01-01.md', '# Old\nIntent: x done\n');
  assert.equal((await bl(repo, 'add', 'Kid', '--kind', 'chore', '--parent', 'old-parent', '--intent', 'k done', '--project', 'ak1')).status, 0);
});
test('backlog add: a title starting with a kind word keeps it in the slug', async () => {
  const repo = mkrepo('ak2');
  setPrefix(SHARED_BANK, 'ak2', 'AK');
  assert.equal((await bl(repo, 'add', 'fix the thing', '--kind', 'fix', '--intent', 'x done')).stdout.trim(), 'ak-1-fix-the-thing');
});

test('backlog done --evidence: writes the Done: line, with the branch when linked', async () => {
  const bank = SHARED_BANK, repo = mkrepo('de1'), wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-de');
  put(bank, 'work/de1/backlog/linked-one.md', '# L\nIntent: x done\nTodo:\n');
  put(bank, 'work/de1/backlog/free-one.md', '# F\nIntent: x done\nTodo:\n');
  assert.equal((await bl(wt, 'claim', 'linked-one', '--project', 'de1')).status, 0);
  assert.equal((await bl(wt, 'done', 'linked-one', '--evidence', 'docs/x.md', '--project', 'de1')).status, 0);
  assert.equal((await bl(repo, 'done', 'free-one', '--evidence', 'docs/y.md', '--project', 'de1')).status, 0);
  const dir = join(bank, 'work/de1/backlog/done'), rd = (/** @type {string} */ p) => readFileSync(join(dir, /** @type {string} */ (readdirSync(dir).find(n => n.startsWith(p)))), 'utf8');
  assert.match(rd('linked-one-'), /^Done: docs\/x\.md, branch feat-de$/m);
  assert.match(rd('free-one-'), /^Done: docs\/y\.md$/m);
});
test('backlog done without --evidence moves the item and writes a Done: line', async () => {
  const bank = SHARED_BANK, repo = mkrepo('de2');
  put(bank, 'work/de2/backlog/plain.md', '# P\nIntent: x done\nTodo:\n');
  assert.equal((await bl(repo, 'done', 'plain', '--project', 'de2')).status, 0);
  const dir = join(bank, 'work/de2/backlog/done');
  assert.match(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'), /^Done: closed by hand$/m);
});
test('backlog done --evidence: odd paths pass through; missing value exits 2 and moves nothing; first --evidence wins', async () => {
  const bank = SHARED_BANK, repo = mkrepo('de3');
  for (const id of ['sp', 'no', 'tw']) put(bank, `work/de3/backlog/${id}.md`, '# T\nIntent: x done\nTodo:\n');
  const dir = join(bank, 'work/de3/backlog/done'), rd = (/** @type {string} */ p) => readFileSync(join(dir, /** @type {string} */ (readdirSync(dir).find(n => n.startsWith(p)))), 'utf8');
  assert.equal((await bl(repo, 'done', 'sp', '--evidence', 'my docs/a, b.md', '--project', 'de3')).status, 0);
  assert.match(rd('sp-'), /^Done: my docs\/a, b\.md$/m);
  for (const argv of [['--evidence'], ['--evidence', '--force'], ['--evidence', '--docs/x.md']]) {
    const r = await bl(repo, 'done', 'no', ...argv, '--project', 'de3');
    assert.equal(r.status, 2, argv.join(' '));
    assert.match(r.stderr, /bank: backlog done: --evidence needs a path/);
    assert.ok(existsSync(join(bank, 'work/de3/backlog/no.md')));
  }
  assert.equal((await bl(repo, 'done', 'tw', '--evidence', 'one.md', '--evidence', 'two.md', '--project', 'de3')).status, 0);
  assert.match(rd('tw-'), /^Done: one\.md$/m);
});

test('backlog drop and done leave work/<p>/handoff/ untouched', async () => {
  const bank = SHARED_BANK, repo = mkrepo('hd1'), wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-hd');
  put(bank, 'work/hd1/backlog/a-one.md', '# A\nIntent: x done\nTodo:\n');
  put(bank, 'work/hd1/backlog/b-two.md', '# B\nIntent: x done\nHandoff: work/hd1/handoff/b.md\nTodo:\n');
  put(bank, 'work/hd1/handoff/feat-hd.md', 'h\n'); put(bank, 'work/hd1/handoff/b.md', 'h\n');
  assert.equal((await bl(wt, 'claim', 'a-one', '--project', 'hd1')).status, 0);
  const d = await bl(wt, 'drop', 'a-one', '--project', 'hd1');
  assert.doesNotMatch(d.stdout, /handoff/);
  const dn = await bl(wt, 'done', 'b-two', '--project', 'hd1');
  assert.doesNotMatch(dn.stdout, /handoff/);
  for (const f of ['feat-hd.md', 'b.md']) assert.equal(existsSync(join(bank, 'work/hd1/handoff', f)), true, f);
});

const fakeGh = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), [
    '#!/bin/sh',
    '[ -n "$GH_PID" ] && echo $$ > "$GH_PID"',
    'if [ -n "$GH_SLEEP" ]; then trap \'kill $sp 2>/dev/null; exit 0\' TERM INT; sleep "$GH_SLEEP" & sp=$!; wait $sp; fi',
    '[ -n "$GH_DONE" ] && : > "$GH_DONE"',
    'if [ "$1" = pr ]; then printf "%s" "$GH_PR"; else printf "%s" "$GH_REPO"; fi',
    'exit "${GH_RC:-0}"',
    '',
  ].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
let syncRepoCd = '', syncBin = '', syncHome = '';
const syncSetup = () => {
  if (!syncRepoCd) {
    syncRepoCd = realpathSync(join(mkrepo('r', 'main'), '.git'));
    syncBin = fakeGh();
    syncHome = tmp('bl-sync-home-');
  }
  const bank = tmp();
  put(bank, 'work/p/backlog/a.md', '# a\n\nTodo:\n');
  put(bank, 'work/p/backlog/a.claim', `feat-s\ncheckout: ${syncRepoCd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  /** @param {Record<string, string | undefined>} [extra] */
  const env = extra => ({ ...process.env, HOME: syncHome, MEMORY_BANK: bank, PATH: `${ORCA_STUB}:${syncBin}:${BASE}`, GH_REPO: JSON.stringify({ defaultBranchRef: { name: 'main' } }), GH_PR: JSON.stringify([{ number: 7, state: 'MERGED', baseRefName: 'main', mergedAt: '2026-11-05T10:00:00Z' }]), ...extra });
  return { bank, home: syncHome, env };
};

test('backlog sync: moves a landed item, prints the moved line, exit 0; list then shows no item', async () => {
  const s = syncSetup(), r = runEnv(s.env(), 'backlog', 'sync', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^moved a: PR 7 merged 2026-11-05, 0 open Todo lines left$/m);
  assert.equal(readdirSync(join(s.bank, 'work/p/backlog/done')).some(f => /^a-.*\.md$/.test(f)), true);
  assert.equal(runEnv(s.env(), 'backlog', 'list', '--project', 'p').stdout.trim(), '');
});

test('backlog sync: exit 0 and no output when gh fails; item stays', async () => {
  const s = syncSetup(), r = runEnv(s.env({ GH_RC: '1' }), 'backlog', 'sync', '--project', 'p');
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, '');
  assert.equal(existsSync(join(s.bank, 'work/p/backlog/a.md')), true);
});

test('backlog sync --bg returns before a slow gh finishes', async () => {
  const sleepS = process.env.BANK_TEST_SLOW_GH_S ?? '2', s = syncSetup(), done = join(tmp(), 'gh-done'), pidFile = join(tmp(), 'gh-pid');
  const r = runEnv(s.env({ GH_SLEEP: sleepS, GH_DONE: done, GH_PID: pidFile, BANK_GH_TIMEOUT_MS: String(Number(sleepS) * 1000 + 30000) }), 'backlog', 'sync', '--bg', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(done), false, 'sync --bg waited for gh to finish');
  await waitUntil(() => existsSync(pidFile));
  if (existsSync(pidFile)) {
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    if (pid > 0) try { process.kill(pid, 'SIGTERM'); } catch {}
  }
});

test('backlog sync: no resolvable project exits 0 with one stderr line', async () => {
  const s = syncSetup(), r = spawnBank(['backlog', 'sync'], { env: s.env(), cwd: tmp() });
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.match(r.stderr, /backlog sync: no project/);
});

test('backlog: usage line names sync', async () => {
  const r = await bl(tmp());
  assert.equal(r.status, 2);
  assert.match(r.stderr, /list\|show\|add\|tag\|migrate-colors\|status\|assign\|comment\|todo\|claim\|start\|done\|release\|drop\|backfill-keys\|sync/);
});

test('backlog done: a kind fix item without Cause: or catchable: warns on stderr and still closes; with both it is silent', async () => {
  const bank = SHARED_BANK, repo = mkrepo('cw1');
  put(bank, 'work/cw1/backlog/bad.md', '---\nkind: fix\n---\n# B\nIntent: x done\nTodo:\n');
  put(bank, 'work/cw1/backlog/good.md', '---\nkind: fix\n---\n# G\nIntent: x done\nCause: bin/a.mjs:3\ncatchable: no\nTodo:\n');
  put(bank, 'work/cw1/backlog/good-pr.md', '---\nkind: fix\n---\n# GP\nIntent: x done\nCause: PR 642\ncatchable: no\nTodo:\n');
  put(bank, 'work/cw1/backlog/feat-one.md', '---\nkind: feat\n---\n# F\nIntent: x done\nTodo:\n');
  const bad = await bl(repo, 'done', 'bad', '--project', 'cw1');
  assert.equal(bad.status, 0);
  assert.match(bad.stderr, /^warn: bad is kind fix and closes without Cause: and catchable: yes\|no$/m);
  assert.equal(existsSync(join(bank, 'work/cw1/backlog/bad.md')), false);
  for (const id of ['good', 'good-pr', 'feat-one']) {
    const r = await bl(repo, 'done', id, '--project', 'cw1');
    assert.equal(r.status, 0); assert.doesNotMatch(r.stderr, /warn:/, id);
  }
});

test('backlog status: validates transitions, assignee, waits-on, intent, blocked comment, dispatch; works on claimed items', async () => {
  const bank = SHARED_BANK, repo = mkrepo('st1'), wt = join(tmp(), 'wt');
  setPrefix(bank, 'st1', 'ST');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-st');
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Blocker', '--id', 'blocker', '--project', 'st1')).status, 0);
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Main Task', '--id', 'main-task', '--project', 'st1')).status, 0);
  const f = join(bank, 'work/st1/backlog/main-task.md');

  assert.equal((await bl(repo, 'status', 'main-task', 'todo', '--waits-on', 'blocker', '--project', 'st1')).status, 2);
  assert.equal((await bl(repo, 'status', 'main-task', 'ready', '--project', 'st1')).status, 2);
  assert.equal((await bl(repo, 'status', 'main-task', 'blocked', '--comment', 'why', '--project', 'st1')).status, 2);

  assert.equal((await bl(repo, 'status', 'main-task', 'bogus', '--project', 'st1')).status, 2);
  assert.equal((await bl(repo, 'status', 'main-task', 'done', '--project', 'st1')).status, 2);

  assert.equal((await bl(repo, 'status', 'main-task', 'todo', '--intent', 'ship it', '--project', 'st1')).status, 2);
  assert.equal((await bl(repo, 'status', 'main-task', 'todo', '--intent', 'ship it', '--waits-on', 'blocker', '--project', 'st1')).status, 0);
  assert.match(readFileSync(f, 'utf8'), /^status: todo$/m);
  assert.match(readFileSync(f, 'utf8'), /^waits-on: blocker$/m);

  assert.equal((await bl(repo, 'status', 'main-task', 'ready', '--project', 'st1')).status, 2);
  assert.equal((await bl(repo, 'status', 'main-task', 'running', '--dispatch', 'ctx_1', '--project', 'st1')).status, 2);

  assert.equal((await bl(repo, 'done', 'blocker', '--project', 'st1')).status, 0);
  assert.equal((await bl(repo, 'status', 'main-task', 'ready', '--project', 'st1')).status, 0);
  const readyTxt = readFileSync(f, 'utf8');
  assert.match(readyTxt, /^status: ready$/m);
  assert.doesNotMatch(readyTxt, /^waits-on:/m);
  assert.equal((await bl(repo, 'status', 'main-task', 'running', '--dispatch', 'ctx_1', '--project', 'st1')).status, 2);
  assert.equal((await bl(repo, 'assign', 'main-task', 'antigravity', '--project', 'st1')).status, 0);

  assert.equal((await bl(repo, 'claim', 'main-task', '--branch', 'feat-st', '--checkout', wt, '--project', 'st1')).status, 0);
  assert.equal((await bl(repo, 'status', 'main-task', 'running', '--dispatch', 'ctx_abc', '--project', 'st1')).status, 0);
  assert.match(readFileSync(f, 'utf8'), /^status: running$/m);
  assert.match(readFileSync(f, 'utf8'), /^assignee: antigravity$/m);
  assert.match(readFileSync(f, 'utf8'), /^dispatch: ctx_abc$/m);
  assert.equal((await bl(repo, 'status', 'main-task', 'review', '--project', 'st1')).status, 0);
  const noObstacle = await bl(repo, 'status', 'main-task', 'blocked', '--project', 'st1');
  assert.equal(noObstacle.status, 2);
  assert.match(noObstacle.stderr, /blocked requires --comment "<the obstacle>"/);
  assert.equal((await bl(repo, 'status', 'main-task', 'blocked', '--comment', 'CI broken upstream', '--project', 'st1')).status, 0);
  const blkTxt = readFileSync(f, 'utf8');
  assert.match(blkTxt, /^status: blocked$/m);
  assert.match(blkTxt, /^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} user: CI broken upstream$/m);

  assert.equal((await bl(repo, 'status', 'main-task', 'ready', '--waits-on', 'x', '--project', 'st1')).status, 2);
  assert.equal((await bl(repo, 'status', 'main-task', 'review', '--dispatch', 'ctx_2', '--project', 'st1')).status, 2);
});

test('backlog assign & comment: append-only Comments history, preserves Notes, validates inputs', async () => {
  const bank = SHARED_BANK, repo = mkrepo('ac1');
  put(bank, 'work/ac1/backlog/item.md', '---\ncreated: 2026-11-21\nkind: feat\nstatus: ready\n---\n# Item\nIntent: x\nTodo:\n## Notes\nimportant handoff\n');
  const f = join(bank, 'work/ac1/backlog/item.md');

  assert.equal((await bl(repo, 'assign', 'item', '--project', 'ac1')).status, 2);
  assert.equal((await bl(repo, 'assign', 'item', 'antigravity', '--project', 'ac1')).status, 0);
  assert.equal((await bl(repo, 'assign', 'item', 'antigravity', '--project', 'ac1')).status, 0);
  assert.equal((await bl(repo, 'assign', 'item', 'opencode', '--reason', 'out of quota', '--project', 'ac1')).status, 0);
  assert.equal((await bl(repo, 'comment', 'item', '--project', 'ac1')).status, 2);
  assert.equal((await bl(repo, 'comment', 'item', '   ', '--project', 'ac1')).status, 2);
  assert.equal((await bl(repo, 'comment', 'item', 'plan written\nready', '--project', 'ac1')).status, 0);
  assert.equal((await bl(repo, 'comment', 'item', 'worker exited', '--by', 'dispatcher', '--project', 'ac1')).status, 0);

  const txt = readFileSync(f, 'utf8');
  assert.match(txt, /^assignee: opencode$/m);
  assert.match(txt, /## Notes\nimportant handoff\n## Comments\n/);
  const comments = txt.split('## Comments\n')[1].trim().split('\n');
  assert.equal(comments.length, 4);
  assert.match(comments[0], /user: assignee antigravity$/);
  assert.match(comments[1], /user: assignee antigravity -> opencode: out of quota$/);
  assert.match(comments[2], /user: plan written ready$/);
  assert.match(comments[3], /dispatcher: worker exited$/);
});

test('backlog todo: adds open lines and marks 1-based open todos done while preserving sections', async () => {
  const bank = SHARED_BANK, repo = mkrepo('td1');
  put(bank, 'work/td1/backlog/t.md', '---\nstatus: running\n---\n# T\nIntent: x\nTodo:\n- [ ] step one\n- [ ] step two\n- [x] pre done\nPlan: work/td1/docs/t/plan.md\n## Notes\nhandoff\n## Comments\n- 2026-11-21 10:00 a: note\n');
  const f = join(bank, 'work/td1/backlog/t.md');

  assert.equal((await bl(repo, 'todo', 't', '--project', 'td1')).status, 2);
  assert.equal((await bl(repo, 'todo', 't', '--done', '3', '--project', 'td1')).status, 2);
  assert.equal((await bl(repo, 'todo', 't', '--done', '0', '--project', 'td1')).status, 2);
  assert.equal((await bl(repo, 'todo', 't', '--done', '1', '--add', 'step three', '--project', 'td1')).status, 0);

  const txt = readFileSync(f, 'utf8');
  assert.equal(stripTouched(txt), '---\nstatus: running\n---\n# T\nIntent: x\nTodo:\n- [ ] step two\n- [ ] step three\n- [x] pre done\n- [x] step one\nPlan: work/td1/docs/t/plan.md\n## Notes\nhandoff\n## Comments\n- 2026-11-21 10:00 a: note\n');
});

test('backlog show: bounded output (open todos, notes, latest 30 comments, 2KB cap) from main checkout', async () => {
  const bank = SHARED_BANK, repo = mkrepo('sh1');
  const cs = Array.from({ length: 33 }, (_, i) => `- 2026-11-21 10:${String(i).padStart(2, '0')} a: c${i} ${i === 32 ? 'z'.repeat(2500) : ''}`);
  put(bank, 'work/sh1/backlog/s.md', `---\ncreated: 2026-11-21\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# S\nIntent: ship\nParent: par\nPlan: work/sh1/docs/s/plan.md\nTodo:\n- [ ] open 1\n- [x] done 0\n## Notes\nkeep notes\n## Comments\n${cs.join('\n')}\n`);
  put(bank, 'work/sh1/backlog/s.claim', 'feat-s\n');

  assert.equal((await bl(repo, 'show', 'missing', '--project', 'sh1')).status, 2);
  const r = await bl(repo, 'show', 's', '--project', 'sh1');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Plan: work\/sh1\/docs\/s\/plan\.md$/m);
  assert.match(r.stdout, /^1\. \[ \] open 1$/m);
  assert.doesNotMatch(r.stdout, /done 0/);
  assert.match(r.stdout, /^## Notes\nkeep notes$/m);
  assert.match(r.stdout, /^## Comments\n3 older comments\n- 2026-11-21 10:03 a: c3/m);
  assert.doesNotMatch(r.stdout, /a: c2\b/);
  const last = r.stdout.trim().split('\n').at(-1);
  assert.ok(last);
  assert.ok(Buffer.byteLength(last, 'utf8') <= 2048);
  assert.match(last, /… \[truncated\]$/);
});

test('backlog claim --branch --checkout: delegated claim from main checkout, idempotent, conflict, validation', async () => {
  const bank = SHARED_BANK, repo = mkrepo('dc1'), wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-dc');
  put(bank, 'work/dc1/backlog/d.md', '---\nstatus: ready\nassignee: antigravity\n---\n# D\nIntent: x\nTodo:\n');

  assert.equal((await bl(repo, 'claim', 'd', '--branch', 'feat-dc')).status, 2);
  assert.equal((await bl(repo, 'claim', 'd', '--checkout', wt)).status, 2);
  assert.equal((await bl(repo, 'claim', 'd', '--branch', '../bad', '--checkout', wt)).status, 2);
  assert.equal((await bl(repo, 'claim', 'd', '--branch', 'feat-dc', '--checkout', '/nonexistent/dir')).status, 2);
  assert.equal((await bl(repo, 'claim', 'd', '--branch', 'feat-dc', '--checkout', tmp())).status, 2);

  const ok = await bl(repo, 'claim', 'd', '--branch', 'feat-dc', '--checkout', wt);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trim(), 'claimed d by feat-dc');
  const [l1, l2, l3] = readFileSync(join(bank, 'work/dc1/backlog/d.claim'), 'utf8').split('\n');
  assert.equal(l1, 'feat-dc');
  assert.equal(l2, `checkout: ${realpathSync(join(repo, '.git'))}`);
  assert.match(l3, /^linked: /);

  assert.equal((await bl(repo, 'claim', 'd', '--branch', 'feat-dc', '--checkout', wt)).status, 0);
  const conflict = await bl(repo, 'claim', 'd', '--branch', 'other-br', '--checkout', wt);
  assert.equal(conflict.status, 1);
  assert.match(conflict.stdout, /d taken by feat-dc/);
});

test('backlog claim: warns on any branch other than the item id for both --branch and current-branch, silent when the branch is the id', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bn1'), wt = join(tmp(), 'wt-bn'), wtOther = join(tmp(), 'wt-other');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'some-item');
  g(repo, 'worktree', 'add', '-q', wtOther, '-b', 'other-branch');
  put(bank, 'work/bn1/backlog/some-item.md', '---\nkey: LBF-60\nstatus: ready\n---\n# Some item\nIntent: x\n');
  put(bank, 'work/bn1/backlog/plain-item.md', '---\nstatus: ready\n---\n# Plain\nIntent: x\n');
  const warnRe = /** @param {string} id */ id => new RegExp(`^bank: backlog claim: warning: ${id}: branch '[^']+' is not '${id}'; item worktrees are named \\.worktrees/<id> on branch <id>$`, 'm');

  const warned = await bl(repo, 'claim', 'some-item', '--branch', 'totally-other', '--checkout', wt);
  assert.equal(warned.status, 0, warned.stderr);
  assert.equal(warned.stdout.trim(), 'claimed some-item by totally-other');
  assert.match(warned.stderr, warnRe('some-item'));
  assert.equal((await bl(repo, 'release', 'some-item', '--force')).status, 0);

  const curWarned = await bl(wtOther, 'claim', 'some-item');
  assert.equal(curWarned.status, 0, curWarned.stderr);
  assert.equal(curWarned.stdout.trim(), 'claimed some-item by other-branch');
  assert.match(curWarned.stderr, warnRe('some-item'));
  assert.equal((await bl(repo, 'release', 'some-item', '--force')).status, 0);

  const composition = await bl(repo, 'claim', 'some-item', '--branch', 'LBF-60-some-item', '--checkout', wt);
  assert.equal(composition.status, 0, composition.stderr);
  assert.equal(composition.stdout.trim(), 'claimed some-item by LBF-60-some-item');
  assert.match(composition.stderr, warnRe('some-item'));
  assert.equal((await bl(repo, 'release', 'some-item', '--force')).status, 0);

  const exact = await bl(wt, 'claim', 'some-item');
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(exact.stdout.trim(), 'claimed some-item by some-item');
  assert.equal(exact.stderr, '');
  assert.equal((await bl(repo, 'release', 'some-item', '--force')).status, 0);

  const plain = await bl(repo, 'claim', 'plain-item', '--branch', 'plain-item', '--checkout', wt);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(plain.stdout.trim(), 'claimed plain-item by plain-item');
  assert.equal(plain.stderr, '');
});

test('backlog done: sets status done, clears waits-on, preserves Notes and Comments', async () => {
  const bank = SHARED_BANK, repo = mkrepo('dn1');
  put(bank, 'work/dn1/backlog/x.md', '---\ncreated: 2026-11-21\nkind: feat\nstatus: todo\nwaits-on: cond\n---\n# X\nIntent: ship\n## Notes\nhandoff\n## Comments\n- 2026-11-21 10:00 dispatcher: ok\n');
  const r = await bl(repo, 'done', 'x', '--evidence', 'PR 12');
  assert.equal(r.status, 0, r.stderr);
  const doneDir = join(bank, 'work/dn1/backlog/done');
  const txt = readFileSync(join(doneDir, readdirSync(doneDir)[0]), 'utf8');
  assert.match(txt, /^status: done$/m);
  assert.doesNotMatch(txt, /^waits-on:/m);
  assert.match(txt, /## Notes\nhandoff\n## Comments\n- 2026-11-21 10:00 dispatcher: ok\n\nDone: PR 12\n$/);
});

test('backlog todo: rejects empty --done lists, trailing commas, empty elements and non-integers', async () => {
  const bank = SHARED_BANK, repo = mkrepo('tdbad');
  put(bank, 'work/tdbad/backlog/t.md', '---\nstatus: running\n---\n# T\nIntent: x\nTodo:\n- [ ] one\n- [ ] two\n');
  const f = join(bank, 'work/tdbad/backlog/t.md'), orig = readFileSync(f, 'utf8');
  for (const arg of [',', ' , ', '1,', ',1', '1,,2', '1.5', 'abc', '0', '3', '']) {
    const r = await bl(repo, 'todo', 't', '--done', arg, '--project', 'tdbad');
    assert.equal(r.status, 2, `expected exit 2 for --done ${JSON.stringify(arg)}`);
    assert.equal(readFileSync(f, 'utf8'), orig, `file mutated for --done ${JSON.stringify(arg)}`);
  }
  const ok = await bl(repo, 'todo', 't', '--done', '1, 2', '--project', 'tdbad');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(readFileSync(f, 'utf8'), /- \[x\] one\n- \[x\] two/);
});

test('backlog waits-on: an item waiting on itself exits 2 on add and status, leaving no file or the item unchanged', async () => {
  const repo = mkrepo('blwaitself'), proj = 'blwaitself', dir = join(SHARED_BANK, 'work', proj, 'backlog');
  setPrefix(SHARED_BANK, proj, 'WS');
  const add = await bl(repo, 'add', '--kind', 'feat', 'Self Wait', '--id', 'self-wait', '--intent', 'x', '--waits-on', 'self-wait', '--project', proj);
  assert.equal(add.status, 2);
  assert.match(add.stderr, /waits-on 'self-wait' is invalid/);
  assert.equal(existsSync(join(dir, 'self-wait.md')), false);
  put(SHARED_BANK, `work/${proj}/backlog/item.md`, '---\nkind: feat\nstatus: ready\n---\n# Item\nIntent: x\n');
  const before = readFileSync(join(dir, 'item.md'), 'utf8');
  const st = await bl(repo, 'status', 'item', 'todo', '--waits-on', 'item', '--project', proj);
  assert.equal(st.status, 2);
  assert.match(st.stderr, /waits-on 'item' is invalid/);
  assert.equal(readFileSync(join(dir, 'item.md'), 'utf8'), before);
});

test('backlog waits-on: rejects malformed waits-on arrays and list flags rather than bypassing guards', async () => {
  const bank = SHARED_BANK, repo = mkrepo('wobad');
  put(bank, 'work/wobad/backlog/blocker.md', '---\nstatus: ready\n---\n# Blocker\nIntent: b\n');
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Bad Add', '--intent', 'x', '--waits-on', '[blocker]', '--project', 'wobad')).status, 2);
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Bad Empty', '--intent', 'x', '--waits-on', '[]', '--project', 'wobad')).status, 2);

  for (const [id, fmWait] of [['arr', 'waits-on: [blocker]'], ['emptyarr', 'waits-on: []'], ['blk', 'waits-on:\n- blocker\n- other']]) {
    const f = join(bank, `work/wobad/backlog/${id}.md`);
    put(bank, `work/wobad/backlog/${id}.md`, `---\ncreated: 2026-11-21\nkind: feat\nstatus: todo\nassignee: antigravity\n${fmWait}\n---\n# ${id}\nIntent: ship\nTodo:\n`);
    const orig = readFileSync(f, 'utf8');
    for (const args of [['ready'], ['running', '--dispatch', 'ctx_1'], ['todo'], ['review'], ['blocked', '--comment', 'why'], ['todo', '--waits-on', '[x]']]) {
      const r = await bl(repo, 'status', id, ...args, '--project', 'wobad');
      assert.equal(r.status, 2, `${id} ${args.join(' ')}`);
      assert.match(r.stderr, /malformed waits-on|--waits-on needs a single/);
      assert.equal(readFileSync(f, 'utf8'), orig);
    }
    assert.equal((await bl(repo, 'status', id, 'todo', '--waits-on', 'blocker', '--project', 'wobad')).status, 0);
    const fixed = readFileSync(f, 'utf8');
    assert.match(fixed, /^waits-on: blocker$/m);
    assert.doesNotMatch(fixed, /^-\s+blocker/m);
    assert.equal((await bl(repo, 'status', id, 'ready', '--project', 'wobad')).status, 2);
  }
});

test('backlog show & status: excludes Notes Intent/Plan/checklists and aligns Todo numbering with todo --done', async () => {
  const bank = SHARED_BANK, repo = mkrepo('sec1');
  put(bank, 'work/sec1/backlog/s.md', [
    '---',
    'created: 2026-11-21',
    'kind: feat',
    'status: triage',
    'assignee: antigravity',
    '---',
    '# S',
    'Todo:',
    '- [x] done zero',
    '- [ ] first open',
    '- [ ] second open',
    '## Notes',
    'Intent: fake notes intent',
    'Plan: work/sec1/docs/fake/plan.md',
    '- [ ] notes checklist',
    '## Comments',
    '- 2026-11-21 10:00 dispatcher: Intent: fake comment intent',
    '',
  ].join('\n'));
  const r = await bl(repo, 'status', 's', 'ready', '--project', 'sec1');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /without an Intent/);

  const sh1 = await bl(repo, 'show', 's', '--project', 'sec1');
  assert.equal(sh1.status, 0);
  const hdr1 = sh1.stdout.split('## Notes')[0];
  assert.doesNotMatch(hdr1, /^Intent:/m);
  assert.doesNotMatch(hdr1, /^Plan:/m);
  assert.doesNotMatch(hdr1, /notes checklist/);
  assert.doesNotMatch(hdr1, /done zero/);
  assert.match(sh1.stdout, /Todo:\n1\. \[ \] first open\n2\. \[ \] second open\n## Notes/);

  assert.equal((await bl(repo, 'todo', 's', '--done', '2', '--project', 'sec1')).status, 0);
  const sh2 = await bl(repo, 'show', 's', '--project', 'sec1');
  assert.match(sh2.stdout, /Todo:\n1\. \[ \] first open\n## Notes/);
  assert.match(sh2.stdout, /- \[ \] notes checklist/);
});

test('backlog: concurrent status/assign/comment/todo/done writes preserve all updates without torn files', async () => {
  const bank = SHARED_BANK, repo = mkrepo('conc1');
  put(bank, 'work/conc1/backlog/c.md', '---\ncreated: 2026-11-21\nkind: feat\nstatus: ready\nassignee: claude\n---\n# C\nIntent: ship\nTodo:\n- [ ] step 0\n## Notes\nkeep\n');
  const cmds = [
    `node '${SCRIPT}' backlog comment c "m1" --by w1 --project conc1`,
    `node '${SCRIPT}' backlog comment c "m2" --by w2 --project conc1`,
    `node '${SCRIPT}' backlog comment c "m3" --by w3 --project conc1`,
    `node '${SCRIPT}' backlog comment c "m4" --by w4 --project conc1`,
    `node '${SCRIPT}' backlog todo c --add "added a" --project conc1`,
    `node '${SCRIPT}' backlog todo c --add "added b" --project conc1`,
    `node '${SCRIPT}' backlog assign c antigravity --reason "handoff" --project conc1`,
    `node '${SCRIPT}' backlog status c running --dispatch ctx_conc --project conc1`,
  ];
  const sh = cmds.map(c => `(${c}) &`).join(' ') + ' wait';
  execFileSync('sh', ['-c', sh], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank } });
  const txt = readFileSync(join(bank, 'work/conc1/backlog/c.md'), 'utf8');
  assert.match(txt, /^status: running$/m);
  assert.match(txt, /^assignee: antigravity$/m);
  assert.match(txt, /^dispatch: ctx_conc$/m);
  assert.match(txt, /^- \[ \] step 0$/m);
  assert.match(txt, /^- \[ \] added a$/m);
  assert.match(txt, /^- \[ \] added b$/m);
  assert.match(txt, /## Notes\nkeep\n## Comments\n/);
  for (const m of ['w1: m1', 'w2: m2', 'w3: m3', 'w4: m4', 'assignee claude -> antigravity: handoff']) {
    assert.match(txt, new RegExp(m), `missing ${m} in:\n${txt}`);
  }

  put(bank, 'work/conc1/backlog/race.md', '---\ncreated: 2026-11-21\nkind: feat\nstatus: review\n---\n# R\nIntent: ship\nTodo:\n');
  const outs = tmp();
  const raceCmds = [
    `node '${SCRIPT}' backlog comment race "c1" --by a1 --project conc1 >'${outs}/o1' 2>&1; echo $? >'${outs}/r1'`,
    `node '${SCRIPT}' backlog comment race "c2" --by a2 --project conc1 >'${outs}/o2' 2>&1; echo $? >'${outs}/r2'`,
    `node '${SCRIPT}' backlog comment race "c3" --by a3 --project conc1 >'${outs}/o3' 2>&1; echo $? >'${outs}/r3'`,
    `node '${SCRIPT}' backlog done race --evidence "PR 5" --project conc1 >'${outs}/od' 2>&1; echo $? >'${outs}/rd'`,
  ];
  execFileSync('sh', ['-c', raceCmds.map(c => `(${c}) &`).join(' ') + ' wait'], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank } });
  assert.equal(Number(readFileSync(join(outs, 'rd'), 'utf8')), 0);
  assert.equal(existsSync(join(bank, 'work/conc1/backlog/race.md')), false);
  const doneDir = join(bank, 'work/conc1/backlog/done');
  const doneFile = readdirSync(doneDir).find(n => n.startsWith('race-'));
  assert.ok(doneFile);
  const doneTxt = readFileSync(join(doneDir, doneFile), 'utf8');
  assert.match(doneTxt, /^status: done$/m);
  assert.match(doneTxt, /^Done: PR 5$/m);
  for (const i of [1, 2, 3]) {
    const rc = Number(readFileSync(join(outs, `r${i}`), 'utf8'));
    if (rc === 0) assert.match(doneTxt, new RegExp(`a${i}: c${i}`), `comment c${i} exited 0 but was lost`);
  }
});

test('backlog todo --replace: replaces open todo text without changing checkbox state, preserves unrelated text, validates inputs', async () => {
  const bank = SHARED_BANK, repo = mkrepo('tdrep');
  const f = join(bank, 'work/tdrep/backlog/t.md');
  const initial = [
    '---',
    'created: 2026-11-21',
    'kind: feat',
    'status: running',
    'assignee: antigravity',
    '---',
    '# T',
    'Intent: ship',
    'Parent: par',
    'Todo:',
    '- [x] already done',
    '- [ ] legacy one (blocked: wait)',
    '- [ ] legacy two when ready',
    'Plan: work/tdrep/docs/t/plan.md',
    '## Notes',
    'handoff text',
    '- [ ] notes open',
    '- [x] notes done',
    '## Comments',
    '- 2026-11-21 10:00 dispatcher: started',
    '',
  ].join('\n');
  put(bank, 'work/tdrep/backlog/t.md', initial);

  for (const args of [
    ['--replace'],
    ['--replace', '1'],
    ['--replace', '1', ''],
    ['--replace', '1', '   '],
    ['--replace', '1', '--done', '1'],
    ['--replace', '--done', '1'],
    ['--replace', '0', 'x'],
    ['--replace', '3', 'x'],
    ['--replace', '-1', 'x'],
    ['--replace', '1.5', 'x'],
    ['--replace', 'abc', 'x'],
    ['--replace', '1,2', 'x'],
    ['--replace', '1', 'one', 'extra'],
  ]) {
    const r = await bl(repo, 'todo', 't', ...args, '--project', 'tdrep');
    assert.equal(r.status, 2, `expected exit 2 for ${JSON.stringify(args)}`);
    assert.equal(readFileSync(f, 'utf8'), initial, `file mutated for ${JSON.stringify(args)}`);
  }

  const onlyDone = join(bank, 'work/tdrep/backlog/doneonly.md');
  const onlyDoneTxt = '---\nstatus: running\n---\n# D\nTodo:\n- [x] finished\n';
  put(bank, 'work/tdrep/backlog/doneonly.md', onlyDoneTxt);
  const rd = await bl(repo, 'todo', 'doneonly', '--replace', '1', 'nope', '--project', 'tdrep');
  assert.equal(rd.status, 2);
  assert.match(rd.stderr, /no open todo lines/);
  assert.equal(readFileSync(onlyDone, 'utf8'), onlyDoneTxt);

  const r1 = await bl(repo, 'todo', '--replace', '1', 'clean step one', 't', '--replace', '2', 'clean step two\n- [x] fake', '--project', 'tdrep');
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(r1.stdout.trim(), 'updated todo: t');
  assert.equal(stripTouched(readFileSync(f, 'utf8')), [
    '---',
    'created: 2026-11-21',
    'kind: feat',
    'status: running',
    'assignee: antigravity',
    '---',
    '# T',
    'Intent: ship',
    'Parent: par',
    'Todo:',
    '- [ ] clean step one',
    '- [ ] clean step two - [x] fake',
    '- [x] already done',
    'Plan: work/tdrep/docs/t/plan.md',
    '## Notes',
    'handoff text',
    '- [ ] notes open',
    '- [x] notes done',
    '## Comments',
    '- 2026-11-21 10:00 dispatcher: started',
    '',
  ].join('\n'));

  const r2 = await bl(repo, 'todo', 't', '--replace', '1', 'revised step one', '--done', '2', '--add', 'step three', '--project', 'tdrep');
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(stripTouched(readFileSync(f, 'utf8')), [
    '---',
    'created: 2026-11-21',
    'kind: feat',
    'status: running',
    'assignee: antigravity',
    '---',
    '# T',
    'Intent: ship',
    'Parent: par',
    'Todo:',
    '- [ ] revised step one',
    '- [ ] step three',
    '- [x] already done',
    '- [x] clean step two - [x] fake',
    'Plan: work/tdrep/docs/t/plan.md',
    '## Notes',
    'handoff text',
    '- [ ] notes open',
    '- [x] notes done',
    '## Comments',
    '- 2026-11-21 10:00 dispatcher: started',
    '',
  ].join('\n'));
});

test('backlog todo --replace: concurrent replacements and sibling mutations preserve all updates without torn files', async () => {
  const bank = SHARED_BANK, repo = mkrepo('concrep');
  put(bank, 'work/concrep/backlog/c.md', [
    '---',
    'created: 2026-11-21',
    'kind: feat',
    'status: ready',
    'assignee: claude',
    '---',
    '# C',
    'Intent: ship',
    'Todo:',
    '- [ ] old first',
    '- [ ] old second',
    '- [x] kept done',
    '## Notes',
    'keep handoff',
    '',
  ].join('\n'));
  const outs = tmp();
  const cmds = [
    `node '${SCRIPT}' backlog todo c --replace 1 "new first" --project concrep >'${outs}/o1' 2>&1; echo $? >'${outs}/r1'`,
    `node '${SCRIPT}' backlog todo c --replace 2 "new second" --project concrep >'${outs}/o2' 2>&1; echo $? >'${outs}/r2'`,
    `node '${SCRIPT}' backlog todo c --add "added third" --project concrep >'${outs}/o3' 2>&1; echo $? >'${outs}/r3'`,
    `node '${SCRIPT}' backlog comment c "parallel note" --by w1 --project concrep >'${outs}/o4' 2>&1; echo $? >'${outs}/r4'`,
    `node '${SCRIPT}' backlog status c running --dispatch ctx_rep --project concrep >'${outs}/o5' 2>&1; echo $? >'${outs}/r5'`,
  ];
  execFileSync('sh', ['-c', cmds.map(c => `(${c}) &`).join(' ') + ' wait'], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank } });
  for (let i = 1; i <= 5; i++) {
    assert.equal(Number(readFileSync(join(outs, `r${i}`), 'utf8')), 0, readFileSync(join(outs, `o${i}`), 'utf8'));
  }
  const txt = readFileSync(join(bank, 'work/concrep/backlog/c.md'), 'utf8');
  assert.match(txt, /^status: running$/m);
  assert.match(txt, /^dispatch: ctx_rep$/m);
  assert.match(txt, /^- \[ \] new first$/m);
  assert.match(txt, /^- \[ \] new second$/m);
  assert.match(txt, /^- \[ \] added third$/m);
  assert.match(txt, /^- \[x\] kept done$/m);
  assert.doesNotMatch(txt, /old first|old second/);
  assert.match(txt, /## Notes\nkeep handoff\n## Comments\n.*w1: parallel note/s);
});

test('backlog todo: rejects overlapping --done and --replace indices regardless of argument order', async () => {
  const bank = SHARED_BANK, repo = mkrepo('tdov');
  const f = join(bank, 'work/tdov/backlog/t.md');
  const initial = [
    '---',
    'status: running',
    '---',
    '# T',
    'Intent: ship',
    'Todo:',
    '- [ ] first',
    '- [ ] second',
    '- [x] pre done',
    '',
  ].join('\n');
  put(bank, 'work/tdov/backlog/t.md', initial);

  for (const args of [
    ['t', '--done', '1', '--replace', '1', 'new first'],
    ['t', '--replace', '1', 'new first', '--done', '1'],
    ['t', '--done', '2,1', '--replace', '1', 'new first'],
    ['t', '--replace', '2', 'new second', '--done', '1,2'],
    ['--replace', '1', 'new first', 't', '--done', '1'],
    ['t', '--done', '1', '--replace', '1', 'new first', '--add', 'third'],
  ]) {
    const r = await bl(repo, 'todo', ...args, '--project', 'tdov');
    assert.equal(r.status, 2, `expected exit 2 for ${JSON.stringify(args)}`);
    assert.match(r.stderr, /cannot both --done and --replace todo index/);
    assert.equal(readFileSync(f, 'utf8'), initial, `file mutated for ${JSON.stringify(args)}`);
  }
});

test('backlog todo: preserves empty argv elements so malformed --replace cannot shift and mutate wrong item', async () => {
  const bank = SHARED_BANK, repo = mkrepo('tdemp');
  const f = join(bank, 'work/tdemp/backlog/t.md');
  const initial = [
    '---',
    'status: running',
    '---',
    '# T',
    'Intent: ship',
    'Todo:',
    '- [ ] first',
    '- [ ] second',
    '',
  ].join('\n');
  put(bank, 'work/tdemp/backlog/t.md', initial);

  for (const args of [
    ['t', '--replace', '', '2', 'shifted'],
    ['t', '--replace', '1', '', 'shifted'],
    ['t', '--replace', '1', '', '--replace', '2', 'valid'],
    ['t', '--replace', '1', '', '--done', '2'],
    ['--replace', '', '2', 'shifted', 't'],
    ['--replace', '1', '', 'shifted', 't'],
    ['t', '--add', '', 'shifted'],
    ['t', '--done', '', '1'],
  ]) {
    const r = await bl(repo, 'todo', ...args, '--project', 'tdemp');
    assert.equal(r.status, 2, `expected exit 2 for ${JSON.stringify(args)}`);
    assert.equal(readFileSync(f, 'utf8'), initial, `file mutated for ${JSON.stringify(args)}`);
  }
});

test('backlog todo: rejects unknown or foreign flags without mutating item', async () => {
  const bank = SHARED_BANK, repo = mkrepo('tdflg');
  const f = join(bank, 'work/tdflg/backlog/t.md');
  const initial = [
    '---',
    'status: running',
    '---',
    '# T',
    'Intent: ship',
    'Todo:',
    '- [ ] first',
    '- [ ] second',
    '',
  ].join('\n');
  put(bank, 'work/tdflg/backlog/t.md', initial);

  for (const args of [
    ['t', '--unknown'],
    ['t', '--add', 'extra', '--unknown'],
    ['t', '--add', 'extra', '--unknown', 'val'],
    ['t', '--done', '1', '--force'],
    ['t', '--add', 'extra', '--by', 'alice'],
    ['t', '--replace', '1', 'updated', '--intent', 'hijack'],
    ['t', '--replace', '1', 'updated', '--kind', 'fix'],
    ['t', '--done', '1', '--comment', 'note'],
    ['t', '--add', 'extra', '--waits-on', 'other'],
    ['t', '--add', 'extra', '--'],
    ['t', '--add', 'extra', '-x'],
    ['--unknown', 't', '--add', 'extra'],
  ]) {
    const r = await bl(repo, 'todo', ...args, '--project', 'tdflg');
    assert.equal(r.status, 2, `expected exit 2 for ${JSON.stringify(args)}`);
    assert.equal(readFileSync(f, 'utf8'), initial, `file mutated for ${JSON.stringify(args)}`);
  }
});

test('backlog status --intent and --waits-on: derives lane automatically and preserves dispatcher-set lanes', async () => {
  const bank = SHARED_BANK, repo = mkrepo('drv1');
  setPrefix(bank, 'drv1', 'DR');
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Blocker', '--id', 'blocker', '--intent', 'b done', '--project', 'drv1')).status, 0);
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Idea', '--id', 'idea', '--project', 'drv1')).status, 0);
  const f = join(bank, 'work/drv1/backlog/idea.md');
  assert.match(readFileSync(f, 'utf8'), /^status: triage$/m);

  const r1 = await bl(repo, 'status', 'idea', '--intent', 'idea done', '--project', 'drv1');
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(r1.stdout.trim(), 'idea: triage -> ready');
  assert.match(readFileSync(f, 'utf8'), /^status: ready$/m);
  assert.match(readFileSync(f, 'utf8'), /^Intent: idea done$/m);

  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Idea Two', '--id', 'idea-two', '--project', 'drv1')).status, 0);
  const r1b = await bl(repo, 'status', 'idea-two', 'triage', '--intent', 'two done', '--project', 'drv1');
  assert.equal(r1b.status, 0, r1b.stderr);
  assert.equal(r1b.stdout.trim(), 'idea-two: triage -> ready');
  assert.match(readFileSync(join(bank, 'work/drv1/backlog/idea-two.md'), 'utf8'), /^status: ready$/m);

  const r2 = await bl(repo, 'status', 'idea', '--waits-on', 'blocker', '--project', 'drv1');
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(r2.stdout.trim(), 'idea: ready -> todo');
  assert.match(readFileSync(f, 'utf8'), /^status: todo$/m);
  assert.match(readFileSync(f, 'utf8'), /^waits-on: blocker$/m);

  const r3 = await bl(repo, 'status', 'idea', '--intent', 'refined intent', '--project', 'drv1');
  assert.equal(r3.status, 0, r3.stderr);
  assert.equal(r3.stdout.trim(), 'idea: todo -> todo');
  assert.match(readFileSync(f, 'utf8'), /^status: todo$/m);
  assert.match(readFileSync(f, 'utf8'), /^waits-on: blocker$/m);
  assert.match(readFileSync(f, 'utf8'), /^Intent: refined intent$/m);

  const r3b = await bl(repo, 'status', 'idea', 'triage', '--intent', 'triage intent item', '--project', 'drv1');
  assert.equal(r3b.status, 0, r3b.stderr);
  assert.equal(r3b.stdout.trim(), 'idea: todo -> todo');
  assert.match(readFileSync(f, 'utf8'), /^status: todo$/m);
  assert.match(readFileSync(f, 'utf8'), /^waits-on: blocker$/m);
  assert.match(readFileSync(f, 'utf8'), /^Intent: triage intent item$/m);

  const r3c = await bl(repo, 'status', 'idea', '--waits-on', 'CI is green', '--project', 'drv1');
  assert.equal(r3c.status, 0, r3c.stderr);
  assert.match(readFileSync(f, 'utf8'), /^status: todo$/m);
  assert.match(readFileSync(f, 'utf8'), /^waits-on: CI is green$/m);
  const r3d = await bl(repo, 'status', 'idea', '--intent', 'refined cond', '--project', 'drv1');
  assert.equal(r3d.status, 0, r3d.stderr);
  assert.equal(r3d.stdout.trim(), 'idea: todo -> todo');
  assert.match(readFileSync(f, 'utf8'), /^status: todo$/m);
  assert.match(readFileSync(f, 'utf8'), /^waits-on: CI is green$/m);
  assert.match(readFileSync(f, 'utf8'), /^Intent: refined cond$/m);
  const r3e = await bl(repo, 'status', 'idea', 'triage', '--intent', 'triage intent cond', '--project', 'drv1');
  assert.equal(r3e.status, 0, r3e.stderr);
  assert.equal(r3e.stdout.trim(), 'idea: todo -> todo');
  assert.match(readFileSync(f, 'utf8'), /^status: todo$/m);
  assert.match(readFileSync(f, 'utf8'), /^waits-on: CI is green$/m);
  assert.match(readFileSync(f, 'utf8'), /^Intent: triage intent cond$/m);

  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Wait Done', '--id', 'wait-done', '--intent', 'wd done', '--waits-on', 'blocker', '--project', 'drv1')).status, 0);
  const wdFile = join(bank, 'work/drv1/backlog/wait-done.md');

  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Bare', '--id', 'bare', '--project', 'drv1')).status, 0);
  assert.equal((await bl(repo, 'status', 'bare', '--waits-on', 'blocker', '--project', 'drv1')).status, 2);

  assert.equal((await bl(repo, 'done', 'blocker', '--project', 'drv1')).status, 0);
  const r3f = await bl(repo, 'status', 'wait-done', 'triage', '--intent', 'wd ready', '--project', 'drv1');
  assert.equal(r3f.status, 0, r3f.stderr);
  assert.equal(r3f.stdout.trim(), 'wait-done: todo -> ready');
  assert.match(readFileSync(wdFile, 'utf8'), /^status: ready$/m);
  assert.doesNotMatch(readFileSync(wdFile, 'utf8'), /^waits-on:/m);
  assert.equal((await bl(repo, 'status', 'idea', 'ready', '--project', 'drv1')).status, 0);
  assert.equal((await bl(repo, 'assign', 'idea', 'antigravity', '--project', 'drv1')).status, 0);
  for (const [lane, extra] of /** @type {[string, string[]][]} */ ([['running', ['--dispatch', 'ctx_d1']], ['review', []], ['blocked', ['--comment', 'CI broken upstream']]])) {
    assert.equal((await bl(repo, 'status', 'idea', lane, ...extra, '--project', 'drv1')).status, 0);
    const keep = await bl(repo, 'status', 'idea', '--intent', `intent in ${lane}`, '--project', 'drv1');
    assert.equal(keep.status, 0, keep.stderr);
    assert.equal(keep.stdout.trim(), `idea: ${lane} -> ${lane}`);
    assert.match(readFileSync(f, 'utf8'), new RegExp(`^status: ${lane}$`, 'm'));
    assert.equal((await bl(repo, 'status', 'idea', '--waits-on', 'CI green', '--project', 'drv1')).status, 2);
  }
});

test('backlog list: cleanup block shows idle links, all-children-done parents, and done open Todos (max 5/item, clipped 100, uncapped total); no worktree lines', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blcl', 'main'), today = localToday(), old = localToday(new Date(Date.now() - 5 * 864e5));
  const wtOrphan = join(tmp(), 'wt-orphan');
  g(repo, 'worktree', 'add', '-q', wtOrphan, '-b', 'feat-orphan');
  put(bank, 'work/blcl/backlog/par.md', '# P\n');
  put(bank, 'work/blcl/backlog/open-par.md', '# Q\n');
  put(bank, 'work/blcl/backlog/open-kid.md', '# kid\nParent: open-par\nTodo:\n- [ ] x\n');
  put(bank, 'work/blcl/backlog/done/c1-2026-11-05.md', '# c1\nParent: par\nDone: x\n');
  put(bank, 'work/blcl/backlog/done/c2-2026-11-06.md', '# c2\nParent: par\nDone: y\n');
  put(bank, 'work/blcl/backlog/done/c9-2026-11-06.md', '# c9\nParent: open-par\nDone: y\n');
  put(bank, `work/blcl/backlog/done/x-${today}.md`, '# x\nDone: PR 1 merged\nTodo:\n- [ ] merge step\n');
  put(bank, `work/blcl/backlog/done/y-${old}.md`, '# y\nDone: PR 2 merged\nTodo:\n- [ ] old step\n');
  const todos = Array.from({ length: 8 }, (_, n) => `- [ ] t${n} ${'z'.repeat(150)}`).join('\n');
  put(bank, `work/blcl/backlog/done/big-${today}.md`, `# big\nDone: x\nTodo:\n${todos}\n`);
  for (let n = 0; n < 12; n++) {
    const id = `i${String(n).padStart(2, '0')}`;
    put(bank, `work/blcl/backlog/${id}.md`, `# ${id}\n`);
    put(bank, `work/blcl/backlog/${id}.claim`, `feat-${id}\ncheckout: /nonexistent\nlinked: 2026-11-01T00:00:00.000Z\n`);
  }
  const r = await bl(repo, 'list');
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout;
  assert.match(out, /^Cleanup \(commands in the protocol\):$/m);
  for (let n = 0; n < 12; n++) {
    const id = `i${String(n).padStart(2, '0')}`;
    assert.match(out, new RegExp(`^idle link: ${id} \\[checkout missing\\] feat-${id} \\(backlog release ${id}\\)$`, 'm'));
  }
  assert.doesNotMatch(out, /more cleanup lines/);
  assert.doesNotMatch(out, /worktree without item|worktree of done item/);
  assert.match(out, /^par: all children done$/m);
  assert.doesNotMatch(out, /^open-par: all children done$/m);
  assert.match(out, new RegExp(`^done x \\(${today}\\) has open Todo: merge step$`, 'm'));
  assert.doesNotMatch(out, /old step/);
  const bigLines = out.split('\n').filter(l => l.startsWith('done big'));
  assert.equal(bigLines.length, 5);
  assert.match(bigLines[0], /has open Todo: t0 z+/);
  assert.ok(bigLines[0].split('open Todo: ')[1].length <= 100, bigLines[0]);
  assert.match(out, new RegExp(`^…3 more in done/big-${today}\\.md$`, 'm'));
});

test('backlog list: no cleanup header without cleanup lines; unreadable done dir drops cleanup block only', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const bank = SHARED_BANK, repo = mkrepo('blcl2');
  put(bank, 'work/blcl2/backlog/x.md', '# x\n');
  assert.doesNotMatch((await bl(repo, 'list')).stdout, /Cleanup/);
  const d = join(bank, 'work/blcl2/backlog/done');
  put(bank, 'work/blcl2/backlog/done/a-2026-11-05.md', '# a\n');
  chmodSync(d, 0o000);
  try {
    const out = (await bl(repo, 'list')).stdout;
    assert.match(out, /^- x$/m);
    assert.doesNotMatch(out, /Cleanup/);
  } finally { chmodSync(d, 0o755); }
});

test('backlog release, drop, done: link held by another branch without --force prints taken by owner, exits 1, leaves item and claim unchanged', async () => {
  const bank = SHARED_BANK, repo = mkrepo('blhold');
  setPrefix(bank, 'blhold', 'BH');
  const wt1 = join(tmp(), 'wt1'), wt2 = join(tmp(), 'wt2');
  g(repo, 'worktree', 'add', '-q', wt1, '-b', 'feat-holder');
  g(repo, 'worktree', 'add', '-q', wt2, '-b', 'feat-other');
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Held Item', '--id', 'held-item', '--intent', 'done')).status, 0);
  assert.equal((await bl(wt1, 'claim', 'held-item')).status, 0);
  const itemFile = join(bank, 'work/blhold/backlog/held-item.md');
  const claimFile = join(bank, 'work/blhold/backlog/held-item.claim');
  const origItem = readFileSync(itemFile, 'utf8'), origClaim = readFileSync(claimFile, 'utf8');
  for (const verb of ['release', 'drop', 'done']) {
    const r = await bl(wt2, verb, 'held-item');
    assert.equal(r.status, 1, verb);
    assert.match(r.stdout, /^held-item taken by feat-holder;/, verb);
    assert.equal(readFileSync(itemFile, 'utf8'), origItem, verb);
    assert.equal(readFileSync(claimFile, 'utf8'), origClaim, verb);
  }
});

test('backlog done: today\'s done file exists exits 2 with already marked done and leaves item open', async () => {
  const bank = SHARED_BANK, repo = mkrepo('bldup');
  setPrefix(bank, 'bldup', 'BD');
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Dup Done', '--id', 'dup-done', '--intent', 'done')).status, 0);
  const itemFile = join(bank, 'work/bldup/backlog/dup-done.md');
  const origItem = readFileSync(itemFile, 'utf8');
  const d0 = localToday();
  const doneFile = join(bank, 'work/bldup/backlog/done', `dup-done-${d0}.md`);
  put(bank, `work/bldup/backlog/done/dup-done-${d0}.md`, 'EXISTING DONE\n');
  const r = await bl(repo, 'done', 'dup-done');
  if (localToday() === d0) {
    assert.equal(r.status, 2);
    assert.equal(r.stderr, 'dup-done already marked done\n');
    assert.equal(readFileSync(itemFile, 'utf8'), origItem);
    assert.equal(readFileSync(doneFile, 'utf8'), 'EXISTING DONE\n');
  }
});

test('backlog list: [idle <n>d] suffix from last status change, comment or Todo tick; thresholds from config env; done items never flagged', async () => {
  const bank = SHARED_BANK, repo = mkrepo('idle1');
  const daysAgo = (/** @type {number} */ d) => new Date(Date.now() - d * 864e5);
  const clockStr = (/** @type {Date} */ d) => { const z = (/** @type {number} */ n) => String(n).padStart(2, '0'); return `${z(d.getHours())}:${z(d.getMinutes())}`; };
  put(bank, 'work/idle1/backlog/touched-item.md', `---\ncreated: 2026-01-01\nkind: feat\nstatus: ready\ntouched: ${daysAgo(31).toISOString()}\n---\nIntent: finish touched\n# Touched\n- [ ] x\n`);
  const c = daysAgo(15.5);
  put(bank, 'work/idle1/backlog/comment-item.md', `---\ncreated: 2026-01-01\nkind: fix\nstatus: ready\n---\nIntent: finish comment\n# Comment\n## Comments\n- ${localToday(c)} ${clockStr(c)} dispatcher: note\n`);
  put(bank, 'work/idle1/backlog/created-item.md', `---\ncreated: ${localToday(daysAgo(8))}\nkind: chore\nstatus: ready\n---\nIntent: finish created\n# Created\n- [ ] x\n`);
  put(bank, 'work/idle1/backlog/fresh-item.md', `---\ncreated: ${localToday(daysAgo(0))}\nkind: chore\nstatus: ready\n---\nIntent: finish fresh\n# Fresh\nTodo:\n- [ ] x\n`);

  const r = await bl(repo, 'list');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /touched-item.*\[idle 31d\]$/m);
  assert.match(r.stdout, /comment-item.*\[idle 15d\]$/m);
  assert.match(r.stdout, /created-item.*\[idle 8d\]$/m);
  const freshRow = r.stdout.split('\n').find(l => l.includes('fresh-item'));
  assert.ok(freshRow, 'fresh item listed');
  assert.doesNotMatch(freshRow, /\[idle /);

  const prevAmber = process.env.BANK_IDLE_AMBER_DAYS;
  process.env.BANK_IDLE_AMBER_DAYS = '60';
  let raised;
  try { raised = await bl(repo, 'list'); }
  finally {
    if (prevAmber === undefined) delete process.env.BANK_IDLE_AMBER_DAYS;
    else process.env.BANK_IDLE_AMBER_DAYS = prevAmber;
  }
  assert.equal(raised.status, 0, raised.stderr);
  assert.doesNotMatch(raised.stdout, /\[idle /);

  assert.equal((await bl(repo, 'status', 'touched-item', 'blocked', '--comment', 'CI broken upstream')).status, 0);
  const after = await bl(repo, 'list');
  const blockedRow = after.stdout.split('\n').find(l => l.includes('touched-item'));
  assert.ok(blockedRow, 'moved item listed');
  assert.doesNotMatch(blockedRow, /\[idle /);

  assert.equal((await bl(repo, 'todo', 'fresh-item', '--done', '1')).status, 0);
  assert.match(readFileSync(join(bank, 'work/idle1/backlog/fresh-item.md'), 'utf8'), /^touched: \S/m);

  assert.equal((await bl(repo, 'release', 'created-item')).status, 0);
  assert.equal((await bl(repo, 'done', 'created-item')).status, 0);
  const doneList = await bl(repo, 'list');
  assert.doesNotMatch(doneList.stdout, /created-item.*\[idle /);
  assert.doesNotMatch(doneList.stdout, /\[idle 8d\]/);
});

test('backlog add and status: --measure, --cause and --catchable write header lines and validate values', async () => {
  const bank = SHARED_BANK, repo = mkrepo('mcf1');
  setPrefix(bank, 'mcf1', 'MC');
  const badMeasure = await bl(repo, 'add', '--kind', 'feat', 'Bad Measure', '--measure', 'no-such-measure', '--project', 'mcf1');
  assert.equal(badMeasure.status, 2);
  assert.match(badMeasure.stderr, /unknown measure id no-such-measure \(known: .*session-start-chars/);
  assert.equal(existsSync(join(bank, 'work/mcf1/backlog/bad-measure.md')), false);

  const badCatchable = await bl(repo, 'add', '--kind', 'fix', 'Bad Catchable', '--catchable', 'maybe', '--project', 'mcf1');
  assert.equal(badCatchable.status, 2);
  assert.match(badCatchable.stderr, /--catchable must be yes or no/);
  assert.equal(existsSync(join(bank, 'work/mcf1/backlog/bad-catchable.md')), false);

  const emptyCause = await bl(repo, 'add', '--kind', 'fix', 'Empty Cause', '--cause', '   ', '--project', 'mcf1');
  assert.equal(emptyCause.status, 2);
  assert.equal(existsSync(join(bank, 'work/mcf1/backlog/empty-cause.md')), false);

  const parent = await bl(repo, 'add', '--kind', 'feat', 'Parent Item', '--id', 'parent-item', '--intent', 'parent done', '--project', 'mcf1');
  assert.equal(parent.status, 0, parent.stderr);

  const ok = await bl(
    repo, 'add', '--kind', 'fix', 'Good Item', '--id', 'good-item',
    '--intent', 'fix it',
    '--parent', 'parent-item',
    '--measure', 'session-start-chars',
    '--cause', 'bin/feature/context.mjs:10',
    '--catchable', 'yes',
    '--project', 'mcf1',
  );
  assert.equal(ok.status, 0, ok.stderr);
  const f = join(bank, 'work/mcf1/backlog/good-item.md');
  const txt = readFileSync(f, 'utf8');
  assert.match(txt, /# Good Item\nIntent: fix it\nParent: parent-item\nMeasure: session-start-chars\nCause: bin\/feature\/context\.mjs:10\ncatchable: yes\nTodo:\n/);

  const plain = await bl(repo, 'add', '--kind', 'fix', 'Plain Item', '--id', 'plain-item', '--intent', 'fix plain', '--project', 'mcf1');
  assert.equal(plain.status, 0, plain.stderr);
  const pf = join(bank, 'work/mcf1/backlog/plain-item.md');

  const badStatusMeasure = await bl(repo, 'status', 'plain-item', '--measure', 'unknown-id', '--project', 'mcf1');
  assert.equal(badStatusMeasure.status, 2);
  assert.match(badStatusMeasure.stderr, /unknown measure id unknown-id \(known: .*session-start-chars/);

  const badStatusCatchable = await bl(repo, 'status', 'plain-item', '--catchable', 'nope', '--project', 'mcf1');
  assert.equal(badStatusCatchable.status, 2);

  const editMeasure = await bl(repo, 'status', 'plain-item', '--measure', 'session-start-chars', '--project', 'mcf1');
  assert.equal(editMeasure.status, 0, editMeasure.stderr);
  assert.match(editMeasure.stdout, /plain-item: ready -> ready/);

  const editCause = await bl(repo, 'status', 'plain-item', '--cause', 'PR 642', '--catchable', 'no', '--project', 'mcf1');
  assert.equal(editCause.status, 0, editCause.stderr);
  assert.match(editCause.stdout, /plain-item: ready -> ready/);
  const pTxt = readFileSync(pf, 'utf8');
  assert.match(pTxt, /# Plain Item\nIntent: fix plain\nMeasure: session-start-chars\nCause: PR 642\ncatchable: no\nTodo:\n/);

  const withStatus = await bl(repo, 'status', 'plain-item', 'review', '--measure', 'recorded-mistakes', '--project', 'mcf1');
  assert.equal(withStatus.status, 0, withStatus.stderr);
  assert.match(readFileSync(pf, 'utf8'), /^status: review$/m);
  assert.match(readFileSync(pf, 'utf8'), /^Measure: recorded-mistakes$/m);
});

test('backlog author identity: --by wins over role-map, role-map over user, no handle gives user, comment ignores assignee', async () => {
  const bank = SHARED_BANK, repo = mkrepo('auth1');
  put(bank, 'work/auth1/backlog/it.md', '---\ncreated: 2026-11-21\nkind: feat\nstatus: ready\nassignee: opencode\n---\n# It\nIntent: x\nTodo:\n');
  const f = join(bank, 'work/auth1/backlog/it.md');
  writeRoleEntry('term_auth1', 'reviewer', { bank });

  const prevHandle = process.env.ORCA_TERMINAL_HANDLE;
  try {
    delete process.env.ORCA_TERMINAL_HANDLE;
    assert.equal((await bl(repo, 'comment', 'it', 'no-handle comment', '--project', 'auth1')).status, 0);
    assert.equal((await bl(repo, 'status', 'it', 'blocked', '--comment', 'no-handle blocked', '--project', 'auth1')).status, 0);
    assert.equal((await bl(repo, 'assign', 'it', 'antigravity', '--project', 'auth1')).status, 0);

    process.env.ORCA_TERMINAL_HANDLE = 'term_auth1';
    assert.equal((await bl(repo, 'comment', 'it', 'role comment', '--project', 'auth1')).status, 0);
    assert.equal((await bl(repo, 'status', 'it', 'blocked', '--comment', 'role blocked', '--project', 'auth1')).status, 0);
    assert.equal((await bl(repo, 'assign', 'it', 'claude', '--project', 'auth1')).status, 0);

    assert.equal((await bl(repo, 'comment', 'it', 'explicit comment', '--by', 'dispatcher', '--project', 'auth1')).status, 0);
    assert.equal((await bl(repo, 'status', 'it', 'blocked', '--comment', 'explicit blocked', '--by', 'brainstormer', '--project', 'auth1')).status, 0);
    assert.equal((await bl(repo, 'assign', 'it', 'opencode', '--by', 'dispatcher', '--project', 'auth1')).status, 0);
  } finally {
    if (prevHandle === undefined) delete process.env.ORCA_TERMINAL_HANDLE;
    else process.env.ORCA_TERMINAL_HANDLE = prevHandle;
  }

  const comments = readFileSync(f, 'utf8').split('## Comments\n')[1].trim().split('\n');
  assert.equal(comments.length, 9);
  assert.match(comments[0], /user: no-handle comment$/);
  assert.match(comments[1], /user: no-handle blocked$/);
  assert.match(comments[2], /user: assignee opencode -> antigravity$/);
  assert.match(comments[3], /reviewer: role comment$/);
  assert.match(comments[4], /reviewer: role blocked$/);
  assert.match(comments[5], /reviewer: assignee antigravity -> claude$/);
  assert.match(comments[6], /dispatcher: explicit comment$/);
  assert.match(comments[7], /brainstormer: explicit blocked$/);
  assert.match(comments[8], /dispatcher: assignee claude -> opencode$/);
});

test('backlog comment: ORCA_AGENT_LAUNCH with unregistered handle does not poll or write role-map miss log', async () => {
  const bank = SHARED_BANK, repo = mkrepo('auth2');
  put(bank, 'work/auth2/backlog/it.md', '---\ncreated: 2026-11-21\nkind: feat\nstatus: ready\n---\n# It\nIntent: x\nTodo:\n');
  const f = join(bank, 'work/auth2/backlog/it.md');
  const missLog = roleMissLogPath(bank);
  rmSync(missLog, { force: true });

  const prevHandle = process.env.ORCA_TERMINAL_HANDLE;
  const prevLaunch = process.env.ORCA_AGENT_LAUNCH;
  let res;
  try {
    process.env.ORCA_AGENT_LAUNCH = '1';
    process.env.ORCA_TERMINAL_HANDLE = 'term_unregistered';
    res = await bl(repo, 'comment', 'it', 'orca unregistered', '--project', 'auth2');
  } finally {
    if (prevHandle === undefined) delete process.env.ORCA_TERMINAL_HANDLE;
    else process.env.ORCA_TERMINAL_HANDLE = prevHandle;
    if (prevLaunch === undefined) delete process.env.ORCA_AGENT_LAUNCH;
    else process.env.ORCA_AGENT_LAUNCH = prevLaunch;
  }

  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
  assert.equal(existsSync(missLog), false);
  assert.match(readFileSync(f, 'utf8'), /user: orca unregistered$/m);
});

test('backlog key: assignment, prefix collision, overview override, invalid prefix, done/ scan', async () => {
  const bank = SHARED_BANK;
  const lbf = mkrepo('luna-bank-framework');
  const a1 = await bl(lbf, 'add', '--kind', 'feat', 'First Item', '--intent', 'done');
  assert.equal(a1.status, 0, a1.stderr);
  assert.equal(a1.stdout.trim(), 'lbf-1-first-item');
  assert.match(readFileSync(join(bank, 'work/luna-bank-framework/backlog/lbf-1-first-item.md'), 'utf8'), /^key: LBF-1$/m);

  const a2 = await bl(lbf, 'add', '--kind', 'fix', 'Second Item', '--intent', 'done');
  assert.equal(a2.status, 0, a2.stderr);
  assert.match(readFileSync(join(bank, 'work/luna-bank-framework/backlog/lbf-2-second-item.md'), 'utf8'), /^key: LBF-2$/m);

  assert.equal((await bl(lbf, 'done', 'LBF-2', '--evidence', 'ok')).status, 0);
  const a3 = await bl(lbf, 'add', '--kind', 'chore', 'Third Item', '--intent', 'done');
  assert.equal(a3.status, 0, a3.stderr);
  assert.match(readFileSync(join(bank, 'work/luna-bank-framework/backlog/lbf-3-third-item.md'), 'utf8'), /^key: LBF-3$/m);

  const ab1 = mkrepo('alpha-beta'), ab2 = mkrepo('apple-banana');
  assert.equal((await bl(ab1, 'add', '--kind', 'feat', 'Alpha One', '--intent', 'done')).status, 0);
  assert.equal((await bl(ab2, 'add', '--kind', 'feat', 'Apple One', '--intent', 'done')).status, 0);
  assert.match(readFileSync(join(bank, 'work/alpha-beta/backlog/ab-1-alpha-one.md'), 'utf8'), /^key: AB-1$/m);
  assert.match(readFileSync(join(bank, 'work/apple-banana/backlog/ab-1-apple-one.md'), 'utf8'), /^key: AB-1$/m);

  const single = mkrepo('soloproj');
  const bad1 = await bl(single, 'add', '--kind', 'feat', 'Solo Item', '--intent', 'done');
  assert.equal(bad1.status, 2);
  assert.match(bad1.stderr, /Key prefix:/);
  assert.equal(existsSync(join(bank, 'work/soloproj/backlog/solo-item.md')), false);

  const tooLong = mkrepo('a-b-c-d-e-f-g');
  const bad7 = await bl(tooLong, 'add', '--kind', 'feat', 'Long Prefix', '--intent', 'done');
  assert.equal(bad7.status, 2);
  assert.match(bad7.stderr, /Key prefix:/);

  put(bank, 'knowledge/soloproj/overview.md', '---\nsource: test\ncreated: 2026-11-01\nsummary: x\n---\n## Purpose\nx\n## Aliases\nKey prefix: SOLO\n');
  const ov = await bl(single, 'add', '--kind', 'feat', 'Solo Item', '--intent', 'done');
  assert.equal(ov.status, 0, ov.stderr);
  assert.equal(ov.stdout.trim(), 'solo-1-solo-item');
  assert.match(readFileSync(join(bank, 'work/soloproj/backlog/solo-1-solo-item.md'), 'utf8'), /^key: SOLO-1$/m);

  put(bank, 'knowledge/alpha-beta/overview.md', '---\nsource: test\ncreated: 2026-11-01\nsummary: x\n---\n## Aliases\nKey prefix: ALPH\n');
  const ov2 = await bl(ab1, 'add', '--kind', 'feat', 'Alpha Two', '--intent', 'done');
  assert.equal(ov2.status, 0, ov2.stderr);
  assert.match(readFileSync(join(bank, 'work/alpha-beta/backlog/alph-2-alpha-two.md'), 'utf8'), /^key: ALPH-2$/m);
});

test('backlog key: concurrent adds never get the same key number', async () => {
  const bank = SHARED_BANK, repo = mkrepo('conc-key');
  const outs = tmp();
  const cmds = [1, 2, 3, 4].map(i => `node '${SCRIPT}' backlog add --kind feat "Conc Key ${i}" --intent "done ${i}" --project conc-key >'${outs}/o${i}' 2>&1; echo $? >'${outs}/r${i}'`);
  execFileSync('sh', ['-c', cmds.map(c => `(${c}) &`).join(' ') + ' wait'], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank } });
  const bd = join(bank, 'work/conc-key/backlog');
  for (let i = 1; i <= 4; i++) assert.equal(Number(readFileSync(join(outs, `r${i}`), 'utf8')), 0, readFileSync(join(outs, `o${i}`), 'utf8'));
  const files = readdirSync(bd).filter(f => /^ck-\d+-conc-key-\d+\.md$/.test(f)).sort();
  assert.equal(files.length, 4, files.join(','));
  const keys = files.map(f => {
    const txt = readFileSync(join(bd, f), 'utf8');
    const m = txt.match(/^key: (CK-\d+)$/m);
    assert.ok(m, `missing key in ${f}:\n${txt}`);
    assert.ok(f.startsWith(`${m[1].toLowerCase()}-`), `id ${f} is not <key>-<slug> for ${m[1]}`);
    return m[1];
  });
  assert.deepEqual([...new Set(keys)].sort(), ['CK-1', 'CK-2', 'CK-3', 'CK-4']);
});

test('backlog key: case-insensitive lookup across all id verbs, unknown key fails, refs by key, display in list/show', async () => {
  const bank = SHARED_BANK, repo = mkrepo('key-verbs'), wt = join(tmp(), 'wt-kv');
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Key Target', '--intent', 'ship', '--project', 'key-verbs')).status, 0);
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-kv');
  const id = 'kv-1-key-target';

  const unk = await bl(repo, 'show', 'kv-999', '--project', 'key-verbs');
  assert.equal(unk.status, 2);
  assert.match(unk.stderr, /^unknown item kv-999; run backlog list$/m);

  const ls = await bl(repo, 'list', '--project', 'key-verbs');
  assert.equal(ls.status, 0);
  assert.match(ls.stdout, /^- KV-1 Key Target \[feat\] \[ready\]$/m);

  const sh = await bl(repo, 'show', 'kv-1', '--project', 'key-verbs');
  assert.equal(sh.status, 0, sh.stderr);
  assert.match(sh.stdout, /^# KV-1 Key Target$/m);

  assert.equal((await bl(repo, 'assign', 'Kv-1', 'claude', '--project', 'key-verbs')).status, 0);
  assert.equal((await bl(repo, 'status', 'kv-1', 'running', '--project', 'key-verbs')).status, 0);
  assert.equal((await bl(repo, 'comment', 'KV-1', 'via key', '--project', 'key-verbs')).status, 0);
  assert.equal((await bl(repo, 'todo', 'kv-1', '--add', 'step one', '--project', 'key-verbs')).status, 0);
  assert.equal((await bl(wt, 'claim', 'kv-1', '--project', 'key-verbs')).status, 0);
  assert.equal(existsSync(join(bank, `work/key-verbs/backlog/${id}.claim`)), true);
  assert.equal((await bl(wt, 'release', 'KV-1', '--project', 'key-verbs')).status, 0);
  assert.equal(existsSync(join(bank, `work/key-verbs/backlog/${id}.claim`)), false);

  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Child Bad Parent', '--parent', 'KV-1', '--project', 'key-verbs')).status, 2);
  assert.equal((await bl(repo, 'add', '--kind', 'feat', 'Child Slug Parent', '--parent', id, '--intent', 'done', '--project', 'key-verbs')).status, 0);
  assert.equal((await bl(repo, 'drop', 'kv-2', '--project', 'key-verbs')).status, 0);
  assert.equal(existsSync(join(bank, 'work/key-verbs/backlog/kv-2-child-slug-parent.md')), false);
  assert.equal((await bl(repo, 'done', 'kv-1', '--evidence', 'ok', '--project', 'key-verbs')).status, 0);
  assert.equal(existsSync(join(bank, `work/key-verbs/backlog/${id}.md`)), false);
});

test('backlog backfill-keys: assigns in created order, skips done items, rerun is a no-op', async () => {
  const bank = SHARED_BANK, repo = mkrepo('backfill-proj');
  put(bank, 'work/backfill-proj/backlog/done/old-done-2026-10-01.md', '---\ncreated: 2026-10-01\nkind: fix\nstatus: done\n---\n# Old Done\n');
  put(bank, 'work/backfill-proj/backlog/done/keyed-done-2026-10-02.md', '---\nkey: BP-5\ncreated: 2026-10-02\nkind: fix\nstatus: done\n---\n# Keyed Done\n');
  put(bank, 'work/backfill-proj/backlog/item-b.md', '---\ncreated: 2026-11-10\nkind: feat\nstatus: ready\n---\n# Item B\nIntent: b\n');
  put(bank, 'work/backfill-proj/backlog/item-a.md', '---\ncreated: 2026-11-05\nkind: feat\nstatus: ready\n---\n# Item A\nIntent: a\n');
  put(bank, 'work/backfill-proj/backlog/already.md', '---\nkey: BP-2\ncreated: 2026-11-01\nkind: feat\nstatus: ready\n---\n# Already\nIntent: c\n');

  const r1 = await bl(repo, 'backfill-keys', '--project', 'backfill-proj');
  assert.equal(r1.status, 0, r1.stderr);
  assert.match(readFileSync(join(bank, 'work/backfill-proj/backlog/item-a.md'), 'utf8'), /^key: BP-6$/m);
  assert.match(readFileSync(join(bank, 'work/backfill-proj/backlog/item-b.md'), 'utf8'), /^key: BP-7$/m);
  assert.match(readFileSync(join(bank, 'work/backfill-proj/backlog/already.md'), 'utf8'), /^key: BP-2$/m);
  assert.doesNotMatch(readFileSync(join(bank, 'work/backfill-proj/backlog/done/old-done-2026-10-01.md'), 'utf8'), /^key:/m);

  const snapA = readFileSync(join(bank, 'work/backfill-proj/backlog/item-a.md'), 'utf8');
  const snapB = readFileSync(join(bank, 'work/backfill-proj/backlog/item-b.md'), 'utf8');
  const r2 = await bl(repo, 'backfill-keys', '--project', 'backfill-proj');
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(readFileSync(join(bank, 'work/backfill-proj/backlog/item-a.md'), 'utf8'), snapA);
  assert.equal(readFileSync(join(bank, 'work/backfill-proj/backlog/item-b.md'), 'utf8'), snapB);
});

test('backlog list: defaults project from session list when cwd is not a git repo; unchanged inside a checkout', async () => {
  const bank = SHARED_BANK, repo = mkrepo('sess-bl-a'), other = mkrepo('sess-bl-b'), botHome = tmp('bot-home-');
  put(bank, 'work/sess-bl-a/backlog/item-a.md', '---\nkind: feat\nstatus: ready\n---\n# Item A\nIntent: a\n');
  put(bank, 'work/sess-bl-b/backlog/item-b.md', '---\nkind: feat\nstatus: ready\n---\n# Item B\nIntent: b\n');
  const { addSessionProject } = await import('../../entity/session-projects.mjs');
  addSessionProject('sess_bl_1', { name: 'sess-bl-a', path: repo }, bank);
  const prevSid = process.env.ORCA_AGENT_SESSION_ID, prevHandle = process.env.ORCA_TERMINAL_HANDLE;
  process.env.ORCA_AGENT_SESSION_ID = 'sess_bl_1';
  delete process.env.ORCA_TERMINAL_HANDLE;
  try {
    const rBot = await bl(botHome, 'list');
    assert.equal(rBot.status, 0, rBot.stderr);
    assert.match(rBot.stdout, /item-a/);
    const rCheckout = await bl(other, 'list');
    assert.equal(rCheckout.status, 0, rCheckout.stderr);
    assert.match(rCheckout.stdout, /item-b/);
    assert.doesNotMatch(rCheckout.stdout, /item-a/);
  } finally {
    if (prevSid === undefined) delete process.env.ORCA_AGENT_SESSION_ID; else process.env.ORCA_AGENT_SESSION_ID = prevSid;
    if (prevHandle === undefined) delete process.env.ORCA_TERMINAL_HANDLE; else process.env.ORCA_TERMINAL_HANDLE = prevHandle;
  }
});

test('backlog --help and backlog add --help expose required args, valid kinds, and status prerequisites', () => {
  for (const args of [['backlog', '--help'], ['backlog', 'add', '--help']]) {
    const r = spawnBank(args, { env: { ...process.env, MEMORY_BANK: SHARED_BANK } });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout;
    assert.match(out, /add "<title>" --kind <fix\|feat\|chore\|decision>/);
    assert.match(out, /--waits-on requires --intent/);
    assert.match(out, /tag <add\|rm> <id\|key> <tag>/);
    assert.match(out, /migrate-colors/);
    assert.match(out, /status <id> \[<triage\|todo\|ready\|running\|review\|blocked>\]/);
    assert.match(out, /running requires assignee:/);
    assert.match(out, /blocked requires --comment/);
    assert.match(out, /todo requires --waits-on/);
    assert.match(out, /todo <id> --done <n,\.\.\.>/);
    assert.match(out, /renumber/);
    assert.match(out, /claim <id> \[--branch <b> --checkout <dir>\]/);
    assert.match(out, /start <id> --assignee <agent>/);
    assert.match(out, /done <id> \[--evidence <path>\] \[--force\]/);
    assert.match(out, /release <id> \[--force\]/);
    assert.match(out, /drop <id> \[--force\]/);
    assert.match(out, /backfill-keys/);
    assert.match(out, /sync \[--bg\] \[--project <p>\]/);
  }
});

const startRepo = (/** @type {string} */ name) => {
  const repo = mkrepo(name, 'main');
  const origin = tmp('start-origin-');
  g(origin, 'init', '-q', '--bare');
  g(repo, 'remote', 'add', 'origin', origin);
  g(repo, 'push', '-q', 'origin', 'main');
  g(repo, 'fetch', 'origin');
  return repo;
};

test('backlog start: one command fetches, creates the worktree, claims, assigns and sets running, prints the worktree path', async () => {
  const bank = SHARED_BANK, proj = 'st1', repo = startRepo(proj);
  put(bank, `work/${proj}/backlog/start-item.md`, '---\nkind: feat\nstatus: ready\n---\n# Start item\nIntent: started and running\nTodo:\n');
  const r = await bl(repo, 'start', 'start-item', '--assignee', 'bot-agent', '--by', 'owner', '--project', proj);
  assert.equal(r.status, 0, r.stderr);
  const wt = join(repo, '.worktrees', 'start-item');
  assert.equal(r.stdout.trim().split('\n').at(-1), wt);
  assert.equal(g(wt, 'symbolic-ref', '--short', 'HEAD').trim(), 'start-item');
  const item = readFileSync(join(bank, `work/${proj}/backlog/start-item.md`), 'utf8');
  assert.match(item, /^status: running$/m);
  assert.match(item, /^assignee: bot-agent$/m);
  const claim = readFileSync(join(bank, `work/${proj}/backlog/start-item.claim`), 'utf8');
  assert.equal(claim.split('\n')[0], 'start-item');
  assert.match(claim, /^checkout: /m);
  assert.match(claim, /^linked: \d{4}-\d\d-\d\dT/m);

  const r2 = await bl(repo, 'start', 'start-item', '--assignee', 'bot-agent', '--by', 'owner', '--project', proj);
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(r2.stdout.trim().split('\n').at(-1), wt);
  assert.equal(stripTouched(readFileSync(join(bank, `work/${proj}/backlog/start-item.md`), 'utf8')), stripTouched(item));
});

test('backlog start: each refused precondition changes nothing', async () => {
  const bank = SHARED_BANK, proj = 'st2', repo = startRepo(proj);
  put(bank, `work/${proj}/backlog/no-intent.md`, '# No intent\nTodo:\n');
  put(bank, `work/${proj}/backlog/blocker.md`, '# Blocker\nIntent: b\n');
  put(bank, `work/${proj}/backlog/waiting.md`, '---\nstatus: todo\nwaits-on: blocker\n---\n# Waiting\nIntent: x\n');
  put(bank, `work/${proj}/backlog/linked.md`, '---\nstatus: ready\n---\n# Linked\nIntent: x\n');
  put(bank, `work/${proj}/backlog/linked.claim`, 'other-branch\n');
  for (const [id, re] of /** @type {[string, RegExp][]} */ ([
    ['no-intent', /no Intent: line/],
    ['waiting', /waits-on open item 'blocker'/],
    ['linked', /linked to branch 'other-branch', not 'linked'/],
  ])) {
    const r = await bl(repo, 'start', id, '--assignee', 'a', '--project', proj);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, re);
    assert.equal(existsSync(join(repo, '.worktrees', id)), false);
  }
  assert.equal(readFileSync(join(bank, `work/${proj}/backlog/linked.claim`), 'utf8'), 'other-branch\n');
  const rNoAssignee = await bl(repo, 'start', 'linked', '--project', proj);
  assert.equal(rNoAssignee.status, 2);
  assert.match(rNoAssignee.stderr, /usage: bank backlog start/);
  const rUnknown = await bl(repo, 'start', 'missing-item', '--assignee', 'a', '--project', proj);
  assert.equal(rUnknown.status, 2);
  assert.match(rUnknown.stderr, /unknown item/);
});

test('backlog start: a partial start is completed on rerun; existing worktree on another branch or own branch commits are never reset', async () => {
  const bank = SHARED_BANK, proj = 'st3', repo = startRepo(proj);
  put(bank, `work/${proj}/backlog/partial.md`, '---\nkind: feat\nstatus: ready\n---\n# Partial\nIntent: x done\nTodo:\n');
  g(repo, 'worktree', 'add', '-q', join(repo, '.worktrees', 'partial'), '-b', 'partial');
  const r = await bl(repo, 'start', 'partial', '--assignee', 'agent-x', '--project', proj);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim().split('\n').at(-1), join(repo, '.worktrees', 'partial'));
  assert.match(readFileSync(join(bank, `work/${proj}/backlog/partial.md`), 'utf8'), /^status: running$/m);

  put(bank, `work/${proj}/backlog/foreign.md`, '---\nstatus: ready\n---\n# Foreign\nIntent: x\n');
  g(repo, 'worktree', 'add', '-q', join(repo, '.worktrees', 'foreign'), '-b', 'other-task');
  const rf = await bl(repo, 'start', 'foreign', '--assignee', 'a', '--project', proj);
  assert.equal(rf.status, 1);
  assert.match(rf.stderr, /exists on branch 'other-task', not 'foreign'/);
  assert.equal(existsSync(join(bank, `work/${proj}/backlog/foreign.claim`)), false);
  assert.match(readFileSync(join(bank, `work/${proj}/backlog/foreign.md`), 'utf8'), /^status: ready$/m);

  put(bank, `work/${proj}/backlog/reuse.md`, '---\nstatus: ready\n---\n# Reuse\nIntent: x\n');
  const wtReuse = join(repo, '.worktrees', 'reuse');
  g(repo, 'worktree', 'add', '-q', wtReuse, '-b', 'reuse');
  g(wtReuse, 'commit', '-q', '--allow-empty', '-m', 'own work');
  g(repo, 'worktree', 'remove', wtReuse);
  const rr = await bl(repo, 'start', 'reuse', '--assignee', 'a', '--project', proj);
  assert.equal(rr.status, 0, rr.stderr);
  assert.match(g(join(repo, '.worktrees', 'reuse'), 'log', '--oneline'), /own work/);
});

test('backlog start: branches the new worktree from origin/<default>, not a stale local main', async () => {
  const bank = SHARED_BANK, proj = 'st4', repo = startRepo(proj);
  g(repo, 'commit', '-q', '--allow-empty', '-m', 'origin-only work');
  g(repo, 'push', '-q', 'origin', 'main');
  g(repo, 'reset', '-q', '--hard', 'HEAD~1');
  assert.doesNotMatch(g(repo, 'log', '--oneline'), /origin-only work/);
  put(bank, `work/${proj}/backlog/fresh.md`, '---\nkind: feat\nstatus: ready\n---\n# Fresh\nIntent: x\n');
  const r = await bl(repo, 'start', 'fresh', '--assignee', 'a', '--project', proj);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(g(join(repo, '.worktrees', 'fresh'), 'symbolic-ref', '--short', 'HEAD').trim(), 'fresh');
  assert.match(g(join(repo, '.worktrees', 'fresh'), 'log', '--oneline'), /origin-only work/);
});

test('backlog start: a failed git fetch warns on stderr and still starts from the last-fetched origin refs', async () => {
  const bank = SHARED_BANK, proj = 'st5', repo = startRepo(proj);
  g(repo, 'remote', 'set-url', 'origin', join(tmp(), 'st5-missing-origin'));
  put(bank, `work/${proj}/backlog/offline.md`, '---\nkind: feat\nstatus: ready\n---\n# Offline\nIntent: x\n');
  const r = await bl(repo, 'start', 'offline', '--assignee', 'a', '--project', proj);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /warning: git fetch origin failed/);
  assert.equal(g(join(repo, '.worktrees', 'offline'), 'symbolic-ref', '--short', 'HEAD').trim(), 'offline');
});

test("backlog start: refuses when the current repo is not the item's project, changing nothing", async () => {
  const bank = SHARED_BANK, proj = 'st6';
  const other = mkrepo('st6-other', 'main');
  put(bank, `work/${proj}/backlog/cross.md`, '---\nkind: feat\nstatus: ready\n---\n# Cross\nIntent: x\n');
  const r = await bl(other, 'start', 'cross', '--assignee', 'a', '--project', proj);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /project 'st6'/);
  assert.match(r.stderr, /'st6-other'/);
  assert.equal(existsSync(join(other, '.worktrees', 'cross')), false);
  assert.equal(existsSync(join(bank, `work/${proj}/backlog/cross.claim`)), false);
  assert.equal(stripTouched(readFileSync(join(bank, `work/${proj}/backlog/cross.md`), 'utf8')), stripTouched('---\nkind: feat\nstatus: ready\n---\n# Cross\nIntent: x\n'));
});
