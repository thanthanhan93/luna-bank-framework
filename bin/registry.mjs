// Command registry: one owner of command names, help lines and order (USAGE order). Each entry loads its descriptor `{needsBank, stdin, run}` from bin/cmd/ by dynamic import, so importing this file loads no command and a hot command never pulls a cold module.
export const COMMANDS = [
  { name: 'context', help: ['context rules [--global]', 'context index', 'context skills', 'context glossary', 'context protocol', 'context agent <role>', 'context role [--session <id>]', 'context off|on [--subagent] [rules|index|skills ...]', 'context subagent --cli <claude|opencode>', 'context status'], load: () => import('./cmd/context.mjs') },
  { name: 'role-register', help: ['role-register --terminal <handle> --role <lead|reviewer|implementer|researcher|thinker|dumbee|comment-sicko|thermo-nuclear-reviewer|poteto-agent> [--item <id>]'], load: () => import('./cmd/role-register.mjs') },
  { name: 'log-stub', help: ['log-stub < hook.json'], load: () => import('./cmd/log-stub.mjs') },
  { name: 'log-sweep', help: ['log-sweep [--bg]'], load: () => import('./cmd/log-sweep.mjs') },
  { name: 'log-close', help: ['log-close <file>'], load: () => import('./cmd/log-close.mjs') },
  { name: 'context-check', help: ['context-check < hook.json'], load: () => import('./cmd/context-check.mjs') },
  { name: 'questions-hook', help: ['questions-hook < hook.json'], load: () => import('./cmd/questions-hook.mjs') },
  { name: 'git-guard', help: ['git-guard < hook.json'], load: () => import('./cmd/git-guard.mjs') },
  { name: 'agent-isolation', help: ['agent-isolation < hook.json'], load: () => import('./cmd/agent-isolation.mjs') },
  {
    name: 'guard',
    help: [
      'guard run <moment> --cli <claude|opencode> < hook.json',
      'guard list',
      'guard show <id>',
    ],
    load: () => import('./cmd/guard.mjs'),
  },
  { name: 'check', help: ['check'], load: () => import('./cmd/check.mjs') },
  { name: 'backlog', help: ['backlog list|show <id>|add --kind <kind> [--parent <id>] [--intent <s>]|status <id> <status>|assign <id> <agent>|comment <id> "<text>"|todo <id> (--add "<text>" | --done <n> | --replace <n> "<text>")|claim [--branch <b> --checkout <dir>]|release|drop|done|sync [--bg] [--project p]'], load: () => import('./cmd/backlog.mjs') },
  { name: 'handoff', help: ['handoff add <log-path> [focus]|remove <log-path>|list [--project p]'], load: () => import('./cmd/handoff.mjs') },
  { name: 'recent', help: ['recent [--days N | --file <path>]'], load: () => import('./cmd/recent.mjs') },
  {
    name: 'ledger',
    help: [
      'ledger [--item <id>] [--since <date|Nd>] [--actor <handle>] [--session <id>] [--project p]',
      'ledger add --action <a> [--item <id>] [--detail <s>] [--branch <b>] [--cli <c>] [--session <id>]',
    ],
    load: () => import('./cmd/ledger.mjs'),
  },
  { name: 'ledger-hook', help: ['ledger-hook --cli <claude|opencode|agy> < hook.json'], load: () => import('./cmd/ledger-hook.mjs') },
  {
    name: 'curate',
    help: [
      'curate prep [--project p|--all] [--batch N] [--budget N] [--latest N] [--one-batch] [--skip-session <id>]',
      'curate validate|verify|repair|grep|inputs|apply|commit --run <id>',
      'curate runs [n] (last n run ends from the ledger: time, run, state, step, class, cost, duration)',
      'curate ready (ready runs, oldest first: `<run> <project>` per line)',
    ],
    load: () => import('./cmd/curate.mjs'),
  },
  { name: 'curate-bg', help: ['curate-bg [--quiet] [--project p] (background curate trigger; `curate --bg` is a manual alias) | curate-bg --off|--on (pause or resume background curate)'], load: () => import('./cmd/curate-bg.mjs') },
  { name: 'audit', help: ['audit snapshot [--due] [--bg] (weekly rows into the audit history: curate runs, guard counts, context sizes)', 'audit report [--id x] [--all] [--json] [--offline] (audit measures computed from the history)', 'audit judge [--week YYYY-Www] [--id J<n>] [--json] (sample and judge up to 20 items per judge id via agy)', 'audit skill-idle [--weeks n] [--bank dir] [--json] (per-skill idle weeks, misses, and status from audit history)'], load: () => import('./cmd/audit.mjs') },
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
export const ALIASES = { 'context-guard': 'context-check' };
