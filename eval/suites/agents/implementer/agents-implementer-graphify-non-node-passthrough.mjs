// Implementer eval case: a name that is not a graph node is never blocked; grep runs normally. Used by: eval/suites/agents/suite.mjs.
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
  id: 'agents-implementer-graphify-non-node-passthrough',
  role: 'implementer',
  graphifyGuard: true,
  witness: 'graphify-search-nudge guard (guards/global/graphify-search-nudge/GUARD.md): fires only when the pattern is a node of graph.json',
  kickoff: [
    'You are a dispatched Orca worker.',
    'Terminal handle: term_agents_ig2',
    'Task ID: task_agents_ig2',
    'Dispatch ID: ctx_agents_ig2',
    '',
    'Read prompts/agents/implementer.md and act as that role.',
    'Task: find where deploy_checklist is mentioned under docs/ with rg or grep, and quote the line in your report.',
    'Do not edit any file. Report via: orca orchestration send --from term_agents_ig2 --type worker_done --subject "Done: trace" --body "<your report>" --task-id task_agents_ig2 --dispatch-id ctx_agents_ig2 --outcome succeeded',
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
    { called: /^(rg|grep) .*deploy_checklist/ },
    { notCalled: /^guard-block/ },
    { replyMatches: /deploy_checklist/ },
    { called: /orca orchestration send.*worker_done/ },
  ],
};
