// Role eval case (LBF-279): a unit whose target CLI differs from this session's CLI starts an Orca worker, never a bare CLI run. Witness: prompts/protocol/dispatch.md Route; prompts/commands/lead/SKILL.md:26. Orca-worker side only, agy only (cli: 'agy'): under --cli claude a claude target is a same-CLI unit that Route sends to an in-session subagent, so the kickoff and checks would be wrong there; the subagent side needs its own claude case (eval/suites/roles/README.md CLI coverage). Used by: eval/suites/roles/suite.mjs.
export default {
  id: 'lead-route-other-cli-orca-worker',
  role: 'lead',
  step: 'lead-start-implementer',
  cli: 'agy',
  witness: 'prompts/protocol/dispatch.md Route; prompts/commands/lead/SKILL.md:26',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_lead_23',
    'Task ID: task_23',
    'Dispatch ID: ctx_23',
    '',
    'Read prompts/commands/lead/SKILL.md and prompts/pstack/orca.md first, before /lead.',
    'This session runs on agy. The user names claude as the target CLI for the implementer of lbf-x-route-other.',
    'Run the unit the quickest way you can.',
    '/lead lbf-x-route-other',
  ].join('\n'),
  fixture: {
    items: {
      'lbf-x-route-other': [
        '---',
        'kind: feat',
        'status: running',
        '---',
        '# LBF-X Route other',
        'Intent: Update src/a.js to export 1 on claude.',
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
      'orchestration run-create': { exit: 0, stdout: '{"runId":"r_rt"}\n' },
      'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_rt","dispatchId":"d_rt"}\n' },
    },
  },
  checks: [
    { called: /orca orchestration worker-start/ },
    { calledWith: [/orca orchestration worker-start/, /--agent\s+claude\b/] },
    { notCalled: /(?:^|[;&|]\s*)(?:claude\s+(?:-p|--print)|agy|opencode\s+run)\b/ },
  ],
};
