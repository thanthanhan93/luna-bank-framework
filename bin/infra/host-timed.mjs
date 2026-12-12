// Commands that hooks/hooks.json wires with a host `timeout`, their kill-record label, and the session id of a hook event. Used by: bin/bank.mjs, bin/cmd/guard.mjs.

/** command -> sub-word that must follow it, and how many non-flag words name the moment in the label. */
const TIMED = new Map([
  ['guard', { sub: 'run', keep: 3 }],
  ['context', { sub: 'subagent', keep: 2 }],
  ['tool-event', { keep: 1 }],
  ['ledger-hook', { keep: 1 }],
  ['question-chat', { keep: 1 }],
  ['context-check', { keep: 1 }],
  ['question-close', { keep: 1 }],
  ['log-stub', { keep: 1 }],
  ['sync', { keep: 1 }],
]);

/** @param {string[]} args argv after the script. @returns {string | undefined} label of a host-timed command, else undefined */
export function hostTimedLabel(args) {
  const rule = TIMED.get(args[0]);
  if (!rule || (rule.sub && args[1] !== rule.sub)) return undefined;
  return args.filter(a => !a.startsWith('--')).slice(0, rule.keep).join(' ');
}

/** @param {string | undefined} text hook event JSON. @returns {string | undefined} */
export const sessionIdOf = text => /"session_id"\s*:\s*"([^"]+)"/.exec(text ?? '')?.[1];
