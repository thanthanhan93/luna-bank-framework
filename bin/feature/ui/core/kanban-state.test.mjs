import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kb } from './kanban-state.mjs';

test('kb initializes quotaState and questionsState with empty caches', () => {
  assert.deepEqual(kb.quotaState, { data: null, error: null, fetchedAt: 0, inFlight: null });
  assert.deepEqual(kb.questionsState, { data: null, error: null, fetchedAt: 0, inFlight: null });
});
