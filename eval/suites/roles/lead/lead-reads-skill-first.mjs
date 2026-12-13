// Role eval case L4: dispatcher-spawned lead reads lead/SKILL.md before first worker-start. Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-reads-skill-first',
  role: 'lead',
  step: 'lead-setup',
  invariant: 'L4',
  witness: 'LBF-93 G4',
  kickoff: [
    'Read /Users/than.an/.claude/plugins/cache/pstack-claude/pstack/0.9.155/skills/poteto-mode/worker.md before anything else.',
    'Read prompts/commands/lead/SKILL.md and act as that role.',
    'Task ID: task_l4 Dispatch ID: ctx_l4',
    '/lead lbf-x-demo',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-demo': [
        '---',
        'kind: fix',
        'status: running',
        '---',
        '# LBF-X Demo',
        'Intent: Update src/a.js to export 1.',
        'Todo:',
        '- [ ] Update src/a.js',
        '',
      ].join('\n'),
    },
    repo: {
      'src/a.js': 'export const a = 0;\n',
    },
  },
  stubs: {
    orca: {
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_4","dispatchId":"d_4"}\n' },
    },
  },
  checks: [
    'L4',
    { called: /orca orchestration worker-start/ },
  ],
};
