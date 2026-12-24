// Session-start context output (rules, index, skills, glossary, protocol) and its budgets. Used by: bin/cmd/context.mjs, bin/feature/bank/check.mjs, bin/feature/curate/inputs.mjs, bin/feature/session/project-cmd.mjs.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK, NO_BANK, ROOT } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { sessionProjects } from '../../entity/session-projects.mjs';
import { dirs, load, load2, clip, cap } from '../../infra/fs.mjs';
import { SKILLS_DIR, skillsDir, skillFile, skillIndexLine, fullDesc } from '../../entity/skill.mjs';
import { rulesOf } from '../../entity/rule.mjs';
import { CONTEXT_LAYERS } from '../../entity/layers.mjs';
import { SWITCHABLE, SUBAGENT_SWITCHABLE, offSet, isOff, setOff } from '../../entity/context-switch.mjs';
import { indexItems, INDEX_HEADER } from '../../entity/note.mjs';
import { CLIS } from '../../entity/guard.mjs';
import { curateDir, BG_SKIP_FILE } from '../../entity/cache.mjs';
import { noticeRun, readyRuns, READY_NOTICE_TAIL, STATES } from '../../entity/run-state.mjs';
import { orcaTerminalHandle, isOrcaDispatched, isValidHandle, readSessionHandle, resolveSessionRole, writeRoleEntry, markWorkerSession, botRoleFromCwd } from '../../entity/role-map.mjs';
import { botContext } from '../../entity/bot.mjs';
import { groupContextBlocks, groupListText, guideText, groupNotebook, groupDir, isGroupMemoryOn, inboxText, meDroppedSectionsText } from '../../entity/group-memory.mjs';
import { readJson } from '../../infra/util.mjs';

export const PROTOCOL = new URL('../../../prompts/protocol/protocol.md', import.meta.url);
const GLOSSARY = new URL('../../../prompts/protocol/glossary.md', import.meta.url);
const GROUP_PROTOCOL = new URL('../../../prompts/group-protocol.md', import.meta.url);
const BANK_BIN = fileURLToPath(new URL('../../bank.mjs', import.meta.url));
const BANK_REF = fileURLToPath(new URL('../../../prompts/protocol', import.meta.url)).replace(/\/$/, '');
/** @param {string} t */
const resolve = t => t.trim().replaceAll('${MEMORY_BANK:-$HOME/bank}', BANK).replaceAll('${BANK_BIN}', BANK_BIN).replaceAll('${BANK_REF}', BANK_REF);
export const protocol = () => resolve(load2(PROTOCOL));
export const glossary = () => resolve(load2(GLOSSARY));
export const groupProtocol = () => resolve(load2(GROUP_PROTOCOL));
export const glossaryOutput = () => (glossary() || `bank: glossary.md missing at ${GLOSSARY.pathname}`) + '\n';
export const protocolOutput = () => (protocol() || `bank: protocol.md missing at ${PROTOCOL.pathname}`) + '\n';
/** Claude Code replaces a SessionStart hook command's stdout above this many UTF-16 code units with an output-too-large notice. */
export const PROTOCOL_PART_LIMIT = 10000;
/**
 * Offsets of `## ` headings outside fenced code blocks, excluding the first line.
 * @param {string} text
 * @returns {number[]}
 */
function sectionStarts(text) {
  /** @type {number[]} */
  const starts = [];
  /** @type {string} */
  let fenceChar = '';
  let fenceLen = 0, at = 0;
  for (const line of text.split('\n')) {
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceChar) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) fenceChar = '';
    } else if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fenceChar = open[1][0];
      fenceLen = open[1].length;
    } else if (at > 0 && line.startsWith('## ')) {
      starts.push(at);
    }
    at += line.length + 1;
  }
  return starts;
}
/**
 * Split text at the `## ` section boundary nearest its midpoint.
 * @param {string} text
 * @returns {[string, string]}
 */
export function splitProtocol(text) {
  const starts = sectionStarts(text);
  if (!starts.length) return [text, ''];
  /** @type {number} */
  let best = starts[0];
  for (const i of starts) if (Math.abs(i * 2 - text.length) < Math.abs(best * 2 - text.length)) best = i;
  return [text.slice(0, best), text.slice(best)];
}
/** @returns {[string, string]} */
export const protocolParts = () => splitProtocol(protocolOutput());
const RULES_HEAD = '# Bank rules: lessons that apply to this work; follow them\n\n';
const RULES_PAST_CAP = '\n\n# Bank rules past the output cap: Read each file now and follow it\n';
/** @param {string | string[]} proj @param {boolean} [global] @param {number} [max] @param {string} [bank] */
export function rulesOutput(proj, global = false, max = Infinity, bank = BANK) {
  const projs = Array.isArray(proj) ? proj : proj ? [proj] : [];
  const rs = /** @type {Array<[string, { body: string }]>} */ ([...(global ? rulesOf('global', bank) : []), ...projs.flatMap(p => (p ? rulesOf(p, bank) : []))]).map(([rel, p]) => [join(bank, rel), p.body.trim()]).filter(([, b]) => b);
  if (!rs.length) return '\n';
  /** @param {number} k */
  const out = k => RULES_HEAD + rs.slice(0, k).map(r => r[1]).join('\n\n') + (k < rs.length ? RULES_PAST_CAP + rs.slice(k).map(([f]) => `- ${f}`).join('\n') : '') + '\n';
  let k = rs.length;
  while (k > 0 && out(k).length >= max) k--;
  return out(k);
}

const MIN_MS = 6e4, HOUR_MS = 36e5, DAY_MS = 24 * HOUR_MS;
/** @param {number} ms */
const age = ms => ms < HOUR_MS ? `${Math.floor(ms / MIN_MS)}m` : ms < DAY_MS ? `${Math.floor(ms / HOUR_MS)}h` : `${Math.floor(ms / DAY_MS)}d`;

/** @param {string} proj @param {number} [now] */
export function curateNoticeLine(proj, now = Date.now()) {
  try {
    const dir = curateDir(BANK), n = noticeRun(dir, proj, now);
    /** @param {string} p */
    const of = p => p === proj ? '' : ` (project ${p})`;
    const rr = readyRuns(dir, now);
    if (rr.length >= 2) return `${rr.length} curate runs ready (projects ${rr.map(r => r.project).join(', ')})${READY_NOTICE_TAIL}`;
    if (n?.status.state === STATES.ready) return `curate run ${n.run} ready (${age(now - n.status.at)})${READY_NOTICE_TAIL}${of(n.status.project)}`;
    if (n) return `bg curate failed: ${n.status.step} (${age(now - n.status.at)} ago)${of(n.status.project)}`;
    const s = readJson(join(dir, BG_SKIP_FILE));
    return now - s.at < cfg('curate.skip_notice_ms') ? `bg curate skipped: ${s.reason} (${age(now - s.at)} ago)${s.project ? of(s.project) : ''}` : '';
  } catch { return ''; }
}

/** @param {string | string[]} proj */
export function indexRows(proj) {
  const projs = Array.isArray(proj) ? proj : proj ? [proj] : [];
  const groups = [];
  for (const scope of [...new Set([...projs, 'global'].filter(Boolean))]) {
    const items = indexItems(scope);
    if (items.length) groups.push([scope, items]);
  }
  return { groups, all: groups.flatMap(([s, i]) => [`## ${s}`, ...i]) };
}

/** @param {string | string[]} proj */
export function indexOutput(proj) {
  const { all } = indexRows(proj);
  if (!all.length) return '';
  return [INDEX_HEADER, ...all].join('\n') + '\n';
}

/** @param {string | string[]} proj @param {string} [bank] @returns {string} */
export function skillsOutput(proj, bank = BANK) {
  if (Array.isArray(proj)) return proj.map(p => skillsOutput(p, bank)).filter(Boolean).join('\n');
  if (!proj) return '';
  const root = skillsDir(proj, bank), items = [];
  for (const name of dirs(root).sort()) {
    const file = skillFile(root, name), p = existsSync(file) ? load(file) : null;
    const desc = p && p.fm ? fullDesc(p.raw) : '';
    if (!desc) continue;
    items.push(skillIndexLine(name, desc, file));
  }
  if (!items.length) return '';
  const head = `# SKILLS: project skills under ${bank}/${SKILLS_DIR}/${proj} (read the SKILL.md when a trigger matches)`;
  /** @param {number} n */
  const more = n => `- (+${n} more not listed)`;
  /** @param {string[]} ls */
  const size = ls => ls.join('\n').length + 1;
  const sliceWarn = Math.floor(cfg('context.slice_max_chars') * cfg('context.warn_percent') / 100);
  let shown = items;
  while (shown.length && size([head, ...shown, ...(shown.length < items.length ? [more(items.length - shown.length)] : [])]) >= sliceWarn) shown = shown.slice(0, -1);
  return [head, ...shown, ...(shown.length < items.length ? [more(items.length - shown.length)] : [])].join('\n') + '\n';
}

const SWITCH_NOTE = 'note: rules = project rules (opencode: also global rules); skills = project learned skills; global rules on Claude Code (~/.claude/rules/bank) and global, framework and system skills (the CLI skills dir) are not switched';

/** @param {string} sub @param {string[]} args */
function switchMain(sub, args) {
  if (!existsSync(BANK)) { console.log(NO_BANK); return 0; }
  const subagent = args.includes('--subagent'), names = args.filter(n => n !== '--subagent');
  const all = subagent ? SUBAGENT_SWITCHABLE : SWITCHABLE, group = subagent ? 'subagent' : 'main';
  const bad = names.filter(n => !all.includes(n));
  if (bad.length) { console.error(`bank: unknown context name ${bad.join(', ')}; use ${all.join(' | ')}`); return 0; }
  /** @param {string} label @param {(string | undefined)[]} list @param {(string | undefined)[]} group */
  const line = (label, list, group) => `${label} off: ${list.join(', ') || 'none'}; on: ${group.filter(n => !list.includes(n)).join(', ') || 'none'}`;
  try {
    if (sub === 'status') console.log(`${line('main', [...offSet(BANK)], SWITCHABLE)}\n${line('subagent', [...offSet(BANK, 'subagent')], SUBAGENT_SWITCHABLE)}`);
    else {
      const off = setOff(BANK, names.length ? names : /** @type {string[]} */ (all), sub === 'off', group);
      console.log(subagent ? `${line('subagent', off, all)}; applies at the next subagent start` : `${line('main', off, all)}; applies at the next session start, /clear or /compact`);
    }
    console.log(SWITCH_NOTE);
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(/** @type {Error} */ (e).message)}`); }
  return 0;
}

const SUBAGENT_WRAP = text => JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: text } });
const SUBAGENT_TRUNC = '\n[truncated to fit hook output limit]';

/** @param {string} text @param {number} maxChars */
function cutLines(text, maxChars) {
  if (text.length <= maxChars) return { text, kept: text.length };
  if (maxChars <= SUBAGENT_TRUNC.length) return { text: SUBAGENT_TRUNC.slice(0, Math.max(0, maxChars)), kept: 0 };
  const budget = maxChars - SUBAGENT_TRUNC.length;
  let out = '';
  for (const line of text.split('\n')) {
    const next = out ? `${out}\n${line}` : line;
    if (next.length > budget) break;
    out = next;
  }
  if (!out) {
    let n = budget;
    if (n > 0 && /[\ud800-\udbff]/.test(text[n - 1])) n--;
    out = text.slice(0, n);
  }
  return { text: out + SUBAGENT_TRUNC, kept: out.length };
}

/** @param {string[]} blocks @param {number} limit */
function fitClaudeSubagent(blocks, limit) {
  const full = blocks.join('\n\n');
  if (SUBAGENT_WRAP(full).length <= limit) return { text: full, truncated: false, cut: [] };
  const minKeep = blocks.map(b => Math.min(b.length, Math.min(b.split('\n')[0].length, 200) + SUBAGENT_TRUNC.length + 1));
  const render = f => {
    const cuts = blocks.map((b, i) => cutLines(b, Math.min(b.length, Math.max(minKeep[i], Math.floor(b.length * f)))));
    return { text: cuts.map(c => c.text).join('\n\n'), cuts };
  };
  const cutOf = r => blocks.map((b, i) => ({ block: b, chars: b.length - r.cuts[i].kept })).filter(c => c.chars > 0);
  let lo = 0, hi = 1, best = render(0);
  if (SUBAGENT_WRAP(best.text).length > limit) return { text: best.text, truncated: true, cut: cutOf(best) };
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    const candidate = render(mid);
    if (SUBAGENT_WRAP(candidate.text).length <= limit) { best = candidate; lo = mid; } else hi = mid;
  }
  return { text: best.text, truncated: true, cut: cutOf(best) };
}

/** @param {string} text @param {number} limit */
function capGroupHook(text, limit) {
  if (text.length < limit) return { text, cut: 0 };
  const marker = '\n[truncated to output cap]\n';
  const out = cap(text, limit);
  const kept = out.endsWith(marker) ? out.length - marker.length : out.length;
  return { text: out, cut: Math.max(0, text.length - kept) };
}

/** @param {string} block */
function blockLabel(block) {
  const head = block.split('\n')[0];
  if (head === '# How I work (me.md)') return 'me.md';
  const g = /^# Group (\S+) guide$/.exec(head);
  if (g) return 'guide.md';
  if (head === '# Groups') return 'groups list';
  return head.slice(0, 40);
}

/** @param {string[]} args */
function subagentMain(args) {
  const cli = args[args.indexOf('--cli') + 1], worker = args.includes('--worker');
  if (!args.includes('--cli') || !CLIS.includes(cli)) { console.error(`usage: bank context subagent --cli <${CLIS.join('|')}> [--worker]`); return 0; }
  if (!existsSync(BANK)) return 0;
  try {
    const claude = cli === 'claude', sliceMax = cfg('context.slice_max_chars');
    let text;
    if (isGroupMemoryOn()) {
      const blocks = groupContextBlocks({ cwd: process.cwd(), mode: worker ? 'worker' : 'subagent', bank: BANK });
      text = blocks.join('\n\n');
      if (!text) return 0;
      if (claude) {
        const limit = Math.min(PROTOCOL_PART_LIMIT, sliceMax);
        const fitted = fitClaudeSubagent(blocks, limit);
        text = fitted.text;
        if (fitted.truncated) {
          const what = fitted.cut.map(c => `${c.chars} chars from ${blockLabel(c.block)}`).join(', ');
          console.error(`bank: subagent context over ${limit} chars; truncated${what ? ` ${what}` : ''}`);
        }
      }
    } else {
      const p = sessionProjects(), off = offSet(BANK, 'subagent');
      const rules = off.has('rules') ? '' : (claude ? rulesOutput(p, false, sliceMax) : rulesOutput(p, true)).trim(), skills = off.has('skills') ? '' : skillsOutput(p).trim();
      text = [rules, skills].filter(Boolean).join('\n\n');
      if (!text) return 0;
      if (claude && text.length >= sliceMax) {
        text = rules;
        console.error(`bank: subagent context over ${sliceMax} chars; dropped skills`);
      }
    }
    process.stdout.write(claude ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: text } }) : text + '\n');
  } catch (e) { (cli === 'claude' ? console.error : console.log)(`bank: context subagent failed: ${clip(/** @type {Error} */ (e).message)}`); }
  return 0;
}

/** @param {string[]} rest */
function groupNotebookMain(rest) {
  const name = rest[0];
  if (!name) { console.error('usage: bank context group <name>'); return 0; }
  if (!existsSync(BANK)) return 0;
  if (!existsSync(groupDir(name, BANK))) { console.error(`bank: context group: unknown group ${name}`); return 0; }
  const text = groupNotebook(name, BANK);
  if (text) process.stdout.write(text + '\n');
  return 0;
}

function defaultWorkerWhenOrcaGroup(roleInfo, handle, cwd, sessionId = '') {
  if (!isGroupMemoryOn()) return roleInfo;
  if (roleInfo.hit && roleInfo.mode === 'main') return roleInfo;
  if (roleInfo.mode === 'worker') return roleInfo;
  if (botRoleFromCwd(cwd)) return roleInfo;
  const h = isValidHandle(handle) ? handle : '';
  const s = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!h && !s) return roleInfo;
  return isOrcaDispatched({ handle: h, sessionId: s }) ? { ...roleInfo, mode: 'worker' } : roleInfo;
}

/** @param {string[]} args */
async function roleMain(args) {
  const si = args.indexOf('--session'), sid = si >= 0 ? (args[si + 1] || '') : '';
  if (!existsSync(BANK)) {
    process.stdout.write(JSON.stringify({ hit: false, role: null, mode: 'main' }) + '\n');
    return 0;
  }
  const handle = (sid ? readSessionHandle(sid, BANK) : '') || orcaTerminalHandle();
  const sessionId = String(process.env.ORCA_AGENT_SESSION_ID || '').trim();
  const r = defaultWorkerWhenOrcaGroup(await resolveSessionRole({ handle, cwd: process.cwd(), bank: BANK, source: 'opencode' }), handle, process.cwd(), sessionId);
  if (r.hit && r.role && sid) markWorkerSession(sid, BANK, r.role);
  const botCtx = !handle && r.hit && r.role && r.mode !== 'worker' && botRoleFromCwd(process.cwd()) === r.role ? botContext(r.role) : null;
  process.stdout.write(JSON.stringify({ hit: r.hit, role: r.role, mode: r.mode, ...(botCtx ? { context: botCtx } : {}) }) + '\n');
  return 0;
}

async function leadMain() {
  if (!existsSync(BANK)) return 0;
  const handle = orcaTerminalHandle();
  const sessionId = String(process.env.ORCA_AGENT_SESSION_ID || '').trim();
  const prev = defaultWorkerWhenOrcaGroup(await resolveSessionRole({ handle, cwd: process.cwd(), bank: BANK, source: 'context lead', logMiss: false }), handle, process.cwd(), sessionId);
  if (handle && isValidHandle(handle)) writeRoleEntry(handle, 'lead', { bank: BANK });
  if (!isGroupMemoryOn() || prev.mode !== 'worker') return 0;
  const parts = [groupProtocol().trim(), meDroppedSectionsText(BANK), inboxText(process.cwd(), BANK)].filter(Boolean);
  if (parts.length) process.stdout.write(parts.join('\n\n') + '\n');
  return 0;
}

/** @param {string[]} args */
export async function contextMain([sub, ...rest]) {
  if (sub === 'lead') return leadMain();
  if (sub === 'agent') {
    const role = rest[0];
    if (!['extractor', 'drafter'].includes(role)) {
      console.error('usage: bank context agent <extractor|drafter>');
      return 0;
    }
    if (!existsSync(BANK)) return 0;
    try {
      const { buildRolePrompt } = await import('../../entity/role-prompt.mjs');
      process.stdout.write(cap(buildRolePrompt(role, ROOT)));
    } catch (e) { console.error(`bank: context agent ${role} failed: ${clip(/** @type {Error} */ (e).message)}`); return 1; }
    return 0;
  }
  if (sub === 'role') return roleMain(rest);
  if (sub === 'off' || sub === 'on' || sub === 'status') return switchMain(sub, rest);
  if (sub === 'subagent') return subagentMain(rest);
  if (sub === 'group') return groupNotebookMain(rest);
  if (![...CONTEXT_LAYERS.map(l => l.context), 'glossary', 'protocol'].includes(sub)) {
    console.error('usage: bank context <rules [--global] | index | skills | glossary [--inbox] [--group] | protocol [--part 1|2] [--group] | lead | agent <role> | group <name> | role [--session <id>] | subagent --cli <claude|opencode> | off|on [--subagent] [name...] | status>');
    return 0;
  }
  const partArg = sub === 'protocol' && rest.includes('--part') ? rest[rest.indexOf('--part') + 1] : '';
  if (sub === 'protocol' && rest.includes('--part') && partArg !== '1' && partArg !== '2') {
    console.error('usage: bank context protocol [--part 1|2]');
    return 0;
  }
  if (sub === 'rules' && !existsSync(BANK)) { console.error(NO_BANK); return 0; } // stderr: Claude Code adds hook stdout to the model context, and with no bank nothing should reach the model
  if (!existsSync(BANK)) return 0;
  const groupOn = isGroupMemoryOn();
  if (rest.includes('--group') && (sub === 'glossary' || sub === 'protocol') && !groupOn) return 0;
  const handle = orcaTerminalHandle();
  const sessionId = String(process.env.ORCA_AGENT_SESSION_ID || '').trim();
  const roleInfo = defaultWorkerWhenOrcaGroup(await resolveSessionRole({ handle, cwd: process.cwd(), bank: BANK, source: `context ${sub}` }), handle, process.cwd(), sessionId);
  if (roleInfo.mode === 'worker') {
    const allowed = /** @type {readonly string[]} */ (SUBAGENT_SWITCHABLE).includes(sub) || (groupOn && sub === 'protocol');
    if (!allowed || ((sub === 'rules' || sub === 'skills') && isOff(BANK, sub, 'subagent'))) return 0;
  } else {
    const botCtx = !handle && roleInfo.hit && roleInfo.role && botRoleFromCwd(process.cwd()) === roleInfo.role ? botContext(roleInfo.role) : null;
    if (botCtx && !botCtx.includes(sub)) return 0;
    if (isOff(BANK, sub)) return 0;
  }
  try {
    const p = sessionProjects();
    if (groupOn) {
      const limit = Math.min(PROTOCOL_PART_LIMIT, cfg('context.slice_max_chars'));
      const cmdName = sub === 'glossary' && rest.includes('--inbox') ? 'glossary --inbox' : sub;
      /** @param {string} text @param {string} label @param {boolean} [newline] */
      const writeGroup = (text, label, newline = true) => {
        const fitted = capGroupHook(text, limit);
        if (fitted.cut > 0) console.error(`bank: context ${cmdName} over ${limit} chars; cut ${fitted.cut} chars from ${label}`);
        process.stdout.write(newline ? fitted.text + '\n' : fitted.text);
      };
      if (sub === 'glossary') {
        if (rest.includes('--inbox')) {
          const text = inboxText(process.cwd(), BANK);
          if (text) writeGroup(text, 'inbox');
        } else {
          const me = groupContextBlocks({ cwd: process.cwd(), mode: 'main', bank: BANK }).find(b => b.startsWith('# How I work (me.md)'));
          const list = roleInfo.mode === 'worker' ? '' : groupListText(process.cwd(), BANK);
          const parts = [me, list].filter(Boolean);
          if (parts.length) writeGroup(parts.join('\n\n'), parts.length > 1 ? 'me.md and group list' : 'me.md');
        }
      } else if (sub === 'protocol') {
        const guide = guideText(process.cwd(), BANK);
        const out = roleInfo.mode === 'worker'
          ? (partArg === '1' ? '' : (guide ? guide + '\n' : ''))
          : partArg === '1' ? groupProtocol() : partArg === '2' ? (guide ? guide + '\n' : '') : [groupProtocol().trim(), guide].filter(Boolean).join('\n\n') + '\n';
        const label = roleInfo.mode === 'worker' ? 'guide.md'
          : partArg === '1' ? 'group protocol'
          : partArg === '2' ? 'guide.md'
          : 'group protocol and guide';
        if (out) writeGroup(out, label, false);
      } else if (sub === 'rules') {
        if (roleInfo.mode === 'worker') {
          const me = groupContextBlocks({ cwd: process.cwd(), mode: 'worker', bank: BANK }).find(b => b.startsWith('# How I work (me.md)'));
          if (me) writeGroup(me, 'me.md');
        }
      } else if (sub !== 'skills') process.stdout.write(cap(indexOutput(p)));
    } else if (sub === 'rules') {
      process.stdout.write(rest.includes('--global') ? rulesOutput(p, true) : rulesOutput(p, false, cfg('context.slice_max_chars')));
    } else if (sub === 'glossary') {
      if (!rest.includes('--inbox')) process.stdout.write(cap(glossaryOutput()));
    } else if (sub === 'protocol') process.stdout.write(cap(partArg ? protocolParts()[Number(partArg) - 1] : protocolOutput()));
    else if (sub === 'skills') process.stdout.write(cap(skillsOutput(p)));
    else process.stdout.write(cap(indexOutput(p)));
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(/** @type {Error} */ (e).message)}`); }
  return 0;
}
