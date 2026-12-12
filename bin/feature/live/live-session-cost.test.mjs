import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { appendAction } from '../../entity/action-ledger.mjs';
import { markWorkerSession } from '../../entity/role-map.mjs';
import { today } from '../../infra/time.mjs';
import { createLiveCostReader, windowSinceMs } from './live-session-cost.mjs';

/** @param {string} dir @param {string} branch */
function initGitRepo(dir, branch) {
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '-b', branch], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'ignore' });
  writeFileSync(join(dir, 'README.md'), 'test\n');
  execFileSync('git', ['add', 'README.md'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
}

/** @param {number} cost @param {number} i @param {number} o @param {number} cr @param {number} cw */
const ocMessage = (cost, i, o, cr, cw) => JSON.stringify({ cost, tokens: { input: i, output: o, cache: { read: cr, write: cw } } });

test('createLiveCostReader reads claude, opencode, agy incrementally with attribution and unassigned fallback', async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-cost-'));
  try {
    const now = Date.parse('2026-12-07T12:00:00.000Z');
    const bank = join(root, 'bank');
    const repo = join(root, 'my-proj');
    const unattributedRepo = join(root, 'other-dir');
    initGitRepo(repo, 'feat-lbf-138');
    mkdirSync(unattributedRepo, { recursive: true });

    mkdirSync(join(bank, 'work', 'my-proj', 'backlog'), { recursive: true });
    writeFileSync(join(bank, 'work', 'my-proj', 'backlog', 'lbf-138.md'), '# LBF-138\n');
    writeFileSync(join(bank, 'work', 'my-proj', 'backlog', 'lbf-138.claim'), 'feat-lbf-138\n');

    markWorkerSession('cl-1', bank, 'implementer');

    const claudeRoot = join(root, 'claude-projects');
    const claudeProj = join(claudeRoot, 'proj-a');
    mkdirSync(claudeProj, { recursive: true });
    const claudeFile = join(claudeProj, 'cl-1.jsonl');
    const t1 = new Date(now - 2 * 60 * 1000).toISOString();
    const t2 = new Date(now - 1 * 60 * 1000).toISOString();
    writeFileSync(claudeFile, [
      JSON.stringify({ type: 'user', sessionId: 'cl-1', cwd: repo, timestamp: t1, message: { content: 'hi' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'cl-1', cwd: repo, timestamp: t1, message: { id: 'm1', model: 'claude-sonnet-4-5', usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 20, cache_creation_input_tokens: 10 } } }),
    ].join('\n') + '\n');

    const routerDb = join(root, 'router.sqlite');
    const rdb = new DatabaseSync(routerDb);
    rdb.exec('CREATE TABLE usageHistory (timestamp TEXT, provider TEXT, model TEXT, promptTokens INTEGER, completionTokens INTEGER, cost REAL, tokens TEXT)');
    rdb.prepare('INSERT INTO usageHistory VALUES (?, ?, ?, ?, ?, ?, ?)').run(t1, 'anthropic', 'claude-sonnet-4-5', 100, 50, 0.25, '{"cached_tokens":20}');
    rdb.prepare('INSERT INTO usageHistory VALUES (?, ?, ?, ?, ?, ?, ?)').run(t2, 'anthropic', 'claude-sonnet-4-5', 200, 80, 0.40, '{"cached_tokens":30}');
    rdb.close();

    const opencodeDb = join(root, 'opencode.db');
    const odb = new DatabaseSync(opencodeDb);
    odb.exec('CREATE TABLE session_v2 (id TEXT, parent_id TEXT, directory TEXT, agent TEXT, model TEXT, cost REAL, tokens_input INTEGER, tokens_output INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER, time_created INTEGER, time_updated INTEGER)');
    odb.exec('CREATE TABLE session_message (session_id TEXT, type TEXT, time_created INTEGER, data TEXT)');
    odb.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      'ses_oc1', null, unattributedRepo, 'build', '{"id":"gpt-5","providerID":"openai"}', 0.12, 300, 40, 10, 0, now - 3600000, now - 3600000,
    );
    odb.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?)').run('ses_oc1', 'assistant', now - 3600000, ocMessage(0.12, 300, 40, 10, 0));
    odb.close();

    const agyDir = join(root, 'agy');
    mkdirSync(join(agyDir, 'brain', 'agy-1', '.system_generated', 'logs'), { recursive: true });
    const adb = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
    adb.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, workspace_uris TEXT, parent_conversation_id TEXT, agent_name TEXT)');
    adb.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)').run('agy-1', JSON.stringify([`file://${repo}`]), null, 'lead');
    adb.close();
    writeFileSync(
      join(agyDir, 'brain', 'agy-1', '.system_generated', 'logs', 'transcript_full.jsonl'),
      JSON.stringify({ created_at: new Date(now - 30000).toISOString(), model: 'gemini-4-hydrogen-medium', input_tokens: 1000, output_tokens: 200, cache_read_tokens: 500 }) + '\n',
    );

    const reader = createLiveCostReader();
    const res1 = await reader.read({ bank, win: 'today', now, claudeRoot, routerDb, opencodeDb, agyDir, runningWindowMs: 900000 });
    assert.equal(res1.rows.length, 3);

    const cl1 = res1.rows.find((r) => r.session === 'cl-1');
    assert.ok(cl1);
    assert.equal(cl1.cli, 'claude');
    assert.equal(cl1.role, 'implementer');
    assert.equal(cl1.item, 'lbf-138');
    assert.equal(cl1.tokens.total, 180);
    assert.equal(cl1.usd, 0.25);
    assert.equal(cl1.running, true);

    const oc1 = res1.rows.find((r) => r.session === 'ses_oc1');
    assert.ok(oc1);
    assert.equal(oc1.cli, 'opencode');
    assert.equal(oc1.role, 'user');
    assert.equal(oc1.item, 'unassigned');
    assert.equal(oc1.usd, 0.12);
    assert.equal(oc1.running, false);

    const agy1 = res1.rows.find((r) => r.session === 'agy-1');
    assert.ok(agy1);
    assert.equal(agy1.cli, 'agy');
    assert.equal(agy1.item, 'lbf-138');
    assert.equal(agy1.role, 'user');
    assert.equal(agy1.running, true);
    assert.ok(typeof agy1.usd === 'number' && agy1.usd > 0);

    appendFileSync(
      claudeFile,
      JSON.stringify({ type: 'assistant', sessionId: 'cl-1', cwd: repo, timestamp: t2, message: { id: 'm2', model: 'claude-sonnet-4-5', usage: { input_tokens: 200, output_tokens: 80, cache_read_input_tokens: 30, cache_creation_input_tokens: 0 } } }) + '\n',
    );
    const res2 = await reader.read({ bank, win: 'today', now, claudeRoot, routerDb, opencodeDb, agyDir, runningWindowMs: 900000 });
    const cl2 = res2.rows.find((r) => r.session === 'cl-1');
    assert.ok(cl2);
    assert.equal(cl2.tokens.total, 180 + 310);
    assert.ok(Math.abs((cl2.usd ?? 0) - 0.65) < 1e-9);

    appendFileSync(
      claudeFile,
      JSON.stringify({ type: 'assistant', sessionId: 'cl-1', cwd: repo, timestamp: t2, message: { id: 'm2', model: 'claude-sonnet-4-5', usage: { input_tokens: 200, output_tokens: 150, cache_read_input_tokens: 30, cache_creation_input_tokens: 0 } } }) + '\n',
    );
    const res3 = await reader.read({ bank, win: 'today', now, claudeRoot, routerDb, opencodeDb, agyDir, runningWindowMs: 900000 });
    const cl3 = res3.rows.find((r) => r.session === 'cl-1');
    assert.ok(cl3);
    assert.equal(cl3.tokens.out, 50 + 150);
    assert.equal(cl3.tokens.total, 180 + 380);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createLiveCostReader resolves items from removed and live worktrees while keeping claims and unassigned paths', async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-cost-wt-'));
  try {
    const now = new Date().setHours(12, 0, 0, 0);
    const doneDate = today(new Date(now));
    const ts = new Date(now - 60 * 1000).toISOString();
    const bank = join(root, 'bank');
    const repo = join(root, 'my-proj');
    initGitRepo(repo, 'main');

    const backlogDir = join(bank, 'work', 'my-proj', 'backlog');
    const doneDir = join(backlogDir, 'done');
    mkdirSync(doneDir, { recursive: true });
    writeFileSync(join(backlogDir, 'lbf-140-some-title.md'), '# LBF-140\n');
    writeFileSync(join(backlogDir, 'lbf-142-claimed.md'), '# LBF-142\n');
    writeFileSync(join(backlogDir, 'lbf-142-claimed.claim'), 'feat-claimed\n');
    writeFileSync(join(backlogDir, 'old-key-item.md'), '---\nkey: LBF-143\n---\n# Old Key\n');
    writeFileSync(join(doneDir, `lbf-141-other-${doneDate}.md`), '# LBF-141\n');

    const claimedWt = join(repo, '.worktrees', 'lbf-140-some-title');
    execFileSync('git', ['worktree', 'add', '-b', 'feat-claimed', claimedWt], { cwd: repo, stdio: 'ignore' });
    const branchWt = join(repo, '.worktrees', 'scratch-wt');
    execFileSync('git', ['worktree', 'add', '-b', 'lbf-141', branchWt], { cwd: repo, stdio: 'ignore' });

    const claudeRoot = join(root, 'claude-projects');
    const claudeProj = join(claudeRoot, 'proj-wt');
    mkdirSync(claudeProj, { recursive: true });
    /** @param {string} sid @param {string} cwd */
    const addSession = (sid, cwd) => {
      markWorkerSession(sid, bank, 'implementer');
      writeFileSync(join(claudeProj, `${sid}.jsonl`), [
        JSON.stringify({ type: 'user', sessionId: sid, cwd, timestamp: ts, message: { content: 'hi' } }),
        JSON.stringify({ type: 'assistant', sessionId: sid, cwd, timestamp: ts, message: { id: `${sid}-m1`, model: 'claude-sonnet-4-5', usage: { input_tokens: 10, output_tokens: 5 } } }),
      ].join('\n') + '\n');
    };

    addSession('s-open', join(repo, '.worktrees', 'lbf-140'));
    addSession('s-upper', join(repo, '.worktrees', 'LBF-143'));
    addSession('s-done', join(repo, '.worktrees', 'lbf-141'));
    addSession('s-boundary', join(repo, '.worktrees', 'lbf-14'));
    addSession('s-main', repo);
    addSession('s-claimed', claimedWt);
    addSession('s-branch', branchWt);

    const reader = createLiveCostReader();
    const res = await reader.read({
      bank,
      win: 'today',
      now,
      claudeRoot,
      routerDb: join(root, 'no-router.sqlite'),
      opencodeDb: join(root, 'no-opencode.db'),
      agyDir: join(root, 'no-agy'),
      runningWindowMs: 900000,
    });
    const bySession = new Map(res.rows.map((r) => [r.session, r.item]));

    assert.equal(bySession.get('s-open'), 'lbf-140-some-title');
    assert.equal(bySession.get('s-upper'), 'old-key-item');
    assert.equal(bySession.get('s-done'), 'lbf-141-other');
    assert.equal(bySession.get('s-boundary'), 'unassigned');
    assert.equal(bySession.get('s-main'), 'unassigned');
    assert.equal(bySession.get('s-claimed'), 'lbf-142-claimed');
    assert.equal(bySession.get('s-branch'), 'lbf-141-other');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createLiveCostReader: two reads in one process agree, and a deleted worktree is not served from the memo', async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-cost-memo-'));
  try {
    const now = new Date().setHours(12, 0, 0, 0);
    const ts = new Date(now - 60 * 1000).toISOString();
    const bank = join(root, 'bank');
    const repo = join(root, 'memo-proj');
    initGitRepo(repo, 'main');
    const backlogDir = join(bank, 'work', 'memo-proj', 'backlog');
    mkdirSync(backlogDir, { recursive: true });
    writeFileSync(join(backlogDir, 'lbf-150-claimed.md'), '# LBF-150\n');
    writeFileSync(join(backlogDir, 'lbf-150-claimed.claim'), 'feat-memo\n');
    const wt = join(repo, '.worktrees', 'scratch-memo');
    execFileSync('git', ['worktree', 'add', '-b', 'feat-memo', wt], { cwd: repo, stdio: 'ignore' });

    const claudeProj = join(root, 'claude-projects', 'proj-memo');
    mkdirSync(claudeProj, { recursive: true });
    markWorkerSession('s-memo', bank, 'implementer');
    writeFileSync(join(claudeProj, 's-memo.jsonl'), [
      JSON.stringify({ type: 'user', sessionId: 's-memo', cwd: wt, timestamp: ts, message: { content: 'hi' } }),
      JSON.stringify({ type: 'assistant', sessionId: 's-memo', cwd: wt, timestamp: ts, message: { id: 'memo-m1', model: 'claude-sonnet-4-5', usage: { input_tokens: 10, output_tokens: 5 } } }),
    ].join('\n') + '\n');

    const opts = {
      bank,
      win: /** @type {const} */ ('today'),
      now,
      claudeRoot: join(root, 'claude-projects'),
      routerDb: join(root, 'no-router.sqlite'),
      opencodeDb: join(root, 'no-opencode.db'),
      agyDir: join(root, 'no-agy'),
      runningWindowMs: 900000,
    };
    const reader = createLiveCostReader();
    const first = await reader.read(opts);
    assert.equal(first.rows.find((r) => r.session === 's-memo')?.item, 'lbf-150-claimed');
    assert.deepEqual(await reader.read(opts), first);

    rmSync(wt, { recursive: true, force: true });
    const afterDelete = await reader.read(opts);
    assert.equal(afterDelete.rows.find((r) => r.session === 's-memo')?.item, 'unassigned');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/** @param {string} root @param {Array<[string, number]>} costs */
function writeRouterDb(root, costs) {
  const routerDb = join(root, 'router.sqlite');
  const rdb = new DatabaseSync(routerDb);
  rdb.exec('CREATE TABLE usageHistory (timestamp TEXT, provider TEXT, model TEXT, promptTokens INTEGER, completionTokens INTEGER, cost REAL, tokens TEXT)');
  for (const [ts, cost] of costs) {
    rdb.prepare('INSERT INTO usageHistory VALUES (?, ?, ?, ?, ?, ?, ?)').run(ts, 'anthropic', 'claude-sonnet-4-5', 100, 50, cost, '{}');
  }
  rdb.close();
  return routerDb;
}

/** @param {string} sid @param {string} cwd @param {string} ts @param {string} id */
const claudeCall = (sid, cwd, ts, id) => JSON.stringify({
  type: 'assistant', sessionId: sid, cwd, timestamp: ts,
  message: { id, model: 'claude-sonnet-4-5', usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
});

test('createLiveCostReader charges each Claude subagent file to the role it was dispatched as, and the parent row keeps only MAIN calls', async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-cost-sub-'));
  try {
    const now = new Date().setHours(12, 0, 0, 0);
    const tMain = new Date(now - 3 * 60_000).toISOString();
    const tImpl = new Date(now - 2 * 60_000).toISOString();
    const tRev = new Date(now - 1 * 60_000).toISOString();
    const bank = join(root, 'bank');
    mkdirSync(join(bank, 'work', 'my-proj'), { recursive: true });
    const repo = join(root, 'my-proj');
    mkdirSync(repo, { recursive: true });

    appendAction(
      { project: 'my-proj', action: 'dispatch', cli: 'claude', session: 'cl-parent', role: 'implementer', meta: { via: 'subagent', child_session: 'aimpl01' } },
      { bank, cwd: repo, now: new Date(now - 4 * 60_000) },
    );

    const proj = join(root, 'claude-projects', 'proj-sub');
    const subDir = join(proj, 'cl-parent', 'subagents');
    mkdirSync(subDir, { recursive: true });
    writeFileSync(join(proj, 'cl-parent.jsonl'), [
      JSON.stringify({ type: 'user', sessionId: 'cl-parent', cwd: repo, timestamp: tMain, message: { content: 'hi' } }),
      claudeCall('cl-parent', repo, tMain, 'pm1'),
    ].join('\n') + '\n');
    writeFileSync(join(subDir, 'agent-aimpl01.jsonl'), claudeCall('cl-parent', repo, tImpl, 'im1') + '\n');
    writeFileSync(join(subDir, 'agent-aimpl01.meta.json'), JSON.stringify({ agentType: 'general-purpose' }));
    writeFileSync(join(subDir, 'agent-arev02.jsonl'), claudeCall('cl-parent', repo, tRev, 'rv1') + '\n');
    writeFileSync(join(subDir, 'agent-arev02.meta.json'), JSON.stringify({ agentType: 'reviewer' }));

    const res = await createLiveCostReader().read({
      bank,
      win: 'today',
      now,
      claudeRoot: join(root, 'claude-projects'),
      routerDb: writeRouterDb(root, [[tMain, 0.25], [tImpl, 0.4], [tRev, 0.1]]),
      opencodeDb: join(root, 'no-opencode.db'),
      agyDir: join(root, 'no-agy'),
      runningWindowMs: 900000,
    });

    const bySession = new Map(res.rows.map((r) => [r.session, r]));
    assert.equal(res.rows.length, 3);
    const parent = bySession.get('cl-parent');
    const impl = bySession.get('aimpl01');
    const rev = bySession.get('arev02');
    assert.ok(parent && impl && rev);
    assert.equal(parent.role, 'user');
    assert.equal(parent.usd, 0.25);
    assert.equal(parent.tokens.total, 150);
    assert.equal(parent.startedMs, Date.parse(tMain));
    assert.equal(parent.updatedMs, Date.parse(tMain));
    assert.equal(impl.role, 'implementer');
    assert.equal(impl.usd, 0.4);
    assert.equal(impl.tokens.total, 150);
    assert.equal(impl.startedMs, Date.parse(tImpl));
    assert.equal(impl.parent, 'cl-parent');
    assert.equal(rev.role, 'reviewer');
    assert.equal(rev.usd, 0.1);
    assert.equal(rev.parent, 'cl-parent');
    assert.ok(Math.abs(res.rows.reduce((s, r) => s + (r.usd ?? 0), 0) - 0.75) < 1e-9);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createLiveCostReader costs an Orca worker session at its earliest ledger dispatch role, not the last role-map line', async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-cost-orca-role-'));
  try {
    const now = new Date().setHours(12, 0, 0, 0);
    const ts = new Date(now - 60_000).toISOString();
    const bank = join(root, 'bank');
    mkdirSync(join(bank, 'work', 'my-proj'), { recursive: true });
    const repo = join(root, 'my-proj');
    mkdirSync(repo, { recursive: true });

    markWorkerSession('w-orca', bank, 'implementer');
    markWorkerSession('w-orca', bank, 'reviewer');
    const ledger = (/** @type {Record<string, any>} */ ev, /** @type {number} */ ago) => appendAction({ project: 'my-proj', ...ev }, { bank, cwd: repo, now: new Date(now - ago) });
    ledger({ action: 'dispatch', cli: 'claude', session: 'disp-1', actor: 'term_abc', role: 'implementer', meta: { via: 'orca', child_session: null, dispatch_id: 'ctx_impl1' } }, 10 * 60_000);
    ledger({ action: 'dispatch', cli: 'claude', session: 'disp-1', actor: 'term_def', role: '?', meta: { via: 'orca', child_session: null, dispatch_id: 'ctx_later' } }, 5 * 60_000);
    ledger({ action: 'unit:done', cli: 'claude', session: 'w-orca', role: 'implementer', meta: { via: 'orca', child_session: 'w-orca', dispatch_id: 'ctx_impl1' } }, 2 * 60_000);
    ledger({ action: 'unit:done', cli: 'claude', session: 'w-orca', role: '?', meta: { via: 'orca', child_session: 'w-orca', dispatch_id: 'ctx_later' } }, 30_000);

    const proj = join(root, 'claude-projects', 'proj-orca');
    mkdirSync(proj, { recursive: true });
    writeFileSync(join(proj, 'w-orca.jsonl'), claudeCall('w-orca', repo, ts, 'w1') + '\n');

    const res = await createLiveCostReader().read({
      bank,
      win: 'today',
      now,
      claudeRoot: join(root, 'claude-projects'),
      routerDb: writeRouterDb(root, [[ts, 0.3]]),
      opencodeDb: join(root, 'no-opencode.db'),
      agyDir: join(root, 'no-agy'),
      runningWindowMs: 900000,
    });

    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].session, 'w-orca');
    assert.equal(res.rows[0].role, 'implementer');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('windowSinceMs and createLiveCostReader support 2w and 1m day-boundary windows', async () => {
  const day = 86_400_000;
  const now = new Date().setHours(14, 0, 0, 0);
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);

  assert.equal(windowSinceMs('today', now), startOfToday);
  assert.equal(windowSinceMs('7d', now), startOfToday - 6 * day);
  assert.equal(windowSinceMs('2w', now), startOfToday - 13 * day);
  assert.equal(windowSinceMs('1m', now), startOfToday - 29 * day);

  const root = mkdtempSync(join(tmpdir(), 'live-cost-win-'));
  try {
    const bank = join(root, 'bank');
    mkdirSync(bank, { recursive: true });
    const repo = join(root, 'proj');
    mkdirSync(repo, { recursive: true });

    const opencodeDb = join(root, 'opencode.db');
    const odb = new DatabaseSync(opencodeDb);
    odb.exec('CREATE TABLE session_v2 (id TEXT, parent_id TEXT, directory TEXT, agent TEXT, model TEXT, cost REAL, tokens_input INTEGER, tokens_output INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER, time_created INTEGER, time_updated INTEGER)');
    odb.exec('CREATE TABLE session_message (session_id TEXT, type TEXT, time_created INTEGER, data TEXT)');
    const addOc = (/** @type {string} */ id, /** @type {number} */ daysAgo, /** @type {number} */ cost) => {
      const ts = now - daysAgo * day;
      odb.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        id, null, repo, 'build', '{"id":"gpt-5","providerID":"openai"}', cost, 100, 20, 0, 0, ts, ts,
      );
      odb.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?)').run(id, 'assistant', ts, ocMessage(cost, 100, 20, 0, 0));
    };
    addOc('ses_today', 0, 1.0);
    addOc('ses_10d', 10, 2.0);
    addOc('ses_20d', 20, 3.0);
    addOc('ses_35d', 35, 4.0);
    odb.close();

    const reader = createLiveCostReader();
    const common = {
      bank,
      now,
      claudeRoot: join(root, 'no-claude'),
      routerDb: join(root, 'no-router.sqlite'),
      opencodeDb,
      agyDir: join(root, 'no-agy'),
      runningWindowMs: 900000,
    };

    const r7d = await reader.read({ ...common, win: '7d' });
    assert.deepEqual(r7d.rows.map((r) => r.session).sort(), ['ses_today']);

    const r2w = await reader.read({ ...common, win: '2w' });
    assert.equal(r2w.win, '2w');
    assert.deepEqual(r2w.rows.map((r) => r.session).sort(), ['ses_10d', 'ses_today']);

    const r1m = await reader.read({ ...common, win: '1m' });
    assert.equal(r1m.win, '1m');
    assert.deepEqual(r1m.rows.map((r) => r.session).sort(), ['ses_10d', 'ses_20d', 'ses_today']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createLiveCostReader excludes pre-window calls for claude, opencode and agy and starts agy at its first in-window step', async () => {
  const day = 86_400_000;
  const now = new Date().setHours(14, 0, 0, 0);
  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
  const yesterday = now - day;
  const todayFirst = now - 4 * 3600_000;
  const todayLast = now - 3600_000;
  const root = mkdtempSync(join(tmpdir(), 'live-cost-prewindow-'));
  try {
    const bank = join(root, 'bank');
    mkdirSync(bank, { recursive: true });
    const repo = join(root, 'proj');
    mkdirSync(repo, { recursive: true });

    const claudeRoot = join(root, 'claude-projects');
    mkdirSync(join(claudeRoot, 'proj-a'), { recursive: true });
    const call = (/** @type {string} */ id, /** @type {number} */ ms, /** @type {number} */ out) => JSON.stringify({
      type: 'assistant', sessionId: 'cl-old', cwd: repo, timestamp: iso(ms),
      message: { id, model: 'claude-sonnet-4-5', usage: { input_tokens: 100, output_tokens: out, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
    });
    writeFileSync(join(claudeRoot, 'proj-a', 'cl-old.jsonl'), [
      call('m0', yesterday, 11),
      call('m1', todayFirst, 22),
      call('m2', todayLast, 33),
    ].join('\n') + '\n');

    const routerDb = join(root, 'router.sqlite');
    const rdb = new DatabaseSync(routerDb);
    rdb.exec('CREATE TABLE usageHistory (timestamp TEXT, provider TEXT, model TEXT, promptTokens INTEGER, completionTokens INTEGER, cost REAL, tokens TEXT)');
    for (const [ms, out, cost] of [[yesterday, 11, 5], [todayFirst, 22, 0.5], [todayLast, 33, 0.25]]) {
      rdb.prepare('INSERT INTO usageHistory VALUES (?, ?, ?, ?, ?, ?, ?)').run(iso(ms), 'anthropic', 'claude-sonnet-4-5', 100, out, cost, '{}');
    }
    rdb.close();

    const opencodeDb = join(root, 'opencode.db');
    const odb = new DatabaseSync(opencodeDb);
    odb.exec('CREATE TABLE session_v2 (id TEXT, parent_id TEXT, directory TEXT, agent TEXT, model TEXT, cost REAL, tokens_input INTEGER, tokens_output INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER, time_created INTEGER, time_updated INTEGER)');
    odb.exec('CREATE TABLE session_message (session_id TEXT, type TEXT, time_created INTEGER, data TEXT)');
    odb.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('ses_oc_old', null, repo, 'build', '{"id":"gpt-5"}', 9, 900, 90, 0, 0, yesterday, todayLast);
    const addMsg = (/** @type {number} */ ms, /** @type {string} */ data) => odb.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?)').run('ses_oc_old', 'assistant', ms, data);
    addMsg(yesterday, ocMessage(8, 800, 80, 0, 0));
    addMsg(todayFirst, ocMessage(0.4, 60, 6, 0, 0));
    addMsg(todayLast, ocMessage(0.6, 40, 4, 0, 0));
    odb.close();

    const agyDir = join(root, 'agy');
    mkdirSync(join(agyDir, 'brain', 'agy-old', '.system_generated', 'logs'), { recursive: true });
    const adb = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
    adb.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, workspace_uris TEXT, parent_conversation_id TEXT, agent_name TEXT)');
    adb.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)').run('agy-old', JSON.stringify([`file://${repo}`]), null, 'lead');
    adb.close();
    const agyStep = (/** @type {number} */ ms, /** @type {number} */ input) => JSON.stringify({ created_at: iso(ms), model: 'gemini-4-hydrogen-medium', input_tokens: input, output_tokens: 1, cache_read_tokens: 0 });
    writeFileSync(
      join(agyDir, 'brain', 'agy-old', '.system_generated', 'logs', 'transcript_full.jsonl'),
      [agyStep(yesterday, 5000), agyStep(todayFirst, 70), agyStep(todayLast, 30)].join('\n') + '\n',
    );

    const reader = createLiveCostReader();
    const res = await reader.read({ bank, win: 'today', now, claudeRoot, routerDb, opencodeDb, agyDir, runningWindowMs: 2 * 3600_000 });
    const byCli = Object.fromEntries(res.rows.map((r) => [r.cli, r]));

    assert.equal(byCli.claude.tokens.in, 200);
    assert.equal(byCli.claude.tokens.out, 55);
    assert.ok(Math.abs((byCli.claude.usd ?? 0) - 0.75) < 1e-9);
    assert.equal(byCli.claude.startedMs, todayFirst);

    assert.equal(byCli.opencode.tokens.in, 100);
    assert.equal(byCli.opencode.tokens.out, 10);
    assert.ok(Math.abs((byCli.opencode.usd ?? 0) - 1.0) < 1e-9);
    assert.equal(byCli.opencode.startedMs, todayFirst);
    assert.deepEqual(byCli.opencode.buckets.map((b) => b[1]), [0.4, 0.6]);

    assert.equal(byCli.agy.tokens.in, 100);
    assert.equal(byCli.agy.startedMs, todayFirst);
    assert.equal(byCli.agy.updatedMs, todayLast);
    assert.ok(byCli.agy.startedMs < byCli.agy.updatedMs);
    assert.deepEqual(byCli.agy.buckets.map((b) => b[2]), [71, 31]);

    const week = await reader.read({ bank, win: '7d', now, claudeRoot, routerDb, opencodeDb, agyDir, runningWindowMs: 2 * 3600_000 });
    const weekByCli = Object.fromEntries(week.rows.map((r) => [r.cli, r]));
    assert.equal(weekByCli.agy.tokens.in, 5100);
    assert.equal(weekByCli.claude.tokens.in, 300);
    assert.ok(Math.abs((weekByCli.opencode.usd ?? 0) - 9.0) < 1e-9);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
