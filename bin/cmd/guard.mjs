// Router for `bank guard`: `run` is the hook hot path (silent, exit 0), the other subs load their feature lazily. Used by: bin/bank.mjs via bin/registry.mjs.
import { readFileSync } from 'node:fs';

const SUBS = {
  list: () => import('../feature/guard-list.mjs'),
  show: () => import('../feature/guard-show.mjs'),
  add: () => import('../feature/guard-add.mjs'),
  edit: () => import('../feature/guard-edit.mjs'),
  remove: () => import('../feature/guard-remove.mjs'),
};
const USAGE = 'usage: bank.mjs guard run <moment> --cli <claude|opencode|pi> | list | show <id> | add --file <decl.json> [--restore] [--import] | edit <id> --file <decl.json> | remove <id> --class <c> --reason <t>';

const readHookJson = () => {
  try { return process.stdin.isTTY ? '' : readFileSync(0, 'utf8'); } catch { return ''; }
};

function parseRun(args) {
  const i = args.indexOf('--cli'), skip = i >= 0 ? i + 1 : -1;
  const cli = i >= 0 ? args[i + 1] : undefined;
  const moment = args.find((a, j) => !a.startsWith('--') && j !== skip);
  return { moment, cli };
}

async function guardRun(args) {
  try {
    const { moment, cli } = parseRun(args);
    if (!moment || !cli || cli.startsWith('--')) return 0;
    const event = JSON.parse(readHookJson());
    if (event === null || typeof event !== 'object' || Array.isArray(event)) return 0;
    const { dispatch } = await import('../feature/guard-dispatch.mjs');
    const { reply } = await dispatch({ moment, cli, event });
    if (reply) console.log(JSON.stringify(reply));
  } catch {}
  return 0;
}

export default {
  needsBank: false,
  stdin: false,
  async run([sub, ...rest], ctx) {
    if (sub === 'run') return guardRun(rest);
    if (!Object.hasOwn(SUBS, sub ?? '')) {
      console.error(USAGE);
      return 2;
    }
    try {
      return await (await SUBS[sub]()).main(rest, ctx);
    } catch (e) {
      console.error(`bank: guard ${sub}: ${e.message}`);
      return 1;
    }
  },
};
