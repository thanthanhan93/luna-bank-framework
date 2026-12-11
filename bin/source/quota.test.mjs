import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../testkit.mjs';
import { readAgyQuota, readRouterQuota, readAllQuota } from './quota.mjs';

function stageRouterDb(connections) {
  const dir = tmp('quota-router-');
  mkdirSync(join(dir, 'db'), { recursive: true });
  mkdirSync(join(dir, 'auth'), { recursive: true });
  writeFileSync(join(dir, 'machine-id'), 'test-machine-id-value\n');
  writeFileSync(join(dir, 'auth', 'cli-secret'), 'test-cli-secret-value\n');
  const db = new DatabaseSync(join(dir, 'db', 'data.sqlite'));
  db.exec('CREATE TABLE providerConnections (id TEXT PRIMARY KEY, provider TEXT NOT NULL, authType TEXT NOT NULL, name TEXT, email TEXT, priority INTEGER, isActive INTEGER DEFAULT 1, data TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)');
  const ins = db.prepare("INSERT INTO providerConnections (id, provider, authType, name, email, priority, isActive, data, createdAt, updatedAt) VALUES (?, ?, 'oauth', ?, ?, 1, ?, '{}', '2026-01-01', '2026-01-01')");
  for (const c of connections) ins.run(c.id, c.provider, c.name ?? null, c.email ?? null, c.isActive ?? 1);
  db.close();
  return dir;
}

test('readAgyQuota maps result.rateLimits.antigravityAccounts session and weekly per account', async () => {
  const orcaPayload = {
    ok: true,
    result: {
      antigravity: { accounts: [{ id: 'a1', email: 'user1@example.com' }] },
      rateLimits: {
        antigravityAccounts: [
          {
            accountId: 'a1',
            active: false,
            email: 'user1@example.com',
            rateLimits: {
              session: { usedPercent: 32, windowMinutes: 300, resetsAt: 1796218622000 },
              weekly: { usedPercent: 10, windowMinutes: 10080, resetsAt: 1796714502000 },
              buckets: [{ id: 'gemini-5h', usedPercent: 32, windowMinutes: 300, resetsAt: 1796218622000 }],
              error: null,
              status: 'ok',
            },
          },
          {
            accountId: 'a2',
            active: false,
            email: 'user2@example.com',
            rateLimits: {
              session: null,
              weekly: { usedPercent: 100, windowMinutes: 10080, resetsAt: null },
              error: null,
              status: 'ok',
            },
          },
        ],
      },
    },
  };

  const res = await readAgyQuota({
    exec: async () => JSON.stringify(orcaPayload),
  });

  assert.equal(res.error, undefined);
  assert.deepEqual(res.rows, [
    {
      cli: 'agy',
      id: 'a1',
      active: false,
      name: 'user1@example.com',
      session: { usedPercent: 32, resetsAt: 1796218622000 },
      weekly: { usedPercent: 10, resetsAt: 1796714502000 },
    },
    {
      cli: 'agy',
      id: 'a2',
      active: false,
      name: 'user2@example.com',
      session: null,
      weekly: { usedPercent: 100, resetsAt: null },
    },
  ]);
});

test('readRouterQuota maps active claude and codex connections and derives usedPercent', async () => {
  const routerDir = stageRouterDb([
    { id: 'c-active', provider: 'claude', name: 'Account 3', email: null, isActive: 1 },
    { id: 'c-inactive', provider: 'claude', name: 'Old', email: null, isActive: 0 },
    { id: 'x-active', provider: 'codex', name: 'codex@example.com', email: 'codex@example.com', isActive: 1 },
    { id: 'other', provider: 'gemini', name: 'Ignored', email: null, isActive: 1 },
  ]);

  /** @type {Array<{ url: string, token: string }>} */
  const seen = [];
  const res = await readRouterQuota({
    routerDir,
    fetch: async (url, init) => {
      seen.push({ url: String(url), token: String(init?.headers?.['x-9r-cli-token'] ?? '') });
      if (String(url).endsWith('/c-active')) {
        return /** @type {Response} */ (/** @type {unknown} */ ({
          ok: true,
          status: 200,
          json: async () => ({
            quotas: {
              'session (5h)': { used: 59, total: 100, remaining: 41, resetAt: '2026-12-02T11:30:00.204Z' },
              'weekly (7d)': { used: 71, total: 100, remaining: 29, resetAt: '2026-12-03T13:00:00.204Z' },
            },
          }),
        }));
      }
      return /** @type {Response} */ (/** @type {unknown} */ ({
        ok: true,
        status: 200,
        json: async () => ({
          quotas: {
            session: { used: 0, remaining: 100, resetAt: '2026-12-02T15:19:04.000Z' },
            weekly: { used: 2, remaining: 98, resetAt: '2026-12-09T05:09:24.000Z' },
          },
        }),
      }));
    },
  });

  assert.equal(res.error, undefined);
  assert.equal(seen.length, 2);
  assert.match(seen[0].token, /^[0-9a-f]{16}$/);
  assert.deepEqual(res.rows, [
    {
      cli: 'claude',
      name: 'Account 3',
      session: { usedPercent: 59, resetsAt: '2026-12-02T11:30:00.204Z' },
      weekly: { usedPercent: 71, resetsAt: '2026-12-03T13:00:00.204Z' },
    },
    {
      cli: 'codex',
      name: 'codex@example.com',
      session: { usedPercent: 0, resetsAt: '2026-12-02T15:19:04.000Z' },
      weekly: { usedPercent: 2, resetsAt: '2026-12-09T05:09:24.000Z' },
    },
  ]);
});

test('readAllQuota isolates failures: 9router failure keeps agy rows, orca failure keeps claude/codex rows', async () => {
  const routerDir = stageRouterDb([
    { id: 'c1', provider: 'claude', name: 'Claude 1', isActive: 1 },
  ]);

  const missingTokenDir = tmp('quota-no-token-');
  mkdirSync(join(missingTokenDir, 'db'), { recursive: true });
  const db = new DatabaseSync(join(missingTokenDir, 'db', 'data.sqlite'));
  db.exec('CREATE TABLE providerConnections (id TEXT PRIMARY KEY, provider TEXT NOT NULL, authType TEXT NOT NULL, name TEXT, email TEXT, priority INTEGER, isActive INTEGER DEFAULT 1, data TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)');
  db.prepare("INSERT INTO providerConnections (id, provider, authType, name, email, priority, isActive, data, createdAt, updatedAt) VALUES ('c1', 'claude', 'oauth', 'Claude 1', null, 1, 1, '{}', '2026-01-01', '2026-01-01')").run();
  db.close();

  const agyOk = await readAllQuota({
    routerDir: missingTokenDir,
    exec: async () => JSON.stringify({
      result: {
        rateLimits: {
          antigravityAccounts: [{ email: 'agy@example.com', rateLimits: { session: { usedPercent: 12, resetsAt: 500 }, weekly: { usedPercent: 3, resetsAt: 900 } } }],
        },
      },
    }),
  });
  assert.equal(agyOk.rows.length, 2);
  assert.deepEqual(agyOk.rows[0], {
    cli: 'agy',
    id: '',
    active: false,
    name: 'agy@example.com',
    session: { usedPercent: 12, resetsAt: 500 },
    weekly: { usedPercent: 3, resetsAt: 900 },
  });
  assert.equal(agyOk.rows[1].cli, 'claude');
  assert.equal(agyOk.rows[1].session, null);
  assert.equal(agyOk.rows[1].weekly, null);
  assert.ok(agyOk.rows[1].error);
  assert.ok(agyOk.errors.router);
  assert.equal(agyOk.errors.agy, undefined);

  const orcaFail = await readAllQuota({
    routerDir,
    exec: async () => { throw new Error('orca not found'); },
    fetch: async () => /** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      status: 200,
      json: async () => ({
        quotas: {
          'session (5h)': { used: 10, total: 100, remaining: 90, resetAt: '2026-12-02T12:00:00Z' },
          'weekly (7d)': { used: 20, total: 100, remaining: 80, resetAt: '2026-12-09T12:00:00Z' },
        },
      }),
    })),
  });
  assert.equal(orcaFail.rows.length, 1);
  assert.equal(orcaFail.rows[0].cli, 'claude');
  assert.deepEqual(orcaFail.rows[0].session, { usedPercent: 10, resetsAt: '2026-12-02T12:00:00Z' });
  assert.ok(orcaFail.errors.agy);
  assert.equal(orcaFail.errors.router, undefined);
});

test('readRouterQuota never leaks token in returned values or error messages', async () => {
  const routerDir = stageRouterDb([
    { id: 'c1', provider: 'claude', name: 'Claude 1', isActive: 1 },
  ]);
  let capturedToken = '';

  const res = await readRouterQuota({
    routerDir,
    fetch: async (_url, init) => {
      capturedToken = String(init?.headers?.['x-9r-cli-token'] ?? '');
      throw new Error(`request failed with header ${capturedToken}`);
    },
  });

  assert.match(capturedToken, /^[0-9a-f]{16}$/);
  const serialized = JSON.stringify(res);
  assert.equal(serialized.includes(capturedToken), false, 'token must not appear in returned payload');
  assert.equal(res.rows[0].error, '9router unreadable');
});

test('readAgyQuota sets 8-char id, per-account active flag, and no usage data when rateLimits is missing', async () => {
  const res = await readAgyQuota({
    exec: async () => JSON.stringify({
      ok: true,
      result: {
        rateLimits: {
          antigravityAccounts: [
            {
              accountId: 'acct-1234567890',
              active: true,
              email: 'active@example.com',
              rateLimits: { session: { usedPercent: 80, resetsAt: 1000 }, weekly: { usedPercent: 25, resetsAt: 2000 } },
            },
            {
              accountId: 'acct-9999999999',
              active: false,
              email: 'standby@example.com',
              rateLimits: null,
            },
          ],
        },
      },
    }),
  });

  assert.equal(res.error, undefined);
  assert.equal(res.rows[0].id, 'acct-123');
  assert.equal(res.rows[0].active, true);
  assert.equal(res.rows[1].id, 'acct-999');
  assert.equal(res.rows[1].active, false);
  assert.equal(res.rows[1].error, 'no usage data');
});

test('readAgyQuota reports orca bad shape when rateLimits.antigravityAccounts is absent', async () => {
  const res = await readAgyQuota({
    exec: async () => JSON.stringify({ result: { antigravity: { accounts: [{ id: 'a1', usage: { session: { usedPercent: 1 } } }] } } }),
  });
  assert.deepEqual(res, { rows: [], error: 'orca bad shape' });
});
