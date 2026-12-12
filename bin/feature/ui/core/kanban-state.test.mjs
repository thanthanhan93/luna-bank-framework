import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kb } from './kanban-state.mjs';

test('kb initializes quotaState, questionsState, and drawer state defaults', () => {
  assert.deepEqual(kb.quotaState, { data: null, error: null, fetchedAt: 0, inFlight: null });
  assert.deepEqual(kb.questionsState, { data: null, error: null, fetchedAt: 0, inFlight: null });
  assert.equal(kb.drawerPath, null);
  assert.equal(kb.drawerParsed, null);
  assert.equal(kb.commentOrder, 'newest');
  assert.equal(kb.authorFilter, 'all');
  assert.equal(kb.expandedTodos instanceof Set, true);
  assert.equal(kb.expandedTodos.size, 0);
  assert.equal(kb.openWorkerBoxes instanceof Set, true);
  assert.equal(kb.openWorkerBoxes.size, 0);
  assert.equal(kb.pendingBlockedPrompt, null);
  assert.deepEqual(kb.kanbanState, { cols: {}, hiddenCols: [], view: 'swimlane', swimBy: 'parent', collapsed: {}, parent: '', tags: [], sidebarOpen: false, sidebarTab: 'questions' });
  assert.equal(kb.kanbanBank, null);
  assert.equal(kb.showAllDone, false);
  assert.equal(kb.lastSidebarNarrow, false);
});
