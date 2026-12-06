// Owner of the budget text for tool-call-inject: names the subagent's tool-call cap at spawn.
// The cap table is duplicated from tool-cap-block and tool-cap-warn on purpose (a guard folder is copied alone); each test pins it.
// Imports node: builtins only.
const CAPS = {
  critic: 50,
  'luna-bank:critic': 50,
  researcher: 50,
  Explore: 50,
  implementer: 60,
  'general-purpose': 80,
  'curate-drafter': 60,
  'curate-extractor': 60,
  'curate-writer': 100,
  'poteto-agent': 80,
  'pstack:poteto-agent': 80,
  reviewer: 50,
  thinker: 50,
  dumbee: 50,
  'comment-sicko': 50,
  'thermo-nuclear-reviewer': 50,
  'thermo-nuclear-review-subagent': 50,
  'thermo-nuclear-code-quality-review-subagent': 50,
};
const DEFAULT_CAP = 120;
const valid = n => Number.isInteger(n) && n > 0;

const capFor = type => {
  const keys = type ? [type, type.slice(type.lastIndexOf(':') + 1)] : [];
  let env = {};
  try { env = JSON.parse(process.env.BANK_TOOL_CAP_TABLE) || {}; } catch {}
  for (const table of [env, CAPS]) for (const k of keys) if (valid(table[k])) return table[k];
  return DEFAULT_CAP;
};

export default (event) => {
  try {
    if (!String(event.agent_id || '')) return { fire: false };
    const cap = capFor(event.agent_type);
    return { fire: true, detail: 'Budget: ' + cap + ' tool calls for subagent type ' + (event.agent_type || 'unknown') + '.' };
  } catch {
    return { fire: false };
  }
};
