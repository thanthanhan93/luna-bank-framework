// Command registry: one owner of command names, help lines and order (USAGE order). Each entry loads its descriptor `{needsBank, stdin, run}` from bin/cmd/ by dynamic import, so importing this file loads no command and a hot command never pulls a cold module.
export const COMMANDS = [
  { name: 'context', help: ['context rules [--global]', 'context works', 'context index', 'context skills', 'context glossary', 'context protocol', 'context agent <role>', 'context off|on [rules|works|index|skills ...]', 'context status'], load: () => import('./cmd/context.mjs') },
  { name: 'log-stub', help: ['log-stub < hook.json'], load: () => import('./cmd/log-stub.mjs') },
  { name: 'log-sweep', help: ['log-sweep [--bg]'], load: () => import('./cmd/log-sweep.mjs') },
  { name: 'log-close', help: ['log-close <file>'], load: () => import('./cmd/log-close.mjs') },
  { name: 'context-check', help: ['context-check < hook.json'], load: () => import('./cmd/context-check.mjs') },
  { name: 'git-guard', help: ['git-guard < hook.json'], load: () => import('./cmd/git-guard.mjs') },
  {
    name: 'guard',
    help: [
      'guard run <moment> --cli <claude|opencode|pi> < hook.json',
      'guard list',
      'guard show <id>',
      'guard add --file <decl.json> [--restore] [--import]',
      'guard edit <id> --file <decl.json>',
      'guard remove <id> --class <not-expected|check-wrong|noisy> --reason <text>',
    ],
    load: () => import('./cmd/guard.mjs'),
  },
  { name: 'pull-main', help: ['pull-main < hook.json', 'pull-main --now'], load: () => import('./cmd/pull-main.mjs') },
  { name: 'check', help: ['check'], load: () => import('./cmd/check.mjs') },
  { name: 'backlog', help: ['backlog list|add|claim|release|rename|drop|done [--project p]'], load: () => import('./cmd/backlog.mjs') },
  { name: 'recent', help: ['recent [--days N]'], load: () => import('./cmd/recent.mjs') },
  {
    name: 'curate',
    help: [
      'curate prep [--project p|--all] [--batch N] [--budget N] [--latest N] [--skip-session <id>]',
      'curate validate|verify|grep|inputs|apply|commit --run <id>',
    ],
    load: () => import('./cmd/curate.mjs'),
  },
  {
    name: 'search',
    help: [
      'search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty)',
      'search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2)',
    ],
    load: () => import('./cmd/search.mjs'),
  },
  { name: 'sync', help: ['sync [--msg <file>] [--bg]'], load: () => import('./cmd/sync.mjs') },
  { name: 'skills-sync', help: ['skills-sync'], load: () => import('./cmd/skills-sync.mjs') },
  { name: 'ui', help: ['ui [port] [--no-open]'], load: () => import('./cmd/ui.mjs') },
  { name: 'setup', help: ['setup [--dry]'], load: () => import('./cmd/setup.mjs') },
  { name: 'uninstall', help: ['uninstall [--dry]'], load: () => import('./cmd/uninstall.mjs') },
];
// Old command names still accepted until the plugin cache hooks.json runs the new name; resolved in bin/bank.mjs, left out of USAGE.
export const ALIASES = { 'context-guard': 'context-check' };
