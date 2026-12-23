import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { workerStates, workerFlags, shortenModel } from './worker-state.mjs';

const STOP_ENV = 'BANK_BACKLOG_WORKER_LIST_STOP_PAGES_COUNT';

/** @template T @param {string} n @param {() => Promise<T>} fn @returns {Promise<T>} */
async function withStopPages(n, fn) {
  const prev = process.env[STOP_ENV];
  process.env[STOP_ENV] = n;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env[STOP_ENV];
    else process.env[STOP_ENV] = prev;
  }
}

/** @param {Array<Array<{ id: string, state?: string, ws: string }>>} pages */
function pagedOrca(pages) {
  const listCalls = /** @type {string[][]} */ ([]);
  /** @param {string[]} args */
  const orca = args => {
    if (args[1] === 'worker-list') {
      listCalls.push(args);
      const ci = args.indexOf('--cursor');
      const idx = ci < 0 ? 0 : Number(args[ci + 1]);
      const page = pages[idx] || [];
      return {
        workers: page.map(w => ({ dispatchId: w.id, state: w.state || 'succeeded', liveness: w.state === 'running' ? 'live' : 'exited', workspace: `w::${w.ws}` })),
        nextCursor: idx + 1 < pages.length ? String(idx + 1) : null,
      };
    }
    if (args[1] === 'worker-show') return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-05 04:00:00' } };
    return null;
  };
  return { orca, listCalls };
}

const OTHER = '/repo/.worktrees/OTHER';
const WT99 = '/repo/.worktrees/LBF-99';
const WT98 = '/repo/.worktrees/LBF-98';

test('shortenModel keeps an opencode model name with a #variant intact', () => {
  assert.equal(shortenModel('jet-general/glm-5p3-flash#high'), 'jet-general/glm-5p3-flash#high');
  assert.equal(shortenModel('jet-general/glm-5p3#high'), 'jet-general/glm-5p3#high');
  assert.equal(shortenModel('jet-general/glm-5p3-flash'), 'jet-general/glm-5p3-flash');
  assert.equal(shortenModel('gemini-4-neon-high'), 'neon-high');
});

test('workerStates: paging stops after N consecutive pages with no open-item worker; large N scans everything', async () => {
  const bank = makeBank();
  try {
    const items = [{ id: 'LBF-99', owner: 'LBF-99', checkout: WT99, status: 'running' }];
    const pages = [
      [{ id: 'o1', ws: OTHER }],
      [{ id: 'o2', ws: OTHER }],
      [{ id: 'old-retry', ws: WT99 }],
    ];
    const early = pagedOrca(pages);
    const stopped = await withStopPages('2', () => workerStates('p', { bank, orca: early.orca, items }));
    assert.equal(early.listCalls.length, 2);
    assert.equal(stopped?.get('LBF-99'), undefined);

    const full = pagedOrca(pages);
    const all = await withStopPages('50', () => workerStates('p', { bank, orca: full.orca, items }));
    assert.equal(full.listCalls.length, 3);
    assert.deepEqual(all?.get('LBF-99')?.leads.map((/** @type {any} */ l) => l.dispatchId), ['old-retry']);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: workers of a blocked item do not reset the stop counter', async () => {
  const bank = makeBank();
  try {
    const items = [
      { id: 'LBF-99', owner: 'LBF-99', checkout: WT99, status: 'running' },
      { id: 'LBF-98', owner: 'LBF-98', checkout: WT98, status: 'blocked' },
    ];
    const pages = [
      [{ id: 'b1', ws: WT98 }],
      [{ id: 'b2', ws: WT98 }],
      [{ id: 'r1', ws: WT99 }],
    ];
    const early = pagedOrca(pages);
    const stopped = await withStopPages('2', () => workerStates('p', { bank, orca: early.orca, items }));
    assert.equal(early.listCalls.length, 2);
    assert.equal(stopped?.get('LBF-99'), undefined);
    assert.ok(stopped?.get('LBF-98'));
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: an open-item page resets the counter', async () => {
  const bank = makeBank();
  try {
    const items = [{ id: 'LBF-99', owner: 'LBF-99', checkout: WT99, status: 'review' }];
    const pages = [
      [{ id: 'o1', ws: OTHER }],
      [{ id: 'r1', ws: WT99 }],
      [{ id: 'o2', ws: OTHER }],
      [{ id: 'r2', ws: WT99 }],
    ];
    const run = pagedOrca(pages);
    const map = await withStopPages('2', () => workerStates('p', { bank, orca: run.orca, items }));
    assert.equal(run.listCalls.length, 4);
    assert.deepEqual(map?.get('LBF-99')?.leads.map((/** @type {any} */ l) => l.dispatchId).sort(), ['r1', 'r2']);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: early stop equals a full scan when open-item workers sit in the first pages', async () => {
  const bank = makeBank();
  try {
    const NOW = Date.parse('2026-12-06T00:00:00.000Z');
    const items = [
      { id: 'LBF-99', owner: 'LBF-99', checkout: WT99, status: 'running' },
      { id: 'LBF-98', owner: 'LBF-98', checkout: WT98, status: 'review' },
    ];
    const pages = [
      [{ id: 'a1', state: 'running', ws: WT99 }, { id: 'o1', ws: OTHER }],
      [{ id: 'a2', ws: WT98 }],
      [{ id: 'o2', ws: OTHER }],
      [{ id: 'o3', ws: OTHER }],
      [{ id: 'o4', ws: OTHER }],
      [{ id: 'o5', ws: OTHER }],
    ];
    const early = pagedOrca(pages);
    const full = pagedOrca(pages);
    const a = await withStopPages('2', () => workerStates('p', { bank, orca: early.orca, items, now: NOW }));
    const b = await withStopPages('50', () => workerStates('p', { bank, orca: full.orca, items, now: NOW }));
    assert.ok(early.listCalls.length < full.listCalls.length);
    assert.ok(a?.size);
    assert.deepEqual(a, b);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

function makeBank() {
  const bank = mkdtempSync(join(tmpdir(), 'ws-bank-'));
  mkdirSync(join(bank, 'work', 'p', 'backlog'), { recursive: true });
  mkdirSync(join(bank, 'work', 'p', 'ledger'), { recursive: true });
  return bank;
}

/** @param {string} bank @param {string} proj @param {string} id @param {string} branch @param {string} checkout */
function writeClaim(bank, proj, id, branch, checkout) {
  const dir = join(bank, 'work', proj, 'backlog');
  writeFileSync(join(dir, `${id}.md`), `---\nstatus: running\n---\n# ${id}\n`);
  writeFileSync(join(dir, `${id}.claim`), `${branch}\ncheckout: ${checkout}\nlinked: 2026-12-01T00:00:00.000Z\n`);
}

/** @param {string} bank @param {string} proj @param {string} dispatchId @param {string} role */
function writeDispatchLedger(bank, proj, dispatchId, role) {
  const dir = join(bank, 'work', proj, 'ledger');
  const row = {
    t: '2026-12-01T10:00:00.000Z',
    action: 'dispatch',
    role,
    meta: { dispatch_id: dispatchId },
  };
  writeFileSync(join(dir, '2026-12.jsonl'), JSON.stringify(row) + '\n');
}

test('workerStates: nested worktree joins to outer item, child joins to lead, missing role -> ?', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'item-outer', 'LBF-34', '/repo/.worktrees/LBF-34');
    writeDispatchLedger(bank, 'p', 'd-lead', 'implementer');
    const items = [
      { id: 'item-outer', owner: 'LBF-34', checkout: '/repo/.worktrees/LBF-34', status: 'running' },
    ];
    /** @type {string[]} */
    const showCalls = [];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [
            { dispatchId: 'd-lead', state: 'running', liveness: 'live', workspace: 'ws1::/repo/.worktrees/LBF-34/.worktrees/LBF-34-fix' },
            { dispatchId: 'd-child', state: 'failed', liveness: 'dead', workspace: 'ws1::/repo/.worktrees/LBF-34/.worktrees/LBF-34-fix' },
            { dispatchId: 'd-other', state: 'running', liveness: 'live', workspace: 'ws2::/repo/.worktrees/UNRELATED' },
          ],
        };
      }
      if (args[1] === 'worker-show') {
        const id = args[3];
        showCalls.push(id);
        if (id === 'd-lead') return { dispatch: { depth: 1, creatorDispatchId: null } };
        if (id === 'd-child') return { dispatch: { depth: 2, creatorDispatchId: 'd-lead' } };
      }
      return null;
    };

    const map = await workerStates('p', { bank, orca, items });
    assert.deepEqual(showCalls, ['d-lead', 'd-child', 'd-other']);
    assert.ok(map instanceof Map);
    assert.equal(map.size, 1);
    const summary = map.get('item-outer');
    assert.equal(summary.leads.length, 1);
    assert.equal(summary.leads[0].dispatchId, 'd-lead');
    assert.equal(summary.leads[0].role, 'implementer');
    assert.equal(summary.leads[0].state, 'running');
    assert.equal(summary.leads[0].liveness, 'live');
    assert.equal(summary.leads[0].worktree, '/repo/.worktrees/LBF-34/.worktrees/LBF-34-fix');
    assert.equal(summary.leads[0].red, true);
    assert.equal(summary.leads[0].n, 1);
    assert.equal(summary.leads[0].m, 2);
    assert.deepEqual(
      summary.leads[0].children.map((/** @type {any} */ c) => ({ dispatchId: c.dispatchId, role: c.role, state: c.state, liveness: c.liveness, worktree: c.worktree })),
      [{ dispatchId: 'd-child', role: '?', state: 'failed', liveness: 'dead', worktree: '/repo/.worktrees/LBF-34/.worktrees/LBF-34-fix' }],
    );
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: null orca returns null and workerFlags returns []', async () => {
  const bank = makeBank();
  try {
    const map = await workerStates('p', { bank, orca: () => null, items: [{ id: 'a', owner: 'LBF-1', checkout: '/repo', status: 'running' }] });
    assert.equal(map, null);
    assert.deepEqual(workerFlags(/** @type {any} */ (map), 'running'), []);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: sibling-worktree child attaches to its lead; unknown-creator child ignored', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-36', 'LBF-36', '/repo/.worktrees/LBF-36');
    const items = [{ id: 'LBF-36', owner: 'LBF-36', checkout: '/repo/.worktrees/LBF-36', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [
            { dispatchId: 'd-lead', state: 'running', liveness: 'live', workspace: 'ws1::/repo/.worktrees/LBF-36' },
            { dispatchId: 'd-sib', state: 'running', liveness: 'live', workspace: 'ws1::/repo/.worktrees/LBF-36-impl' },
            { dispatchId: 'd-orphan', state: 'failed', liveness: 'dead', workspace: 'ws2::/repo/.worktrees/ORPHAN' },
          ],
        };
      }
      if (args[1] === 'worker-show') {
        const id = args[3];
        if (id === 'd-lead') return { dispatch: { depth: 1, creatorDispatchId: null } };
        if (id === 'd-sib') return { dispatch: { depth: 2, creatorDispatchId: 'd-lead' } };
        if (id === 'd-orphan') return { dispatch: { depth: 2, creatorDispatchId: 'd-unknown' } };
      }
      return null;
    };

    const map = await workerStates('p', { bank, orca, items });
    assert.ok(map instanceof Map);
    const summary = map.get('LBF-36');
    assert.equal(summary.leads.length, 1);
    assert.deepEqual(
      summary.leads[0].children.map((/** @type {any} */ c) => ({ dispatchId: c.dispatchId, role: c.role, state: c.state, liveness: c.liveness, worktree: c.worktree })),
      [{ dispatchId: 'd-sib', role: '?', state: 'running', liveness: 'live', worktree: '/repo/.worktrees/LBF-36-impl' }],
    );
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: Orca up + running item with no workers -> no live worker', async () => {
  const bank = makeBank();
  try {
    const map = await workerStates('p', {
      bank,
      orca: args => (args[1] === 'worker-list' ? { workers: [] } : null),
      items: [{ id: 'item-1', owner: 'LBF-1', checkout: '/repo/.worktrees/LBF-1', status: 'running' }],
    });
    assert.ok(map instanceof Map);
    assert.equal(map.size, 0);
    assert.deepEqual(workerFlags(map.get('item-1') ?? { leads: [] }, 'running'), ['no live worker']);
    assert.deepEqual(workerFlags({ leads: [] }, 'ready'), []);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerFlags: fires lead stopped, N worker dead, no live worker only for running status', () => {
  assert.deepEqual(workerFlags(undefined, 'running'), []);

  const stoppedLead = {
    leads: [{ dispatchId: 'l1', role: 'implementer', state: 'stopped', liveness: 'live', worktree: '/w', children: [] }],
  };
  assert.deepEqual(workerFlags(stoppedLead, 'running'), ['lead stopped']);
  assert.deepEqual(workerFlags(stoppedLead, 'review'), []);

  const deadChildren = {
    leads: [{
      dispatchId: 'l1', role: 'implementer', state: 'running', liveness: 'live', worktree: '/w',
      children: [
        { dispatchId: 'c1', role: '?', state: 'failed', liveness: 'dead', worktree: '/w' },
        { dispatchId: 'c2', role: '?', state: 'stopped', liveness: 'dead', worktree: '/w' },
        { dispatchId: 'c3', role: '?', state: 'running', liveness: 'live', worktree: '/w' },
      ],
    }],
  };
  assert.deepEqual(workerFlags(deadChildren, 'running'), ['2 worker dead']);

  const noLive = {
    leads: [{
      dispatchId: 'l1', role: 'implementer', state: 'running', liveness: 'idle', worktree: '/w',
      children: [{ dispatchId: 'c1', role: '?', state: 'succeeded', liveness: 'dead', worktree: '/w' }],
    }],
  };
  assert.deepEqual(workerFlags(noLive, 'running'), ['no live worker']);

  const allBad = {
    leads: [{
      dispatchId: 'l1', role: 'implementer', state: 'failed', liveness: 'dead', worktree: '/w',
      children: [{ dispatchId: 'c1', role: '?', state: 'stopped', liveness: 'dead', worktree: '/w' }],
    }],
  };
  assert.deepEqual(workerFlags(allBad, 'running'), ['lead stopped', '1 worker dead', 'no live worker']);
});

test('workerStates: terminal worker-show results are cached, live ones are re-read', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'item-1', 'LBF-1', '/repo/.worktrees/LBF-1');
    const items = [{ id: 'item-1', owner: 'LBF-1', checkout: '/repo/.worktrees/LBF-1', status: 'running' }];
    /** @type {Record<string, number>} */
    const counts = { term: 0, live: 0 };
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [
            { dispatchId: 'term', state: 'stopped', liveness: 'dead', workspace: 'w::/repo/.worktrees/LBF-1' },
            { dispatchId: 'live', state: 'running', liveness: 'live', workspace: 'w::/repo/.worktrees/LBF-1' },
          ],
        };
      }
      if (args[1] === 'worker-show') {
        const id = args[3];
        counts[id]++;
        return {
          dispatch: { depth: 1, creatorDispatchId: null, runId: 'r', taskId: 't' },
          worker: { startOptions: { launch: { effective: { agent: 'claude', model: 'opus' } } } },
        };
      }
      if (args[1] === 'task-list') return { tasks: [{ id: 't', spec: 'act as prompts/agents/implementer.md' }] };
      return null;
    };

    await workerStates('p', { bank, orca, items });
    await workerStates('p', { bank, orca, items });
    assert.equal(counts.term, 1);
    assert.equal(counts.live, 2);
    assert.ok(existsSync(join(bank, '.cache', '.gitignore')));
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: orders rows by dispatch time, nests retries under original, and populates cli, model, timing, n/m, red', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-85', 'LBF-85', '/repo/.worktrees/LBF-85');
    const ledgerRows = [
      { t: '2026-12-05T05:00:00.000Z', action: 'dispatch', role: 'lead', cli: 'claude', meta: { dispatch_id: 'd-lead', target_cli: 'claude', model: 'role-lead' } },
      { t: '2026-12-05T05:02:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', meta: { dispatch_id: 'd-impl1', target_cli: 'agy', model: 'gemini-4-hydrogen-medium' } },
      { t: '2026-12-05T05:05:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', meta: { dispatch_id: 'd-retry', target_cli: 'agy', model: 'gemini-4-hydrogen-medium' } },
      { t: '2026-12-05T05:10:00.000Z', action: 'dispatch', role: 'reviewer', cli: 'claude', meta: { dispatch_id: 'd-rev', target_cli: 'agy', model: 'gemini-4-neon-medium' } },
    ];
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), ledgerRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const items = [{ id: 'LBF-85', owner: 'LBF-85', checkout: '/repo/.worktrees/LBF-85', status: 'running' }];
    const now = Date.parse('2026-12-05T05:22:00.000Z');
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [
            { dispatchId: 'd-rev', state: 'running', liveness: 'live', workspace: 'w::/repo/.worktrees/LBF-85' },
            { dispatchId: 'd-retry', state: 'succeeded', liveness: 'dead', workspace: 'w::/repo/.worktrees/LBF-85' },
            { dispatchId: 'd-lead', state: 'ready', liveness: 'live', workspace: 'w::/repo/.worktrees/LBF-85' },
            { dispatchId: 'd-impl1', state: 'failed', liveness: 'dead', workspace: 'w::/repo/.worktrees/LBF-85' },
          ],
        };
      }
      if (args[1] === 'worker-show') {
        const id = args[3];
        if (id === 'd-lead') return { dispatch: { depth: 1, creatorDispatchId: null, retryOfDispatchId: null, dispatchedAt: '2026-12-05 05:00:00', completedAt: null } };
        if (id === 'd-impl1') return { dispatch: { depth: 2, creatorDispatchId: 'd-lead', retryOfDispatchId: null, dispatchedAt: '2026-12-05 05:02:00', completedAt: '2026-12-05 05:04:00' } };
        if (id === 'd-retry') return { dispatch: { depth: 2, creatorDispatchId: 'd-lead', retryOfDispatchId: 'd-impl1', dispatchedAt: '2026-12-05 05:05:00', completedAt: '2026-12-05 05:09:00' } };
        if (id === 'd-rev') return { dispatch: { depth: 2, creatorDispatchId: 'd-lead', retryOfDispatchId: null, dispatchedAt: '2026-12-05 05:10:00', completedAt: null } };
      }
      return null;
    };

    const map = await workerStates('p', { bank, orca, items, now });
    assert.ok(map instanceof Map);
    const lead = /** @type {any} */ (map.get('LBF-85')?.leads[0]);
    assert.equal(lead.cli, 'claude');
    assert.equal(lead.role, 'lead');
    assert.equal(lead.red, true);
    assert.equal(lead.n, 3);
    assert.equal(lead.m, 4);
    assert.equal(lead.liveMs, 22 * 60_000);
    assert.deepEqual(
      lead.rows.map((/** @type {any} */ r) => ({
        num: r.num,
        id: r.dispatchId,
        cli: r.cli,
        role: r.role,
        state: r.state,
        model: r.model,
        modelShort: r.modelShort,
        startedAt: r.startedAt,
        runMs: r.runMs,
        isRetry: Boolean(r.isRetry),
        retryOf: r.retryOfDispatchId ?? null,
      })),
      [
        { num: '1.', id: 'd-lead', cli: 'claude', role: 'lead', state: 'ready', model: 'role-lead', modelShort: 'role-lead', startedAt: '2026-12-05T05:00:00.000Z', runMs: 22 * 60_000, isRetry: false, retryOf: null },
        { num: '2.', id: 'd-impl1', cli: 'agy', role: 'implementer', state: 'failed', model: 'gemini-4-hydrogen-medium', modelShort: 'hydrogen-med', startedAt: '2026-12-05T05:02:00.000Z', runMs: 2 * 60_000, isRetry: false, retryOf: null },
        { num: '2b', id: 'd-retry', cli: 'agy', role: 'implementer', state: 'succeeded', model: 'gemini-4-hydrogen-medium', modelShort: 'hydrogen-med', startedAt: '2026-12-05T05:05:00.000Z', runMs: 4 * 60_000, isRetry: true, retryOf: 'd-impl1' },
        { num: '3.', id: 'd-rev', cli: 'agy', role: 'reviewer', state: 'running', model: 'gemini-4-neon-medium', modelShort: 'neon-med', startedAt: '2026-12-05T05:10:00.000Z', runMs: 12 * 60_000, isRetry: false, retryOf: null },
      ],
    );
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: followUpOf chain folds into one row with followUps count at lead and child depth, keeping root identity and latest state', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-84', 'LBF-84', '/repo/.worktrees/LBF-84');
    const ledgerRows = [
      { t: '2026-12-05T05:00:00.000Z', action: 'dispatch', role: 'lead', cli: 'claude', meta: { dispatch_id: 'd-lead', target_cli: 'claude', model: 'role-lead' } },
      { t: '2026-12-05T05:21:00.000Z', action: 'dispatch', role: 'implementer', cli: 'agy', meta: { dispatch_id: 'd-child2', target_cli: 'agy', model: 'gemini-4-hydrogen-medium' } },
    ];
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), ledgerRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const items = [{ id: 'LBF-84', owner: 'LBF-84', checkout: '/repo/.worktrees/LBF-84', status: 'running' }];
    const ws = 'w::/repo/.worktrees/LBF-84';
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: ['d-child2-fu1', 'd-child2', 'd-fu2', 'd-fu1', 'd-lead'].map(id => ({
            dispatchId: id,
            state: id === 'd-fu2' ? 'running' : 'succeeded',
            liveness: id === 'd-fu2' ? 'live' : 'exited',
            workspace: ws,
          })),
        };
      }
      if (args[1] === 'worker-show') {
        const d = {
          'd-lead': { depth: 1, creatorDispatchId: null, followUpOf: null, dispatchedAt: '2026-12-05 05:00:00', completedAt: '2026-12-05 05:05:00' },
          'd-fu1': { depth: 1, creatorDispatchId: null, followUpOf: 'd-lead', dispatchedAt: '2026-12-05 05:10:00', completedAt: '2026-12-05 05:15:00' },
          'd-fu2': { depth: 1, creatorDispatchId: null, followUpOf: 'd-fu1', dispatchedAt: '2026-12-05 05:20:00', completedAt: null },
          'd-child2': { depth: 2, creatorDispatchId: 'd-fu2', followUpOf: null, dispatchedAt: '2026-12-05 05:21:00', completedAt: '2026-12-05 05:23:00' },
          'd-child2-fu1': { depth: 2, creatorDispatchId: 'd-fu2', followUpOf: 'd-child2', dispatchedAt: '2026-12-05 05:24:00', completedAt: '2026-12-05 05:26:00' },
        }[args[3]];
        return d ? { dispatch: d } : null;
      }
      return null;
    };
    const summary = (await workerStates('p', { bank, orca, items, now: Date.parse('2026-12-05T05:30:00.000Z') }))?.get('LBF-84');
    assert.equal(summary.leads.length, 1);
    const lead = summary.leads[0];
    assert.equal(lead.dispatchId, 'd-lead');
    assert.equal(lead.state, 'running');
    assert.equal(lead.liveness, 'live');
    assert.equal(lead.followUps, 2);
    assert.equal(lead.n, 2);
    assert.equal(lead.m, 2);
    assert.deepEqual(
      lead.rows.map((/** @type {any} */ r) => ({ num: r.num, id: r.dispatchId, role: r.role, cli: r.cli, state: r.state, followUps: r.followUps, isRetry: Boolean(r.isRetry) })),
      [
        { num: '1.', id: 'd-lead', role: 'lead', cli: 'claude', state: 'running', followUps: 2, isRetry: false },
        { num: '2.', id: 'd-child2', role: 'implementer', cli: 'agy', state: 'succeeded', followUps: 1, isRetry: false },
      ],
    );
    assert.equal(lead.rows[1].runMs, 5 * 60_000);
    assert.equal(lead.liveMs, 30 * 60_000);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: follows nextCursor pages so a lead past the first 100 rows still appears', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-99', 'LBF-99', '/repo/.worktrees/LBF-99');
    writeDispatchLedger(bank, 'p', 'd-lead-p2', 'lead');
    const items = [{ id: 'LBF-99', owner: 'LBF-99', checkout: '/repo/.worktrees/LBF-99', status: 'running' }];
    const page1Workers = Array.from({ length: 100 }, (_, i) => ({
      dispatchId: `d-other-${i}`,
      state: 'succeeded',
      liveness: 'exited',
      workspace: 'w::/repo/.worktrees/OTHER',
    }));
    /** @type {string[][]} */
    const listCalls = [];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        listCalls.push(args);
        const curIdx = args.indexOf('--cursor');
        if (curIdx < 0) return { workers: page1Workers, nextCursor: 'cur-page-2' };
        if (args[curIdx + 1] === 'cur-page-2') {
          return {
            workers: [
              { dispatchId: 'd-lead-p2', state: 'running', liveness: 'live', workspace: 'w::/repo/.worktrees/LBF-99' },
              { dispatchId: 'd-child-p2', state: 'succeeded', liveness: 'exited', workspace: 'w::/repo/.worktrees/LBF-99' },
            ],
            nextCursor: null,
          };
        }
        return { workers: [] };
      }
      if (args[1] === 'worker-show') {
        const id = args[3];
        if (id === 'd-lead-p2') return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-05 05:00:00' } };
        if (id === 'd-child-p2') return { dispatch: { depth: 2, creatorDispatchId: 'd-lead-p2', dispatchedAt: '2026-12-05 05:02:00' } };
        return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-05 04:00:00' } };
      }
      return null;
    };

    const map = await workerStates('p', { bank, orca, items });
    assert.equal(listCalls.length, 2);
    assert.deepEqual(listCalls[1], ['orchestration', 'worker-list', '--cursor', 'cur-page-2']);
    const summary = map?.get('LBF-99');
    assert.ok(summary, 'lead on page 2 is found');
    assert.equal(summary.leads.length, 1);
    assert.equal(summary.leads[0].dispatchId, 'd-lead-p2');
    assert.deepEqual(summary.leads[0].rows.map((/** @type {any} */ r) => r.dispatchId), ['d-lead-p2', 'd-child-p2']);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: 3-level tree numbers 1., 2., 2.1, 2.1.1, 2.2, 3. and separate depth-1 reviewer gets its own box starting at 1.', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-113', 'LBF-113', '/repo/.worktrees/LBF-113');
    const items = [{ id: 'LBF-113', owner: 'LBF-113', checkout: '/repo/.worktrees/LBF-113', status: 'review' }];
    const ws = 'w::/repo/.worktrees/LBF-113';
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: ['d-rev-box', 'd-grandchild2', 'd-great', 'd-grandchild1', 'd-child2', 'd-child1', 'd-lead'].map(id => ({
            dispatchId: id,
            state: id === 'd-rev-box' ? 'running' : 'succeeded',
            liveness: id === 'd-rev-box' ? 'live' : 'exited',
            workspace: ws,
          })),
        };
      }
      if (args[1] === 'worker-show') {
        const d = {
          'd-lead': { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-05 05:00:00' },
          'd-child1': { depth: 2, creatorDispatchId: 'd-lead', dispatchedAt: '2026-12-05 05:01:00' },
          'd-grandchild1': { depth: 3, creatorDispatchId: 'd-child1', dispatchedAt: '2026-12-05 05:02:00' },
          'd-great': { depth: 4, creatorDispatchId: 'd-grandchild1', dispatchedAt: '2026-12-05 05:03:00' },
          'd-grandchild2': { depth: 3, creatorDispatchId: 'd-child1', dispatchedAt: '2026-12-05 05:04:00' },
          'd-child2': { depth: 2, creatorDispatchId: 'd-lead', dispatchedAt: '2026-12-05 05:05:00' },
          'd-rev-box': { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-05 05:10:00' },
        }[args[3]];
        return d ? { dispatch: d } : null;
      }
      return null;
    };

    const summary = (await workerStates('p', { bank, orca, items }))?.get('LBF-113');
    assert.equal(summary.leads.length, 2);
    const leadBox = summary.leads.find((/** @type {any} */ l) => l.dispatchId === 'd-lead');
    const revBox = summary.leads.find((/** @type {any} */ l) => l.dispatchId === 'd-rev-box');
    assert.deepEqual(
      leadBox.rows.map((/** @type {any} */ r) => [r.num, r.dispatchId]),
      [
        ['1.', 'd-lead'],
        ['2.', 'd-child1'],
        ['2.1', 'd-grandchild1'],
        ['2.1.1', 'd-great'],
        ['2.2', 'd-grandchild2'],
        ['3.', 'd-child2'],
      ],
    );
    assert.deepEqual(
      revBox.rows.map((/** @type {any} */ r) => [r.num, r.dispatchId]),
      [['1.', 'd-rev-box']],
    );
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: succeeded review lead with no live workers is not red', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-113', 'LBF-113', '/repo/.worktrees/LBF-113');
    const items = [{ id: 'LBF-113', owner: 'LBF-113', checkout: '/repo/.worktrees/LBF-113', status: 'review' }];
    const ws = 'w::/repo/.worktrees/LBF-113';
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [
            { dispatchId: 'd-lead', state: 'succeeded', liveness: 'exited', workspace: ws },
            { dispatchId: 'd-child', state: 'succeeded', liveness: 'exited', workspace: ws },
          ],
        };
      }
      if (args[1] === 'worker-show') {
        const d = {
          'd-lead': { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-05 05:00:00' },
          'd-child': { depth: 2, creatorDispatchId: 'd-lead', dispatchedAt: '2026-12-05 05:01:00' },
        }[args[3]];
        return d ? { dispatch: d } : null;
      }
      return null;
    };

    const summary = (await workerStates('p', { bank, orca, items }))?.get('LBF-113');
    assert.equal(summary.leads.length, 1);
    assert.equal(summary.leads[0].red, false);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: orphan subagent dispatch with terminal parent lead renders stopped, not live', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-112', 'LBF-112', '/repo/.worktrees/LBF-112');
    const ledgerRows = [
      { t: '2026-12-06T10:00:00.000Z', action: 'dispatch', role: 'lead', cli: 'claude', session: 'ses-parent-1', meta: { dispatch_id: 'd-lead', target_cli: 'claude', terminal: 'term_lead_1', model: 'role-lead' } },
      { t: '2026-12-06T10:01:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', session: 'ses-parent-1', actor: 'term_lead_1', meta: { via: 'subagent', child_session: 'child-orphan-1', dispatch_id: null, model: 'sonnet' } },
    ];
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), ledgerRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const items = [{ id: 'LBF-112', owner: 'LBF-112', checkout: '/repo/.worktrees/LBF-112', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return { workers: [{ dispatchId: 'd-lead', state: 'stopped', liveness: 'exited', workspace: 'w::/repo/.worktrees/LBF-112' }] };
      }
      if (args[1] === 'worker-show') {
        return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-06 10:00:00', completedAt: '2026-12-06 10:05:00' } };
      }
      return null;
    };

    const summary = (await workerStates('p', { bank, orca, items, now: Date.parse('2026-12-06T10:10:00.000Z') }))?.get('LBF-112');
    assert.ok(summary);
    assert.equal(summary.leads.length, 1);
    const sub = summary.leads[0].rows.find((/** @type {any} */ r) => r.isSubagent);
    assert.ok(sub);
    assert.equal(sub.state, 'stopped');
    assert.equal(sub.liveness, 'dead');
    assert.equal(sub.runMs, null);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: lead with 1 depth-2 Orca worker, 1 implementer subagent and 1 Explore subagent numbers all rows in one flat sequence', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-112', 'LBF-112', '/repo/.worktrees/LBF-112');
    const ledgerRows = [
      { t: '2026-12-06T10:00:00.000Z', action: 'dispatch', role: 'lead', cli: 'claude', session: 'ses-lead-1', meta: { dispatch_id: 'd-lead', target_cli: 'claude', terminal: 'term_lead_1', model: 'role-lead' } },
      { t: '2026-12-06T10:01:00.000Z', action: 'dispatch', role: 'reviewer', cli: 'claude', session: 'ses-lead-1', meta: { dispatch_id: 'd-orca-2', target_cli: 'agy', model: 'gemini-4-neon-medium' } },
      { t: '2026-12-06T10:02:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', session: 'ses-lead-1', actor: 'term_lead_1', meta: { via: 'subagent', child_session: 'sub-1', dispatch_id: null, model: 'sonnet' } },
      { t: '2026-12-06T10:03:00.000Z', action: 'unit:done', role: 'implementer', cli: 'claude', session: 'ses-lead-1', actor: 'term_lead_1', meta: { via: 'subagent', child_session: 'sub-1', dispatch_id: null, status: 'stopped' } },
      { t: '2026-12-06T10:04:00.000Z', action: 'dispatch', role: 'explore', cli: 'claude', session: 'ses-lead-1', actor: 'term_lead_1', meta: { via: 'subagent', child_session: 'sub-2', dispatch_id: null, model: 'haiku' } },
    ];
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), ledgerRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const items = [{ id: 'LBF-112', owner: 'LBF-112', checkout: '/repo/.worktrees/LBF-112', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [
            { dispatchId: 'd-lead', state: 'running', liveness: 'live', workspace: 'w::/repo/.worktrees/LBF-112' },
            { dispatchId: 'd-orca-2', state: 'succeeded', liveness: 'exited', workspace: 'w::/repo/.worktrees/LBF-112' },
          ],
        };
      }
      if (args[1] === 'worker-show') {
        if (args[3] === 'd-lead') return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-06 10:00:00' } };
        if (args[3] === 'd-orca-2') return { dispatch: { depth: 2, creatorDispatchId: 'd-lead', dispatchedAt: '2026-12-06 10:01:00', completedAt: '2026-12-06 10:01:30' } };
      }
      return null;
    };

    const summary = (await workerStates('p', { bank, orca, items, now: Date.parse('2026-12-06T10:05:00.000Z') }))?.get('LBF-112');
    assert.ok(summary);
    const lead = summary.leads[0];
    assert.equal(lead.children.length, 3);
    assert.equal(lead.rows.length, 4);
    assert.deepEqual(
      lead.rows.map((/** @type {any} */ r) => ({ num: r.num, role: r.role, state: r.state, isSubagent: Boolean(r.isSubagent) })),
      [
        { num: '1.', role: 'lead', state: 'running', isSubagent: false },
        { num: '2.', role: 'reviewer', state: 'succeeded', isSubagent: false },
        { num: '3.', role: 'implementer', state: 'succeeded', isSubagent: true },
        { num: '4.', role: 'explore', state: 'running', isSubagent: true },
      ],
    );
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: distinct dispatcher session is not joined to lead; failed done renders failed; missing lead drops subagent; concurrent subagent not closed by legacy fallback; enriched dispatch supersedes SubagentStart', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-112', 'LBF-112', '/repo/.worktrees/LBF-112');
    const ledgerRows = [
      { t: '2026-12-06T10:00:00.000Z', action: 'dispatch', role: 'lead', cli: 'claude', session: 'ses-dispatcher', actor: 'term_dispatcher', meta: { dispatch_id: 'd-lead', target_cli: 'claude', terminal: 'term_lead_own', model: 'role-lead' } },
      { t: '2026-12-06T10:00:30.000Z', action: 'dispatch', role: 'explore', cli: 'claude', session: 'ses-dispatcher', actor: 'term_dispatcher', meta: { via: 'subagent', child_session: 'sub-disp-1', dispatch_id: null, model: 'haiku' } },
      { t: '2026-12-06T10:00:45.000Z', action: 'dispatch', role: 'researcher', cli: 'claude', session: 'ses-missing', actor: 'term_missing_lead', meta: { via: 'subagent', child_session: 'sub-missing-1', dispatch_id: null, model: 'haiku' } },
      { t: '2026-12-06T10:01:00.000Z', action: 'dispatch', role: 'subagent', cli: 'claude', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-1', dispatch_id: null, model: null } },
      { t: '2026-12-06T10:01:05.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-1', dispatch_id: null, model: 'sonnet' } },
      { t: '2026-12-06T10:02:00.000Z', action: 'unit:done', role: 'implementer', cli: 'claude', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-1', dispatch_id: null, status: 'failed' } },
      { t: '2026-12-06T10:03:00.000Z', action: 'dispatch', role: 'reviewer', cli: 'claude', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-2', dispatch_id: null, model: 'opus' } },
      { t: '2026-12-06T10:03:30.000Z', action: 'unit:done', role: '?', cli: 'claude', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: null, dispatch_id: null, status: 'stopped' } },
    ];
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), ledgerRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const items = [{ id: 'LBF-112', owner: 'LBF-112', checkout: '/repo/.worktrees/LBF-112', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [{ dispatchId: 'd-lead', state: 'running', liveness: 'live', terminal: 'term_lead_own', workspace: 'w::/repo/.worktrees/LBF-112' }],
        };
      }
      if (args[1] === 'worker-show') {
        return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-06 10:00:00' } };
      }
      return null;
    };

    const summary = (await workerStates('p', { bank, orca, items, now: Date.parse('2026-12-06T10:05:00.000Z') }))?.get('LBF-112');
    assert.ok(summary);
    const lead = summary.leads[0];
    assert.deepEqual(
      lead.rows.map((/** @type {any} */ r) => ({ num: r.num, role: r.role, model: r.model, state: r.state, isSubagent: Boolean(r.isSubagent) })),
      [
        { num: '1.', role: 'lead', model: 'role-lead', state: 'running', isSubagent: false },
        { num: '2.', role: 'implementer', model: 'sonnet', state: 'failed', isSubagent: true },
        { num: '3.', role: 'reviewer', model: 'opus', state: 'running', isSubagent: true },
      ],
    );
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: enriched subagent dispatch preserves SubagentStart timestamp', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-112', 'LBF-112', '/repo/.worktrees/LBF-112');
    const t0 = '2026-12-06T10:01:00.000Z';
    const t2 = '2026-12-06T10:01:45.000Z';
    const t1 = '2026-12-06T10:01:46.000Z';
    const ledgerRows = [
      { t: '2026-12-06T10:00:00.000Z', action: 'dispatch', role: 'lead', cli: 'claude', session: 'ses-dispatcher', actor: 'term_dispatcher', meta: { dispatch_id: 'd-lead', target_cli: 'claude', terminal: 'term_lead_own', model: 'role-lead' } },
      { t: t0, action: 'dispatch', role: 'subagent', cli: 'claude', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-sync', dispatch_id: null, model: null } },
      { t: t2, action: 'unit:done', role: 'implementer', cli: 'claude', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-sync', dispatch_id: null, status: 'stopped' } },
      { t: t1, action: 'dispatch', role: 'implementer', cli: 'claude', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-sync', dispatch_id: null, model: 'sonnet' } },
    ];
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), ledgerRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const items = [{ id: 'LBF-112', owner: 'LBF-112', checkout: '/repo/.worktrees/LBF-112', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [{ dispatchId: 'd-lead', state: 'running', liveness: 'live', terminal: 'term_lead_own', workspace: 'w::/repo/.worktrees/LBF-112' }],
        };
      }
      if (args[1] === 'worker-show') {
        return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-06 10:00:00' } };
      }
      return null;
    };

    const summary = (await workerStates('p', { bank, orca, items, now: Date.parse('2026-12-06T10:05:00.000Z') }))?.get('LBF-112');
    assert.ok(summary);
    const subRow = summary.leads[0].rows.find((/** @type {any} */ r) => r.isSubagent);
    assert.ok(subRow);
    assert.equal(subRow.startedAt, t0);
    assert.equal(subRow.runMs, Date.parse(t2) - Date.parse(t0));
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: a resumed subagent row (second dispatch, same child session, null model, generic role) keeps the earlier row model and specific role', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-112', 'LBF-112', '/repo/.worktrees/LBF-112');
    const ledgerRows = [
      { t: '2026-12-06T10:00:00.000Z', action: 'dispatch', role: 'lead', cli: 'claude', session: 'ses-dispatcher', actor: 'term_dispatcher', meta: { dispatch_id: 'd-lead', target_cli: 'claude', terminal: 'term_lead_own', model: 'role-lead' } },
      { t: '2026-12-06T10:01:00.000Z', action: 'dispatch', role: 'implementer', cli: 'opencode', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-resume-1', dispatch_id: null, model: 'jet-general/glm-5p3-flash' } },
      { t: '2026-12-06T10:02:00.000Z', action: 'dispatch', role: 'poteto-agent', cli: 'opencode', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-resume-1', dispatch_id: null, model: null } },
    ];
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), ledgerRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const items = [{ id: 'LBF-112', owner: 'LBF-112', checkout: '/repo/.worktrees/LBF-112', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [{ dispatchId: 'd-lead', state: 'running', liveness: 'live', terminal: 'term_lead_own', workspace: 'w::/repo/.worktrees/LBF-112' }],
        };
      }
      if (args[1] === 'worker-show') {
        return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-06 10:00:00' } };
      }
      return null;
    };

    const summary = (await workerStates('p', { bank, orca, items, now: Date.parse('2026-12-06T10:05:00.000Z') }))?.get('LBF-112');
    assert.ok(summary);
    const subRow = summary.leads[0].rows.find((/** @type {any} */ r) => r.isSubagent);
    assert.ok(subRow);
    assert.equal(subRow.role, 'implementer');
    assert.equal(subRow.model, 'jet-general/glm-5p3-flash');
    assert.equal(subRow.startedAt, '2026-12-06T10:01:00.000Z');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: a resumed subagent row that names a model or a specific role wins over the earlier generic row', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-112', 'LBF-112', '/repo/.worktrees/LBF-112');
    const ledgerRows = [
      { t: '2026-12-06T10:00:00.000Z', action: 'dispatch', role: 'lead', cli: 'claude', session: 'ses-dispatcher', actor: 'term_dispatcher', meta: { dispatch_id: 'd-lead', target_cli: 'claude', terminal: 'term_lead_own', model: 'role-lead' } },
      { t: '2026-12-06T10:01:00.000Z', action: 'dispatch', role: 'subagent', cli: 'opencode', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-resume-2', dispatch_id: null, model: null } },
      { t: '2026-12-06T10:02:00.000Z', action: 'dispatch', role: 'implementer', cli: 'opencode', session: 'ses-lead-own', actor: 'term_lead_own', meta: { via: 'subagent', child_session: 'sub-resume-2', dispatch_id: null, model: 'sonnet' } },
    ];
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), ledgerRows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const items = [{ id: 'LBF-112', owner: 'LBF-112', checkout: '/repo/.worktrees/LBF-112', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return {
          workers: [{ dispatchId: 'd-lead', state: 'running', liveness: 'live', terminal: 'term_lead_own', workspace: 'w::/repo/.worktrees/LBF-112' }],
        };
      }
      if (args[1] === 'worker-show') {
        return { dispatch: { depth: 1, creatorDispatchId: null, dispatchedAt: '2026-12-06 10:00:00' } };
      }
      return null;
    };

    const summary = (await workerStates('p', { bank, orca, items, now: Date.parse('2026-12-06T10:05:00.000Z') }))?.get('LBF-112');
    assert.ok(summary);
    const subRow = summary.leads[0].rows.find((/** @type {any} */ r) => r.isSubagent);
    assert.ok(subRow);
    assert.equal(subRow.role, 'implementer');
    assert.equal(subRow.model, 'sonnet');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: a failed launch recorded in the ledger shows its cli, role and model, with no retry', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'item-fail', 'LBF-99', '/repo/.worktrees/LBF-99');
    const row = {
      t: '2026-12-01T10:00:00.000Z',
      action: 'dispatch',
      cli: 'agy',
      role: 'implementer',
      meta: { via: 'orca', target_cli: 'agy', model: 'gemini-4-neon-high', dispatch_id: 'd-failed', failed: true, failed_stage: 'terminal_create', last_error: 'account changed' },
    };
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), JSON.stringify(row) + '\n');
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return { workers: [{ dispatchId: 'd-failed', state: 'failed', liveness: 'unverifiable', workspace: 'ws1::/repo/.worktrees/LBF-99' }] };
      }
      if (args[1] === 'worker-show') return { dispatch: { depth: 1, creatorDispatchId: null } };
      return null;
    };
    const map = await workerStates('p', { bank, orca, items: [{ id: 'item-fail', owner: 'LBF-99', checkout: '/repo/.worktrees/LBF-99', status: 'running' }] });
    assert.ok(map);
    const lead = map.get('item-fail').leads[0];
    assert.equal(lead.dispatchId, 'd-failed');
    assert.equal(lead.state, 'failed');
    assert.equal(lead.cli, 'agy');
    assert.equal(lead.role, 'implementer');
    assert.equal(lead.model, 'gemini-4-neon-high');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: cli and role come from Orca for a worker with no dispatch ledger row', async () => {
  const bank = makeBank();
  try {
    const items = [{ id: 'item-wrap', owner: 'LBF-77', checkout: '/repo/.worktrees/LBF-77', status: 'running' }];
    const spec = 'Read /r/worker.md\nRead /r/.worktrees/LBF-77/prompts/agents/reviewer.md and act as that role.';
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return { workers: [{ dispatchId: 'd-wrap', state: 'stopped', liveness: 'exited', workspace: 'ws::/repo/.worktrees/LBF-77' }] };
      }
      if (args[1] === 'worker-show') {
        return {
          dispatch: { depth: 1, creatorDispatchId: null, runId: 'run-1', taskId: 'task-1' },
          worker: { startOptions: { launch: { effective: { agent: 'claude', model: 'opus' } } } },
        };
      }
      if (args[1] === 'task-list') return { tasks: [{ id: 'task-1', spec }, { id: 'task-2', spec: 'no role here' }] };
      return null;
    };
    const map = await workerStates('p', { bank, orca, items });
    assert.ok(map);
    const lead = map.get('item-wrap').leads[0];
    assert.equal(lead.cli, 'claude');
    assert.equal(lead.role, 'reviewer');
    assert.equal(lead.model, 'opus');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

/** @param {string} spec @param {{ calls: string[] }} rec @param {string} [taskId] */
function wrapperOrca(spec, rec, taskId = 'task-x') {
  /** @param {string[]} args */
  return args => {
    rec.calls.push(args[1]);
    if (args[1] === 'worker-list') {
      return { workers: [{ dispatchId: 'd-w', state: 'stopped', liveness: 'exited', workspace: 'ws::/repo/.worktrees/LBF-78' }] };
    }
    if (args[1] === 'worker-show') {
      return {
        dispatch: { depth: 1, creatorDispatchId: null, runId: 'run-x', taskId },
        worker: { startOptions: { launch: { effective: { agent: 'claude', model: 'opus' } } } },
      };
    }
    if (args[1] === 'task-list') return { tasks: [{ id: taskId, spec }] };
    return null;
  };
}

const ITEMS_78 = [{ id: 'item-78', owner: 'LBF-78', checkout: '/repo/.worktrees/LBF-78', status: 'running' }];

test('workerStates: a ledger dispatch row with ? role or cli falls back to Orca; a known ledger value wins', async () => {
  for (const [row, want] of [
    [{ role: '?', cli: '?', meta: { dispatch_id: 'd-w', target_cli: '?' } }, { cli: 'claude', role: 'researcher' }],
    [{ role: 'implementer', cli: 'agy', meta: { dispatch_id: 'd-w', target_cli: 'agy' } }, { cli: 'agy', role: 'implementer' }],
  ]) {
    const bank = makeBank();
    try {
      writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), JSON.stringify({ t: '2026-12-05T05:00:00.000Z', action: 'dispatch', ...row }) + '\n');
      const map = await workerStates('p', { bank, orca: wrapperOrca('Read /r/prompts/agents/researcher.md', { calls: [] }), items: ITEMS_78 });
      assert.ok(map);
      const lead = map.get('item-78').leads[0];
      assert.deepEqual({ cli: lead.cli, role: lead.role }, want);
    } finally {
      rmSync(bank, { recursive: true, force: true });
    }
  }
});

test('workerStates: a terminal worker whose spec names no role stays ? and is cached after one lookup', async () => {
  const bank = makeBank();
  try {
    const rec = { calls: /** @type {string[]} */ ([]) };
    const orca = wrapperOrca('do the thing, no role named', rec, 'task-norole');
    const first = await workerStates('p', { bank, orca, items: ITEMS_78 });
    assert.ok(first);
    assert.equal(first.get('item-78').leads[0].role, '?');
    await workerStates('p', { bank, orca, items: ITEMS_78 });
    assert.equal(rec.calls.filter(c => c === 'worker-show').length, 1);
    assert.equal(rec.calls.filter(c => c === 'task-list').length, 1);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: a live lead ages from Orca projection progress, never from terminal redraws', async () => {
  const now = 1_765_000_900_000;
  const redrawAt = now - 5_000;
  const observedAt = now - 30 * 60_000;
  const modelSince = now - 10 * 60_000;
  const bgSince = now - 40 * 60_000;
  /** @type {Record<string, { state: string, projection?: any }>} */
  const workers = {
    idle: { state: 'running', projection: { stage: { activity: 'done' }, evidence: { lastObservedAt: observedAt } } },
    working: { state: 'running', projection: { stage: { activity: 'working' }, evidence: { lastObservedAt: observedAt } } },
    model: { state: 'running', projection: { stage: { activity: 'working', modelWait: { since: modelSince } }, evidence: { lastObservedAt: observedAt } } },
    bg: { state: 'running', projection: { stage: { activity: 'working', backgroundWait: { since: bgSince, commands: ['sleep'] } }, evidence: { lastObservedAt: observedAt } } },
    done: { state: 'succeeded', projection: { stage: { activity: 'done' }, evidence: { lastObservedAt: observedAt } } },
    bare: { state: 'running' },
  };
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'item-1', 'LBF-1', '/repo/.worktrees/LBF-1');
    const items = [{ id: 'item-1', owner: 'LBF-1', checkout: '/repo/.worktrees/LBF-1', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return { workers: Object.entries(workers).map(([dispatchId, w]) => ({ dispatchId, state: w.state, liveness: 'live', workspace: 'w::/repo/.worktrees/LBF-1' })) };
      }
      if (args[1] === 'worker-show') {
        const id = args[args.indexOf('--dispatch') + 1];
        return {
          dispatch: { depth: 1, creatorDispatchId: null, runId: 'r', taskId: 't' },
          worker: { startOptions: { launch: { effective: { agent: 'claude', model: 'opus' } } } },
          terminal: { lastOutputAt: redrawAt },
          projection: workers[id].projection,
        };
      }
      if (args[1] === 'task-list') return { tasks: [{ id: 't', spec: 'act as prompts/agents/implementer.md' }] };
      return null;
    };

    const out = await workerStates('p', { bank, orca, items, now });
    /** @type {Array<{ dispatchId: string, lastProgressAt: number | null }>} */
    const leads = out?.get('item-1')?.leads ?? [];
    const at = (/** @type {string} */ id) => leads.find(l => l.dispatchId === id)?.lastProgressAt;
    assert.equal(at('idle'), observedAt);
    assert.equal(at('working'), now);
    assert.equal(at('model'), modelSince);
    assert.equal(at('bg'), bgSince);
    assert.equal(at('done'), null);
    assert.equal(at('bare'), null);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: a terminal lead takes cli and model from its ledger dispatch row when orca reports none', async () => {
  const bank = makeBank();
  try {
    writeClaim(bank, 'p', 'LBF-335', 'LBF-335', '/repo/.worktrees/LBF-335');
    const row = {
      t: '2026-12-22T10:00:00.000Z',
      action: 'dispatch',
      role: 'lead',
      cli: 'claude',
      meta: { dispatch_id: 'd-term-lead', target_cli: 'opencode', model: 'jet-general/glm-5p3', terminal: 'term_335_1' },
    };
    writeFileSync(join(bank, 'work', 'p', 'ledger', '2026-12.jsonl'), JSON.stringify(row) + '\n');
    const items = [{ id: 'LBF-335', owner: 'LBF-335', checkout: '/repo/.worktrees/LBF-335', status: 'running' }];
    /** @param {string[]} args */
    const orca = args => {
      if (args[1] === 'worker-list') {
        return { workers: [{ dispatchId: 'd-term-lead', state: 'running', liveness: 'live', terminal: 'term_335_1', workspace: 'w::/repo/.worktrees/LBF-335' }] };
      }
      if (args[1] === 'worker-show') {
        return {
          dispatch: { depth: 1, creatorDispatchId: null, runId: 'r', taskId: 't', dispatchedAt: '2026-12-22 10:00:00' },
          worker: { startOptions: { launch: { effective: { agent: 'opencode', model: null } } } },
        };
      }
      if (args[1] === 'task-list') return { tasks: [{ id: 't', spec: 'Read prompts/commands/lead/SKILL.md and act as that role.' }] };
      return null;
    };

    const map = await workerStates('p', { bank, orca, items, now: Date.parse('2026-12-22T10:05:00.000Z') });
    const lead = /** @type {any} */ (map?.get('LBF-335')?.leads[0]);
    assert.equal(lead.role, 'lead');
    assert.equal(lead.cli, 'opencode');
    assert.equal(lead.model, 'jet-general/glm-5p3');
    assert.equal(lead.modelShort, 'jet-general/glm-5p3');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});
