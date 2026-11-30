import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import {
  archiveProof,
  archiveOne,
  archiveSourceFiles,
} from './archive.mjs';
import { publishNew } from './publish.mjs';
import { LAYER } from '../../entity/ledger.mjs';
import { runFiles } from '../../entity/run.mjs';
import { putIn } from '../../testkit.mjs';

const setup = () => {
  const d = fs.mkdtempSync(join(os.tmpdir(), 'aref-'));
  const logDir = join(d, 'log');
  fs.mkdirSync(join(logDir, 'archive'), { recursive: true });
  return { d, logDir };
};

/** @param {string} dir */
const contents = dir =>
  fs.readdirSync(dir)
    .filter(f => fs.statSync(join(dir, f)).isFile())
    .sort()
    .map(f => `${f}=${fs.readFileSync(join(dir, f), 'utf8')}`);


test('collision: existing archive names are never overwritten', () => {
  const c = setup();
  fs.writeFileSync(join(c.logDir, 'archive/a.md'), 'A0');
  fs.writeFileSync(join(c.logDir, 'archive/a-1.md'), 'A1');
  fs.writeFileSync(join(c.logDir, 'a.md'), 'NEW');
  assert.deepEqual(archiveOne({ ...c, file: 'a.md' }), { file: 'a.md', dest: 'a-2.md' });
  assert.deepEqual(contents(join(c.logDir, 'archive')), ['a-1.md=A1', 'a-2.md=NEW', 'a.md=A0']);
});

test('two runs archive the same name concurrently: distinct destinations, no overwrite', () => {
  const c = setup();
  fs.writeFileSync(join(c.logDir, 'a.md'), 'X');
  const r = archiveOne({ ...c, file: 'a.md' });
  fs.writeFileSync(join(c.logDir, 'a.md'), 'Y');
  const r2 = archiveOne({ ...c, file: 'a.md' });
  assert.notEqual(r.dest, r2.dest);
  assert.deepEqual(contents(join(c.logDir, 'archive')), ['a-1.md=Y', 'a.md=X']);
});

test('crash after link: rerun finds the same-inode link, only unlinks, archives once', () => {
  const c = setup();
  fs.writeFileSync(join(c.logDir, 'archive/a.md'), 'OLD');
  fs.writeFileSync(join(c.logDir, 'a.md'), 'ORIG');
  fs.linkSync(join(c.logDir, 'a.md'), join(c.logDir, 'archive/a-1.md'));
  const r1 = archiveOne({ ...c, file: 'a.md' });
  assert.deepEqual(r1, { file: 'a.md', dest: 'a-1.md' });
  assert.deepEqual(archiveOne({ ...c, file: 'a.md' }), { file: 'a.md', gone: true }, 'second rerun is a no-op');
  assert.deepEqual(contents(join(c.logDir, 'archive')), ['a-1.md=ORIG', 'a.md=OLD']);
  assert.deepEqual(contents(c.logDir), []);
});

test('open fd writer: late bytes follow the inode into the archive', () => {
  const c = setup();
  const p = join(c.logDir, 'a.md');
  fs.writeFileSync(p, 'ORIG');
  const fd = fs.openSync(p, 'a');
  archiveOne({ ...c, file: 'a.md' });
  fs.writeSync(fd, '+LATE');
  fs.closeSync(fd);
  assert.deepEqual(contents(join(c.logDir, 'archive')), ['a.md=ORIG+LATE']);
});

test('source already gone with no receipt: reported, not an error', () => {
  const c = setup();
  assert.deepEqual(archiveOne({ ...c, file: 'a.md' }), { file: 'a.md', gone: true });
});

test('archiveProof: source outcome dropped keeps file in toKeep, resolved move to toArchive', () => {
  const R = {
    units: [{ log: 'log-a.md' }, { log: 'log-b.md' }],
    noise: ['noise-1.md'],
  };
  const drafts = [
    { target: 'rules/p/conflict.md', src: 'log-a.md' },
    { target: 'rules/p/clean.md', src: 'log-b.md' },
  ];
  const ap = {
    applied: [{ target: 'rules/p/clean.md', kind: LAYER.rule, status: 'new' }],
    declined: [],
    dropped: [{ target: 'rules/p/conflict.md', src: ['log-a.md'] }],
    vetoed: [],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, [], drafts);
  assert.deepEqual(toArchive.sort(), ['log-b.md', 'noise-1.md']);
  assert.deepEqual(toKeep, ['log-a.md']);
});

test('archiveProof: dropped outcome vetoes archiving of source log even if another outcome from same log was applied', () => {
  const R = {
    units: [{ log: 'log-mixed.md' }],
    noise: [],
  };
  const drafts = [
    { target: 'rules/p/applied.md', src: 'log-mixed.md' },
    { target: 'rules/p/dropped.md', src: 'log-mixed.md' },
  ];
  const ap = {
    applied: [{ target: 'rules/p/applied.md', kind: LAYER.rule, status: 'new' }],
    declined: [],
    dropped: [{ target: 'rules/p/dropped.md', src: ['log-mixed.md'] }],
    vetoed: [],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, [], drafts);
  assert.deepEqual(toArchive, []);
  assert.deepEqual(toKeep, ['log-mixed.md']);
});

test('archiveProof: dropped draft via droppedDrafts without ap.dropped also kept in toKeep', () => {
  const d = fs.mkdtempSync(join(os.tmpdir(), 'curate-run-'));
  const dropFile = runFiles(d).dropped;
  putIn(dropFile, JSON.stringify([{ target: 'rules/p/drop-from-disk.md', src: ['disk-drop.md'] }]));
  const R = {
    dir: d,
    units: [{ log: 'disk-drop.md' }, { log: 'ok.md' }],
    noise: [],
  };
  const drafts = [
    { target: 'rules/p/drop-from-disk.md', src: 'disk-drop.md' },
    { target: 'rules/p/ok.md', src: 'ok.md' },
  ];
  const ap = {
    applied: [{ target: 'rules/p/ok.md', kind: LAYER.rule, status: 'new' }],
    declined: [],
    dropped: [],
    vetoed: [],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, [], drafts);
  assert.deepEqual(toArchive, ['ok.md']);
  assert.deepEqual(toKeep, ['disk-drop.md']);
});

test('archiveProof: source outcome refused keeps source log in toKeep', () => {
  const R = {
    staged: true,
    units: [{ log: 'refused-log.md' }],
    noise: [],
  };
  const reports = [
    { target: 'p/refused-note', status: 'updated', src: 'refused-log.md' },
  ];
  const ap = {
    applied: [],
    declined: [],
    refused: [{ target: 'p/refused-note', src: 'refused-log.md' }],
    vetoed: [],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, []);
  assert.deepEqual(toKeep, ['refused-log.md']);
});

test('archiveProof: undecided staged note outcome vetoes archiving and keeps log in toKeep', () => {
  const R = {
    staged: true,
    units: [{ log: 'staged-log.md' }],
    noise: [],
  };
  const reports = [
    { target: 'p/pending-note', status: 'updated', src: 'staged-log.md' },
  ];
  const ap = { applied: [], declined: [], vetoed: [] };
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, []);
  assert.deepEqual(toKeep, ['staged-log.md']);
});

test('archiveProof: vetoed note keeps its source for a later run', () => {
  const R = {
    staged: true,
    units: [{ log: 'vetoed-note-log.md' }],
    noise: [],
  };
  const reports = [
    { target: 'p/vetoed-note', status: 'updated', src: 'vetoed-note-log.md' },
  ];
  const ap = {
    applied: [],
    declined: [],
    vetoed: [{ target: 'p/vetoed-note', status: 'updated' }],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, []);
  assert.deepEqual(toKeep, ['vetoed-note-log.md']);
});

test('archiveProof: nonstaged vetoed note keeps its source for a later run', () => {
  const R = {
    staged: false,
    units: [{ log: 'nonstaged-vetoed-log.md' }],
    noise: [],
  };
  const reports = [
    { target: 'p/vetoed-note', status: 'updated', src: 'nonstaged-vetoed-log.md' },
  ];
  const ap = {
    applied: [],
    declined: [],
    vetoed: [{ target: 'p/vetoed-note', status: 'updated' }],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, []);
  assert.deepEqual(toKeep, ['nonstaged-vetoed-log.md']);
});

test('archiveProof: refused outcome without src resolves log from reports matching target', () => {
  const R = {
    staged: true,
    units: [{ log: 'refused-log.md' }, { log: 'ok-log.md' }],
    noise: [],
  };
  const reports = [
    { target: 'p/refused-note', status: 'updated', claims: ['refused-log.md:2:1'] },
    { target: 'p/ok-note', status: 'updated', claims: ['ok-log.md:3:1'] },
  ];
  const ap = {
    applied: [{ target: 'p/ok-note', kind: 'note', status: 'updated' }],
    declined: [],
    refused: [{ target: 'p/refused-note', reason: 'exists' }],
    vetoed: [],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, ['ok-log.md']);
  assert.deepEqual(toKeep, ['refused-log.md']);
});

test('archiveProof: dropped draft without src resolves log from drafts matching target', () => {
  const R = {
    staged: true,
    units: [{ log: 'dropped-log.md' }, { log: 'applied-log.md' }],
    noise: [],
  };
  const drafts = [
    { target: 'rules/p/dropped.md', claims: ['dropped-log.md:10:1'] },
    { target: 'rules/p/applied.md', claims: ['applied-log.md:20:1'] },
  ];
  const ap = {
    applied: [{ target: 'rules/p/applied.md', kind: 'rule', status: 'new' }],
    declined: [],
    dropped: [{ target: 'rules/p/dropped.md', reason: 'target-changed' }],
    vetoed: [],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, [], drafts);
  assert.deepEqual(toArchive, ['applied-log.md']);
  assert.deepEqual(toKeep, ['dropped-log.md']);
});

test('archiveProof: fail-closed keeps all source files when dropped outcome has no determinable source', () => {
  const R = {
    units: [{ log: 'a.md' }, { log: 'b.md' }],
    noise: ['noise.md'],
  };
  const ap = {
    applied: [],
    declined: [],
    dropped: [{ target: 'rules/p/unknown-origin.md' }],
    vetoed: [],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, [], []);
  assert.deepEqual(toArchive, []);
  assert.deepEqual(toKeep.sort(), ['a.md', 'b.md', 'noise.md']);
});

test('archiveProof: noise and blank units with no claims are archived', () => {
  const R = {
    units: [{ log: 'blank-unit.md', stub: 'stub-1.md' }],
    noise: ['noise-a.md', 'noise-b.md'],
  };
  const ap = { applied: [], declined: [], vetoed: [] };
  const { toArchive, toKeep } = archiveProof(R, ap, [], []);
  assert.deepEqual(toArchive.sort(), ['blank-unit.md', 'noise-a.md', 'noise-b.md', 'stub-1.md']);
  assert.deepEqual(toKeep, []);
});

test('archiveProof: claims format resolves source log name correctly', () => {
  const R = {
    units: [{ log: '2026-01-01-0100-log.md' }],
    noise: [],
  };
  const drafts = [
    { target: 'rules/p/rule.md', claims: ['2026-01-01-0100-log.md:12:1'] },
  ];
  const ap = {
    applied: [{ target: 'rules/p/rule.md', kind: LAYER.rule, status: 'new' }],
    declined: [],
    vetoed: [],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, [], drafts);
  assert.deepEqual(toArchive, ['2026-01-01-0100-log.md']);
  assert.deepEqual(toKeep, []);
});

test('archiveSourceFiles: moves files to log/archive', () => {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'bank-root-'));
  const proj = 'demo';
  const logDir = join(root, 'work', proj, 'log');
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(join(logDir, 'f1.md'), 'F1');
  fs.writeFileSync(join(logDir, 'f2.md'), 'F2');
  const res = archiveSourceFiles(root, proj, ['f1.md', 'f2.md']);
  assert.equal(res.length, 2);
  assert.deepEqual(res.map(r => r.file).sort(), ['f1.md', 'f2.md']);
  assert.ok(fs.existsSync(join(logDir, 'archive', 'f1.md')));
  assert.ok(fs.existsSync(join(logDir, 'archive', 'f2.md')));
  assert.ok(!fs.existsSync(join(logDir, 'f1.md')));
  assert.ok(!fs.existsSync(join(logDir, 'f2.md')));
});

test('archiveProof: unit atomicity keeps both log and stub when only log has unresolved outcome', () => {
  const R = {
    units: [{ log: 'a.md', stub: 'stub-a.md' }, { log: 'b.md' }],
    noise: [],
  };
  const reports = [
    { target: 'p/vetoed-note', status: 'updated', src: 'a.md' },
    { target: 'p/ok-note', status: 'updated', src: 'b.md' },
  ];
  const ap = {
    applied: [{ target: 'p/ok-note', kind: LAYER.note, status: 'updated' }],
    declined: [],
    vetoed: [{ target: 'p/vetoed-note', status: 'updated' }],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, ['b.md']);
  assert.deepEqual(toKeep.sort(), ['a.md', 'stub-a.md']);
});

test('archiveProof: repeated unresolved targets retain every recorded source', () => {
  const d = fs.mkdtempSync(join(os.tmpdir(), 'curate-outcomes-'));
  putIn(runFiles(d).dropped, JSON.stringify([
    { target: 'rules/p/r.md', src: ['a.md'] },
    { target: 'rules/p/r.md', src: ['b.md'] },
  ]));
  putIn(runFiles(d).refused, JSON.stringify([{ target: 'p/n', src: ['c.md'] }]));
  const R = { dir: d, staged: true, units: ['a.md', 'b.md', 'c.md', 'd.md', 'ok.md'].map(log => ({ log })), noise: [] };
  const ap = { refused: [{ target: 'p/n', src: ['d.md'] }] };
  assert.deepEqual(archiveProof(R, ap), { toArchive: ['ok.md'], toKeep: ['a.md', 'b.md', 'c.md', 'd.md'] });
});

test('archiveProof: refused outcome resolves source from refused.json when manifest entry is deleted', () => {
  const d = fs.mkdtempSync(join(os.tmpdir(), 'curate-run-ref-'));
  putIn(runFiles(d).refused, JSON.stringify([{ target: 'p/refused-note', reason: 'exists', src: ['refused-log.md'] }]));
  const R = {
    dir: d,
    staged: true,
    units: [{ log: 'ok-log.md' }, { log: 'refused-log.md' }],
    noise: [],
  };
  const ap = {
    applied: [{ target: 'p/ok-note', kind: LAYER.note, status: 'updated' }],
    declined: [],
    refused: [{ target: 'p/refused-note', reason: 'exists' }],
    vetoed: [],
  };
  const reports = [{ target: 'p/ok-note', status: 'updated', claims: ['ok-log.md:1:1'] }];
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, ['ok-log.md']);
  assert.deepEqual(toKeep, ['refused-log.md']);
});

for (const code of ['EPERM', 'EXDEV', 'ENOTSUP', 'EMLINK']) {
  test(`no hard links (${code}): archiveOne and publishNew fail naming the filesystem limit, no partial dest`, () => {
    const c = setup();
    fs.writeFileSync(join(c.logDir, 'a.md'), 'ORIG');
    const tmpDir = join(c.d, 'tmp'), dest = join(c.d, 'notes', 'n.md');
    mock.method(fs, 'linkSync', () => { throw Object.assign(new Error(code), { code }); });
    try {
      assert.throws(() => archiveOne({ ...c, file: 'a.md' }), /cannot move a\.md: .*no hard links/);
      assert.throws(() => publishNew(dest, 'ours\n', tmpDir), e => e instanceof Error && /** @type {NodeJS.ErrnoException} */ (e).code === code && /no hard links/.test(e.message));
    } finally { mock.restoreAll(); }
    assert.deepEqual(contents(join(c.logDir, 'archive')), [], 'nothing archived');
    assert.deepEqual(contents(c.logDir), ['a.md=ORIG'], 'source left in place');
    assert.equal(fs.existsSync(dest), false);
    assert.deepEqual(fs.readdirSync(tmpDir), []);
    archiveOne({ ...c, file: 'a.md' });
    assert.deepEqual(contents(join(c.logDir, 'archive')), ['a.md=ORIG'], 'a rerun where links work archives it');
  });
}

test('archiveProof: a log whose only claim was dropped by verify --final stays in toKeep', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'ap-verify-drop-'));
  fs.mkdirSync(join(dir, 'apply'), { recursive: true });
  fs.writeFileSync(join(dir, 'apply', 'dropped.json'), JSON.stringify([{ target: 'rules/p/r.md', reason: 'verify: draft rules/p/r.md: quote missing', src: ['log-a.md'] }]));
  const R = { dir, units: [{ log: 'log-a.md' }, { log: 'log-b.md' }], noise: [] };
  const { toArchive, toKeep } = archiveProof(R, { applied: [], declined: [], dropped: [], vetoed: [] }, [], []);
  assert.deepEqual(toKeep, ['log-a.md']);
  assert.deepEqual(toArchive, ['log-b.md']);
});

test('archiveProof: a log whose only candidate was an invalid: validate drop stays in toKeep; an unknown-project drop does not keep it', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'ap-validate-drop-'));
  putIn(runFiles(dir).drops, JSON.stringify([
    { log: 'log-a.md', line: 3, label: 'drop', reason: 'invalid: empty claim', src: 'log-a.md:3' },
    { log: 'log-c.md', label: 'drop', reason: "invalid: line 'x' not an integer in 1..9" },
    { log: 'log-b.md', line: 3, label: 'drop', reason: 'unknown-project:ghost', id: 'log-b.md:3:1' },
  ]));
  const R = { dir, units: [{ log: 'log-a.md' }, { log: 'log-b.md' }, { log: 'log-c.md' }], noise: [] };
  const { toArchive, toKeep } = archiveProof(R, { applied: [], declined: [], dropped: [], vetoed: [] }, [], []);
  assert.deepEqual(toKeep, ['log-a.md', 'log-c.md']);
  assert.deepEqual(toArchive, ['log-b.md']);
});

test('archiveProof: a dropped draft whose claims are junk (non-string or unknown) keeps every run log, not none', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'ap-junk-claims-'));
  putIn(runFiles(dir).dropped, JSON.stringify([{ target: 'rules/p/r.md', reason: 'verify: claims must be strings' }]));
  const R = { dir, units: [{ log: 'log-a.md' }, { log: 'log-b.md' }], noise: [] };
  const drafts = [{ target: 'rules/p/r.md', claims: [1, { x: 1 }, 'not-a-run-log.md:1:1'] }];
  const { toArchive, toKeep } = archiveProof(R, { applied: [], declined: [], dropped: [], vetoed: [] }, [], drafts);
  assert.deepEqual(toKeep, ['log-a.md', 'log-b.md']);
  assert.deepEqual(toArchive, []);
});

test('archiveProof: an unreadable drop file keeps every run log instead of throwing', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'ap-corrupt-drops-'));
  putIn(runFiles(dir).drops, '{not json');
  const R = { dir, units: [{ log: 'log-a.md' }], noise: [] };
  const { toArchive, toKeep } = archiveProof(R, { applied: [], declined: [], dropped: [], vetoed: [] }, [], []);
  assert.deepEqual(toKeep, ['log-a.md']);
  assert.deepEqual(toArchive, []);
});
