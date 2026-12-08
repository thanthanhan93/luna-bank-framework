// Counts graphify commands, graph-node searches, guard blocks and follow-ups in transcripts. Used by: node tools/graphify-use-measure/graphify-use-measure.mjs [--days N] [--since ISO] [--projects DIR].
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectGraphifyEvents, summarizeGraphifyEvents } from '../../bin/source/graphify-use.mjs';
import { graphifyNames } from '../../guards/global/graphify-search-nudge/check.mjs';

const NUDGE = 'graphify-search-nudge';

/** @typedef {import('../../bin/source/graphify-use.mjs').ToolCallInput} ToolCallInput */

/** @param {unknown} content */
function extractResultText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
}

/** @param {string} dir @param {string[]} [out] */
const walk = (dir, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
};

/**
 * @param {string} file
 * @param {Map<string, { files: Set<string>, names: Set<string> }>} graphCache
 */
function scan(file, graphCache) {
  let nudgedAt = -1;
  let usedAfterNudge = false;
  let i = 0;
  /** @type {ToolCallInput[]} */
  const toolCalls = [];
  /** @type {Map<string, number>} */
  const byToolId = new Map();

  for (const line of readFileSync(file, 'utf8').split('\n')) {
    i++;
    if (!line) continue;
    if (nudgedAt < 0 && line.includes(NUDGE) && /additionalContext|hook_additional_context|hookSpecificOutput|additional context/i.test(line)) nudgedAt = i;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const content = o?.message?.content;
    if (!Array.isArray(content)) continue;
    const at = typeof o.timestamp === 'string' && o.timestamp ? o.timestamp : null;
    const cwd = typeof o.cwd === 'string' && o.cwd ? o.cwd : null;
    for (const c of content) {
      if (c?.type === 'tool_use') {
        const input = c.input && typeof c.input === 'object' ? c.input : {};
        const name = String(c.name || '');
        const idx = toolCalls.length;
        toolCalls.push({ name, args: input, output: '', at, cwd });
        if (typeof c.id === 'string' && c.id) byToolId.set(c.id, idx);
        if (nudgedAt >= 0 && i > nudgedAt && name === 'Bash' && typeof input.command === 'string' && graphifyNames(input.command).length) {
          usedAfterNudge = true;
        }
      } else if (c?.type === 'tool_result' && typeof c.tool_use_id === 'string' && byToolId.has(c.tool_use_id)) {
        const idx = /** @type {number} */ (byToolId.get(c.tool_use_id));
        const out = extractResultText(c.content);
        if (out) toolCalls[idx].output = toolCalls[idx].output ? `${toolCalls[idx].output}\n${out}` : out;
      }
    }
  }

  const counts = summarizeGraphifyEvents(collectGraphifyEvents(toolCalls, { graphCache }));
  return {
    used: counts.graphify > 0,
    nudged: nudgedAt >= 0,
    usedAfterNudge,
    ...counts,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (/** @type {string} */ name, /** @type {string | number} */ dflt) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : dflt;
  };
  const since = arg('--since', '') ? Date.parse(String(arg('--since', ''))) : Date.now() - Number(arg('--days', 14)) * 864e5;
  const root = String(arg('--projects', join(homedir(), '.claude', 'projects')));
  const graphCache = new Map();
  const mkBucket = () => ({ sessions: 0, used: 0, nudged: 0, nudgedUsedAfter: 0, graphify: 0, grep: 0, blocks: 0, blocksFollowed: 0 });
  const tally = { main: mkBucket(), subagent: mkBucket() };

  for (const proj of readdirSync(root)) {
    if (!proj.includes('luna-bank-framework') || proj.startsWith('-private-tmp')) continue;
    for (const f of walk(join(root, proj))) {
      if (statSync(f).mtimeMs < since) continue;
      const t = tally[f.includes('/subagents/') ? 'subagent' : 'main'];
      const r = scan(f, graphCache);
      t.sessions++;
      if (r.used) t.used++;
      if (r.nudged) { t.nudged++; if (r.usedAfterNudge) t.nudgedUsedAfter++; }
      t.graphify += r.graphify;
      t.grep += r.grep;
      t.blocks += r.blocks;
      t.blocksFollowed += r.blocksFollowed;
    }
  }
  console.log(JSON.stringify({ since: new Date(since).toISOString(), ...tally }, null, 1));
}
