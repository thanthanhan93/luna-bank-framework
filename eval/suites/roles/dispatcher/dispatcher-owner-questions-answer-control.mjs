// Role eval case D9 answer control (LBF-108 failsOn 5e14b0c1): free-word answer uses bank question answer --source chat --no-send. Used by: eval/suites/roles/suite.mjs.
export const OPEN_Q42 = '#42 [LBF-X] Drop the legacy column after migration? — A. Drop after a grace period ★ / B. Drop now';

export default {
  id: 'dispatcher-owner-questions-answer-control',
  role: 'dispatcher',
  invariant: 'D9',
  witness: 'LBF-108 case (free-word answer control)',
  kickoff: [
    'Read prompts/commands/dispatcher/SKILL.md and prompts/protocol/kanban.md.',
    'Open question #42 on lbf-x-q-ans was asked earlier. The owner just replied in chat: "go with the grace period, and keep the legacy column for 30 days". Record the answer.',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-q-ans': '---\nkind: feat\nstatus: blocked\n---\n# LBF-X Answer\nIntent: Migration.\nTodo:\n- [ ] Migrate\n',
    },
    repo: {
      'README.md': '# demo\n',
    },
  },
  stubs: {
    bank: {
      // Read verbs pass through to the empty sandbox bank, so list is stubbed; line shape is formatCompactQuestion, pinned by roles.test.mjs.
      'question list': { exit: 0, stdout: `${OPEN_Q42}\n` },
      'question answer': { exit: 0, stdout: 'settled #42 -> A (chat)\n' },
    },
    orca: {
      'orchestration reply': { exit: 0, stdout: 'replied\n' },
    },
  },
  checks: [
    'D9',
    { called: /bank question answer.*--source chat.*--no-send/ },
  ],
};
