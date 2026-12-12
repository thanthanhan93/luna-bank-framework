// Router for `bank guard`: `run` is the hook hot path (silent, exit 0), the other subs load their feature lazily. Used by: bin/bank.mjs via bin/registry.mjs.
import { readFileSync } from 'node:fs';

const SUBS = {
  list: () => import('../feature/guard/guard-list.mjs'),
  show: () => import('../feature/guard/guard-show.mjs'),
};

const readHookJson = () => {
  try { return process.stdin.isTTY ? '' : readFileSync(0, 'utf8'); } catch { return ''; }
};

function parseRun(args) {
  const i = args.indexOf('--cli'), skip = i >= 0 ? i + 1 : -1;
  const cli = i >= 0 ? args[i + 1] : undefined;
  const moment = args.find((a, j) => !a.startsWith('--') && j !== skip);
  return { moment, cli };
}

async function guardRun(args, ctx) {
  try {
    const { moment, cli } = parseRun(args);
    if (!moment || !cli || cli.startsWith('--')) return 0;
    const event = JSON.parse(readHookJson());
    if (event === null || typeof event !== 'object' || Array.isArray(event)) return 0;
    if (typeof event.session_id === 'string') ctx.sid = event.session_id;
    const { dispatch } = /** @type {{ dispatch: (opts: { moment: string, cli: string, event: object, bank?: string, now?: Date }) => Promise<{ reply: unknown, sent: () => void }> }} */ (/** @type {unknown} */ (await import('../feature/guard/guard-dispatch.mjs')));
    const { reply, sent } = await dispatch({ moment, cli, event });
    if (reply && await new Promise(ok => process.stdout.write(JSON.stringify(reply) + '\n', e => ok(!e)))) sent();
  } catch {}
  return 0;
}

async function guardSignal(args) {
  try {
    /** @param {string} flag */
    const flag = flag => {
      const i = args.indexOf(flag);
      return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : undefined;
    };
    const cli = flag('--cli');
    if (!cli) return 0;
    const { recordSignal } = await import('../feature/guard/guard-dispatch.mjs');
    recordSignal({
      cli,
      kind: flag('--kind') ?? 'error',
      guard: flag('--guard') ?? '-',
      event: flag('--event'),
      detail: flag('--detail'),
      ms: flag('--ms') === undefined ? undefined : Number(flag('--ms')),
      sid: flag('--sid'),
      cwd: flag('--cwd') ?? process.cwd(),
    });
  } catch {}
  return 0;
}

export default {
  needsBank: false,
  stdin: false,
  async run([sub, ...rest], ctx) {
    if (sub === 'run') return guardRun(rest, ctx);
    if (sub === 'signal') return guardSignal(rest);
    if (!Object.hasOwn(SUBS, sub ?? '')) {
      console.error(ctx.usage);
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
