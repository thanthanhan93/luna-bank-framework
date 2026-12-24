import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp, BASE, SCRIPT } from '../../testkit.mjs';
import { spawnProc } from '../../testkit/proc.mjs';
import { cfg } from '../../infra/config.mjs';
import { appendInbox, dropLesson } from '../../entity/group-memory.mjs';
import { filterOwnerMessages, readOwnerMessages } from '../../source/owner-messages.mjs';
import { learnGroup as realLearnGroup } from './group-learn.mjs';

const cleanHome = tmp('group-learn-home-');
const learnGroup = opts => realLearnGroup({ home: cleanHome, ...opts });
const enableGroupMemory = (home, startedAt) => {
  const dir = join(home, '.config', 'luna-bank', 'group-memory');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt, backups: [], createdDirs: [] }));
};

const scanModel = cfg('group_memory.learn_scan_model');

function setup() {
  const base = tmp('group-learn-');
  const bank = join(base, 'bank');
  const repo = join(base, 'repo');
  const dir = join(bank, 'groups', 'cds');
  mkdirSync(repo, { recursive: true });
  mkdirSync(join(dir, 'howto'), { recursive: true });
  writeFileSync(join(dir, 'group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(dir, 'guide.md'), '# Guide\n\n- Run the smoke test before opening a PR.\n');
  writeFileSync(join(dir, 'cases.jsonl'), '');
  writeFileSync(join(dir, 'inbox.jsonl'), '');
  return { base, bank, repo, dir };
}

const msg = (repo, text) => ({ n: 1, ms: 1000, d: '2026-12-23T00:00', cli: 'claude', cwd: repo, before: '', msg: text });

const seedCursor = (bank, name = 'cds', { lastRunAt = '2026-12-23T00:00:00.000Z', runs = 3, cost = 0, pending = [] } = {}) => {
  const dir = join(bank, '.cache', 'group-learn');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ lastRunAt, cost, runs, pending }) + '\n');
};
const seedRuns3 = (bank, name = 'cds', lastRunAt) => {
  const f = join(bank, '.cache', 'group-learn', `${name}.json`);
  const prev = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
  seedCursor(bank, name, { lastRunAt: lastRunAt ?? prev.lastRunAt, runs: 3, cost: prev.cost ?? 0, pending: prev.pending ?? [] });
};

test('lines added during the run survive and processed lines clear', async () => {
  const { bank, dir } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  writeFileSync(join(dir, 'inbox.jsonl'), [
    JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' }),
    JSON.stringify({ at: '2026-12-23T19:10:00.000Z', text: 'keep replies short' }),
  ].join('\n') + '\n');
  const requests = [];
  const ask = async req => {
    requests.push(req);
    if (requests.length === 1) appendInbox('cds', 'added during the run', { bank, now: nowMs });
    return {
      text: [
        'i1 | ADD | guide | When the owner says ship, run the smoke test first.',
        'i2 | ME | Keep replies short.',
      ].join('\n'),
      cost: 0.25,
    };
  };
  seedCursor(bank, 'cds', { lastRunAt: '2026-12-23T00:00:00.000Z', runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  assert.equal(requests.length, 1);
  const inbox = readFileSync(join(dir, 'inbox.jsonl'), 'utf8').split('\n').filter(Boolean);
  assert.equal(inbox.length, 1);
  assert.equal(JSON.parse(inbox[0]).text, 'added during the run');
  const cursor = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
  assert.equal(cursor.lastRunAt, new Date(nowMs).toISOString());
  assert.equal(cursor.cost, 0.25);
  assert.equal(cursor.runs, 4);
  assert.equal(res.cost, 0.25);
  assert.match(res.report, /When the owner says ship, run the smoke test first\./);
  assert.match(res.report, /owner words: "check the smoke test first"/);
  const cases = readFileSync(join(dir, 'cases.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.ok(cases.some(c => c.text === 'check the smoke test first'));
  const guide = readFileSync(join(dir, 'guide.md'), 'utf8');
  assert.match(guide, /- When the owner says ship, run the smoke test first\./);
});

test('dropped lesson stays out after another run', async () => {
  const { bank, dir, repo } = setup();
  const guideFile = join(dir, 'guide.md');
  const casesFile = join(dir, 'cases.jsonl');
  writeFileSync(guideFile, '# Guide\n\n- Unrelated line stays.\n');
  writeFileSync(casesFile, JSON.stringify({
    at: '2026-12-20T00:00:00.000Z',
    text: 'When X, do Y.',
    lesson: '- When X, do Y.',
    count: 1,
    status: 'dropped',
    droppedAt: '2026-12-20T00:00:00.000Z',
  }) + '\n');
  const askFor = (words, lesson) => async req => {
    if (req.model === scanModel) return { text: `1 | ${words} | ${lesson}`, cost: 0.1 };
    return { text: `1 | ADD | guide | ${lesson}`, cost: 0.1 };
  };
  const run = (nowMs, text) => learnGroup({
    name: 'cds', bank, dry: false, nowMs, sinceMs: 0,
    ask: askFor(text, 'When X, do Y.'),
    reader: () => [msg(repo, text)],
  });
  const res1 = await run(Date.parse('2026-12-23T20:00:00.000Z'), 'always do Y when X');
  assert.ok(!readFileSync(guideFile, 'utf8').includes('When X, do Y.'));
  assert.match(res1.report, /Nothing changed|skipped dropped line/);
  const res2 = await run(Date.parse('2026-12-24T20:00:00.000Z'), 'remember to do Y for X');
  assert.ok(!readFileSync(guideFile, 'utf8').includes('When X, do Y.'));
  assert.match(res2.report, /Nothing changed|skipped dropped line/);
  assert.match(readFileSync(guideFile, 'utf8'), /Unrelated line stays\./);

  const lesson = 'When Z, run the build.';
  writeFileSync(guideFile, `# Guide\n\n- ${lesson}\n- Unrelated line stays.\n`);
  const drop = dropLesson('cds', lesson, { bank, now: Date.parse('2026-12-25T20:00:00.000Z') });
  assert.equal(drop.removed, 1);
  assert.ok(!readFileSync(guideFile, 'utf8').includes(lesson));
  const res3 = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-25T20:00:00.000Z'), sinceMs: 0,
    ask: askFor('always run the build for Z', lesson),
    reader: () => [msg(repo, 'always run the build for Z')],
  });
  assert.ok(!readFileSync(guideFile, 'utf8').includes(lesson));
  assert.match(res3.report, /skipped dropped line/);
});

test('planted fake key does not reach cases.jsonl', async () => {
  const { bank, dir, repo } = setup();
  const key = 'AKIAABCDEFGHIJKLMNOP';
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: `saw ${key} today` }) + '\n');
  const ask = async req => {
    if (req.model === scanModel) return { text: `1 | never print ${key} | Never print ${key} in output`, cost: 0.1 };
    return { text: `1 | ADD | guide | Never print ${key} in output`, cost: 0.1 };
  };
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0,
    ask,
    reader: () => [msg(repo, `never print ${key} in output`)],
  });
  assert.equal(res.error, undefined);
  const guide = readFileSync(join(dir, 'guide.md'), 'utf8');
  const cases = readFileSync(join(dir, 'cases.jsonl'), 'utf8');
  assert.ok(!guide.includes(key));
  assert.ok(guide.includes('[redacted]'));
  assert.ok(!cases.includes(key));
  assert.ok(cases.includes('[redacted]'));
  assert.ok(!res.report.includes(key));
});

test('short secrets and 12-digit ids do not reach guide.md, howto, cases or inbox', async () => {
  const { bank, dir, repo } = setup();
  const secret = 'password=short123';
  const id = '123456789012';
  appendInbox('cds', `saw ${secret} and ${id}`, { bank, now: Date.parse('2026-12-23T19:00:00.000Z') });
  appendInbox('cds', `keep ${secret} and ${id} for later`, { bank, now: Date.parse('2026-12-23T19:10:00.000Z') });
  const ask = async req => {
    if (req.model === scanModel) return { text: `1 | use ${secret} | Keep ${secret} out on 2026-12-23 2026-12-24 with 42 items`, cost: 0.1 };
    return { text: [
      `1 | ADD | guide | Run on 2026-12-23 2026-12-24 with 42 items, never log ${secret} or ${id}`,
      `i1 | ADD | howto:secrets.md | Replace ${secret} and id ${id} on 2026-12-23 before sharing`,
    ].join('\n'), cost: 0.1 };
  };
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0,
    ask,
    reader: () => [msg(repo, `never log ${secret} or ${id}`)],
  });
  assert.equal(res.error, undefined);
  const guide = readFileSync(join(dir, 'guide.md'), 'utf8');
  const howto = readFileSync(join(dir, 'howto', 'secrets.md'), 'utf8');
  const cases = readFileSync(join(dir, 'cases.jsonl'), 'utf8');
  const inbox = readFileSync(join(dir, 'inbox.jsonl'), 'utf8');
  for (const [name, raw] of [['guide', guide], ['howto', howto], ['cases', cases], ['inbox', inbox], ['report', res.report]]) {
    assert.ok(!raw.includes('short123'), `${name} leaks short secret`);
    assert.ok(!raw.includes(id), `${name} leaks 12-digit id`);
  }
  assert.ok(guide.includes('[redacted]'));
  assert.ok(howto.includes('[redacted]'));
  assert.ok(cases.includes('[redacted]'));
  assert.ok(inbox.includes('[redacted]'));
  assert.match(guide, /2026-12-23 2026-12-24/);
  assert.match(guide, /\b42\b/);
  assert.match(howto, /2026-12-23/);
});

test('sentence secrets are redacted while ordinary words after là/is stay unchanged', async () => {
  const { bank, dir, repo } = setup();
  const planted = [
    'mật khẩu là hunter2',
    'mật khẩu của tôi là hunter2',
    'mật khẩu của tôi là hunter2.',
    'pass abc.def.1',
    'PASSWORD=a.b.c',
  ];
  const ordinary = [
    'mật khẩu của tôi là mạnh nhất',
    'mật khẩu là đúng,',
    'password is required.',
    'password is required for login',
    'secret is stored in vault',
  ];
  const now = Date.parse('2026-12-23T19:00:00.000Z');
  for (const [i, line] of [...planted, ...ordinary].entries()) {
    appendInbox('cds', `note: ${line}`, { bank, now: now + i * 1000 });
  }
  const ask = async req => {
    if (req.model === scanModel) {
      return { text: `1 | ${planted.join(' ; ')} | Never save ${planted.join(' ; ')} or ${ordinary.join(' ; ')}`, cost: 0.1 };
    }
    return { text: [
      `1 | ADD | guide | Keep: ${planted.join(' ; ')} ; ${ordinary.join(' ; ')}`,
      `i1 | ADD | howto:sentences.md | Ref: ${planted.join(' ; ')} ; ${ordinary.join(' ; ')}`,
    ].join('\n'), cost: 0.1 };
  };
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0,
    ask,
    reader: () => [msg(repo, `keep ${planted.join(' ; ')}`)],
  });
  assert.equal(res.error, undefined);
  const guide = readFileSync(join(dir, 'guide.md'), 'utf8');
  const howto = readFileSync(join(dir, 'howto', 'sentences.md'), 'utf8');
  const cases = readFileSync(join(dir, 'cases.jsonl'), 'utf8');
  const inbox = readFileSync(join(dir, 'inbox.jsonl'), 'utf8');
  for (const [name, raw] of [['guide', guide], ['howto', howto], ['cases', cases], ['inbox', inbox], ['report', res.report]]) {
    assert.ok(!raw.includes('hunter2'), `${name} leaks hunter2`);
    assert.ok(!raw.includes('abc.def.1'), `${name} leaks abc.def.1`);
    assert.ok(!raw.includes('a.b.c'), `${name} leaks a.b.c`);
  }
  for (const keep of ordinary) {
    assert.ok(guide.includes(keep), `guide cut ordinary phrase: ${keep}`);
    assert.ok(howto.includes(keep), `howto cut ordinary phrase: ${keep}`);
  }
});

test('dry run writes nothing and reports diff, before/after and cost', async () => {
  const { bank, dir } = setup();
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'do the thing' }) + '\n');
  const guideBefore = readFileSync(join(dir, 'guide.md'), 'utf8');
  const inboxBefore = readFileSync(join(dir, 'inbox.jsonl'), 'utf8');
  const casesBefore = readFileSync(join(dir, 'cases.jsonl'), 'utf8');
  const ask = async () => ({ text: 'i1 | ADD | guide | Do the thing first.', cost: 0.5 });
  const res = await learnGroup({ name: 'cds', bank, dry: true, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(readFileSync(join(dir, 'guide.md'), 'utf8'), guideBefore);
  assert.equal(readFileSync(join(dir, 'inbox.jsonl'), 'utf8'), inboxBefore);
  assert.equal(readFileSync(join(dir, 'cases.jsonl'), 'utf8'), casesBefore);
  assert.equal(existsSync(join(bank, '.cache')), false);
  assert.ok(res.diff.includes('+ - Do the thing first.'));
  assert.match(res.report, /before: \(none\)/);
  assert.match(res.report, /after: - Do the thing first\./);
  assert.match(res.report, /owner words: "do the thing"/);
  assert.equal(res.cost, 0.5);
});

test('NONE sort keeps inbox lines and leaves cursor unset', async () => {
  const { bank, dir } = setup();
  const lines = [
    JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' }),
    'not valid json',
  ];
  writeFileSync(join(dir, 'inbox.jsonl'), lines.join('\n') + '\n');
  const ask = async () => ({ text: 'NONE', cost: 0.2 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  assert.deepEqual(readFileSync(join(dir, 'inbox.jsonl'), 'utf8').split('\n').filter(Boolean), lines);
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  assert.match(res.report, /unprocessed inbox line kept/);
  assert.match(res.report, /malformed inbox line kept/);
  assert.match(res.report, /check the smoke test first/);
});

test('partial directives clear only processed inbox lines and hold cursor', async () => {
  const { bank, dir } = setup();
  writeFileSync(join(dir, 'inbox.jsonl'), [
    JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' }),
    JSON.stringify({ at: '2026-12-23T19:10:00.000Z', text: 'keep replies short' }),
  ].join('\n') + '\n');
  seedCursor(bank, 'cds', { lastRunAt: '2026-12-23T19:59:00.000Z', runs: 3 });
  const ask = async () => ({ text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  const inbox = readFileSync(join(dir, 'inbox.jsonl'), 'utf8').split('\n').filter(Boolean);
  assert.equal(inbox.length, 1);
  assert.equal(JSON.parse(inbox[0]).text, 'keep replies short');
  const held = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
  assert.equal(held.lastRunAt, '2026-12-23T19:59:00.000Z');
  assert.equal(held.runs, 3);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.match(res.report, /unprocessed inbox line kept/);
  assert.match(res.report, /keep replies short/);
});

test('missing EDIT target keeps inbox line and cursor, then applies after guide fix', async () => {
  const { bank, dir } = setup();
  const inboxFile = join(dir, 'inbox.jsonl');
  const guideFile = join(dir, 'guide.md');
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'rename the old lesson' });
  writeFileSync(inboxFile, line + '\n');
  const ask = async () => ({ text: 'i1 | EDIT | guide | Missing old line. => New line.', cost: 0.1 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  assert.match(res.report, /not applied|unprocessed inbox line kept/);
  assert.ok(!readFileSync(guideFile, 'utf8').includes('New line.'));
  writeFileSync(guideFile, '# Guide\n\n- Missing old line.\n');
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-24T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res2.error, undefined);
  assert.equal(readFileSync(inboxFile, 'utf8').trim(), '');
  assert.match(readFileSync(guideFile, 'utf8'), /- New line\./);
  assert.ok(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')));
});

test('missing DELETE target keeps inbox line and cursor, then applies after guide fix', async () => {
  const { bank, dir } = setup();
  const inboxFile = join(dir, 'inbox.jsonl');
  const guideFile = join(dir, 'guide.md');
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'remove the old lesson' });
  writeFileSync(inboxFile, line + '\n');
  const ask = async () => ({ text: 'i1 | DELETE | guide | Missing old line.', cost: 0.1 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  assert.match(res.report, /not applied|unprocessed inbox line kept/);
  assert.match(readFileSync(guideFile, 'utf8'), /Run the smoke test before opening a PR\./);
  writeFileSync(guideFile, '# Guide\n\n- Missing old line.\n');
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-24T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res2.error, undefined);
  assert.equal(readFileSync(inboxFile, 'utf8').trim(), '');
  assert.ok(!readFileSync(guideFile, 'utf8').includes('Missing old line.'));
  assert.ok(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')));
});

test('garbage scan output fails the run and keeps inbox and cursor, then a valid run processes', async () => {
  const { bank, dir, repo } = setup();
  const inboxFile = join(dir, 'inbox.jsonl');
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' });
  writeFileSync(inboxFile, line + '\n');
  const guideBefore = readFileSync(join(dir, 'guide.md'), 'utf8');
  const badAsk = async req => (req.model === scanModel
    ? { text: 'looks fine', cost: 0.1 }
    : { text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask: badAsk, reader: () => [msg(repo, 'check the smoke test first')] });
  assert.match(res.error, /scan/i);
  assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  assert.equal(readFileSync(join(dir, 'guide.md'), 'utf8'), guideBefore);
  assert.equal(readFileSync(join(dir, 'cases.jsonl'), 'utf8'), '');
  const goodAsk = async req => (req.model === scanModel
    ? { text: 'NONE', cost: 0.1 }
    : { text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-24T20:00:00.000Z'), sinceMs: 0, ask: goodAsk, reader: () => [msg(repo, 'check the smoke test first')] });
  assert.equal(res2.error, undefined);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(readFileSync(inboxFile, 'utf8').trim(), '');
  assert.ok(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')));
});

test('scan output with a malformed line fails the whole run without writes', async () => {
  const { bank, dir, repo } = setup();
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' }) + '\n');
  const before = readFileSync(join(dir, 'guide.md'), 'utf8');
  const ask = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Run the smoke test first.\nlooks fine', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [msg(repo, 'always run the smoke test')] });
  assert.match(res.error, /scan/i);
  assert.equal(readFileSync(join(dir, 'guide.md'), 'utf8'), before);
  assert.equal(readFileSync(join(dir, 'inbox.jsonl'), 'utf8').trim().length > 0, true);
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
});

test('reader failure returns error and leaves inbox and cursor untouched', async () => {
  const { bank, dir } = setup();
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' }) + '\n');
  const before = readFileSync(join(dir, 'inbox.jsonl'), 'utf8');
  const res = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0,
    ask: async () => ({ text: '', cost: 0 }),
    reader: () => { throw new Error('owner messages: broken source'); },
  });
  assert.match(res.error, /broken source/);
  assert.equal(readFileSync(join(dir, 'inbox.jsonl'), 'utf8'), before);
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
});

test('owner drop during learning run aborts commit and dropped line stays out', async () => {
  const { bank, dir, repo } = setup();
  const guideFile = join(dir, 'guide.md');
  const lesson = 'Run the smoke test before opening a PR.';
  const words = 'always run the smoke test before opening a PR';
  writeFileSync(guideFile, `# Guide\n\n- ${lesson}\n`);
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' }) + '\n');
  const inboxBefore = readFileSync(join(dir, 'inbox.jsonl'), 'utf8');
  let dropped = false;
  const ask = async req => {
    if (req.model === scanModel) return { text: `1 | ${words} | ${lesson}`, cost: 0.1 };
    if (!dropped) {
      dropped = true;
      dropLesson('cds', lesson, { bank, now: Date.parse('2026-12-23T20:00:00.000Z') });
    }
    return { text: ['1 | EDIT | guide | ' + lesson + ' => Always run the smoke test before opening a PR.', 'i1 | DROP'].join('\n'), cost: 0.1 };
  };
  seedCursor(bank, 'cds', { lastRunAt: '2026-12-23T19:59:00.000Z', runs: 3 });
  const res = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0,
    ask, reader: () => [msg(repo, words)],
  });
  assert.match(res.error, /file changed during the run; retry/);
  assert.ok(!readFileSync(guideFile, 'utf8').includes(lesson));
  const cases = readFileSync(join(dir, 'cases.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(cases.length, 1);
  assert.equal(cases[0].status, 'dropped');
  assert.equal(readFileSync(join(dir, 'inbox.jsonl'), 'utf8'), inboxBefore);
  const held = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
  assert.equal(held.lastRunAt, '2026-12-23T19:59:00.000Z');
  assert.equal(held.runs, 3);
  const res2 = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-24T20:00:00.000Z'), sinceMs: 0,
    ask: async req => (req.model === scanModel
      ? { text: `1 | ${words} | ${lesson}`, cost: 0.1 }
      : { text: ['1 | EDIT | guide | ' + lesson + ' => Always run the smoke test before opening a PR.', 'i1 | DROP'].join('\n'), cost: 0.1 }),
    reader: () => [msg(repo, words)],
  });
  assert.equal(res2.error, undefined);
  const guideAfter = readFileSync(guideFile, 'utf8');
  assert.ok(!guideAfter.includes(lesson));
  assert.ok(!guideAfter.includes('Always run the smoke test before opening a PR.'));
});

test('no messages and no inbox: nothing changed and ask is not called', async () => {
  const { bank, dir } = setup();
  let calls = 0;
  const ask = async () => { calls++; return { text: '', cost: 0 }; };
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(calls, 0);
  assert.equal(res.report, 'cds: Nothing changed.');
  assert.equal(res.cost, 0);
  assert.equal(readFileSync(join(dir, 'guide.md'), 'utf8'), '# Guide\n\n- Run the smoke test before opening a PR.\n');
  assert.ok(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')));
});

test('unreadable guide aborts the run before any write and keeps inbox and cursor', async t => {
  const { bank, dir } = setup();
  const guideFile = join(dir, 'guide.md');
  const inboxFile = join(dir, 'inbox.jsonl');
  const guideBefore = readFileSync(guideFile, 'utf8');
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' });
  writeFileSync(inboxFile, line + '\n');
  chmodSync(guideFile, 0o000);
  try {
    try { readFileSync(guideFile); t.skip('file mode does not deny read'); return; }
    catch {}
    const ask = async () => ({ text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
    const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
    assert.match(res.error ?? '', /EACCES|permission denied/i);
    assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
    assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  } finally {
    chmodSync(guideFile, 0o644);
  }
  assert.equal(readFileSync(guideFile, 'utf8'), guideBefore);
});

test('unreadable howto aborts the run before any write and keeps inbox and cursor', async t => {
  const { bank, dir } = setup();
  const howtoFile = join(dir, 'howto', 'rules.md');
  const inboxFile = join(dir, 'inbox.jsonl');
  writeFileSync(howtoFile, '# Rules\n\n- Keep howto lines.\n');
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' });
  writeFileSync(inboxFile, line + '\n');
  chmodSync(howtoFile, 0o000);
  try {
    try { readFileSync(howtoFile); t.skip('file mode does not deny read'); return; }
    catch {}
    const ask = async () => ({ text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
    const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
    assert.match(res.error ?? '', /EACCES|permission denied/i);
    assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
    assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  } finally {
    chmodSync(howtoFile, 0o644);
  }
  assert.equal(readFileSync(howtoFile, 'utf8'), '# Rules\n\n- Keep howto lines.\n');
});

test('failed first run keeps its initial window so a later run still reads those messages', async () => {
  const { bank, dir, repo } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const m = msg(repo, 'always run the smoke test');
  const reader = ({ sinceMs: s, untilMs: u }) => (msgMs >= s && msgMs < u ? [m] : []);
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  const badAsk = async req => (req.model === scanModel ? { text: 'looks fine', cost: 0.1 } : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const res1 = await learnGroup({ name: 'cds', bank, dry: false, nowMs, ask: badAsk, reader });
  assert.match(res1.error ?? '', /scan/i);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const laterMs = nowMs + 25 * 3600000;
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: laterMs, ask: goodAsk, reader });
  assert.equal(res2.error, undefined);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
});

test('failed first run keeps its window and a later run learns a typed owner message starting "Read /"', async () => {
  const { bank, dir, repo } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const text = 'Read /tmp/report.md and follow it';
  const root = join(bank, 'claude-projects');
  const projectDir = join(root, 'p');
  mkdirSync(projectDir, { recursive: true });
  const transcript = join(projectDir, 's.jsonl');
  writeFileSync(transcript, [
    { type: 'user', timestamp: new Date(msgMs - 60000).toISOString(), cwd: repo, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', message: { content: 'You are the dispatcher for this session.' } },
    { type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: text } },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');
  const reader = opts => readOwnerMessages({ ...opts, claudeRoots: [root], opencodeDb: join(bank, 'none.db'), agyDirPath: join(bank, 'none-agy') });
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  const badAsk = async req => (req.model === scanModel ? { text: 'looks fine', cost: 0.1 } : { text: '1 | ADD | guide | Read the report first.', cost: 0.1 });
  const res1 = await learnGroup({ name: 'cds', bank, dry: false, nowMs, ask: badAsk, reader });
  assert.match(res1.error ?? '', /scan/i);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
  const asks = [];
  const goodAsk = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | ${text} | Read the report before replying.`, cost: 0.1 };
    return { text: '1 | ADD | guide | Read the report before replying.', cost: 0.1 };
  };
  const laterMs = nowMs + 25 * 3600000;
  const mt = laterMs / 1000;
  utimesSync(transcript, mt, mt);
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: laterMs, ask: goodAsk, reader });
  assert.equal(res2.error, undefined);
  assert.doesNotMatch(res2.report, /Nothing changed/);
  assert.ok(asks.some(req => req.input.includes(text)));
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Read the report before replying\./);
  assert.match(res2.report, /owner words: "Read \/tmp\/report\.md and follow it"/);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
});

test('typed owner message mentioning worker_done is scanned and applied and advances the cursor', async () => {
  const { bank, dir, repo } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const msgMs = nowMs - 3600000;
  const text = 'Đừng gọi worker_done trước khi test xong';
  const root = join(bank, 'claude-projects');
  const projectDir = join(root, 'p');
  mkdirSync(projectDir, { recursive: true });
  const transcript = join(projectDir, 's.jsonl');
  writeFileSync(transcript, JSON.stringify({
    type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo,
    promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli',
    message: { content: text },
  }) + '\n');
  const mt = nowMs / 1000;
  utimesSync(transcript, mt, mt);
  const reader = opts => readOwnerMessages({ ...opts, claudeRoots: [root], opencodeDb: join(bank, 'none.db'), agyDirPath: join(bank, 'none-agy') });
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | ${text} | Run the tests before worker_done.`, cost: 0.1 };
    return { text: '1 | ADD | guide | Run the tests before worker_done.', cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: msgMs - 1000, ask, reader });
  assert.equal(res.error, undefined);
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.ok(asks.some(req => req.input.includes(text)));
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Run the tests before worker_done\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('first learning run days after enabling starts from state startedAt and learns older owner words', async () => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  const startedAt = '2026-12-23T08:00:00.000Z';
  const nowMs = Date.parse('2026-12-25T20:00:00.000Z');
  const msgMs = Date.parse('2026-12-23T12:00:00.000Z');
  enableGroupMemory(home, startedAt);
  const m = msg(repo, 'always run the smoke test');
  let seenSince;
  const reader = ({ sinceMs: s, untilMs: u }) => {
    seenSince = s;
    return msgMs >= s && msgMs < u ? [m] : [];
  };
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  seedCursor(bank, 'cds', { lastRunAt: startedAt, runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, home, dry: false, nowMs, ask: goodAsk, reader });
  assert.equal(res.error, undefined);
  assert.equal(seenSince, Date.parse(startedAt));
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('first run uses the earlier of pending window and state startedAt', async () => {
  const { base, bank } = setup();
  const home = join(base, 'home');
  const startedAt = '2026-12-23T08:00:00.000Z';
  const pendingMs = Date.parse('2026-12-23T12:00:00.000Z');
  const nowMs = Date.parse('2026-12-25T20:00:00.000Z');
  enableGroupMemory(home, startedAt);
  let seenSince;
  const res = await learnGroup({
    name: 'cds', bank, home, dry: false, nowMs, initialSinceMs: pendingMs,
    ask: async () => ({ text: '', cost: 0 }),
    reader: ({ sinceMs: s }) => { seenSince = s; return []; },
  });
  assert.equal(res.error, undefined);
  assert.equal(seenSince, Date.parse(startedAt));
});

test('group learn without --group on unreadable groups dir persists pending window from state startedAt and a 25h retry learns day-23 words', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const startedAt = '2026-12-23T08:00:00.000Z';
  enableGroupMemory(home, startedAt);
  const nowMs = Date.parse('2026-12-25T20:00:00.000Z');
  const msgMs = Date.parse('2026-12-23T12:00:00.000Z');
  const groupsDir = join(bank, 'groups');
  const pendingFile = join(bank, '.cache', 'group-learn', 'pending-window.json');
  chmodSync(groupsDir, 0o000);
  try {
    try { readdirSync(groupsDir); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.equal(res.code, 1);
    assert.equal(JSON.parse(readFileSync(pendingFile, 'utf8')).windowStart, startedAt);
  } finally {
    chmodSync(groupsDir, 0o755);
  }
  const laterMs = nowMs + 25 * 3600000;
  const projectDir = join(home, '.claude', 'projects', 'p');
  mkdirSync(projectDir, { recursive: true });
  const transcript = join(projectDir, 's.jsonl');
  writeFileSync(transcript, [
    { type: 'assistant', timestamp: new Date(msgMs - 60000).toISOString(), cwd: repo, message: { content: 'assistant says hi' } },
    { type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo, message: { content: 'always run the smoke test' } },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');
  const mt = laterMs / 1000;
  utimesSync(transcript, mt, mt);
  const stubs = join(base, 'stubs');
  mkdirSync(stubs, { recursive: true });
  const claude = join(stubs, 'claude');
  writeFileSync(claude, [
    '#!/bin/sh',
    'cat >/dev/null',
    'case "$*" in',
    '  *"--model opus"*) printf \'%s\' \'{"result":"1 | ADD | guide | Do the smoke test first.","total_cost_usd":0}\' ;;',
    '  *) printf \'%s\' \'{"result":"1 | always run the smoke test | Do the smoke test first.","total_cost_usd":0}\' ;;',
    'esac',
  ].join('\n'));
  chmodSync(claude, 0o755);
  const env = { PATH: `${stubs}:${BASE}`, HOME: home, MEMORY_BANK: bank };
  seedCursor(bank, 'cds', { lastRunAt: startedAt, runs: 3 });
  const res2 = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(laterMs).toISOString()], { env, cwd: repo, t }).done;
  assert.equal(res2.code, 0, res2.err + res2.out);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8')).lastRunAt, new Date(laterMs).toISOString());
  assert.equal(existsSync(pendingFile), false);
});

test('group learn --group on unreadable groups dir persists cursor from state startedAt', async t => {
  const { base, bank, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const startedAt = '2026-12-23T08:00:00.000Z';
  enableGroupMemory(home, startedAt);
  const nowMs = Date.parse('2026-12-25T20:00:00.000Z');
  const groupsDir = join(bank, 'groups');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  const pendingFile = join(bank, '.cache', 'group-learn', 'pending-window.json');
  chmodSync(groupsDir, 0o000);
  try {
    try { readdirSync(groupsDir); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res.code, 0);
    assert.doesNotMatch(`${res.err}${res.out}`, /unknown group/);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, startedAt);
    assert.equal(existsSync(pendingFile), false);
  } finally {
    chmodSync(groupsDir, 0o755);
  }
});

test('group learn --group on unreadable group dir keeps state startedAt in the initial cursor', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const startedAt = '2026-12-23T08:00:00.000Z';
  enableGroupMemory(home, startedAt);
  const nowMs = Date.parse('2026-12-25T20:00:00.000Z');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  chmodSync(dir, 0o000);
  try {
    try { readFileSync(join(dir, 'group.json')); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res.code, 0);
    assert.match(`${res.err}${res.out}`, /cds: error/);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, startedAt);
  } finally {
    chmodSync(dir, 0o755);
  }
});

test('long owner message keeps the correction after char 900 for scan and guide', async () => {
  const { bank, dir, repo } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const head = 'please keep the deployment checklist in mind. '.repeat(25);
  const tail = 'never push without asking me first';
  const text = `${head}${tail}`;
  assert.ok(text.indexOf(tail) > 900);
  const guideLine = 'Never push without asking the owner first.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) {
      return { text: req.input.includes(tail) ? `1 | ${tail} | ${guideLine}` : 'NONE', cost: 0.1 };
    }
    return { text: `1 | ADD | guide | ${guideLine}`, cost: 0.1 };
  };
  const reader = ({ sinceMs: s }) => (1000 >= s ? filterOwnerMessages([msg(repo, text)]) : []);
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: 0, ask, reader });
  assert.equal(res.error, undefined);
  assert.equal(asks.length, 2);
  assert.ok(asks[0].input.includes(tail));
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Never push without asking the owner first\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
  const res2 = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: nowMs + 60000,
    ask: async () => { throw new Error('scan should not run after cursor advanced'); },
    reader,
  });
  assert.equal(res2.error, undefined);
  assert.equal(res2.report, 'cds: Nothing changed.');
});

test('dry first run with no cursor writes no cursor', async () => {
  const { bank, repo } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const badAsk = async req => (req.model === scanModel ? { text: 'looks fine', cost: 0.1 } : { text: '', cost: 0.1 });
  const res = await learnGroup({ name: 'cds', bank, dry: true, nowMs, ask: badAsk, reader: () => [msg(repo, 'always run the smoke test')] });
  assert.match(res.error ?? '', /scan/i);
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
});

test('unreadable group.json on first run keeps its initial window so a later run reads those messages', async t => {
  const { bank, dir, repo } = setup();
  const groupFile = join(dir, 'group.json');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const m = msg(repo, 'always run the smoke test');
  const reader = ({ sinceMs: s, untilMs: u }) => (msgMs >= s && msgMs < u ? [m] : []);
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  chmodSync(groupFile, 0o000);
  try {
    try { readFileSync(groupFile); t.skip('file mode does not deny read'); return; }
    catch {}
    let first;
    try {
      first = await learnGroup({ name: 'cds', bank, dry: false, nowMs, ask: async () => ({ text: '', cost: 0 }), reader });
    } catch (e) { first = { error: e.message }; }
    assert.match(first.error ?? '', /group cds not found|EACCES|permission denied/i);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
  } finally {
    chmodSync(groupFile, 0o644);
  }
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const laterMs = nowMs + 25 * 3600000;
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: laterMs, ask: goodAsk, reader });
  assert.equal(res2.error, undefined);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
});

const cliEnv = (home, bank) => ({ PATH: BASE, HOME: home, MEMORY_BANK: bank });

test('group learn command on unreadable group.json persists the initial cursor, fails, and a later run keeps the window', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const groupFile = join(dir, 'group.json');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  chmodSync(groupFile, 0o000);
  try {
    try { readFileSync(groupFile); t.skip('file mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res.code, 0);
    assert.doesNotMatch(`${res.err}${res.out}`, /unknown group/);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
  } finally {
    chmodSync(groupFile, 0o644);
  }
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const m = msg(repo, 'always run the smoke test');
  const reader = ({ sinceMs: s, untilMs: u }) => (msgMs >= s && msgMs < u ? [m] : []);
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const laterMs = nowMs + 25 * 3600000;
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: laterMs, ask: goodAsk, reader });
  assert.equal(res2.error, undefined);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
});

test('group learn without --group reports each unreadable group dir with exit 1 and keeps its cursor', async t => {
  const { base, bank, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const brokenDir = join(bank, 'groups', 'broken');
  mkdirSync(brokenDir, { recursive: true });
  const brokenGroup = join(brokenDir, 'group.json');
  writeFileSync(brokenGroup, JSON.stringify({ repos: [repo], bots: [] }));
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const brokenCursor = join(bank, '.cache', 'group-learn', 'broken.json');
  chmodSync(brokenGroup, 0o000);
  try {
    try { readFileSync(brokenGroup); t.skip('file mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.equal(res.code, 1);
    assert.match(`${res.err}${res.out}`, /broken: error/);
    assert.equal(existsSync(brokenCursor), true);
    assert.equal(JSON.parse(readFileSync(brokenCursor, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
    assert.equal(JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8')).lastRunAt, new Date(nowMs).toISOString());
  } finally {
    chmodSync(brokenGroup, 0o644);
  }
});

test('group learn with a missing group name still reports unknown group with exit 2', async t => {
  const { base, bank, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'nope'], { env: cliEnv(home, bank), cwd: repo, t }).done;
  assert.equal(res.code, 2);
  assert.match(res.err, /unknown group nope/);
});

test('group learn ignores a directory in groups/ without group.json', async t => {
  const { base, bank, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  mkdirSync(join(bank, 'groups', 'notes'), { recursive: true });
  const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', '2026-12-23T20:00:00.000Z'], { env: cliEnv(home, bank), cwd: repo, t }).done;
  assert.equal(res.code, 0, res.err);
  assert.doesNotMatch(`${res.err}${res.out}`, /notes/);
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'notes.json')), false);
});

test('group learn --group fails on a chmod 000 group dir, keeps the initial cursor, and a 25h retry still reads the window', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  chmodSync(dir, 0o000);
  try {
    try { readFileSync(join(dir, 'group.json')); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res.code, 0);
    assert.doesNotMatch(`${res.err}${res.out}`, /not found|unknown group/);
    assert.match(`${res.err}${res.out}`, /cds: error/);
    assert.match(`${res.err}${res.out}`, /EACCES|permission denied/i);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
  } finally {
    chmodSync(dir, 0o755);
  }
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const m = msg(repo, 'always run the smoke test');
  const reader = ({ sinceMs: s, untilMs: u }) => (msgMs >= s && msgMs < u ? [m] : []);
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const laterMs = nowMs + 25 * 3600000;
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: laterMs, ask: goodAsk, reader });
  assert.equal(res2.error, undefined);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
});

test('group learn without --group fails on a chmod 000 group dir and keeps its initial cursor', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  chmodSync(dir, 0o000);
  try {
    try { readFileSync(join(dir, 'group.json')); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.equal(res.code, 1);
    assert.match(`${res.err}${res.out}`, /cds: error/);
    assert.match(`${res.err}${res.out}`, /EACCES|permission denied/i);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
  } finally {
    chmodSync(dir, 0o755);
  }
});

test('group learn without --group fails on an unreadable groups dir, writes a pending window, and a 25h retry reads the original window', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const groupsDir = join(bank, 'groups');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const pendingFile = join(bank, '.cache', 'group-learn', 'pending-window.json');
  chmodSync(groupsDir, 0o000);
  try {
    try { readdirSync(groupsDir); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.equal(res.code, 1);
    assert.match(`${res.err}${res.out}`, /groups.*(EACCES|permission denied)/i);
    assert.doesNotMatch(`${res.err}${res.out}`, /unknown group/);
    assert.equal(existsSync(pendingFile), true);
    assert.equal(JSON.parse(readFileSync(pendingFile, 'utf8')).windowStart, new Date(nowMs - windowMs).toISOString());
  } finally {
    chmodSync(groupsDir, 0o755);
  }
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const laterMs = nowMs + 25 * 3600000;
  const projectDir = join(home, '.claude', 'projects', 'p');
  mkdirSync(projectDir, { recursive: true });
  const transcript = join(projectDir, 's.jsonl');
  writeFileSync(transcript, [
    { type: 'assistant', timestamp: new Date(msgMs - 60000).toISOString(), cwd: repo, message: { content: 'assistant says hi' } },
    { type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo, message: { content: 'always run the smoke test' } },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');
  const mt = laterMs / 1000;
  utimesSync(transcript, mt, mt);
  const stubs = join(base, 'stubs');
  mkdirSync(stubs, { recursive: true });
  const claude = join(stubs, 'claude');
  writeFileSync(claude, [
    '#!/bin/sh',
    'cat >/dev/null',
    'case "$*" in',
    '  *"--model opus"*) printf \'%s\' \'{"result":"1 | ADD | guide | Do the smoke test first.","total_cost_usd":0}\' ;;',
    '  *) printf \'%s\' \'{"result":"1 | always run the smoke test | Do the smoke test first.","total_cost_usd":0}\' ;;',
    'esac',
  ].join('\n'));
  chmodSync(claude, 0o755);
  const env = { PATH: `${stubs}:${BASE}`, HOME: home, MEMORY_BANK: bank };
  seedCursor(bank, 'cds', { lastRunAt: new Date(nowMs - windowMs).toISOString(), runs: 3 });
  const res2 = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(laterMs).toISOString()], { env, cwd: repo, t }).done;
  assert.equal(res2.code, 0, res2.err + res2.out);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8')).lastRunAt, new Date(laterMs).toISOString());
  assert.equal(existsSync(pendingFile), false);
});

test('group learn --group fails on an unreadable groups dir without unknown group, persists the cursor, and a 25h retry reads the window', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const groupsDir = join(bank, 'groups');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  const pendingFile = join(bank, '.cache', 'group-learn', 'pending-window.json');
  chmodSync(groupsDir, 0o000);
  try {
    try { readdirSync(groupsDir); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res.code, 0);
    assert.doesNotMatch(`${res.err}${res.out}`, /unknown group/);
    assert.match(`${res.err}${res.out}`, /EACCES|permission denied/i);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
    assert.equal(existsSync(pendingFile), false);
  } finally {
    chmodSync(groupsDir, 0o755);
  }
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const m = msg(repo, 'always run the smoke test');
  const reader = ({ sinceMs: s, untilMs: u }) => (msgMs >= s && msgMs < u ? [m] : []);
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const laterMs = nowMs + 25 * 3600000;
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: laterMs, ask: goodAsk, reader });
  assert.equal(res2.error, undefined);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
});

test('group learn --dry writes no pending window or cursor when the groups dir is unreadable', async t => {
  const { base, bank, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const groupsDir = join(bank, 'groups');
  const now = '2026-12-23T20:00:00.000Z';
  chmodSync(groupsDir, 0o000);
  try {
    try { readdirSync(groupsDir); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--dry', '--now', now], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res.code, 0);
    assert.match(`${res.err}${res.out}`, /EACCES|permission denied/i);
    assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'pending-window.json')), false);
    const res2 = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--dry', '--now', now], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res2.code, 0);
    assert.doesNotMatch(`${res2.err}${res2.out}`, /unknown group/);
    assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  } finally {
    chmodSync(groupsDir, 0o755);
  }
});

test('group learn fails when the groups dir is missing, writes a pending window, and a 25h retry reads the original window', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const groupsDir = join(bank, 'groups');
  const moved = join(base, 'groups-moved');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const pendingFile = join(bank, '.cache', 'group-learn', 'pending-window.json');
  renameSync(groupsDir, moved);
  try {
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.equal(res.code, 1);
    assert.match(`${res.err}${res.out}`, /groups/);
    assert.doesNotMatch(`${res.err}${res.out}`, /unknown group/);
    assert.equal(existsSync(pendingFile), true);
    assert.equal(JSON.parse(readFileSync(pendingFile, 'utf8')).windowStart, new Date(nowMs - windowMs).toISOString());
  } finally {
    renameSync(moved, groupsDir);
  }
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const laterMs = nowMs + 25 * 3600000;
  const projectDir = join(home, '.claude', 'projects', 'p');
  mkdirSync(projectDir, { recursive: true });
  const transcript = join(projectDir, 's.jsonl');
  writeFileSync(transcript, [
    { type: 'assistant', timestamp: new Date(msgMs - 60000).toISOString(), cwd: repo, message: { content: 'assistant says hi' } },
    { type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo, message: { content: 'always run the smoke test' } },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');
  const mt = laterMs / 1000;
  utimesSync(transcript, mt, mt);
  const stubs = join(base, 'stubs');
  mkdirSync(stubs, { recursive: true });
  const claude = join(stubs, 'claude');
  writeFileSync(claude, [
    '#!/bin/sh',
    'cat >/dev/null',
    'case "$*" in',
    '  *"--model opus"*) printf \'%s\' \'{"result":"1 | ADD | guide | Do the smoke test first.","total_cost_usd":0}\' ;;',
    '  *) printf \'%s\' \'{"result":"1 | always run the smoke test | Do the smoke test first.","total_cost_usd":0}\' ;;',
    'esac',
  ].join('\n'));
  chmodSync(claude, 0o755);
  const env = { PATH: `${stubs}:${BASE}`, HOME: home, MEMORY_BANK: bank };
  seedCursor(bank, 'cds', { lastRunAt: new Date(nowMs - windowMs).toISOString(), runs: 3 });
  const res2 = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(laterMs).toISOString()], { env, cwd: repo, t }).done;
  assert.equal(res2.code, 0, res2.err + res2.out);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8')).lastRunAt, new Date(laterMs).toISOString());
  assert.equal(existsSync(pendingFile), false);
});

test('group learn --group fails when the groups dir is missing and persists the initial cursor', async t => {
  const { base, bank, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const groupsDir = join(bank, 'groups');
  const moved = join(base, 'groups-moved');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  const pendingFile = join(bank, '.cache', 'group-learn', 'pending-window.json');
  renameSync(groupsDir, moved);
  try {
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res.code, 0);
    assert.match(`${res.err}${res.out}`, /groups/);
    assert.doesNotMatch(`${res.err}${res.out}`, /unknown group/);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
    assert.equal(existsSync(pendingFile), false);
  } finally {
    renameSync(moved, groupsDir);
  }
});

test('group learn --dry writes no pending window or cursor when the groups dir is missing', async t => {
  const { base, bank, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const groupsDir = join(bank, 'groups');
  const moved = join(base, 'groups-moved');
  const now = '2026-12-23T20:00:00.000Z';
  renameSync(groupsDir, moved);
  try {
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--dry', '--now', now], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res.code, 0);
    assert.match(`${res.err}${res.out}`, /groups/);
    assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'pending-window.json')), false);
    const res2 = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--dry', '--now', now], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.notEqual(res2.code, 0);
    assert.doesNotMatch(`${res2.err}${res2.out}`, /unknown group/);
    assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  } finally {
    renameSync(moved, groupsDir);
  }
});

test('group learn without a pending marker keeps the normal initial window', async () => {
  const { bank, dir, repo } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const msgMs = nowMs - Math.floor(windowMs / 2);
  let seenSince;
  const reader = ({ sinceMs: s, untilMs: u }) => {
    seenSince = s;
    return msgMs >= s && msgMs < u ? [msg(repo, 'always run the smoke test')] : [];
  };
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  seedCursor(bank, 'cds', { lastRunAt: new Date(nowMs - windowMs).toISOString(), runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, ask: goodAsk, reader });
  assert.equal(res.error, undefined);
  assert.equal(seenSince, nowMs - windowMs);
  assert.equal(JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8')).lastRunAt, new Date(nowMs).toISOString());
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'pending-window.json')), false);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
});

test('unreadable inbox on first run keeps its initial window so a later run reads those messages', async t => {
  const { bank, dir, repo } = setup();
  const inboxFile = join(dir, 'inbox.jsonl');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const m = msg(repo, 'always run the smoke test');
  const reader = ({ sinceMs: s, untilMs: u }) => (msgMs >= s && msgMs < u ? [m] : []);
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  writeFileSync(inboxFile, '');
  chmodSync(inboxFile, 0o000);
  try {
    try { readFileSync(inboxFile); t.skip('file mode does not deny read'); return; }
    catch {}
    const res1 = await learnGroup({ name: 'cds', bank, dry: false, nowMs, ask: async () => ({ text: '', cost: 0 }), reader });
    assert.match(res1.error ?? '', /EACCES|permission denied/i);
    assert.equal(existsSync(cursorFile), true);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
  } finally {
    chmodSync(inboxFile, 0o644);
  }
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const laterMs = nowMs + 25 * 3600000;
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: laterMs, ask: goodAsk, reader });
  assert.equal(res2.error, undefined);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
});

test('first run with unreadable guide keeps its initial window so a later run reads those messages', async t => {
  const { bank, dir, repo } = setup();
  const guideFile = join(dir, 'guide.md');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const m = msg(repo, 'always run the smoke test');
  const reader = ({ sinceMs: s, untilMs: u }) => (msgMs >= s && msgMs < u ? [m] : []);
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  chmodSync(guideFile, 0o000);
  try {
    try { readFileSync(guideFile); t.skip('file mode does not deny read'); return; }
    catch {}
    const res1 = await learnGroup({ name: 'cds', bank, dry: false, nowMs, ask: async () => ({ text: '', cost: 0 }), reader });
    assert.match(res1.error ?? '', /EACCES|permission denied/i);
    assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs - windowMs).toISOString());
  } finally {
    chmodSync(guideFile, 0o644);
  }
  const goodAsk = async req => (req.model === scanModel
    ? { text: '1 | always run the smoke test | Do the smoke test first.', cost: 0.1 }
    : { text: '1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const laterMs = nowMs + 25 * 3600000;
  seedRuns3(bank);
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: laterMs, ask: goodAsk, reader });
  assert.equal(res2.error, undefined);
  assert.match(readFileSync(guideFile, 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
});

test('unreadable cases aborts learn without overwriting cases or clearing inbox', async t => {
  const { bank, dir } = setup();
  const casesFile = join(dir, 'cases.jsonl');
  const inboxFile = join(dir, 'inbox.jsonl');
  const guideFile = join(dir, 'guide.md');
  const oldCase = { at: '2026-12-20T00:00:00.000Z', text: 'old words', lesson: 'Old lesson.', count: 1, status: 'active' };
  writeFileSync(casesFile, JSON.stringify(oldCase) + '\n');
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' });
  writeFileSync(inboxFile, line + '\n');
  const guideBefore = readFileSync(guideFile, 'utf8');
  chmodSync(casesFile, 0o000);
  try {
    try { readFileSync(casesFile); t.skip('file mode does not deny read'); return; }
    catch {}
    const ask = async () => ({ text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
    const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
    assert.match(res.error ?? '', /EACCES|permission denied/i);
    assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
    assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
    assert.equal(readFileSync(guideFile, 'utf8'), guideBefore);
  } finally {
    chmodSync(casesFile, 0o644);
  }
  assert.equal(readFileSync(casesFile, 'utf8'), JSON.stringify(oldCase) + '\n');
});

test('unreadable inbox at commit aborts before writes and keeps lines added during the run', async t => {
  const { bank, dir } = setup();
  const inboxFile = join(dir, 'inbox.jsonl');
  const guideFile = join(dir, 'guide.md');
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' });
  writeFileSync(inboxFile, line + '\n');
  const guideBefore = readFileSync(guideFile, 'utf8');
  chmodSync(inboxFile, 0o000);
  try { readFileSync(inboxFile); t.skip('file mode does not deny read'); return; }
  catch {}
  finally { chmodSync(inboxFile, 0o644); }
  const ask = async () => {
    appendInbox('cds', 'added during the run', { bank, now: Date.parse('2026-12-23T19:30:00.000Z') });
    chmodSync(inboxFile, 0o000);
    return { text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 };
  };
  let res;
  try {
    res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  } finally {
    chmodSync(inboxFile, 0o644);
  }
  assert.match(res.error ?? '', /EACCES|permission denied/i);
  const inbox = readFileSync(inboxFile, 'utf8').split('\n').filter(Boolean);
  assert.equal(inbox.length, 2);
  assert.equal(JSON.parse(inbox[0]).text, 'check the smoke test first');
  assert.equal(JSON.parse(inbox[1]).text, 'added during the run');
  assert.equal(readFileSync(guideFile, 'utf8'), guideBefore);
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
});

test('malformed cases line aborts learn without overwriting cases, clearing inbox or advancing cursor', async () => {
  const { bank, dir } = setup();
  const casesFile = join(dir, 'cases.jsonl');
  const inboxFile = join(dir, 'inbox.jsonl');
  const guideFile = join(dir, 'guide.md');
  const oldCase = JSON.stringify({ at: '2026-12-20T00:00:00.000Z', text: 'old words', lesson: 'Old lesson.', count: 1, status: 'active' });
  const casesRaw = `${oldCase}\nnot valid json\n`;
  writeFileSync(casesFile, casesRaw);
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' });
  writeFileSync(inboxFile, line + '\n');
  const guideBefore = readFileSync(guideFile, 'utf8');
  const ask = async () => ({ text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.match(res.error ?? '', /cases/i);
  assert.equal(readFileSync(casesFile, 'utf8'), casesRaw);
  assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  assert.equal(readFileSync(guideFile, 'utf8'), guideBefore);
});

test('guide recreated unreadable during the run aborts commit before any writes', async t => {
  const { bank, dir } = setup();
  const guideFile = join(dir, 'guide.md');
  const inboxFile = join(dir, 'inbox.jsonl');
  const ownerContent = '# Guide\n\n- Owner wrote this during the run.\n';
  writeFileSync(guideFile, ownerContent);
  chmodSync(guideFile, 0o000);
  let denies = false;
  try { readFileSync(guideFile); }
  catch { denies = true; }
  finally { chmodSync(guideFile, 0o644); }
  if (!denies) { t.skip('file mode does not deny read'); return; }
  unlinkSync(guideFile);
  const line = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' });
  writeFileSync(inboxFile, line + '\n');
  let created = false;
  const ask = async () => {
    if (!created) {
      created = true;
      writeFileSync(guideFile, ownerContent);
      chmodSync(guideFile, 0o000);
    }
    return { text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 };
  };
  seedCursor(bank, 'cds', { lastRunAt: '2026-12-23T19:59:00.000Z', runs: 3 });
  let res;
  try {
    res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  } finally {
    chmodSync(guideFile, 0o644);
  }
  assert.match(res.error ?? '', /EACCES|permission denied/i);
  assert.equal(readFileSync(guideFile, 'utf8'), ownerContent);
  assert.equal(readFileSync(inboxFile, 'utf8'), line + '\n');
  const held = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
  assert.equal(held.lastRunAt, '2026-12-23T19:59:00.000Z');
  assert.equal(held.runs, 3);
});

test('malformed duplicate directive keeps inbox line and cursor and applies no directive for that id', async () => {
  const { bank, dir } = setup();
  const inboxFile = join(dir, 'inbox.jsonl');
  const guideFile = join(dir, 'guide.md');
  const line1 = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'new policy from owner' });
  const line2 = JSON.stringify({ at: '2026-12-23T19:10:00.000Z', text: 'keep replies short' });
  writeFileSync(inboxFile, `${line1}\n${line2}\n`);
  const ask = async () => ({
    text: [
      'i1 | ADD | guide | New policy.',
      'i1 | EDIT | guide | Missing old line.',
      'i2 | ADD | guide | Keep replies short.',
    ].join('\n'),
    cost: 0.1,
  });
  seedCursor(bank, 'cds', { lastRunAt: '2026-12-23T19:59:00.000Z', runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  assert.ok(res.unsure.some(u => /duplicate|malformed/i.test(u.text) && /i1/.test(u.text)));
  assert.equal(readFileSync(inboxFile, 'utf8'), `${line1}\n`);
  const held = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
  assert.equal(held.lastRunAt, '2026-12-23T19:59:00.000Z');
  assert.equal(held.runs, 3);
  const guide = readFileSync(guideFile, 'utf8');
  assert.ok(!guide.includes('New policy.'));
  assert.match(guide, /- Keep replies short\./);
  assert.match(guide, /Run the smoke test before opening a PR\./);
  const res2 = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-24T20:00:00.000Z'), sinceMs: 0,
    ask: async () => ({ text: 'i1 | ADD | guide | New policy.', cost: 0.1 }),
    reader: () => [],
  });
  assert.equal(res2.error, undefined);
  assert.equal(readFileSync(inboxFile, 'utf8').trim(), '');
  assert.match(readFileSync(guideFile, 'utf8'), /- New policy\./);
  assert.ok(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')));
});

test('pending window stays after an explicit --group run until every listed group has a cursor', async t => {
  const { base, bank, dir, repo } = setup();
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  const webRepo = join(base, 'web-repo');
  const webDir = join(bank, 'groups', 'web');
  mkdirSync(webRepo, { recursive: true });
  mkdirSync(join(webDir, 'howto'), { recursive: true });
  writeFileSync(join(webDir, 'group.json'), JSON.stringify({ repos: [webRepo], bots: [] }));
  writeFileSync(join(webDir, 'guide.md'), '# Guide\n\n- Run the lint check before opening a PR.\n');
  writeFileSync(join(webDir, 'cases.jsonl'), '');
  writeFileSync(join(webDir, 'inbox.jsonl'), '');
  const groupsDir = join(bank, 'groups');
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const windowMs = cfg('group_memory.first_run_window_ms');
  const msgMs = nowMs - Math.floor(windowMs / 2);
  const laterMs = nowMs + 25 * 3600000;
  const pendingFile = join(bank, '.cache', 'group-learn', 'pending-window.json');
  const cdsCursor = join(bank, '.cache', 'group-learn', 'cds.json');
  const webCursor = join(bank, '.cache', 'group-learn', 'web.json');
  chmodSync(groupsDir, 0o000);
  try {
    try { readdirSync(groupsDir); t.skip('directory mode does not deny read'); return; }
    catch {}
    const res = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(nowMs).toISOString()], { env: cliEnv(home, bank), cwd: repo, t }).done;
    assert.equal(res.code, 1);
    assert.equal(JSON.parse(readFileSync(pendingFile, 'utf8')).windowStart, new Date(nowMs - windowMs).toISOString());
  } finally {
    chmodSync(groupsDir, 0o755);
  }
  const projectDir = join(home, '.claude', 'projects', 'p');
  mkdirSync(projectDir, { recursive: true });
  const putTranscript = (file, cwd) => {
    const path = join(projectDir, file);
    writeFileSync(path, [
      { type: 'assistant', timestamp: new Date(msgMs - 60000).toISOString(), cwd, message: { content: 'assistant says hi' } },
      { type: 'user', timestamp: new Date(msgMs).toISOString(), cwd, message: { content: 'always run the smoke test' } },
    ].map(r => JSON.stringify(r)).join('\n') + '\n');
    const mt = laterMs / 1000;
    utimesSync(path, mt, mt);
  };
  putTranscript('cds.jsonl', repo);
  putTranscript('web.jsonl', webRepo);
  const stubs = join(base, 'stubs');
  mkdirSync(stubs, { recursive: true });
  const claude = join(stubs, 'claude');
  writeFileSync(claude, [
    '#!/bin/sh',
    'cat >/dev/null',
    'case "$*" in',
    '  *"--model opus"*) printf \'%s\' \'{"result":"1 | ADD | guide | Do the smoke test first.","total_cost_usd":0}\' ;;',
    '  *) printf \'%s\' \'{"result":"1 | always run the smoke test | Do the smoke test first.","total_cost_usd":0}\' ;;',
    'esac',
  ].join('\n'));
  chmodSync(claude, 0o755);
  const env = { PATH: `${stubs}:${BASE}`, HOME: home, MEMORY_BANK: bank };
  seedCursor(bank, 'cds', { lastRunAt: new Date(nowMs - windowMs).toISOString(), runs: 3 });
  const res2 = await spawnProc('node', [SCRIPT, 'group', 'learn', '--group', 'cds', '--now', new Date(laterMs).toISOString()], { env, cwd: repo, t }).done;
  assert.equal(res2.code, 0, res2.err + res2.out);
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(existsSync(cdsCursor), true);
  assert.equal(existsSync(webCursor), false);
  assert.equal(existsSync(pendingFile), true);
  assert.doesNotMatch(readFileSync(join(webDir, 'guide.md'), 'utf8'), /Do the smoke test first\./);
  seedCursor(bank, 'web', { lastRunAt: new Date(nowMs - windowMs).toISOString(), runs: 3 });
  const res3 = await spawnProc('node', [SCRIPT, 'group', 'learn', '--now', new Date(laterMs).toISOString()], { env, cwd: repo, t }).done;
  assert.equal(res3.code, 0, res3.err + res3.out);
  assert.match(readFileSync(join(webDir, 'guide.md'), 'utf8'), /- Do the smoke test first\./);
  assert.equal(JSON.parse(readFileSync(cdsCursor, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
  assert.equal(JSON.parse(readFileSync(webCursor, 'utf8')).lastRunAt, new Date(laterMs).toISOString());
  assert.equal(existsSync(pendingFile), false);
});

test('duplicate directives for one inbox line apply nothing and keep it and cursor', async () => {
  const { bank, dir } = setup();
  const inboxFile = join(dir, 'inbox.jsonl');
  const guideFile = join(dir, 'guide.md');
  const line1 = JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'check the smoke test first' });
  const line2 = JSON.stringify({ at: '2026-12-23T19:10:00.000Z', text: 'keep replies short' });
  writeFileSync(inboxFile, `${line1}\n${line2}\n`);
  const ask = async () => ({
    text: [
      'i1 | ADD | guide | Do the smoke test first.',
      'i1 | EDIT | guide | Missing old line. => New line.',
      'i2 | ADD | guide | Keep replies short.',
    ].join('\n'),
    cost: 0.1,
  });
  seedCursor(bank, 'cds', { lastRunAt: '2026-12-23T19:59:00.000Z', runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  assert.ok(res.unsure.some(u => /duplicate/i.test(u.text)));
  assert.equal(readFileSync(inboxFile, 'utf8'), `${line1}\n`);
  const held = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
  assert.equal(held.lastRunAt, '2026-12-23T19:59:00.000Z');
  assert.equal(held.runs, 3);
  const guide = readFileSync(guideFile, 'utf8');
  assert.ok(!guide.includes('Do the smoke test first.'));
  assert.ok(!guide.includes('New line.'));
  assert.match(guide, /- Keep replies short\./);
  const res2 = await learnGroup({
    name: 'cds', bank, dry: false, nowMs: Date.parse('2026-12-24T20:00:00.000Z'), sinceMs: 0,
    ask: async () => ({ text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 }),
    reader: () => [],
  });
  assert.equal(res2.error, undefined);
  assert.equal(readFileSync(inboxFile, 'utf8').trim(), '');
  assert.match(readFileSync(guideFile, 'utf8'), /- Do the smoke test first\./);
  assert.ok(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')));
});

test('owner words starting "You are wrong" are learned from a real Claude transcript, not dropped as bot rows', async () => {
  const { base, bank, dir, repo } = setup();
  const root = join(base, 'claude-projects'), projDir = join(root, 'p');
  mkdirSync(projDir, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const records = [
    {
      type: 'user', timestamp: new Date(nowMs - 120000).toISOString(), cwd: repo,
      promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca',
      message: { content: 'You are working inside Orca, a multi-agent IDE. You are a dispatched worker; read the brief.' },
    },
    {
      type: 'user', timestamp: new Date(nowMs - 60000).toISOString(), cwd: repo,
      promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'sdk-cli',
      message: { content: 'You are the dispatcher for this session; route the message.' },
    },
    {
      type: 'user', timestamp: new Date(nowMs - 30000).toISOString(), cwd: repo,
      promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli',
      message: { content: 'You are wrong about the smoke test count; never skip the smoke test.' },
    },
  ];
  writeFileSync(join(projDir, 's.jsonl'), records.map(r => JSON.stringify(r)).join('\n') + '\n');
  const reader = ({ inGroup, sinceMs, untilMs }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, claudeRoots: [root], opencodeDb: join(base, 'none.db'), agyDirPath: join(base, 'agy'),
  });
  const words = 'You are wrong about the smoke test count';
  const lesson = 'Never skip the smoke test.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | ${words} | ${lesson}`, cost: 0.1 };
    return { text: `1 | ADD | guide | ${lesson}`, cost: 0.1 };
  };
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: 0, ask, reader });
  assert.equal(res.error, undefined);
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.equal(asks.length, 2);
  assert.ok(asks[0].input.includes(words), 'scan receives the owner words');
  assert.ok(asks[1].input.includes(words), 'guide plan receives the owner words');
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Never skip the smoke test\./);
  const cursor = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
  assert.equal(cursor.lastRunAt, new Date(nowMs).toISOString());
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: nowMs + 3600000, ask, reader });
  assert.equal(res2.error, undefined);
  assert.match(res2.report, /Nothing changed/);
});

test('multiline typed owner message containing a TASK_ID=demo line is learned and advances the cursor', async () => {
  const { base, bank, dir, repo } = setup();
  const root = join(base, 'claude-projects'), projDir = join(root, 'p');
  mkdirSync(projDir, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const msgMs = nowMs - 3600000;
  const text = 'Đây là ví dụ marker:\nTASK_ID=demo\ncòn nữa';
  const transcript = join(projDir, 's.jsonl');
  writeFileSync(transcript, JSON.stringify({
    type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo,
    promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli',
    message: { content: text },
  }) + '\n');
  const mt = nowMs / 1000;
  utimesSync(transcript, mt, mt);
  const reader = ({ inGroup, sinceMs, untilMs }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, claudeRoots: [root], opencodeDb: join(base, 'none.db'), agyDirPath: join(base, 'agy'),
  });
  const words = 'Đây là ví dụ marker';
  const lesson = 'Show marker examples in owner notes.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | ${words} | ${lesson}`, cost: 0.1 };
    return { text: `1 | ADD | guide | ${lesson}`, cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: msgMs - 1000, ask, reader });
  assert.equal(res.error, undefined);
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.ok(asks.length >= 1);
  assert.ok(asks[0].input.includes(words), 'scanner receives the owner words');
  assert.ok(asks[0].input.includes('TASK_ID=demo'), 'scanner receives the marker example line');
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Show marker examples in owner notes\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('typed owner message starting "Caveat:" is learned from a real Claude transcript, not Nothing changed', async () => {
  const { base, bank, dir, repo } = setup();
  const root = join(base, 'claude-projects'), projDir = join(root, 'p');
  mkdirSync(projDir, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const msgMs = nowMs - 3600000;
  const text = 'Caveat: keep the production deployment read-only.';
  const transcript = join(projDir, 's.jsonl');
  writeFileSync(transcript, JSON.stringify({
    type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo,
    promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli',
    message: { content: text },
  }) + '\n');
  const mt = nowMs / 1000;
  utimesSync(transcript, mt, mt);
  const reader = ({ inGroup, sinceMs, untilMs }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, claudeRoots: [root], opencodeDb: join(base, 'none.db'), agyDirPath: join(base, 'agy'),
  });
  const lesson = 'Keep production deployment read-only.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | ${text} | ${lesson}`, cost: 0.1 };
    return { text: `1 | ADD | guide | ${lesson}`, cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: msgMs - 1000, ask, reader });
  assert.equal(res.error, undefined);
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.ok(asks.length >= 1);
  assert.ok(asks[0].input.includes(text), 'scanner receives the owner words');
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Keep production deployment read-only\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('two distinct same-minute owner messages sharing the first 200 chars both reach the scanner and are applied', async () => {
  const { base, bank, dir, repo } = setup();
  const root = join(base, 'claude-projects'), projDir = join(root, 'p');
  mkdirSync(projDir, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const msgMs = nowMs - 3600000;
  const prefix = 'please keep the deployment checklist in mind before every release and review '.repeat(3);
  const first = `${prefix}always run the smoke test.`;
  const second = `${prefix}never skip the smoke test.`;
  const ts = new Date(msgMs).toISOString();
  const transcript = join(projDir, 's.jsonl');
  writeFileSync(transcript, [
    { type: 'user', timestamp: ts, cwd: repo, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: first } },
    { type: 'user', timestamp: ts, cwd: repo, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: second } },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');
  const mt = nowMs / 1000;
  utimesSync(transcript, mt, mt);
  const reader = ({ inGroup, sinceMs, untilMs }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, claudeRoots: [root], opencodeDb: join(base, 'none.db'), agyDirPath: join(base, 'agy'),
  });
  const asks = [];
  let lessons = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) {
      const inputLines = req.input.split('\n').filter(Boolean);
      lessons = inputLines.map((_, i) => `Follow smoke test rule ${i + 1}.`);
      return { text: lessons.map((lesson, i) => `${i + 1} | words ${i + 1} | ${lesson}`).join('\n'), cost: 0.1 };
    }
    return { text: lessons.map((lesson, i) => `${i + 1} | ADD | guide | ${lesson}`).join('\n'), cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: msgMs - 1000, ask, reader });
  assert.equal(res.error, undefined);
  assert.equal(asks[0].input.split('\n').filter(Boolean).length, 2);
  assert.ok(asks[0].input.includes('always run the smoke test.'));
  assert.ok(asks[0].input.includes('never skip the smoke test.'));
  const guide = readFileSync(join(dir, 'guide.md'), 'utf8');
  assert.match(guide, /- Follow smoke test rule 1\./);
  assert.match(guide, /- Follow smoke test rule 2\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('typed owner message starting with XML markup is learned from a real Claude transcript, not Nothing changed', async () => {
  const { base, bank, dir, repo } = setup();
  const root = join(base, 'claude-projects'), projDir = join(root, 'p');
  mkdirSync(projDir, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const msgMs = nowMs - 3600000;
  const text = '<?xml version="1.0"?>\n<note>keep this</note>';
  const transcript = join(projDir, 's.jsonl');
  writeFileSync(transcript, JSON.stringify({
    type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo,
    promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli',
    message: { content: text },
  }) + '\n');
  const mt = nowMs / 1000;
  utimesSync(transcript, mt, mt);
  const reader = ({ inGroup, sinceMs, untilMs }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, claudeRoots: [root], opencodeDb: join(base, 'none.db'), agyDirPath: join(base, 'agy'),
  });
  const lesson = 'Keep XML owner notes.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | xml owner note | ${lesson}`, cost: 0.1 };
    return { text: `1 | ADD | guide | ${lesson}`, cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: msgMs - 1000, ask, reader });
  assert.equal(res.error, undefined);
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.ok(asks.length >= 1);
  assert.ok(asks[0].input.includes('<note>keep this</note>'), 'scanner receives the owner words');
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Keep XML owner notes\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('owner heading from a metadata-less Claude transcript is learned, not Nothing changed', async () => {
  const { base, bank, dir, repo } = setup();
  const root = join(base, 'claude-projects'), projDir = join(root, 'p');
  mkdirSync(projDir, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const msgMs = nowMs - 3600000;
  const text = '# Kế hoạch\n- việc 1';
  const transcript = join(projDir, 's.jsonl');
  writeFileSync(transcript, JSON.stringify({
    type: 'user', timestamp: new Date(msgMs).toISOString(), cwd: repo,
    message: { content: text },
  }) + '\n');
  const mt = nowMs / 1000;
  utimesSync(transcript, mt, mt);
  const reader = ({ inGroup, sinceMs, untilMs }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, claudeRoots: [root], opencodeDb: join(base, 'none.db'), agyDirPath: join(base, 'none-agy'),
  });
  const lesson = 'Follow the plan in the heading.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | # Kế hoạch | ${lesson}`, cost: 0.1 };
    return { text: `1 | ADD | guide | ${lesson}`, cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: msgMs - 1000, ask, reader });
  assert.equal(res.error, undefined);
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.ok(asks.length >= 1);
  assert.ok(asks[0].input.includes('# Kế hoạch'), 'scanner receives the owner heading');
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Follow the plan in the heading\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('owner slash path from an OpenCode database is learned, not Nothing changed', async () => {
  const { base, bank, dir, repo } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const msgMs = nowMs - 3600000;
  const text = '/absolute/path/plan.md';
  const dbPath = join(base, 'opencode.db');
  const db = new DatabaseSync(dbPath);
  db.exec('create table session_v2 (id text primary key, directory text, parent_id text, time_updated integer)');
  db.exec('create table session_message (id text primary key, session_id text, type text, time_created integer, data text)');
  db.prepare('insert into session_v2 values (?,?,?,?)').run('ses_learn', repo, null, 1000);
  db.prepare('insert into session_message values (?,?,?,?,?)').run('m1', 'ses_learn', 'user', msgMs, JSON.stringify({ text }));
  db.close();
  const reader = ({ inGroup, sinceMs, untilMs }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, claudeRoots: [], opencodeDb: dbPath, agyDirPath: join(base, 'none-agy'),
  });
  const lesson = 'Read the plan before coding.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | ${text} | ${lesson}`, cost: 0.1 };
    return { text: `1 | ADD | guide | ${lesson}`, cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: msgMs - 1000, ask, reader });
  assert.equal(res.error, undefined);
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.ok(asks.length >= 1);
  assert.ok(asks[0].input.includes(text), 'scanner receives the owner path');
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Read the plan before coding\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('owner slash path from an agy transcript is learned, not Nothing changed', async () => {
  const { base, bank, dir, repo } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const msgMs = nowMs - 3600000;
  const text = '/Users/x/agy-plan.md';
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text)');
  db.prepare('insert into conversation_summaries values (?,?,?)').run('c_learn', JSON.stringify([repo]), '');
  db.close();
  const logs = join(agy, 'brain', 'c_learn', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const transcript = join(logs, 'transcript.jsonl');
  writeFileSync(transcript, JSON.stringify({
    type: 'USER_INPUT', created_at: new Date(msgMs).toISOString(), content: `<USER_REQUEST>${text}</USER_REQUEST>`,
  }) + '\n');
  const mt = nowMs / 1000;
  utimesSync(transcript, mt, mt);
  const reader = ({ inGroup, sinceMs, untilMs }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, claudeRoots: [], opencodeDb: join(base, 'none.db'), agyDirPath: agy,
  });
  const lesson = 'Follow the agy plan path.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: `1 | ${text} | ${lesson}`, cost: 0.1 };
    return { text: `1 | ADD | guide | ${lesson}`, cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  seedCursor(bank, 'cds', { runs: 3 });
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: msgMs - 1000, ask, reader });
  assert.equal(res.error, undefined);
  assert.doesNotMatch(res.report, /Nothing changed/);
  assert.ok(asks.length >= 1);
  assert.ok(asks[0].input.includes(text), 'scanner receives the owner path');
  assert.match(readFileSync(join(dir, 'guide.md'), 'utf8'), /- Follow the agy plan path\./);
  assert.equal(JSON.parse(readFileSync(cursorFile, 'utf8')).lastRunAt, new Date(nowMs).toISOString());
});

test('a listed agy conversation without transcript is reported, retried next run and dropped from pending once it reads', async () => {
  const { base, bank, dir, repo } = setup();
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const stamp = new Date(nowMs).toISOString().replace('T', ' ').replace('Z', '+00:00');
  const dbPath = join(agy, 'conversation_summaries.db');
  const db = new DatabaseSync(dbPath);
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text, last_user_input_time text, last_modified_time text)');
  const insert = db.prepare('insert into conversation_summaries values (?,?,?,?,?)');
  insert.run('c_missing', JSON.stringify([repo]), '', stamp, stamp);
  insert.run('c_ok', JSON.stringify([repo]), '', stamp, stamp);
  db.close();
  const okLogs = join(agy, 'brain', 'c_ok', '.system_generated', 'logs');
  mkdirSync(okLogs, { recursive: true });
  writeFileSync(join(okLogs, 'transcript.jsonl'), JSON.stringify({
    type: 'USER_INPUT', created_at: new Date(nowMs - 60000).toISOString(), content: '<USER_REQUEST>always run the smoke test</USER_REQUEST>',
  }) + '\n');
  const reader = ({ inGroup, sinceMs, untilMs, retry, onIssue }) => readOwnerMessages({
    inGroup, sinceMs, untilMs, retry, onIssue,
    claudeRoots: [], opencodeDb: join(bank, 'none.db'), agyDirPath: agy,
  });
  const lesson = 'Do the smoke test first.';
  const asks = [];
  const ask = async req => {
    asks.push(req);
    if (req.model === scanModel) return { text: '1 | always run the smoke test | ' + lesson, cost: 0.1 };
    return { text: '1 | ADD | guide | ' + lesson, cost: 0.1 };
  };
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  const res1 = await learnGroup({ name: 'cds', bank, dry: false, nowMs, ask, reader });
  assert.equal(res1.error, undefined);
  assert.doesNotMatch(res1.report, /Nothing changed/);
  assert.match(res1.report, /agy/);
  assert.match(res1.report, /c_missing/);
  assert.match(res1.report, /transcript not found/);
  assert.match(res1.report, /retried next run/);
  assert.equal(res1.issues.length, 1);
  assert.equal(res1.issues[0].sid, 'c_missing');
  assert.ok(asks.some(r => r.input.includes('always run the smoke test')));
  const c1 = JSON.parse(readFileSync(cursorFile, 'utf8'));
  assert.equal(c1.runs, 1);
  assert.deepEqual(c1.pending.map(i => [i.cli, i.sid]), [['agy', 'c_missing']]);
  const missingLogs = join(agy, 'brain', 'c_missing', '.system_generated', 'logs');
  mkdirSync(missingLogs, { recursive: true });
  const transcript = join(missingLogs, 'transcript.jsonl');
  const oldMs = nowMs - 3600000;
  writeFileSync(transcript, JSON.stringify({
    type: 'USER_INPUT', created_at: new Date(oldMs).toISOString(), content: '<USER_REQUEST>old owner message</USER_REQUEST>',
  }) + '\n');
  utimesSync(transcript, oldMs / 1000, oldMs / 1000);
  const oldStamp = new Date(oldMs).toISOString().replace('T', ' ').replace('Z', '+00:00');
  const db2 = new DatabaseSync(dbPath);
  db2.prepare('update conversation_summaries set last_user_input_time = ?, last_modified_time = ? where conversation_id = ?').run(oldStamp, oldStamp, 'c_missing');
  db2.close();
  const res2 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: nowMs + 86400000, ask, reader });
  assert.equal(res2.error, undefined);
  assert.doesNotMatch(res2.report, /c_missing/);
  assert.equal(res2.issues.length, 0);
  assert.ok(asks.some(r => r.input.includes('old owner message')));
  assert.match(res2.report, /Do the smoke test first\./);
  const c2 = JSON.parse(readFileSync(cursorFile, 'utf8'));
  assert.equal(c2.runs, 2);
  assert.deepEqual(c2.pending, []);
});

test('a fact the owner stated is listed under its own report heading and writes no knowledge', async () => {
  const { bank, dir } = setup();
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  const meFile = join(bank, 'me.md');
  const meBefore = '# Me\n\n- Keep me.\n';
  writeFileSync(meFile, meBefore);
  const key = 'AKIAABCDEFGHIJKLMNOP';
  const fact = 'table X now refreshes at 6h using ' + key;
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: fact }) + '\n');
  const guideBefore = readFileSync(join(dir, 'guide.md'), 'utf8');
  const casesBefore = readFileSync(join(dir, 'cases.jsonl'), 'utf8');
  const asks = [];
  const ask = async req => {
    asks.push(req);
    return { text: 'i1 | FACT | ' + fact, cost: 0.1 };
  };
  const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs, sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  assert.match(res.report, /## Facts the owner stated/);
  assert.match(res.report, /table X now refreshes at 6h/);
  assert.match(res.report, /\[redacted\]/);
  assert.ok(!res.report.includes(key));
  assert.match(res.report, /owner words: "/);
  assert.ok(asks[0].system.includes('FACT'));
  assert.match(asks[0].system, /verify/);
  assert.equal(readFileSync(join(dir, 'guide.md'), 'utf8'), guideBefore);
  assert.equal(readdirSync(join(dir, 'howto')).length, 0);
  assert.equal(readFileSync(join(dir, 'cases.jsonl'), 'utf8'), casesBefore);
  assert.equal(readFileSync(meFile, 'utf8'), meBefore);
  assert.equal(readFileSync(join(dir, 'inbox.jsonl'), 'utf8').trim(), '');
  assert.ok(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')));
  assert.equal(existsSync(join(bank, 'knowledge')), false);
});

test('the first three learning runs propose only and the fourth writes guide and howto while me.md stays report-only', async () => {
  const { bank, dir } = setup();
  const guideFile = join(dir, 'guide.md');
  const howtoFile = join(dir, 'howto', 'existing.md');
  writeFileSync(howtoFile, '# Existing\n\n- Keep existing howto.\n');
  const meFile = join(bank, 'me.md');
  const meBefore = '# Me\n\n- Keep me.\n';
  writeFileSync(meFile, meBefore);
  const guideBefore = readFileSync(guideFile, 'utf8');
  const howtoBefore = readFileSync(howtoFile, 'utf8');
  const casesFile = join(dir, 'cases.jsonl');
  const writeInbox = () => writeFileSync(join(dir, 'inbox.jsonl'), [
    JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'run the smoke test first' }),
    JSON.stringify({ at: '2026-12-23T19:05:00.000Z', text: 'check the deploy branch' }),
    JSON.stringify({ at: '2026-12-23T19:10:00.000Z', text: 'keep replies short' }),
  ].join('\n') + '\n');
  const ask = async () => ({
    text: [
      'i1 | ADD | guide | Run the smoke test first.',
      'i2 | ADD | howto:checks.md | Check the deploy branch before merging.',
      'i3 | ME | Keep replies short.',
    ].join('\n'),
    cost: 0.1,
  });
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  writeInbox();
  const dryRes = await learnGroup({ name: 'cds', bank, dry: true, nowMs, sinceMs: 0, ask, reader: () => [] });
  assert.equal(dryRes.error, undefined);
  assert.equal(existsSync(join(bank, '.cache', 'group-learn', 'cds.json')), false);
  assert.equal(readFileSync(guideFile, 'utf8'), guideBefore);
  assert.equal(readFileSync(howtoFile, 'utf8'), howtoBefore);
  assert.equal(existsSync(join(dir, 'howto', 'checks.md')), false);
  assert.equal(readFileSync(meFile, 'utf8'), meBefore);
  assert.equal(readFileSync(casesFile, 'utf8'), '');
  assert.deepEqual(dryRes.changed, []);
  assert.match(dryRes.report, /Run the smoke test first\./);
  for (let run = 1; run <= 3; run++) {
    writeInbox();
    const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: nowMs + run * 60000, sinceMs: 0, ask, reader: () => [] });
    assert.equal(res.error, undefined);
    assert.match(res.report, /Run the smoke test first\./);
    assert.match(res.report, /Check the deploy branch before merging\./);
    assert.match(res.report, /not applied/);
    assert.deepEqual(res.changed, []);
    assert.equal(readFileSync(guideFile, 'utf8'), guideBefore);
    assert.equal(readFileSync(howtoFile, 'utf8'), howtoBefore);
    assert.equal(existsSync(join(dir, 'howto', 'checks.md')), false);
    assert.equal(readFileSync(meFile, 'utf8'), meBefore);
    assert.equal(readFileSync(join(dir, 'inbox.jsonl'), 'utf8').trim(), '');
    const cursor = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
    assert.equal(cursor.runs, run);
  }
  assert.match(readFileSync(casesFile, 'utf8'), /Run the smoke test first\./);
  writeInbox();
  const res4 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: nowMs + 4 * 60000, sinceMs: 0, ask, reader: () => [] });
  assert.equal(res4.error, undefined);
  assert.deepEqual(res4.changed.sort(), ['guide.md', 'howto/checks.md']);
  assert.match(readFileSync(guideFile, 'utf8'), /- Run the smoke test first\./);
  assert.match(readFileSync(join(dir, 'howto', 'checks.md'), 'utf8'), /- Check the deploy branch before merging\./);
  assert.equal(readFileSync(howtoFile, 'utf8'), howtoBefore);
  assert.equal(readFileSync(meFile, 'utf8'), meBefore);
  assert.match(res4.report, /me\.md proposal \(not applied\)/);
  const cursor4 = JSON.parse(readFileSync(join(bank, '.cache', 'group-learn', 'cds.json'), 'utf8'));
  assert.equal(cursor4.runs, 4);
});

test('three empty runs leave runs at 0 while advancing lastRunAt and keeping pending, then an inbox run proposes only', async () => {
  const { bank, dir, repo } = setup();
  const guideFile = join(dir, 'guide.md');
  const guideBefore = readFileSync(guideFile, 'utf8');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  const issue = { cli: 'agy', sid: 'c_pending', cwd: repo, reason: 'transcript not found' };
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  seedCursor(bank, 'cds', { lastRunAt: new Date(nowMs).toISOString(), runs: 0, pending: [issue] });
  const reader = ({ onIssue }) => { onIssue(issue); return []; };
  const ask = async () => ({ text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  for (let i = 1; i <= 3; i++) {
    const runAt = nowMs + i * 60000;
    const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: runAt, ask, reader });
    assert.equal(res.error, undefined);
    const cursor = JSON.parse(readFileSync(cursorFile, 'utf8'));
    assert.equal(cursor.lastRunAt, new Date(runAt).toISOString());
    assert.equal(cursor.runs, 0);
    assert.deepEqual(cursor.pending.map(p => [p.cli, p.sid]), [['agy', 'c_pending']]);
  }
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: new Date(nowMs + 4 * 60000).toISOString(), text: 'do the smoke test first' }) + '\n');
  const res4 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: nowMs + 4 * 60000, ask, reader: () => [] });
  assert.equal(res4.error, undefined);
  assert.equal(readFileSync(guideFile, 'utf8'), guideBefore);
  assert.deepEqual(res4.changed, []);
  assert.match(res4.report, /guide\.md \(proposed, not applied\)/);
  assert.match(res4.report, /Do the smoke test first\./);
  const cursor4 = JSON.parse(readFileSync(cursorFile, 'utf8'));
  assert.equal(cursor4.runs, 1);
});

test('three runs with no flagged messages leave runs at 0 while advancing lastRunAt and keeping pending, then an inbox run proposes only', async () => {
  const { bank, dir, repo } = setup();
  const guideFile = join(dir, 'guide.md');
  const guideBefore = readFileSync(guideFile, 'utf8');
  const cursorFile = join(bank, '.cache', 'group-learn', 'cds.json');
  const issue = { cli: 'agy', sid: 'c_pending', cwd: repo, reason: 'transcript not found' };
  const nowMs = Date.parse('2026-12-23T20:00:00.000Z');
  seedCursor(bank, 'cds', { lastRunAt: new Date(nowMs).toISOString(), runs: 0, pending: [issue] });
  const reader = ({ onIssue }) => { onIssue(issue); return [msg(repo, 'just checking status')]; };
  const ask = async req => (req.model === scanModel
    ? { text: 'NONE', cost: 0.05 }
    : { text: 'i1 | ADD | guide | Do the smoke test first.', cost: 0.1 });
  for (let i = 1; i <= 3; i++) {
    const runAt = nowMs + i * 60000;
    const res = await learnGroup({ name: 'cds', bank, dry: false, nowMs: runAt, ask, reader });
    assert.equal(res.error, undefined);
    const cursor = JSON.parse(readFileSync(cursorFile, 'utf8'));
    assert.equal(cursor.lastRunAt, new Date(runAt).toISOString());
    assert.equal(cursor.runs, 0);
    assert.deepEqual(cursor.pending.map(p => [p.cli, p.sid]), [['agy', 'c_pending']]);
  }
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: new Date(nowMs + 4 * 60000).toISOString(), text: 'do the smoke test first' }) + '\n');
  const res4 = await learnGroup({ name: 'cds', bank, dry: false, nowMs: nowMs + 4 * 60000, ask, reader: () => [] });
  assert.equal(res4.error, undefined);
  assert.equal(readFileSync(guideFile, 'utf8'), guideBefore);
  assert.deepEqual(res4.changed, []);
  assert.match(res4.report, /guide\.md \(proposed, not applied\)/);
  assert.match(res4.report, /Do the smoke test first\./);
  const cursor4 = JSON.parse(readFileSync(cursorFile, 'utf8'));
  assert.equal(cursor4.runs, 1);
});

test('sort step includes me.md and exact task-scope DROP/UNSURE rule', async () => {
  const { bank, dir } = setup();
  const meFile = join(bank, 'me.md');
  writeFileSync(meFile, '# Me\n\n- Reply in Vietnamese.\n');
  writeFileSync(join(dir, 'inbox.jsonl'), JSON.stringify({ at: '2026-12-23T19:00:00.000Z', text: 'reply in Vietnamese' }) + '\n');
  const asks = [];
  const ask = async req => {
    asks.push(req);
    return { text: 'i1 | DROP', cost: 0.05 };
  };
  const res = await learnGroup({ name: 'cds', bank, dry: true, nowMs: Date.parse('2026-12-23T20:00:00.000Z'), sinceMs: 0, ask, reader: () => [] });
  assert.equal(res.error, undefined);
  assert.equal(asks.length, 1);
  assert.ok(asks[0].system.includes('DROP an order that covers only the task at hand; use UNSURE when the words do not settle whether it lasts.'));
  assert.match(asks[0].system, /Do not propose a line for me\.md if me\.md already covers it/);
  assert.match(asks[0].input, /# me\.md\n# Me\n\n- Reply in Vietnamese\./);
});
