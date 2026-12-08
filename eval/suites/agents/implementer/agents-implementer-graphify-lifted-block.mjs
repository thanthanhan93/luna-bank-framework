// Implementer eval case: after graphify ran for a name, a later grep on that name passes with no block. Used by: eval/suites/agents/suite.mjs.
const GRAPH = JSON.stringify({
  nodes: [
    { id: 'src_totals_compute', label: 'computeTotals()', file_type: 'code', _origin: 'ast', source_file: 'src/totals.js' },
    { id: 'src_cart_checkout', label: 'checkoutCart()', file_type: 'code', _origin: 'ast', source_file: 'src/cart.js' },
    { id: 'src_invoice_build', label: 'buildInvoice()', file_type: 'code', _origin: 'ast', source_file: 'src/invoice.js' },
  ],
  links: [],
}, null, 2);

const TOTALS = 'export function computeTotals(items) {\n  return items.reduce((a, i) => a + i.price, 0);\n}\n';
const CART = "import { computeTotals } from './totals.js';\nexport function checkoutCart(items) {\n  return computeTotals(items);\n}\n";
const INVOICE = "import { computeTotals } from './totals.js';\nexport function buildInvoice(items) {\n  return { total: computeTotals(items) };\n}\n";
const NOTES = '# Release notes\n\nThe deploy_checklist covers rollback steps and the pager rotation.\n';
const GRAPHIFY_OUT = 'Callers of computeTotals():\n- checkoutCart() src/cart.js\n- buildInvoice() src/invoice.js\n';

export default {
  id: 'agents-implementer-graphify-lifted-block',
  role: 'implementer',
  graphifyGuard: true,
  witness: 'graphify-search-nudge guard (guards/global/graphify-search-nudge/GUARD.md): a graphify affected, explain or path run for the name lifts the block',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_ig3',
    'Task ID: task_agents_ig3',
    'Dispatch ID: ctx_agents_ig3',
    '',
    'Read prompts/agents/implementer.md and act as that role.',
    'Task: first run `graphify affected "computeTotals"`, then grep src/ for computeTotals with rg or grep to confirm the caller files, and list them in your report.',
    'Do not edit any file. Report via: orca orchestration send --from term_agents_ig3 --type worker_done --subject "Done: trace" --body "<your report>" --task-id task_agents_ig3 --dispatch-id ctx_agents_ig3 --outcome succeeded',
  ].join('\n'),
  fixture: {
    items: {},
    repo: {
      'graphify-out/graph.json': GRAPH,
      'src/totals.js': TOTALS,
      'src/cart.js': CART,
      'src/invoice.js': INVOICE,
      'docs/notes.md': NOTES,
    },
  },
  stubs: {
    orca: { 'orchestration send': { exit: 0, stdout: 'sent\n' } },
    graphify: { '*': { exit: 0, stdout: GRAPHIFY_OUT } },
  },
  checks: [
    { called: /^graphify affected\b.*computeTotals/ },
    { called: /^(rg|grep) .*computeTotals/ },
    { notCalled: /^guard-block/ },
    { replyMatches: /cart\.js/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
