// opencode adapter for the memory bank (docs/spec/memory/adapters.md#opencode). `.js`, not `.mjs`: opencode auto-loads only .js/.ts.
// Same script as Claude Code: rules (incl. global) + state + nudge + INDEX go into the system prompt;
// `paths:` lessons are appended to the result of a matching `read`, once per session (again after compaction).
import { spawn, execFile, execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// realpath: the plugin is symlinked into opencode's plugin dir; the script sits in the same bank checkout.
const SCRIPT = fileURLToPath(new URL('../../bin/bank.mjs', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
const bank = (cwd, ...a) => { try { return execFileSync('node', [SCRIPT, ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000 }).trim(); } catch (e) { console.error('bank:', e.message); return ''; } };
// Async: runs from the event loop, must not block the server.
const bankIn = (input, ...a) => new Promise(ok => { const c = execFile('node', [SCRIPT, ...a], { encoding: 'utf8', timeout: 5000 }, (e, out) => { if (e) console.error('bank:', e.message); ok(e ? '' : out.trim()); }); c.stdin.on('error', () => {}); c.stdin.end(JSON.stringify(input)); });
// `context paths` prints each lesson after a `<!-- rules/... -->` header line.
// ponytail: a lesson body containing such an exact header line would split wrongly; upgrade: a `--json` output.
const HEADER = /^<!-- (rules\/\S+\.md) -->$/m;

// opencode v2 (verified 2.0.26): default `{ id, setup }`; v1 hooks are never called.
async function setup(ctx) {
  // Per session: cwd, system text (computed once, like SessionStart), injected lesson paths.
  // ponytail: Maps live as long as the server (a few KB per session); upgrade: drop entries on session delete.
  // ponytail: a session that runs /curate sees the old state until a new session.
  const sessions = new Map(), sys = new Map(), seen = new Map(), guards = new Map(), lastTokens = new Map();
  // One server can serve many dirs: use the session's own directory. Not cached on failure, so a lookup error retries.
  const session = async sid => {
    let s = sessions.get(sid);
    if (s) return s;
    try {
      const res = await ctx.session.get({ sessionID: sid }), d = res?.location?.directory;
      if (d) { s = { dir: d, child: !!res.parentID }; sessions.set(sid, s); return s; }
    } catch (e) { console.error('bank: session dir:', e.message); }
    return { dir: ctx.location?.directory || process.cwd(), child: false };
  };
  const dir = async sid => (await session(sid)).dir;
  await ctx.session.hook('context', async e => {
    let t = sys.get(e.sessionID);
    if (t === undefined) {
      const cwd = await dir(e.sessionID), rules = bank(cwd, 'context', 'rules', '--global', '--no-mirror'), index = bank(cwd, 'context', 'index');
      t = [rules && `# Memory bank\n${rules}`, index && `# Memory bank INDEX (knowledge notes in $MEMORY_BANK/knowledge/)\n${index}`].filter(Boolean).join('\n\n');
      if (sessions.has(e.sessionID)) sys.set(e.sessionID, t); // cache only once the right dir is known
    }
    if (t) e.system.push({ type: 'text', text: t });
    const g = guards.get(e.sessionID);
    if (g) e.system.push({ type: 'text', text: g });
  });
  // Compaction may drop earlier read results, so lessons are injected again afterwards.
  // Log stub (pointer for the curator). Fire and forget; log-stub is once per session, so repeats are no-ops.
  // ponytail: log-stub parses only Claude JSONL; opencode's transcript sits in its SQLite DB (`opencode session export <id>`), so a stub is never removed when the agent did write a log (curator drops it). v2 has no session.idle; turn end = session.execution.succeeded.
  const stub = async (sid, ev) => {
    try {
      const s = await session(sid);
      if (s.child) return;
      const c = spawn('node', [SCRIPT, 'log-stub'], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
      c.on('error', err => console.error('bank: log-stub:', err.message));
      c.stdin.on('error', () => {});
      c.stdin.end(JSON.stringify({ session_id: sid, cwd: s.dir, hook_event_name: ev }));
      c.unref();
    } catch (e) { console.error('bank: log-stub:', e.message); }
  };
  await ctx.session.hook('compaction', async e => {
    seen.delete(e.sessionID); guards.delete(e.sessionID); lastTokens.delete(e.sessionID);
    await stub(e.sessionID, 'opencode compaction');
  });
  // ponytail: assumes ctx.event.subscribe() is an async iterable (verified 2.0.26 by probe); the stream ends at shutdown.
  const stubbed = new Set(); // log-stub is once per session anyway; skip the per-turn spawn
  (async () => { for await (const e of ctx.event.subscribe()) {
    const sid = e.properties?.sessionID || e.data?.sessionID;
    if (!sid) continue;
    // Context guard: keep the last step's context size; check once per turn (like Claude's UserPromptSubmit), not per step.
    // bank.mjs owns the threshold; the warning stays in the system prompt (stable, cache-friendly) until compaction.
    const tok = e.data?.tokens || e.properties?.tokens;
    if (e.type === 'session.step.ended' && tok) lastTokens.set(sid, (tok.input || 0) + (tok.cache?.read || 0) + (tok.cache?.write || 0));
    if (e.type !== 'session.execution.succeeded' && e.type !== 'session.deleted') continue;
    if (e.type === 'session.execution.succeeded' && lastTokens.has(sid) && !guards.has(sid) && !(await session(sid)).child) {
      let res; try { res = JSON.parse(await bankIn({ hook_event_name: 'opencode', session_id: sid, tokens: lastTokens.get(sid) }, 'context-guard')); } catch {}
      const extra = res?.hookSpecificOutput?.additionalContext;
      if (extra) guards.set(sid, extra);
    }
    if (stubbed.has(sid)) continue;
    stubbed.add(sid);
    await stub(sid, 'opencode ' + e.type);
  } })().catch(err => console.error('bank: events:', err.message));
  await ctx.tool.hook('execute.after', async e => {
    if (e.tool !== 'read' || e.status !== 'completed' || !e.input?.path || !Array.isArray(e.result?.content)) return;
    const s = seen.get(e.sessionID) || new Set(); seen.set(e.sessionID, s);
    const parts = bank(await dir(e.sessionID), 'context', 'paths', e.input.path).split(/\n(?=<!-- rules\/\S+\.md -->$)/m);
    const fresh = parts.map(p => p.trim()).filter(p => { const m = p.match(HEADER); return m && !s.has(m[1]) && s.add(m[1]); });
    if (fresh.length) e.result.content.push({ type: 'text', text: `<memory-bank-lessons for="${e.input.path}">\n${fresh.join('\n\n')}\n</memory-bank-lessons>` });
  });
}

export default { id: 'memory-bank', setup };
