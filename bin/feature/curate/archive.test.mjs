import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import {
  readReceipt,
  archiveProof,
  archiveOne,
  archiveSourceFiles,
  strays,
} from './archive.mjs';
import { linkOrCopy } from './publish.mjs';
import { LAYER } from '../../entity/ledger.mjs';

const setup = () => {
  const d = fs.mkdtempSync(join(os.tmpdir(), 'aref-'));
  const logDir = join(d, 'log');
  fs.mkdirSync(join(logDir, 'archive'), { recursive: true });
  return { d, logDir, receiptPath: join(d, 'archived.json'), run: 'r1' };
};

const put = (p, s) => {
  const t = `${p}.t${Math.random()}`;
  fs.writeFileSync(t, s);
  fs.renameSync(t, p);
};

const contents = dir =>
  fs.readdirSync(dir)
    .filter(f => fs.statSync(join(dir, f)).isFile())
    .sort()
    .map(f => `${f}=${fs.readFileSync(join(dir, f), 'utf8')}`);

const every = c => [...contents(c.logDir), ...contents(join(c.logDir, 'archive'))].map(x => x.split('=')[1]);
const CRASH = new Error('CRASH');
const crashAt = k => ({ [k]: () => { throw CRASH; } });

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
  const r2 = archiveOne({ ...c, run: 'r2', receiptPath: c.receiptPath + '.2', file: 'a.md' });
  assert.notEqual(r.dest, r2.dest);
  assert.deepEqual(contents(join(c.logDir, 'archive')), ['a-1.md=Y', 'a.md=X']);
});

for (const point of ['afterPriv', 'afterLink', 'afterReceipt']) {
  for (const writer of [false, true]) {
    for (const loseReceipt of [false, true]) {
      test(`crash ${point}, writer recreates name=${writer}, receipt lost=${loseReceipt}: retry keeps every byte and archives once`, () => {
        const c = setup();
        fs.writeFileSync(join(c.logDir, 'archive/a.md'), 'OLD');
        fs.writeFileSync(join(c.logDir, 'a.md'), 'ORIG');
        assert.throws(() => archiveOne({ ...c, file: 'a.md', hooks: crashAt(point) }), e => e === CRASH);
        if (loseReceipt && point !== 'afterReceipt') fs.rmSync(c.receiptPath, { force: true });
        if (writer) put(join(c.logDir, 'a.md'), 'WRITER');
        const r1 = archiveOne({ ...c, file: 'a.md' }), r2 = archiveOne({ ...c, file: 'a.md' });
        assert.deepEqual(r1, { file: 'a.md', dest: 'a-1.md' });
        assert.deepEqual(r2, r1, 'second retry is a no-op');
        assert.deepEqual(contents(join(c.logDir, 'archive')), ['a-1.md=ORIG', 'a.md=OLD']);
        assert.deepEqual(contents(c.logDir), writer ? ['a.md=WRITER'] : []);
        assert.deepEqual(strays(c.logDir), []);
      });
    }
  }
}

test('replacement before the move: the current file is archived, nothing is deleted by name', () => {
  const c = setup();
  fs.writeFileSync(join(c.logDir, 'a.md'), 'ORIG');
  archiveOne({ ...c, file: 'a.md', hooks: { beforePriv: () => put(join(c.logDir, 'a.md'), 'REPL') } });
  assert.deepEqual(contents(join(c.logDir, 'archive')), ['a.md=REPL']);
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

test('real concurrent tmp+rename writer: its final version always survives (100 trials)', async () => {
  let lost = 0;
  for (let t = 0; t < 100; t++) {
    const c = setup();
    const p = join(c.logDir, 'a.md');
    fs.writeFileSync(p, 'v0');
    const w = spawn(process.execPath, [
      '-e',
      `const fs=require('fs');let k=0;const p=${JSON.stringify(p)};const end=Date.now()+12;while(Date.now()<end){k++;const t=p+'.t'+k;fs.writeFileSync(t,'v'+k);fs.renameSync(t,p);}console.log(k)`,
    ]);
    let o = '';
    w.stdout.on('data', b => { o += b; });
    await new Promise(r => setTimeout(r, 4 + Math.random() * 6));
    archiveOne({ ...c, file: 'a.md' });
    await new Promise(r => w.on('exit', r));
    if (!every(c).includes('v' + parseInt(o, 10))) lost++;
    assert.deepEqual(strays(c.logDir), []);
  }
  assert.equal(lost, 0);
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
  const dropFile = join(d, 'dropped.json');
  fs.writeFileSync(dropFile, JSON.stringify([{ target: 'rules/p/drop-from-disk.md', src: ['disk-drop.md'] }]));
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
    { target: 'p/pending-note', status: 'new', src: 'staged-log.md' },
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
    { target: 'p/vetoed-note', status: 'new', src: 'vetoed-note-log.md' },
  ];
  const ap = {
    applied: [],
    declined: [],
    vetoed: [{ target: 'p/vetoed-note', status: 'new' }],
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
    { target: 'p/vetoed-note', status: 'new', src: 'nonstaged-vetoed-log.md' },
  ];
  const ap = {
    applied: [],
    declined: [],
    vetoed: [{ target: 'p/vetoed-note', status: 'new' }],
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
    { target: 'p/ok-note', status: 'new', claims: ['ok-log.md:3:1'] },
  ];
  const ap = {
    applied: [{ target: 'p/ok-note', kind: 'note', status: 'new' }],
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

test('archiveSourceFiles: moves files to log/archive and writes receipt', () => {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'bank-root-'));
  const proj = 'demo';
  const logDir = join(root, 'work', proj, 'log');
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(join(logDir, 'f1.md'), 'F1');
  fs.writeFileSync(join(logDir, 'f2.md'), 'F2');
  const runDir = join(root, '.cache', 'curate', 'run-test');
  fs.mkdirSync(runDir, { recursive: true });
  const receiptPath = join(runDir, 'archived.json');

  const res = archiveSourceFiles(root, proj, ['f1.md', 'f2.md'], 'run-test', { receiptPath });
  assert.equal(res.length, 2);
  assert.deepEqual(res.map(r => r.file).sort(), ['f1.md', 'f2.md']);
  assert.ok(fs.existsSync(join(logDir, 'archive', 'f1.md')));
  assert.ok(fs.existsSync(join(logDir, 'archive', 'f2.md')));
  assert.ok(!fs.existsSync(join(logDir, 'f1.md')));
  assert.ok(!fs.existsSync(join(logDir, 'f2.md')));

  const rc = readReceipt(receiptPath);
  assert.deepEqual(rc, { 'f1.md': 'f1.md', 'f2.md': 'f2.md' });
});

test('archiveProof: unit atomicity keeps both log and stub when only log has unresolved outcome', () => {
  const R = {
    units: [{ log: 'a.md', stub: 'stub-a.md' }, { log: 'b.md' }],
    noise: [],
  };
  const reports = [
    { target: 'p/vetoed-note', status: 'new', src: 'a.md' },
    { target: 'p/ok-note', status: 'new', src: 'b.md' },
  ];
  const ap = {
    applied: [{ target: 'p/ok-note', kind: LAYER.note, status: 'new' }],
    declined: [],
    vetoed: [{ target: 'p/vetoed-note', status: 'new' }],
  };
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, ['b.md']);
  assert.deepEqual(toKeep.sort(), ['a.md', 'stub-a.md']);
});

test('archiveProof: repeated unresolved targets retain every recorded source', () => {
  const d = fs.mkdtempSync(join(os.tmpdir(), 'curate-outcomes-'));
  fs.writeFileSync(join(d, 'dropped.json'), JSON.stringify([
    { target: 'rules/p/r.md', src: ['a.md'] },
    { target: 'rules/p/r.md', src: ['b.md'] },
  ]));
  fs.writeFileSync(join(d, 'refused.json'), JSON.stringify([{ target: 'p/n', src: ['c.md'] }]));
  const R = { dir: d, staged: true, units: ['a.md', 'b.md', 'c.md', 'd.md', 'ok.md'].map(log => ({ log })), noise: [] };
  const ap = { refused: [{ target: 'p/n', src: ['d.md'] }] };
  assert.deepEqual(archiveProof(R, ap), { toArchive: ['ok.md'], toKeep: ['a.md', 'b.md', 'c.md', 'd.md'] });
});

test('archiveProof: refused outcome resolves source from refused.json when manifest entry is deleted', () => {
  const d = fs.mkdtempSync(join(os.tmpdir(), 'curate-run-ref-'));
  fs.writeFileSync(join(d, 'refused.json'), JSON.stringify([{ target: 'p/refused-note', reason: 'exists', src: ['refused-log.md'] }]));
  const R = {
    dir: d,
    staged: true,
    units: [{ log: 'ok-log.md' }, { log: 'refused-log.md' }],
    noise: [],
  };
  const ap = {
    applied: [{ target: 'p/ok-note', kind: LAYER.note, status: 'new' }],
    declined: [],
    refused: [{ target: 'p/refused-note', reason: 'exists' }],
    vetoed: [],
  };
  const reports = [{ target: 'p/ok-note', status: 'new', claims: ['ok-log.md:1:1'] }];
  const { toArchive, toKeep } = archiveProof(R, ap, reports, []);
  assert.deepEqual(toArchive, ['ok-log.md']);
  assert.deepEqual(toKeep, ['refused-log.md']);
});

for (const code of ['EPERM', 'EXDEV', 'ENOTSUP', 'EMLINK']) {
  test(`archiveOne: no hard links (${code}) still archives, and a crash then rerun converges`, () => {
    const c = setup();
    fs.writeFileSync(join(c.logDir, 'a.md'), 'ORIG');
    const real = fs.linkSync;
    mock.method(fs, 'linkSync', () => { throw Object.assign(new Error(code), { code }); });
    try {
      assert.throws(() => archiveOne({ ...c, file: 'a.md', hooks: crashAt('afterLink') }), e => e === CRASH);
      archiveOne({ ...c, file: 'a.md' });
    } finally { mock.restoreAll(); fs.linkSync = real; }
    assert.deepEqual(contents(c.logDir), []);
    assert.deepEqual(contents(join(c.logDir, 'archive')), ['a.md=ORIG']);
    assert.deepEqual(readReceipt(c.receiptPath), { 'a.md': 'a.md' });
    assert.deepEqual(strays(c.logDir), []);
  });

  test(`archiveOne: no hard links (${code}), a crash mid-copy leaves no truncated archive name, rerun converges`, () => {
    const c = setup();
    fs.writeFileSync(join(c.logDir, 'a.md'), 'ORIGINAL');
    const realWrite = fs.writeFileSync;
    mock.method(fs, 'linkSync', () => { throw Object.assign(new Error(code), { code }); });
    mock.method(fs, 'writeFileSync', (f, data, ...rest) => {
      if (Buffer.isBuffer(data) && data.toString() === 'ORIGINAL') { realWrite(f, data.subarray(0, 3), ...rest); throw CRASH; }
      return realWrite(f, data, ...rest);
    });
    try {
      assert.throws(() => archiveOne({ ...c, file: 'a.md' }), e => e.cause === CRASH);
      assert.deepEqual(contents(join(c.logDir, 'archive')).filter(f => !f.startsWith('.')), [], 'no truncated archive name after the crash');
      mock.restoreAll();
      mock.method(fs, 'linkSync', () => { throw Object.assign(new Error(code), { code }); });
      archiveOne({ ...c, file: 'a.md' });
    } finally { mock.restoreAll(); }
    assert.deepEqual(contents(join(c.logDir, 'archive')), ['a.md=ORIGINAL']);
    assert.deepEqual(readReceipt(c.receiptPath), { 'a.md': 'a.md' });
  });
}

for (const code of ['EXDEV', 'EMLINK']) {
  test(`linkOrCopy: copy mode (${code}) never overwrites a dest another process creates after the existence check`, () => {
    const d = fs.mkdtempSync(join(os.tmpdir(), 'loc-'));
    const src = join(d, '.src'), dest = join(d, 'dest.md');
    fs.writeFileSync(src, 'OURS');
    fs.writeFileSync(dest, 'THEIRS');
    const realLink = fs.linkSync, realExists = fs.existsSync;
    mock.method(fs, 'linkSync', (a, b) => { if (a === src) throw Object.assign(new Error(code), { code }); return realLink(a, b); });
    mock.method(fs, 'existsSync', p => p === dest ? false : realExists(p)); // dest appears right after each check
    try { assert.throws(() => linkOrCopy(src, dest), { code: 'EEXIST' }); } finally { mock.restoreAll(); }
    assert.equal(fs.readFileSync(dest, 'utf8'), 'THEIRS');
    assert.deepEqual(fs.readdirSync(d).sort(), ['.src', 'dest.md']);
  });
}

test('archiveOne: no hard links, a kill mid-copy leaves a .moving copy that the rerun removes', () => {
  const c = setup();
  fs.writeFileSync(join(c.logDir, 'a.md'), 'ORIGINAL');
  const realWrite = fs.writeFileSync, realRm = fs.rmSync;
  const noLink = () => mock.method(fs, 'linkSync', () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); });
  noLink();
  mock.method(fs, 'writeFileSync', (f, data, ...rest) => {
    if (Buffer.isBuffer(data) && data.toString() === 'ORIGINAL') { realWrite(f, data.subarray(0, 3), ...rest); throw CRASH; }
    return realWrite(f, data, ...rest);
  });
  mock.method(fs, 'rmSync', () => {}); // a killed process runs no cleanup
  try {
    assert.throws(() => archiveOne({ ...c, file: 'a.md' }), e => e.cause === CRASH);
    mock.restoreAll();
    assert.equal(strays(c.logDir).length, 2, 'private name plus the partial copy');
    noLink();
    archiveOne({ ...c, file: 'a.md' });
  } finally { mock.restoreAll(); fs.rmSync = realRm; }
  assert.deepEqual(strays(c.logDir), []);
  assert.deepEqual(contents(join(c.logDir, 'archive')), ['a.md=ORIGINAL']);
});
