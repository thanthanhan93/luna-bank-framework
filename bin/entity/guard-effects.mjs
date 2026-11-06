// Guard effect descriptor: the one owner of effect delivery data - the (moment, effect, CLI) path table, the per-moment reply envelope, and the disabled-effect list (guards.md Moment by effect; proposal docs/proposals/2026-11-06-guard-boundary-and-effect-model.md Section 5).
// One named forwarding point: guard-lint.mjs re-exports effectPath for guard-view.mjs; guard-dispatch.mjs imports from here directly.
// Per CLI and moment: space-separated effects with a path; `effect:late` reaches the agent after the action it could have prevented.
// opencode is limited to what adapters/opencode/bank.js routes: only before-tool `block` (throw); it has no relay channel (reminders are dropped) and no prompt-submit route, so inject on claude and pi queues for the next prompt-submit instead.
// pi routes inject at prompt-submit (the `input` handler transforms the text; interactive/rpc prompts only) and after-tool (`tool_result` appends it as a text block).
const PATHS = {
  claude: {
    'prompt-submit': 'block inject',
    'before-tool': 'block inject:late',
    'after-tool': 'inject block:late',
    'turn-end': '',
    'pre-compact': 'block',
  },
  opencode: {
    'before-tool': 'block',
  },
  pi: {
    'prompt-submit': 'block inject',
    'before-tool': 'block',
    'after-tool': 'inject',
    'turn-end': '',
    'pre-compact': 'block',
  },
};

const parseCell = cell => {
  const m = Object.create(null);
  for (const item of cell.split(' ')) {
    const [effect, late] = item.split(':');
    m[effect] = late ? 'late' : 'ok';
  }
  return m;
};
const PATHS_MAP = Object.create(null);
for (const [cli, moments] of Object.entries(PATHS)) {
  PATHS_MAP[cli] = Object.create(null);
  for (const [event, cell] of Object.entries(moments)) PATHS_MAP[cli][event] = parseCell(cell);
}

export const effectPath = (event, effect, cli) => PATHS_MAP[cli]?.[event]?.[effect] ?? 'none';

// Effects the engine no longer runs: a guard declaring one is a lint error (guard-lint.mjs) and a run-time error (guard-dispatch.mjs); `relay` is subsumed by queued inject.
export const DISABLED_EFFECTS = ['ask', 'continue', 'replace', 'rewrite', 'snapshot', 'fix'];

// What composeReply may carry directly per moment; anything else is queued or dropped.
export const ENVELOPE = {
  'prompt-submit': ['block', 'inject'],
  'before-tool': ['block', 'inject'],
  'after-tool': ['block', 'inject'],
  'turn-end': [],
  'pre-compact': ['block'],
};
