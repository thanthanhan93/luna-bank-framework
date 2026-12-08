import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, runT, mkbank } from '../../testkit.mjs';
import { cfg } from '../../infra/config.mjs';
import { selectSample } from './judge.mjs';

/** @param {string} b @param {string} rel @param {unknown} s */
const put = (b, rel, s) => {
  const f = join(b, rel);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, typeof s === 'string' ? s : JSON.stringify(s));
};

/** @param {string} scriptBody */
const makeStubAgy = (scriptBody) => {
  const dir = tmp('agy-stub-');
  const bin = join(dir, 'agy');
  writeFileSync(bin, `#!/usr/bin/env node\n${scriptBody}\n`);
  chmodSync(bin, 0o755);
  return { dir, bin };
};

/** @param {unknown[]} prs */
const makeStubGh = (prs) => {
  const dir = tmp('gh-stub-');
  const dataPath = join(dir, 'prs.json');
  const bin = join(dir, 'gh');
  writeFileSync(dataPath, JSON.stringify(prs));
  writeFileSync(bin, `#!/bin/sh\ncat "${dataPath}"\n`);
  chmodSync(bin, 0o755);
  return { dir, bin };
};

/** @param {string} file */
const readJsonl = (file) => readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));

const samplePrs = (count = 5) => Array.from({ length: count }, (_, i) => ({
  number: 100 + i,
  title: `feat(x): pr ${100 + i}`,
  mergedAt: '2026-11-18T12:00:00Z',
  headRefOid: `abc123${i}`,
  body: `## Verification\n- node --test passed on abc123${i}\n`,
}));

process.env.BANK_AUDIT_JUDGE_ENABLED = 'on';

test('audit judge: disabled by default and never spawns agy when audit.judge_enabled is off', () => {
  const b = mkbank();
  const marker = join(tmp('judge-off-'), 'spawned.txt');
  const agy = makeStubAgy(`import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'spawned');`);
  const prevEnabled = process.env.BANK_AUDIT_JUDGE_ENABLED;
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    delete process.env.BANK_AUDIT_JUDGE_ENABLED;
    process.env.BANK_AGY_BIN = agy.bin;
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J9');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /disabled/);
    assert.equal(existsSync(marker), false, 'agy must not be spawned when judge_enabled is off');
  } finally {
    if (prevEnabled === undefined) delete process.env.BANK_AUDIT_JUDGE_ENABLED; else process.env.BANK_AUDIT_JUDGE_ENABLED = prevEnabled;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: sample stability across reruns', () => {
  const gh = makeStubGh(samplePrs(6));
  const agyScript = () => `
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const doc = p.match(/^Document id \\(doc\\):\\s*(.+)$/m)?.[1]?.trim() || 'pr/0';
    console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id: doc + ':0', label: 'cited', evidence: 'node --test passed' }), duration_seconds: 0.1 }));
  `;
  const agy1 = makeStubAgy(agyScript());
  const agy2 = makeStubAgy(agyScript());

  const b1 = mkbank();
  const b2 = mkbank();
  const prevPath = process.env.PATH;
  const prevBin = process.env.BANK_AGY_BIN;
  const prevCount = process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT;
  try {
    process.env.PATH = `${gh.dir}:${prevPath}`;
    process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT = '4';

    process.env.BANK_AGY_BIN = agy1.bin;
    const r1 = runT(b1, 'audit', 'judge', '--week', '2026-W47', '--id', 'J9');
    assert.equal(r1.status, 0, r1.stderr);

    process.env.BANK_AGY_BIN = agy2.bin;
    const r1b = runT(b2, 'audit', 'judge', '--week', '2026-W47', '--id', 'J9');
    assert.equal(r1b.status, 0, r1b.stderr);

    const rows1 = readJsonl(join(b1, 'audit', 'judge', '2026-W47', 'J9.jsonl'));
    const rows1b = readJsonl(join(b2, 'audit', 'judge', '2026-W47', 'J9.jsonl'));
    assert.equal(rows1.length, 4);
    assert.deepEqual(rows1.map(r => r.id), rows1b.map(r => r.id), 'same seed produces identical ordered ids');
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
    if (prevCount === undefined) delete process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT; else process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT = prevCount;
  }
});

test('audit judge: different week seed produces different sample order for the same population', () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ id: `p/2026-11-0${i + 1}-1000-s${i + 1}.md:Failures:0`, sessionIds: [] }));
  const s1 = selectSample(items, '2026-W47', 4).map((/** @type {{ id: string }} */ x) => x.id);
  const s2 = selectSample(items, '2026-W46', 4).map((/** @type {{ id: string }} */ x) => x.id);
  assert.equal(s1.length, 4);
  assert.equal(s2.length, 4);
  assert.notDeepEqual(s1, s2, 'different week seeds produce different sample order');
});

test('audit judge: parse failure writes missing label and rerun is a no-op', () => {
  const b = mkbank();
  put(b, 'work/p/backlog/done/feat-one-2026-11-18.md', '# Feat one\nIntent: add one\nDone: merged\n');
  put(b, 'work/p/backlog/done/feat-two-2026-11-19.md', '# Feat two\nIntent: add two\nDone: merged\n');
  const callsFile = join(tmp('calls-'), 'count.txt');
  const agy = makeStubAgy(`
    import { appendFileSync } from 'node:fs';
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const itemId = p.match(/Use item id "([^"]+)"/)?.[1] || 'x';
    appendFileSync(${JSON.stringify(callsFile)}, itemId + '\\n');
    if (itemId === 'p/feat-one') {
      console.log(JSON.stringify({ status: 'SUCCESS', response: 'not valid jsonl at all' }));
    } else {
      const lines = [
        JSON.stringify({ id: itemId + ':context', label: 'used', evidence: 'knowledge/p' }),
        JSON.stringify({ id: itemId + ':delivery', label: 'bad-label', evidence: 'oops' }),
      ].join('\\n');
      console.log(JSON.stringify({ status: 'SUCCESS', response: lines }));
    }
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.BANK_AGY_BIN = agy.bin;
    const r1 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J5');
    assert.equal(r1.status, 0, r1.stderr);
    const out = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J5.jsonl'));
    assert.equal(out.length, 4);
    const byId = Object.fromEntries(out.map(r => [r.id, r]));
    assert.equal(byId['p/feat-one:context'].label, 'missing');
    assert.equal(byId['p/feat-one:delivery'].label, 'missing');
    assert.equal(byId['p/feat-two:context'].label, 'used');
    assert.equal(byId['p/feat-two:delivery'].label, 'missing');

    const countBefore = readFileSync(callsFile, 'utf8').trim().split('\n').length;
    assert.equal(countBefore, 2);

    const r2 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J5');
    assert.equal(r2.status, 0, r2.stderr);
    const countAfter = readFileSync(callsFile, 'utf8').trim().split('\n').length;
    assert.equal(countAfter, 2, 'rerun skips already-written judge id without invoking agy');
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: failed run writes _missing.json and rerun retries and clears it', () => {
  const b = mkbank();
  put(b, 'work/p/backlog/done/feat-one-2026-11-18.md', '# Feat one\nIntent: add one\nDone: merged\n');
  const badAgy = makeStubAgy(`
    console.error('quota exceeded');
    process.exit(1);
  `);
  const goodAgy = makeStubAgy(`
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const itemId = p.match(/Use item id "([^"]+)"/)?.[1] || 'x';
    const lines = [
      JSON.stringify({ id: itemId + ':context', label: 'used', evidence: 'ok' }),
      JSON.stringify({ id: itemId + ':delivery', label: 'accepted', evidence: 'ok' }),
    ].join('\\n');
    console.log(JSON.stringify({ status: 'SUCCESS', response: lines }));
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.BANK_AGY_BIN = badAgy.bin;
    const rFail = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J5');
    assert.notEqual(rFail.status, 0);
    const missingFile = join(b, 'audit', 'judge', '2026-W47', '_missing.json');
    assert.equal(existsSync(missingFile), true, '_missing.json written on failed run');
    assert.equal(existsSync(join(b, 'audit', 'judge', '2026-W47', 'J5.jsonl')), false, 'failed judge id not written as complete');
    const missingData = JSON.parse(readFileSync(missingFile, 'utf8'));
    assert.equal(missingData.week, '2026-W47');
    assert.ok(missingData.error, 'error recorded in _missing.json');

    process.env.BANK_AGY_BIN = goodAgy.bin;
    const rRetry = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J5');
    assert.equal(rRetry.status, 0, rRetry.stderr);
    assert.equal(existsSync(join(b, 'audit', 'judge', '2026-W47', 'J5.jsonl')), true);
    assert.equal(existsSync(missingFile), false, '_missing.json cleared after successful retry');
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: refuses any model starting with claude', () => {
  const b = mkbank();
  const prevModel = process.env.BANK_AUDIT_JUDGE_MODEL;
  try {
    process.env.BANK_AUDIT_JUDGE_MODEL = 'claude-sonnet-5-5';
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J5');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /claude/i);
  } finally {
    if (prevModel === undefined) delete process.env.BANK_AUDIT_JUDGE_MODEL; else process.env.BANK_AUDIT_JUDGE_MODEL = prevModel;
  }
});

test('audit judge: all-ids run reports no-population honestly and rejects dropped or moved ids', () => {
  const gh = makeStubGh([]);
  const b = mkbank();
  const agy = makeStubAgy(`console.log(JSON.stringify({ status: 'SUCCESS', response: '' }));`);
  const prevPath = process.env.PATH;
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.PATH = `${gh.dir}:${prevPath}`;
    process.env.BANK_AGY_BIN = agy.bin;
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--json');
    assert.equal(r.status, 0, r.stderr);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.week, '2026-W47');
    assert.deepEqual(parsed.results.map((/** @type {any} */ x) => x.id), ['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J7', 'J8', 'J9', 'J10']);
    const byId = Object.fromEntries(parsed.results.map((/** @type {any} */ x) => [x.id, x]));
    assert.equal(byId.J2.status, 'no-population');
    assert.ok(byId.J2.reason, 'J2 has a reason');
    for (const id of ['J1', 'J3', 'J4', 'J5', 'J6', 'J7', 'J8', 'J9', 'J10']) {
      assert.equal(byId[id].status, 'ok');
    }
    for (const removed of ['J11', 'J12']) {
      const bad = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', removed);
      assert.equal(bad.status, 2, `${removed} rejected as unknown judge id`);
      assert.match(bad.stderr, /unknown judge id/);
    }
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: excludes items whose session was served by the judge model and parses J1-J10 spec prompts', async () => {
  const { loadJudgePrompts } = await import('./judge-prompts.mjs');
  const { outputRule, prompts } = loadJudgePrompts();
  assert.ok(outputRule.includes('{"id":'), 'shared output rule parsed');
  for (let i = 1; i <= 10; i++) assert.ok(prompts.has(`J${i}`), `prompt J${i} parsed`);
  assert.equal(prompts.has('J11'), false, 'J11 prompt dropped from spec');
  assert.equal(prompts.has('J12'), false, 'J12 prompt dropped from spec');

  const b = mkbank();
  const judgeModel = cfg('audit.judge_model');
  put(b, 'work/p/log/2026-11-18-1000-corr.md', 'session: sess-judge\nOpen:\n- CORRECTS knowledge/p/a.md: stale\n');
  put(b, 'work/p/log/2026-11-18-1100-corr2.md', 'session: sess-other\nOpen:\n- CORRECTS knowledge/p/b.md: stale\n');
  put(b, 'audit/history.jsonl', JSON.stringify({
    v: 1, kind: 'session-cost', key: 'claude-code|sess-judge|main', week: '2026-W47', at: '2026-11-18T12:00:00Z',
    platform: 'claude-code', session: 'sess-judge', agent: 'main', model: judgeModel, project: 'p', directory: '/tmp',
    cost: null, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0,
  }) + '\n');
  const agy = makeStubAgy(`
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const id = p.match(/^Output id:\\s*(.+)$/m)?.[1]?.trim() || 'missing-id';
    console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id, label: 'caught-before-use', evidence: 'line' }) }));
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.BANK_AGY_BIN = agy.bin;
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J6');
    assert.equal(r.status, 0, r.stderr);
    const out = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J6.jsonl'));
    assert.equal(out.length, 1);
    assert.ok(out[0].id.includes('corr2.md'), 'excluded item served by judge model');
    assert.equal(out[0].label, 'caught-before-use');
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: J4, J6, J10 pass Output id in prompt and preserve stub labels', () => {
  const b = mkbank();
  put(b, 'work/p/log/2026-11-04-1000-old.md', 'Failures:\n- forgot flag\n');
  put(b, 'work/p/log/2026-11-18-1000-corr.md', 'Open:\n- CORRECTS knowledge/p/a.md: outdated\n');
  put(b, '.cache/curate/20261021-100000-p/apply/apply.json', { applied: [{ target: 'rules/global/r.md', kind: 'rule', status: 'new' }], declined: [], vetoed: [] });
  put(b, 'rules/global/r.md', 'always pass --flag\n');

  const agy = makeStubAgy(`
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const id = p.match(/^Output id:\\s*(.+)$/m)?.[1]?.trim() || '';
    const label = p.includes('recorded mistake') ? 'recurred'
      : p.includes('wrong or stale bank item') ? 'wrong-result'
      : 'not-repeated';
    console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id, label, evidence: 'quoted' }) }));
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.BANK_AGY_BIN = agy.bin;
    for (const [jid, want] of [['J4', 'recurred'], ['J6', 'wrong-result'], ['J10', 'not-repeated']]) {
      const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', jid);
      assert.equal(r.status, 0, `${jid}: ${r.stderr}`);
      const rows = readJsonl(join(b, 'audit', 'judge', '2026-W47', `${jid}.jsonl`));
      assert.equal(rows.length, 1, `${jid} wrote 1 row`);
      assert.equal(rows[0].label, want, `${jid} preserved stub label`);
    }
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: J5 links done backlog item to stub via item line or bank writes and includes stub text in prompt', () => {
  const b = mkbank();
  put(b, 'work/p/backlog/done/feat-one-2026-11-18.md', '# Feat one\nIntent: add feature\nDone: merged\n');
  put(b, 'work/p/log/2026-11-18-0900-stub-aaa11111.md', '# Log stub (SessionEnd): session left no log\n\nsession: aaa11111\nitem: feat-one\nuser:\n- L1: build feat-one using spec\nfiles read:\n- knowledge/p/spec.md\n');
  put(b, 'work/p/backlog/done/feat-two-2026-11-19.md', '# Feat two\nIntent: second feature\nDone: merged\n');
  put(b, 'work/p/log/2026-11-19-0900-stub-bbb22222.md', '# Log stub (SessionEnd): session left no log\n\nsession: bbb22222\nuser:\n- L1: build feat-two cleanly\nbank writes:\n- work/p/backlog/feat-two.md\nfiles read:\n- knowledge/p/guide.md\n');

  const promptsFile = join(tmp('j5-prompts-'), 'prompts.jsonl');
  const agy = makeStubAgy(`
    import { appendFileSync } from 'node:fs';
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const itemId = p.match(/Use item id "([^"]+)"/)?.[1] || 'x';
    appendFileSync(${JSON.stringify(promptsFile)}, JSON.stringify({ itemId, prompt: p }) + '\\n');
    const lines = [
      JSON.stringify({ id: itemId + ':context', label: 'used', evidence: 'knowledge/p' }),
      JSON.stringify({ id: itemId + ':delivery', label: 'accepted', evidence: 'ok' }),
    ].join('\\n');
    console.log(JSON.stringify({ status: 'SUCCESS', response: lines }));
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.BANK_AGY_BIN = agy.bin;
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J5');
    assert.equal(r.status, 0, r.stderr);
    const seen = Object.fromEntries(readJsonl(promptsFile).map(x => [x.itemId, x.prompt]));
    assert.ok(seen['p/feat-one'].includes('build feat-one using spec'), 'item-linked stub user line reached prompt');
    assert.ok(seen['p/feat-one'].includes('knowledge/p/spec.md'), 'item-linked stub files read reached prompt');
    assert.ok(seen['p/feat-two'].includes('build feat-two cleanly'), 'bank-writes-linked stub user line reached prompt');
    assert.ok(seen['p/feat-two'].includes('knowledge/p/guide.md'), 'bank-writes-linked stub files read reached prompt');
    const out = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J5.jsonl'));
    assert.equal(out.length, 4);
    assert.ok(out.every(x => x.label === 'used' || x.label === 'accepted'));
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: single --id rerun keeps _missing.json until all failed ids succeed', () => {
  const b = mkbank();
  put(b, 'work/p/backlog/done/feat-one-2026-11-18.md', '# Feat one\nIntent: add one\nDone: merged\n');
  put(b, 'work/p/log/2026-11-04-1000-old.md', 'Failures:\n- broke\n');
  const missingFile = join(b, 'audit', 'judge', '2026-W47', '_missing.json');
  put(b, 'audit/judge/2026-W47/_missing.json', { week: '2026-W47', error: 'prior failure', failedIds: ['J5', 'J4'] });
  const agy = makeStubAgy(`
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const outId = p.match(/^Output id:\\s*(.+)$/m)?.[1]?.trim();
    if (outId) {
      console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id: outId, label: 'not-recurred', evidence: 'none' }) }));
    } else {
      const itemId = p.match(/Use item id "([^"]+)"/)?.[1] || 'x';
      const lines = [
        JSON.stringify({ id: itemId + ':context', label: 'used', evidence: 'ok' }),
        JSON.stringify({ id: itemId + ':delivery', label: 'accepted', evidence: 'ok' }),
      ].join('\\n');
      console.log(JSON.stringify({ status: 'SUCCESS', response: lines }));
    }
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.BANK_AGY_BIN = agy.bin;
    const r1 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J5');
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(existsSync(missingFile), true, '_missing.json kept when J4 has not succeeded yet');

    const r2 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J4');
    assert.equal(r2.status, 0, r2.stderr);
    assert.equal(existsSync(missingFile), false, '_missing.json cleared once all failed ids have succeeded');
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: J4 samples cohort week W-2 (with follow-ups through judged week W) and writes to judged week dir', () => {
  const b = mkbank();
  put(b, 'work/p/log/2026-10-28-1000-w44.md', 'Failures:\n- mistake in W44\n');
  put(b, 'work/p/log/2026-11-04-1000-w45.md', 'Failures:\n- mistake in W45\n');
  put(b, 'work/p/log/2026-11-11-1000-w46.md', 'Failures:\n- mistake in W46\n');
  put(b, 'work/p/log/2026-11-18-1000-w47.md', 'Failures:\n- mistake in W47\n');
  put(b, 'work/p/log/2026-11-18-0900-stub-11111111.md', 'session: s1\nuser:\n- L1: followup in judged week\n');

  const promptsFile = join(tmp('j4-prompts-'), 'prompts.txt');
  const agy = makeStubAgy(`
    import { appendFileSync } from 'node:fs';
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    appendFileSync(${JSON.stringify(promptsFile)}, p + '\\n---\\n');
    const id = p.match(/^Output id:\\s*(.+)$/m)?.[1]?.trim() || 'missing-id';
    console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id, label: 'not-recurred', evidence: 'none' }) }));
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.BANK_AGY_BIN = agy.bin;
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J4');
    assert.equal(r.status, 0, r.stderr);
    const rows = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J4.jsonl'));
    assert.deepEqual(rows.map(x => x.id), ['p/2026-11-04-1000-w45.md:Failures:0']);
    assert.match(readFileSync(promptsFile, 'utf8'), /followup in judged week/);
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: J10 samples cohort week W-4 and writes to judged week dir', () => {
  const b = mkbank();
  for (const [run, rule] of [
    ['20261014-100000-p', 'rules/global/r42.md'],
    ['20261021-100000-p', 'rules/global/r43.md'],
    ['20261028-100000-p', 'rules/global/r44.md'],
    ['20261118-100000-p', 'rules/global/r47.md'],
  ]) {
    put(b, `.cache/curate/${run}/apply/apply.json`, { applied: [{ target: rule, kind: 'rule', status: 'new' }], declined: [], vetoed: [] });
    put(b, rule, `rule ${rule}\n`);
  }
  const agy = makeStubAgy(`
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const id = p.match(/^Output id:\\s*(.+)$/m)?.[1]?.trim() || 'missing-id';
    console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id, label: 'not-repeated', evidence: 'none' }) }));
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.BANK_AGY_BIN = agy.bin;
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J10');
    assert.equal(r.status, 0, r.stderr);
    const rows = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J10.jsonl'));
    assert.deepEqual(rows.map(x => x.id), ['20261021-100000-p:rules/global/r43.md']);
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

/** @param {string} week @param {Record<string, unknown>} fields */
const orcaRow = (week, fields) => ({
  v: 1, kind: 'orca-run', key: `${fields.project}|${fields.item}|${fields.handoffAt}`, week, at: '2026-11-18T12:00:00Z',
  project: 'p', item: 'i', lead: 't1', cli: 'claude',
  handoffAt: '2026-11-18T09:00:00Z', endedAt: '2026-11-18T11:00:00Z', end: 'merge', sessions: ['lead-1'],
  ...fields,
});

/** @param {string} configDir @param {string} sid @param {Array<Record<string, unknown>>} lines */
const putTranscript = (configDir, sid, lines) => {
  const dir = join(configDir, 'projects', 'proj');
  mkdirSync(dir, { recursive: true });
  const f = join(dir, `${sid}.jsonl`);
  writeFileSync(f, lines.map(l => JSON.stringify({ session_id: sid, ...l })).join('\n') + '\n');
  return f;
};

test('audit judge: J1 judges PR bodies of merged orca-run rows and reports token usage', () => {
  const b = mkbank();
  put(b, 'audit/history.jsonl', JSON.stringify(orcaRow('2026-W47', { pr: 510 })) + '\n'
    + JSON.stringify(orcaRow('2026-W47', { item: 'i2', handoffAt: '2026-11-18T10:00:00Z', end: 'drop', pr: null })) + '\n');
  const gh = makeStubGh([{ number: 510, title: 'feat: x', mergedAt: '2026-11-18T12:00:00Z', headRefOid: 'abc', body: '## Verification\n- node --test passed on abc\n' }]);
  const promptsFile = join(tmp('j1-prompts-'), 'prompts.txt');
  const agy = makeStubAgy(`
    import { appendFileSync } from 'node:fs';
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    appendFileSync(${JSON.stringify(promptsFile)}, p + '\\n---\\n');
    const n = p.match(/Read the body of PR (\\d+)/)?.[1] || '0';
    console.log(JSON.stringify({ status: 'SUCCESS', usage: { input_tokens: 100, output_tokens: 10, cache_read_tokens: 5, total_tokens: 110 }, response: ['suite', 'head', 'untested'].map(f => JSON.stringify({ id: n + ':' + f, label: 'yes', evidence: '- node --test passed' })).join('\\n') }));
  `);
  const prevPath = process.env.PATH, prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.PATH = `${gh.dir}:${prevPath}`;
    process.env.BANK_AGY_BIN = agy.bin;
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1', '--json');
    assert.equal(r.status, 0, r.stderr);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.results[0].status, 'ok');
    assert.deepEqual(parsed.results[0].usage, { calls: 1, inputTokens: 100, outputTokens: 10, cacheReadTokens: 5, totalTokens: 110 });
    const rows = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J1.jsonl'));
    assert.deepEqual(rows.map(x => x.id), ['510:suite', '510:head', '510:untested']);
    const prompts = readFileSync(promptsFile, 'utf8');
    assert.match(prompts, /node --test passed on abc/, 'PR body reached the prompt');
    assert.ok(!prompts.includes('i2'), 'dropped run without PR excluded');
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: J3, J7 and J8 read run turns from session transcripts', () => {
  const b = mkbank();
  const configDir = tmp('claude-cfg-');
  putTranscript(configDir, 'lead-1', [
    { type: 'assistant', timestamp: '2026-11-18T09:30:00Z', message: { content: [{ type: 'text', text: 'starting the run' }, { type: 'tool_use', name: 'Bash', input: { command: 'node --test' } }] } },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-18T09:40:00Z', message: { content: 'please run the suite first' } },
    { type: 'assistant', timestamp: '2026-11-18T09:50:00Z', message: { content: [{ type: 'text', text: 'suite green' }] } },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-18T10:00:00Z', message: { content: 'now open the PR' } },
  ]);
  put(b, 'audit/history.jsonl', JSON.stringify(orcaRow('2026-W47', { pr: 510 })) + '\n');
  const gh = makeStubGh([{ number: 510, title: 'feat: x', mergedAt: '2026-11-18T12:00:00Z', headRefOid: 'abc', body: 'body' }]);
  const promptsFile = join(tmp('j378-prompts-'), 'prompts.jsonl');
  const agy = makeStubAgy(`
    import { appendFileSync } from 'node:fs';
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const id = p.match(/^Output id:\\s*(.+)$/m)?.[1]?.trim() || 'missing-id';
    appendFileSync(${JSON.stringify(promptsFile)}, JSON.stringify({ id, prompt: p }) + '\\n');
    const label = p.includes('Apply classes in this priority') ? 'G' : p.includes('kind of task') ? 'feat' : 'none';
    console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id, label, evidence: 'quoted' }) }));
  `);
  const prevPath = process.env.PATH, prevBin = process.env.BANK_AGY_BIN, prevCfg = process.env.CLAUDE_CONFIG_DIR;
  try {
    process.env.PATH = `${gh.dir}:${prevPath}`;
    process.env.BANK_AGY_BIN = agy.bin;
    process.env.CLAUDE_CONFIG_DIR = configDir;
    const run3 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J3');
    assert.equal(run3.status, 0, run3.stderr);
    const run7 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J7');
    assert.equal(run7.status, 0, run7.stderr);
    const run8 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J8');
    assert.equal(run8.status, 0, run8.stderr);

    const j3 = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J3.jsonl'));
    assert.equal(j3.length, 1);
    assert.equal(j3[0].label, 'feat');
    const j7 = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J7.jsonl'));
    assert.deepEqual(j7.map(x => x.id).sort(), ['p/i:2026-11-18T09:00:00Z:1', 'p/i:2026-11-18T09:00:00Z:2']);
    assert.ok(j7.every(x => x.label === 'G'));
    const j8 = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J8.jsonl'));
    assert.equal(j8.length, 1);
    assert.equal(j8[0].label, 'none');

    const prompts = readJsonl(promptsFile);
    const allPromptText = prompts.map(x => x.prompt).join('\n');
    assert.match(allPromptText, /please run the suite first/, 'first human turn reached the prompts');
    assert.match(allPromptText, /feat: x/, 'PR title reached the J3 prompt');
    assert.match(allPromptText, /starting the run/, 'previous assistant message reached the J7 prompt');
    assert.match(allPromptText, /now open the PR/, 'second turn text reached the J7 prompt');
    assert.match(allPromptText, /node --test/, 'tool calls reached the J8 prompt');
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
    if (prevCfg === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prevCfg;
  }
});
