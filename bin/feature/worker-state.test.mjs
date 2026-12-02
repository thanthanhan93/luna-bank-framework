import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { workerStates, workerFlags } from './worker-state.mjs';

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

test('workerStates: nested worktree joins to outer item, child joins to lead, missing role -> ?', () => {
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

    const map = workerStates('p', { bank, orca, items });
    assert.deepEqual(showCalls, ['d-lead', 'd-child', 'd-other']);
    assert.ok(map instanceof Map);
    assert.equal(map.size, 1);
    const summary = map.get('item-outer');
    assert.equal(summary.leads.length, 1);
    assert.deepEqual(summary.leads[0], {
      dispatchId: 'd-lead',
      role: 'implementer',
      state: 'running',
      liveness: 'live',
      worktree: '/repo/.worktrees/LBF-34/.worktrees/LBF-34-fix',
      children: [
        {
          dispatchId: 'd-child',
          role: '?',
          state: 'failed',
          liveness: 'dead',
          worktree: '/repo/.worktrees/LBF-34/.worktrees/LBF-34-fix',
        },
      ],
    });
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: null orca returns null and workerFlags returns []', () => {
  const bank = makeBank();
  try {
    const map = workerStates('p', { bank, orca: () => null, items: [{ id: 'a', owner: 'LBF-1', checkout: '/repo', status: 'running' }] });
    assert.equal(map, null);
    assert.deepEqual(workerFlags(/** @type {any} */ (map), 'running'), []);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: sibling-worktree child attaches to its lead; unknown-creator child ignored', () => {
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

    const map = workerStates('p', { bank, orca, items });
    assert.ok(map instanceof Map);
    const summary = map.get('LBF-36');
    assert.equal(summary.leads.length, 1);
    assert.deepEqual(summary.leads[0].children, [
      { dispatchId: 'd-sib', role: '?', state: 'running', liveness: 'live', worktree: '/repo/.worktrees/LBF-36-impl' },
    ]);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('workerStates: Orca up + running item with no workers -> no live worker', () => {
  const bank = makeBank();
  try {
    const map = workerStates('p', {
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

test('workerStates: terminal worker-show results are cached, live ones are re-read', () => {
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
        return { dispatch: { depth: 1, creatorDispatchId: null } };
      }
      return null;
    };

    workerStates('p', { bank, orca, items });
    workerStates('p', { bank, orca, items });
    assert.equal(counts.term, 1);
    assert.equal(counts.live, 2);
    assert.ok(existsSync(join(bank, '.cache', '.gitignore')));
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});
