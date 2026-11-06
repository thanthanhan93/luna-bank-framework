// Reply composer: turns the fires of one hook event into one canonical reply. Used by: the guard dispatcher.
// Carries only what the ENVELOPE table (guard-effects.mjs) allows per moment: block and inject.
// Precedence: block over inject; a decision carries every message in its one reason.
// Never `allow`: permissionDecision is only `deny` (block) or context injection, so a reminder cannot auto-approve a call.
import { MOMENT_OF } from '../entity/guard.mjs';
import { ENVELOPE } from '../entity/guard-effects.mjs';
import { hookOut } from '../infra/hook.mjs';

const DEFAULT = { block: 'blocked' };
const NONE = { reply: null, errors: [] };

const eventOf = moment => Object.entries(MOMENT_OF).find(([, m]) => m === moment)?.[0];
const plain = v => v && typeof v === 'object' && !Array.isArray(v);
const keep = (x, ok) => plain(x) && typeof x.id === 'string' && x.id !== '' && ok.includes(x.effect);
const line = (x) => {
  const m = typeof x.message === 'string' ? x.message.trim() : '';
  return m ? `${x.id}: ${m}` : DEFAULT[x.effect] ? `${x.id}: ${DEFAULT[x.effect]}` : null;
};

export function composeReply(moment, fires) {
  try {
    const event = eventOf(moment), ok = ENVELOPE[moment];
    if (!event || !ok || !Array.isArray(fires)) return NONE;
    const used = fires.filter(x => keep(x, ok));
    const blocks = used.filter(x => x.effect === 'block');
    const lines = [...blocks, ...used.filter(x => x.effect !== 'block')].map(line).filter(Boolean).join('\n');
    const hasBlock = blocks.length > 0;
    let reply = {};
    if (hasBlock && moment === 'before-tool') {
      reply = hookOut(event, { permissionDecision: 'deny', permissionDecisionReason: lines });
    } else if (hasBlock) {
      reply = { decision: 'block', reason: lines };
    } else if (lines) {
      reply = hookOut(event, { additionalContext: lines });
    }
    return { reply: Object.keys(reply).length ? reply : null, errors: [] };
  } catch {
    return NONE;
  }
}
