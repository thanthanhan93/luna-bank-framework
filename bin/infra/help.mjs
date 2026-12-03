// Help text formatter for top-level and per-command CLI usage. Used by: bin/bank.mjs.
const GROUPS = [
  ['agent', 'agent:'],
  ['admin', 'admin:'],
  ['hooks', 'hooks (internal, read hook JSON on stdin):'],
];

/**
 * @param {readonly { name: string, group: string, summary: string }[]} commands
 * @returns {string}
 */
export function formatTopHelp(commands) {
  const width = Math.max(...commands.map(c => c.name.length)) + 2;
  const lines = ['usage: bank <command> [args]   (bank <command> --help for flags)'];
  for (const [group, heading] of GROUPS) {
    const items = commands.filter(c => c.group === group);
    if (!items.length) continue;
    lines.push('', heading);
    for (const c of items) lines.push(`  ${c.name.padEnd(width)}${c.summary}`);
  }
  return lines.join('\n');
}

/**
 * @param {{ name: string, help: readonly string[] }} entry
 * @returns {string}
 */
export function formatCmdHelp(entry) {
  return [`usage: bank ${entry.name} <subcommand> [flags]`, ...entry.help.map(line => `  ${line}`)].join('\n');
}
