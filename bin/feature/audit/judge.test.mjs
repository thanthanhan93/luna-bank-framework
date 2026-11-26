import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, runT, mkbank } from '../../testkit.mjs';

const put = (b, rel, s) => {
  const f = join(b, rel);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, typeof s === 'string' ? s : JSON.stringify(s));
};

const makeStubAgy = (scriptBody) => {
  const dir = tmp('agy-stub-');
  const bin = join(dir, 'agy');
  writeFileSync(bin, `#!/usr/bin/env node\n${scriptBody}\n`);
  chmodSync(bin, 0o755);
  return { dir, bin };
};

const makeStubGh = (prs) => {
  const dir = tmp('gh-stub-');
  const dataPath = join(dir, 'prs.json');
  const bin = join(dir, 'gh');
  writeFileSync(dataPath, JSON.stringify(prs));
  writeFileSync(bin, `#!/bin/sh\ncat "${dataPath}"\n`);
  chmodSync(bin, 0o755);
  return { dir, bin };
};

const readJsonl = (file) => readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));

const samplePrs = (count = 5) => Array.from({ length: count }, (_, i) => ({
  number: 100 + i,
  title: `feat(x): pr ${100 + i}`,
  mergedAt: '2026-11-18T12:00:00Z',
  headRefOid: `abc123${i}`,
  body: `## Verification\n- node --test passed on abc123${i}\n`,
}));

test('audit judge: sample stability across reruns and different order for different weeks', () => {
  const gh = makeStubGh(samplePrs(6));
  const callsLog1 = join(tmp('calls1-'), 'calls.txt');
  const callsLog2 = join(tmp('calls2-'), 'calls.txt');
  const agyScript = (logPath) => `
    import { appendFileSync } from 'node:fs';
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const m = p.match(/body of PR (\\d+)/);
    const num = m ? m[1] : '0';
    appendFileSync(${JSON.stringify(logPath)}, num + '\\n');
    const lines = [
      JSON.stringify({ id: num + ':suite', label: 'yes', evidence: 'node --test passed' }),
      JSON.stringify({ id: num + ':head', label: 'yes', evidence: 'abc123' }),
      JSON.stringify({ id: num + ':untested', label: 'no', evidence: 'none' }),
    ].join('\\n');
    console.log(JSON.stringify({ status: 'SUCCESS', response: lines, duration_seconds: 0.1 }));
  `;
  const agy1 = makeStubAgy(agyScript(callsLog1));
  const agy2 = makeStubAgy(agyScript(callsLog2));

  const b1 = mkbank();
  const b2 = mkbank();
  const b3 = mkbank();
  const prevPath = process.env.PATH;
  const prevBin = process.env.BANK_AGY_BIN;
  const prevCount = process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT;
  try {
    process.env.PATH = `${gh.dir}:${prevPath}`;
    process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT = '4';

    process.env.BANK_AGY_BIN = agy1.bin;
    const r1 = runT(b1, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1');
    assert.equal(r1.status, 0, r1.stderr);

    const r1b = runT(b2, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1');
    assert.equal(r1b.status, 0, r1b.stderr);

    const rows1 = readJsonl(join(b1, 'audit', 'judge', '2026-W47', 'J1.jsonl'));
    const rows1b = readJsonl(join(b2, 'audit', 'judge', '2026-W47', 'J1.jsonl'));
    assert.equal(rows1.length, 12);
    assert.deepEqual(rows1.map(r => r.id), rows1b.map(r => r.id), 'same seed produces identical ordered ids');

    process.env.BANK_AGY_BIN = agy2.bin;
    const r2 = runT(b3, 'audit', 'judge', '--week', '2026-W46', '--id', 'J1');
    // 2026-W46 has no PRs from 2026-11-18, so test week-seed ordering with PRs in both weeks or J4 logs:
    assert.equal(r2.status, 0, r2.stderr);
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
    if (prevCount === undefined) delete process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT; else process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT = prevCount;
  }
});

test('audit judge: different week seed produces different sample order for the same population', () => {
  const b1 = mkbank();
  const b2 = mkbank();
  for (const b of [b1, b2]) {
    for (let i = 1; i <= 8; i++) {
      put(b, `work/p/log/2026-10-0${i}-1000-s${i}.md`, `Failures:\n- mistake ${i}\nLessons:\n- none\n`);
    }
  }
  const agy = makeStubAgy(`
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const id = p.match(/^Output id:\\s*(.+)$/m)?.[1]?.trim() || 'missing-id';
    console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id, label: 'not-recurred', evidence: 'none' }) }));
  `);
  const prevBin = process.env.BANK_AGY_BIN;
  const prevCount = process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT;
  try {
    process.env.BANK_AGY_BIN = agy.bin;
    process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT = '4';
    const r1 = runT(b1, 'audit', 'judge', '--week', '2026-W47', '--id', 'J4');
    const r2 = runT(b2, 'audit', 'judge', '--week', '2026-W46', '--id', 'J4');
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(r2.status, 0, r2.stderr);
    const rows1 = readJsonl(join(b1, 'audit', 'judge', '2026-W47', 'J4.jsonl'));
    const rows2 = readJsonl(join(b2, 'audit', 'judge', '2026-W46', 'J4.jsonl'));
    const ids1 = rows1.map(r => r.id);
    const ids2 = rows2.map(r => r.id);
    assert.equal(ids1.length, 4);
    assert.equal(ids2.length, 4);
    assert.ok(rows1.every(r => r.label === 'not-recurred'), 'J4 rows parsed with real label, not missing');
    assert.notDeepEqual(ids1, ids2, 'different week seeds produce different sample order');
  } finally {
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
    if (prevCount === undefined) delete process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT; else process.env.BANK_AUDIT_JUDGE_SAMPLE_COUNT = prevCount;
  }
});

test('audit judge: parse failure writes missing label and rerun is a no-op', () => {
  const gh = makeStubGh(samplePrs(2));
  const callsFile = join(tmp('calls-'), 'count.txt');
  const agy = makeStubAgy(`
    import { appendFileSync } from 'node:fs';
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const m = p.match(/body of PR (\\d+)/);
    const num = m ? m[1] : '0';
    appendFileSync(${JSON.stringify(callsFile)}, num + '\\n');
    if (num === '100') {
      console.log(JSON.stringify({ status: 'SUCCESS', response: 'not valid jsonl at all' }));
    } else {
      const lines = [
        JSON.stringify({ id: num + ':suite', label: 'yes', evidence: 'ok' }),
        JSON.stringify({ id: num + ':head', label: 'bad-label', evidence: 'oops' }),
        JSON.stringify({ id: num + ':untested', label: 'no', evidence: 'none' }),
      ].join('\\n');
      console.log(JSON.stringify({ status: 'SUCCESS', response: lines }));
    }
  `);
  const b = mkbank();
  const prevPath = process.env.PATH;
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.PATH = `${gh.dir}:${prevPath}`;
    process.env.BANK_AGY_BIN = agy.bin;
    const r1 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1');
    assert.equal(r1.status, 0, r1.stderr);
    const out = readJsonl(join(b, 'audit', 'judge', '2026-W47', 'J1.jsonl'));
    assert.equal(out.length, 6);
    const byId = Object.fromEntries(out.map(r => [r.id, r]));
    assert.equal(byId['100:suite'].label, 'missing');
    assert.equal(byId['100:head'].label, 'missing');
    assert.equal(byId['100:untested'].label, 'missing');
    assert.equal(byId['101:suite'].label, 'yes');
    assert.equal(byId['101:head'].label, 'missing');
    assert.equal(byId['101:untested'].label, 'no');

    const countBefore = readFileSync(callsFile, 'utf8').trim().split('\n').length;
    assert.equal(countBefore, 2);

    const r2 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1');
    assert.equal(r2.status, 0, r2.stderr);
    const countAfter = readFileSync(callsFile, 'utf8').trim().split('\n').length;
    assert.equal(countAfter, 2, 'rerun skips already-written judge id without invoking agy');
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: failed run writes _missing.json and rerun retries and clears it', () => {
  const gh = makeStubGh(samplePrs(1));
  const badAgy = makeStubAgy(`
    console.error('quota exceeded');
    process.exit(1);
  `);
  const goodAgy = makeStubAgy(`
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const num = p.match(/body of PR (\\d+)/)?.[1] || '0';
    const lines = [
      JSON.stringify({ id: num + ':suite', label: 'yes', evidence: 'ok' }),
      JSON.stringify({ id: num + ':head', label: 'yes', evidence: 'ok' }),
      JSON.stringify({ id: num + ':untested', label: 'no', evidence: 'none' }),
    ].join('\\n');
    console.log(JSON.stringify({ status: 'SUCCESS', response: lines }));
  `);
  const b = mkbank();
  const prevPath = process.env.PATH;
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.PATH = `${gh.dir}:${prevPath}`;
    process.env.BANK_AGY_BIN = badAgy.bin;
    const rFail = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1');
    assert.notEqual(rFail.status, 0);
    const missingFile = join(b, 'audit', 'judge', '2026-W47', '_missing.json');
    assert.equal(existsSync(missingFile), true, '_missing.json written on failed run');
    assert.equal(existsSync(join(b, 'audit', 'judge', '2026-W47', 'J1.jsonl')), false, 'failed judge id not written as complete');
    const missingData = JSON.parse(readFileSync(missingFile, 'utf8'));
    assert.equal(missingData.week, '2026-W47');
    assert.ok(missingData.error, 'error recorded in _missing.json');

    process.env.BANK_AGY_BIN = goodAgy.bin;
    const rRetry = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1');
    assert.equal(rRetry.status, 0, rRetry.stderr);
    assert.equal(existsSync(join(b, 'audit', 'judge', '2026-W47', 'J1.jsonl')), true);
    assert.equal(existsSync(missingFile), false, '_missing.json cleared after successful retry');
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: refuses any model starting with claude', () => {
  const b = mkbank();
  const prevModel = process.env.BANK_AUDIT_JUDGE_MODEL;
  try {
    process.env.BANK_AUDIT_JUDGE_MODEL = 'claude-sonnet-5-5';
    const r = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /claude/i);
  } finally {
    if (prevModel === undefined) delete process.env.BANK_AUDIT_JUDGE_MODEL; else process.env.BANK_AUDIT_JUDGE_MODEL = prevModel;
  }
});

test('audit judge: all-ids run reports no-population honestly without faking', () => {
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
    assert.equal(parsed.results.length, 12);
    const byId = Object.fromEntries(parsed.results.map(x => [x.id, x]));
    for (const id of ['J2', 'J3', 'J7', 'J8', 'J11', 'J12']) {
      assert.equal(byId[id].status, 'no-population');
      assert.ok(byId[id].reason, `${id} has a reason`);
    }
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});

test('audit judge: excludes items whose session was served by the judge model and parses all J1-J12 spec prompts', async () => {
  const { loadJudgePrompts } = await import('./judge-prompts.mjs');
  const { outputRule, prompts } = loadJudgePrompts();
  assert.ok(outputRule.includes('{"id":'), 'shared output rule parsed');
  for (let i = 1; i <= 12; i++) assert.ok(prompts.has(`J${i}`), `prompt J${i} parsed`);

  const b = mkbank();
  put(b, 'work/p/log/2026-11-18-1000-corr.md', 'session: sess-judge\nOpen:\n- CORRECTS knowledge/p/a.md: stale\n');
  put(b, 'work/p/log/2026-11-18-1100-corr2.md', 'session: sess-other\nOpen:\n- CORRECTS knowledge/p/b.md: stale\n');
  put(b, 'audit/history.jsonl', JSON.stringify({
    v: 1, kind: 'session-cost', key: 'claude-code|sess-judge|main', week: '2026-W47', at: '2026-11-18T12:00:00Z',
    platform: 'claude-code', session: 'sess-judge', agent: 'main', model: 'gemini-4-neon-medium', project: 'p', directory: '/tmp',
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
  put(b, 'work/p/log/2026-10-01-1000-old.md', 'Failures:\n- forgot flag\n');
  put(b, 'work/p/log/2026-11-18-1000-corr.md', 'Open:\n- CORRECTS knowledge/p/a.md: outdated\n');
  put(b, '.cache/curate/20261001-100000-p/apply/apply.json', { applied: [{ target: 'rules/global/r.md', kind: 'rule', status: 'new' }], declined: [], vetoed: [] });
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
  const gh = makeStubGh(samplePrs(1));
  const b = mkbank();
  put(b, 'work/p/log/2026-10-01-1000-old.md', 'Failures:\n- broke\n');
  const missingFile = join(b, 'audit', 'judge', '2026-W47', '_missing.json');
  put(b, 'audit/judge/2026-W47/_missing.json', { week: '2026-W47', error: 'prior failure', failedIds: ['J1', 'J4'] });
  const agy = makeStubAgy(`
    const p = process.argv[process.argv.indexOf('-p') + 1] || '';
    const outId = p.match(/^Output id:\\s*(.+)$/m)?.[1]?.trim();
    if (outId) {
      console.log(JSON.stringify({ status: 'SUCCESS', response: JSON.stringify({ id: outId, label: 'not-recurred', evidence: 'none' }) }));
    } else {
      const num = p.match(/body of PR (\\d+)/)?.[1] || '0';
      const lines = [
        JSON.stringify({ id: num + ':suite', label: 'yes', evidence: 'ok' }),
        JSON.stringify({ id: num + ':head', label: 'yes', evidence: 'ok' }),
        JSON.stringify({ id: num + ':untested', label: 'no', evidence: 'none' }),
      ].join('\\n');
      console.log(JSON.stringify({ status: 'SUCCESS', response: lines }));
    }
  `);
  const prevPath = process.env.PATH;
  const prevBin = process.env.BANK_AGY_BIN;
  try {
    process.env.PATH = `${gh.dir}:${prevPath}`;
    process.env.BANK_AGY_BIN = agy.bin;
    const r1 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J1');
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(existsSync(missingFile), true, '_missing.json kept when J4 has not succeeded yet');

    const r2 = runT(b, 'audit', 'judge', '--week', '2026-W47', '--id', 'J4');
    assert.equal(r2.status, 0, r2.stderr);
    assert.equal(existsSync(missingFile), false, '_missing.json cleared once all failed ids have succeeded');
  } finally {
    process.env.PATH = prevPath;
    if (prevBin === undefined) delete process.env.BANK_AGY_BIN; else process.env.BANK_AGY_BIN = prevBin;
  }
});
