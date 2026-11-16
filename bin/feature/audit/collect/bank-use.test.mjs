import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmp, mkput, mkbank } from '../../../testkit.mjs';
import { today } from '../../../infra/time.mjs';
import { isoWeek } from '../../../entity/audit-history.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';
import collector from './bank-use.mjs';

const put = mkput(0), DAY = 864e5, NOW = new Date(today() + 'T12:00:00').getTime();
const iso = d => new Date(NOW - d * DAY).toISOString();
const line = o => JSON.stringify(o);
const use = (id, name, input, ts) => line({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, text) => line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });

function transcripts(bank, days) {
  const root = tmp(), cwd = tmp();
  put(root, 'projects/-p/s1.jsonl', [
    line({ type: 'user', sessionId: 's1', cwd, timestamp: iso(days), message: { role: 'user', content: 'go' } }),
    use('a', 'Bash', { command: 'node bin/bank.mjs search foo' }, iso(days)), result('a', 'knowledge/alpha/new.md\tfts'),
    use('b', 'Bash', { command: 'node bin/bank.mjs search bar' }, iso(days)), result('b', '# no matches'),
    use('c', 'Bash', { command: 'node bin/bank.mjs search pending' }, iso(days)),
    use('d', 'Read', { file_path: join(bank, 'knowledge/alpha/new.md') }, iso(days)),
    use('e', 'Read', { file_path: '/elsewhere/knowledge/alpha/old.md' }, iso(days)),
  ].join('\n') + '\n');
  return join(root, 'projects');
}
const ctx = (bank, root, history = []) => ({ bank, now: NOW, history, root, opencodeDb: join(tmp(), 'none.db') });

test('bank-use: one row per session of an ended week with search counts and bank-relative reads', async () => {
  const bank = mkbank(), rows = await collector.collect(ctx(bank, transcripts(bank, 10)));
  assert.equal(rows.length, 1);
  const { kind, week, ...f } = rows[0];
  assert.equal(week, isoWeek(new Date(iso(10))));
  assert.deepEqual([f.platform, f.session, f.searches, f.reads], ['claude-code', 's1', { calls: 3, known: 2, zero: 1 }, ['knowledge/alpha/new.md']]);
  assert.deepEqual(checkRow('bank-use', f), []);
});

test('bank-use: a session in the current week and a session already in the history give no row', async () => {
  const bank = mkbank(), root = transcripts(bank, 0);
  assert.deepEqual(await collector.collect(ctx(bank, root)), []);
  const old = transcripts(bank, 10);
  assert.deepEqual(await collector.collect(ctx(bank, old, [{ kind: 'bank-use', key: 'claude-code|s1' }])), []);
});
