// Extract and summarize graphify, graph-node grep, block, and follow-up events from normalized tool calls. Used by: bin/feature/live-graphify-use.mjs, tools/graphify-use-measure/graphify-use-measure.mjs.
import { ROOT } from '../infra/roots.mjs';
import { graphifyNames, graphNodeSearches } from '../../guards/global/graphify-search-nudge/check.mjs';

const BLOCKED_ONCE_RE = /Blocked once:\s*"([^"]+)"/g;

/** @typedef {{ at: string | null, kind: 'graphify' | 'grep' | 'block' | 'followed', name: string }} GraphifyUseEvent */
/** @typedef {{ name: string, args?: Record<string, any>, output?: string, at?: string | null, cwd?: string | null }} ToolCallInput */

/**
 * Extract graphify, graph-node grep, block, and followed events from a session's normalized tool calls.
 *
 * @param {readonly ToolCallInput[]} toolCalls
 * @param {{ defaultCwd?: string, graphCache?: Map<string, { files: Set<string>, names: Set<string> }> }} [opts]
 * @returns {GraphifyUseEvent[]}
 */
export function collectGraphifyEvents(toolCalls, { defaultCwd = ROOT, graphCache = new Map() } = {}) {
  /** @type {GraphifyUseEvent[]} */
  const events = [];
  /** @type {Set<string>} */
  const blockedPending = new Set();

  for (const tc of toolCalls) {
    if (!tc) continue;
    const at = typeof tc.at === 'string' && tc.at ? tc.at : null;
    const args = tc.args && typeof tc.args === 'object' ? tc.args : {};

    if (tc.name === 'Bash' && typeof args.command === 'string' && args.command) {
      for (const name of graphifyNames(args.command)) {
        events.push({ at, kind: 'graphify', name });
        if (blockedPending.has(name)) {
          blockedPending.delete(name);
          events.push({ at, kind: 'followed', name });
        }
      }
    }

    const cwd = typeof tc.cwd === 'string' && tc.cwd ? tc.cwd : defaultCwd;
    for (const name of graphNodeSearches({ tool_name: tc.name, tool_input: args, cwd }, graphCache)) {
      events.push({ at, kind: 'grep', name });
    }

    if (typeof tc.output === 'string' && tc.output.includes('Blocked once:')) {
      BLOCKED_ONCE_RE.lastIndex = 0;
      for (const m of tc.output.matchAll(BLOCKED_ONCE_RE)) {
        const name = m[1];
        if (!name) continue;
        events.push({ at, kind: 'block', name });
        blockedPending.add(name);
      }
    }
  }

  return events;
}

/**
 * Aggregate graphify, grep, block, and followed counts from extracted events.
 *
 * @param {readonly GraphifyUseEvent[]} events
 * @returns {{ graphify: number, grep: number, blocks: number, blocksFollowed: number }}
 */
export function summarizeGraphifyEvents(events) {
  let graphify = 0;
  let grep = 0;
  let blocks = 0;
  let blocksFollowed = 0;
  for (const ev of events) {
    if (ev.kind === 'graphify') graphify++;
    else if (ev.kind === 'grep') grep++;
    else if (ev.kind === 'block') blocks++;
    else if (ev.kind === 'followed') blocksFollowed++;
  }
  return { graphify, grep, blocks, blocksFollowed };
}
