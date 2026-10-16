// opencode adapter for the memory bank (docs/spec/memory/adapters.md#opencode). `.js`, not `.mjs`: opencode auto-loads only .js/.ts.
// Same script as Claude Code: rules (incl. global) + state + nudge + INDEX go into the system prompt;
// `paths:` lessons are appended to the result of a matching `read`, once per session (again after compaction).
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// realpath: the plugin is symlinked into opencode's plugin dir; the script sits in the same bank checkout.
const SCRIPT = fileURLToPath(new URL('../../bin/bank.mjs', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
const bank = (cwd, ...a) => { try { return execFileSync('node', [SCRIPT, ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000 }).trim(); } catch (e) { console.error('bank:', e.message); return ''; } };
// `context paths` prints each lesson after a `<!-- rules/... -->` header line.
// ponytail: a lesson body containing such an exact header line would split wrongly; upgrade: a `--json` output.
const HEADER = /^<!-- (rules\/\S+\.md) -->$/m;

// opencode v2 (verified 2.0.26): default `{ id, setup }`; v1 hooks are never called.
async function setup(ctx) {
  // Per session: cwd, system text (computed once, like SessionStart), injected lesson paths.
  // ponytail: Maps live as long as the server (a few KB per session); upgrade: drop entries on session delete.
  // ponytail: a session that runs /curate sees the old state until a new session.
  const dirs = new Map(), sys = new Map(), seen = new Map();
  // One server can serve many dirs: use the session's own directory. Not cached on failure, so a lookup error retries.
  const dir = async sid => {
    if (dirs.has(sid)) return dirs.get(sid);
    try { const d = (await ctx.session.get({ sessionID: sid }))?.location?.directory; if (d) { dirs.set(sid, d); return d; } } catch (e) { console.error('bank: session dir:', e.message); }
    return ctx.location?.directory || process.cwd();
  };
  await ctx.session.hook('context', async e => {
    let t = sys.get(e.sessionID);
    if (t === undefined) {
      const cwd = await dir(e.sessionID), rules = bank(cwd, 'context', 'rules', '--global', '--no-mirror'), index = bank(cwd, 'context', 'index');
      t = [rules && `# Memory bank\n${rules}`, index && `# Memory bank INDEX (knowledge notes in $MEMORY_BANK/knowledge/)\n${index}`].filter(Boolean).join('\n\n');
      if (dirs.has(e.sessionID)) sys.set(e.sessionID, t); // cache only once the right dir is known
    }
    if (t) e.system.push({ type: 'text', text: t });
  });
  // Compaction may drop earlier read results, so lessons are injected again afterwards.
  // Also leave a log stub (no transcript in opencode: log-stub tolerates that). ponytail: compaction only; no session-end hook verified. Stub is skipped if one exists for the session.
  await ctx.session.hook('compaction', async e => {
    seen.delete(e.sessionID);
    try { execFileSync('node', [SCRIPT, 'log-stub'], { input: JSON.stringify({ session_id: e.sessionID, cwd: await dir(e.sessionID), hook_event_name: 'opencode compaction' }), stdio: ['pipe', 'ignore', 'pipe'], timeout: 5000 }); } catch (err) { console.error('bank: log-stub:', err.message); }
  });
  await ctx.tool.hook('execute.after', async e => {
    if (e.tool !== 'read' || e.status !== 'completed' || !e.input?.path || !Array.isArray(e.result?.content)) return;
    const s = seen.get(e.sessionID) || new Set(); seen.set(e.sessionID, s);
    const parts = bank(await dir(e.sessionID), 'context', 'paths', e.input.path).split(/\n(?=<!-- rules\/\S+\.md -->$)/m);
    const fresh = parts.map(p => p.trim()).filter(p => { const m = p.match(HEADER); return m && !s.has(m[1]) && s.add(m[1]); });
    if (fresh.length) e.result.content.push({ type: 'text', text: `<memory-bank-lessons for="${e.input.path}">\n${fresh.join('\n\n')}\n</memory-bank-lessons>` });
  });
}

export default { id: 'memory-bank', setup };
