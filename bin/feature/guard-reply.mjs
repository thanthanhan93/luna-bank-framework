// Reply composer: turns the fires of one hook event into one canonical reply. Used by: the guard dispatcher (task 8).
// Precedence: block over ask over the rest; a decision carries every message in its one reason.
// Never `allow`: permissionDecision is only `deny` or `ask`, so a remind cannot auto-approve a call.
// Overlap: two rewrites (or two replaces) without a block apply neither and give one `overlap` error per pair.
import { MOMENT_OF } from '../entity/guard.mjs';
import { hookOut } from '../infra/hook.mjs';

export const REPLY_EFFECTS = ['block', 'ask', 'inject', 'continue', 'replace', 'rewrite'];
export const SILENT_EFFECTS = ['snapshot', 'fix', 'relay'];

const SUPPORT = {
  'prompt-submit': ['block', 'inject'],
  'before-tool': ['block', 'ask', 'inject', 'rewrite'],
  'after-tool': ['block', 'inject', 'replace'],
  'turn-end': ['continue'],
  'pre-compact': ['block'],
};
const DEFAULT = { block: 'blocked', ask: 'confirm', continue: 'continue' };
const NONE = { reply: null, errors: [] };

const eventOf = moment => Object.entries(MOMENT_OF).find(([, m]) => m === moment)?.[0];
const plain = v => v && typeof v === 'object' && !Array.isArray(v);
const keep = (x, ok) => plain(x) && typeof x.id === 'string' && x.id !== '' && ok.includes(x.effect)
  && (!['rewrite', 'replace'].includes(x.effect) || plain(x.rewrite));
const line = (x) => {
  const m = typeof x.message === 'string' ? x.message.trim() : '';
  return m ? `${x.id}: ${m}` : DEFAULT[x.effect] ? `${x.id}: ${DEFAULT[x.effect]}` : null;
};
const pairs = list => list.flatMap((a, i) => list.slice(i + 1).map(b => ({ ids: [a.id, b.id], kind: 'overlap' })));

export function composeReply(moment, fires) {
  try {
    const event = eventOf(moment), ok = SUPPORT[moment];
    if (!event || !ok || !Array.isArray(fires)) return NONE;
    const used = fires.filter(x => keep(x, ok));
    const of = e => used.filter(x => x.effect === e);
    const blocks = of('block'), asks = of('ask'), conts = of('continue');
    const rest = used.filter(x => !['block', 'ask'].includes(x.effect));
    const lines = [...blocks, ...asks, ...rest].map(line).filter(Boolean).join('\n');
    const errors = [], fields = {};
    for (const [effect, key] of [['rewrite', 'updatedInput'], ['replace', 'updatedToolOutput']]) {
      const list = of(effect);
      if (blocks.length) continue;
      if (list.length === 1) fields[key] = list[0].rewrite;
      else errors.push(...pairs(list));
    }
    let reply = {};
    if (blocks.length && moment === 'before-tool') {
      reply = hookOut(event, { permissionDecision: 'deny', permissionDecisionReason: lines });
    } else if (blocks.length || conts.length) {
      reply = { decision: 'block', reason: lines };
    } else if (asks.length) {
      reply = hookOut(event, { permissionDecision: 'ask', permissionDecisionReason: lines, ...fields });
    } else if (lines || Object.keys(fields).length) {
      reply = hookOut(event, { ...(lines && { additionalContext: lines }), ...fields });
    }
    return { reply: Object.keys(reply).length ? reply : null, errors };
  } catch {
    return NONE;
  }
}
