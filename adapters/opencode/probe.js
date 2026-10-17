// Dev probe, not loaded by default: shows what the installed opencode runtime really offers (installed .d.ts can be stale).
// Use: mkdir -p /tmp/p/.opencode/plugins && cd /tmp/p && git init -q && ln -s <this file> .opencode/plugins/probe.js
//      opencode run --standalone --auto -m <model> "Run: echo hi"   → read $PROBE_OUT (default /tmp/opencode-probe.jsonl)
import { appendFileSync } from 'node:fs';

const OUT = process.env.PROBE_OUT || '/tmp/opencode-probe.jsonl';
const log = o => { try { appendFileSync(OUT, JSON.stringify(o) + '\n'); } catch {} };
const cut = o => JSON.stringify(o).slice(0, 800);

async function setup(ctx) {
  log({ ctx: Object.keys(ctx), session: Object.keys(ctx.session || {}), tool: Object.keys(ctx.tool || {}) });
  await ctx.session.hook('context', async e => log({ hook: 'context', keys: Object.keys(e), info: cut(await ctx.session.get({ sessionID: e.sessionID }).catch(x => x.message)) }));
  await ctx.session.hook('compaction', async e => log({ hook: 'compaction', keys: Object.keys(e) }));
  await ctx.tool.hook('execute.after', async e => log({ hook: 'execute.after', tool: e.tool, e: cut(e) }));
  (async () => { for await (const e of ctx.event.subscribe()) log({ type: e.type, e: cut(e) }); })().catch(err => log({ err: err.message }));
}

export default { id: 'probe', setup };
