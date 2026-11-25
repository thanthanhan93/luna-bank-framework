// Session-start context output (rules, works, index, skills, glossary, protocol) and its budgets. Used by: bin/cmd/context.mjs, bin/feature/check.mjs, bin/feature/curate/inputs.mjs.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK, NO_BANK, ROOT, OUT_MAX } from '../infra/roots.mjs';
import { project, git, worktrees } from '../infra/git.mjs';
import { dirs, load, load2, clip, cap } from '../infra/fs.mjs';
import { SKILLS_DIR, skillsDir, skillFile, skillIndexLine, fullDesc } from '../entity/skill.mjs';
import { rulesOf } from '../entity/rule.mjs';
import { CONTEXT_LAYERS } from '../entity/layers.mjs';
import { SWITCHABLE, SUBAGENT_SWITCHABLE, offSet, isOff, setOff } from '../entity/context-switch.mjs';
import { indexItems } from '../entity/note.mjs';
import { CLIS } from '../entity/guard.mjs';
import { claimKey, bdir, items, itemRel, worktreeLines } from '../entity/backlog.mjs';
import { logs } from '../entity/log-list.mjs';
import { curateDir, BG_SKIP_FILE, readSyncFail } from '../entity/cache.mjs';
import { noticeRun, readyRuns, READY_NOTICE_TAIL, STATES } from '../entity/run-state.mjs';
import { orcaTerminalHandle, resolveHandleRole, markWorkerSession } from '../entity/role-map.mjs';
import { readJson } from '../infra/util.mjs';

// Context limits warn only, nothing is shed: one owner (check and bank import these). OUT_MAX (hard cap) lives in infra/roots.mjs; RULES_WARN is the rules size warn; SKILLS_DESC_WARN the learned-skill description warn; CONTEXT_WARN the whole session-start load warn (glossary, protocol, rules, index, skills, works).
export const INDEX_MAX = 120, SKILLS_MAX = 40, SKILLS_DESC_WARN = 10000, OUT_WARN = 9000, RULES_WARN = 10000, CONTEXT_WARN = 45000;
const CLEANUP_MAX = 10; // internal to worksOutput: worktree cleanup block lines

// Glossary and protocol print from their own commands (`context protocol`, own output cap); global rules only with 'global'.
export const PROTOCOL = new URL('../../protocol/protocol.md', import.meta.url);
const GLOSSARY = new URL('../../protocol/glossary.md', import.meta.url); // printed at session start (own command, own cap), before the protocol
const BANK_BIN = fileURLToPath(new URL('../bank.mjs', import.meta.url));
const BANK_REF = fileURLToPath(new URL('../../protocol/', import.meta.url)).replace(/\/$/, '');
const resolve = t => t.trim().replaceAll('${MEMORY_BANK:-$HOME/bank}', BANK).replaceAll('${BANK_BIN}', BANK_BIN).replaceAll('${BANK_REF}', BANK_REF); // print the resolved path
export const protocol = () => resolve(load2(PROTOCOL));
export const glossary = () => resolve(load2(GLOSSARY));
export const glossaryOutput = () => (glossary() || `bank: glossary.md missing at ${GLOSSARY.pathname}`) + '\n';
export const protocolOutput = () => (protocol() || `bank: protocol.md missing at ${PROTOCOL.pathname}`) + '\n';
const RULES_HEAD = '# Bank rules: lessons that apply to this work; follow them\n\n';
const RULES_PAST_CAP = '\n\n# Bank rules past the output cap: Read each file now and follow it\n';
// Whole rules only, in order, under max chars: the rule that would pass max and every rule after it are listed by path, never cut mid-rule. Default max: everything prints (check warns when the bodies pass RULES_WARN).
export function rulesOutput(proj, global = false, max = Infinity) {
  const rs = [...(global ? rulesOf('global') : []), ...(proj ? rulesOf(proj) : [])].map(([rel, p]) => [join(BANK, rel), p.body.trim()]).filter(([, b]) => b);
  if (!rs.length) return '\n';
  const out = k => RULES_HEAD + rs.slice(0, k).map(r => r[1]).join('\n\n') + (k < rs.length ? RULES_PAST_CAP + rs.slice(k).map(([f]) => `- ${f}`).join('\n') : '') + '\n';
  let k = rs.length;
  while (k > 0 && out(k).length >= max) k--; // the most whole rules that fit with the rest listed
  return out(k);
}

const SKIP_NOTICE_MS = 24 * 36e5, MIN_MS = 6e4, HOUR_MS = 36e5, DAY_MS = 24 * HOUR_MS; // skip notice window; age units
// Age rule: under 1 h in minutes (`40m`), under 1 day in hours (`2h`), else days (`3d`).
const age = ms => ms < HOUR_MS ? `${Math.floor(ms / MIN_MS)}m` : ms < DAY_MS ? `${Math.floor(ms / HOUR_MS)}h` : `${Math.floor(ms / DAY_MS)}d`;

// One notice line for the bg curate state (ready > failed > skipped; 2+ ready runs: one count line; any ready line says background curate is paused), any project's, with a ` (project <p>)` suffix when it is not proj, or ''. Files only; any error drops the line.
export function curateNoticeLine(proj, now = Date.now()) {
  try {
    const dir = curateDir(BANK), n = noticeRun(dir, proj, now);
    const of = p => p === proj ? '' : ` (project ${p})`;
    const rr = readyRuns(dir, now);
    if (rr.length >= 2) return `${rr.length} curate runs ready (projects ${rr.map(r => r.project).join(', ')})${READY_NOTICE_TAIL}`;
    if (n?.status.state === STATES.ready) return `curate run ${n.run} ready (${age(now - n.status.at)})${READY_NOTICE_TAIL}${of(n.status.project)}`;
    if (n) return `bg curate failed: ${n.status.step} (${age(now - n.status.at)} ago)${of(n.status.project)}`;
    const s = readJson(join(dir, BG_SKIP_FILE));
    return now - s.at < SKIP_NOTICE_MS ? `bg curate skipped: ${s.reason} (${age(now - s.at)} ago)${s.project ? of(s.project) : ''}` : '';
  } catch { return ''; }
}

// Claimed item block in worksOutput: title, status, intent, open todos from Todo:, and item-context/handoff pointer.
function claimedItemLines(proj, x) {
  const p = itemRel(proj, x.id), out = [`Claimed by this branch: ${p}`];
  const bl = (x.body || '').split(/\r?\n/), t = bl.find(l => /^#\s+/.test(l));
  if (t) out.push(t.trim());
  if (x.status) {
    const meta = [x.status, x.assignee ? `@${x.assignee}` : '', x.drift ? `[drift: ${x.drift}]` : ''].filter(Boolean).join(' ');
    out.push(`Status: ${meta}`);
  }
  if (x.intent) out.push(`Intent: ${x.intent}`);
  const ti = bl.findIndex(l => /^Todo:\s*$/i.test(l.trim()));
  if (ti >= 0) {
    for (let i = ti + 1; i < bl.length; i++) {
      if (/^#+\s+/.test(bl[i])) break;
      if (/^\s*-\s*\[ \]\s*/.test(bl[i])) out.push(bl[i].trim());
    }
  }
  out.push(`Notes: read ## Notes in ${p} for item context; read Handoff: in the previous session log (bank recent) when you need the last handoff.`);
  return out.join('\n');
}

// Work state at session start (own hook, own cap, no shed): claimed item(s), uncurated count, sync/curate notices, worktree cleanup. Falsy proj: only the global curate notice line.
export function worksOutput(proj) {
  const parts = []; let cleanup = '';
  if (proj) {
    if (existsSync(bdir(proj))) {
      try {
        const me = claimKey();
        const all = items(proj);
        for (const x of all.filter(x => x.owner === me)) parts.push(claimedItemLines(proj, x)); // trimmed (intent, open todos, notes pointer); check warns on the works size (OUT_WARN)
        let cl = []; // cleanup is best effort: a failure drops the block, not the claimed item
        try {
          const wts = worktrees(git('rev-parse', '--path-format=absolute', '--git-common-dir'));
          if (wts) cl = worktreeLines(proj, all, wts, me);
        } catch {}
        if (cl.length) cleanup = 'Cleanup (commands in the protocol):\n' + (cl.length > CLEANUP_MAX ? [...cl.slice(0, CLEANUP_MAX), `…${cl.length - CLEANUP_MAX} more cleanup lines`] : cl).join('\n');
      } catch { parts.push('backlog: unavailable'); }
    }
    const { real, stubs } = logs(proj);
    if (real.length || stubs) parts.push(`${real.length} session logs not curated${real.length ? ` (oldest ${real[0]})` : ''}${stubs ? `, ${stubs} stubs` : ''} → user can run /curate.`);
  }
  const unsynced = readSyncFail(BANK);
  if (unsynced) parts.push(`bank not synced: ${unsynced}`);
  parts.push(curateNoticeLine(proj));
  if (cleanup) parts.push(cleanup);
  const b = parts.filter(Boolean).join('\n\n');
  return b ? `# Bank works: claimed item, notices and worktree cleanup of this project\n\n${b}\n` : '';
}

// Index rows before the cap: scope headers + note rows; the cap (INDEX_MAX lines) also holds the one head line.
export function indexRows(proj) {
  const groups = [];
  for (const scope of [...new Set([proj, 'global'].filter(Boolean))]) {
    const items = indexItems(scope);
    if (items.length) groups.push([scope, items]);
  }
  return { groups, all: groups.flatMap(([s, i]) => [`## ${s}`, ...i]) };
}
export const indexOver = proj => indexRows(proj).all.length > INDEX_MAX - 1; // true: indexOutput collapses global to one line (the project too when its rows alone pass the cap)

export const INDEX_HEADER = `# INDEX: knowledge notes under ${BANK}/knowledge (search: node "${BANK_BIN}" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "${BANK}/knowledge")`;

export function indexOutput(proj) {
  const { groups, all: rows } = indexRows(proj);
  const fold = ([s, i]) => clip(`- knowledge/${s}: ${i.length} notes (${i.map(x => x.slice(2).split(':')[0]).join(', ')})`);
  let all = rows;
  // the current project's notes are the ones the task needs: global folds first; ponytail: fold is per scope folder (not per topic)
  if (indexOver(proj)) {
    all = groups.flatMap(g => g[0] === 'global' ? [fold(g)] : [`## ${g[0]}`, ...g[1]]);
    if (all.length > INDEX_MAX - 1) all = groups.map(fold);
  }
  if (!all.length) return '';
  // header is exempt from the width clip (carries the real bank path) but counts toward the line cap
  return [INDEX_HEADER, ...all].join('\n') + '\n';
}

// Project skills only (global skills are linked into the skills dir). Only the description is clipped; the absolute path stays whole.
export function skillsOutput(proj) {
  if (!proj) return '';
  const root = skillsDir(proj), items = [];
  for (const name of dirs(root).sort()) {
    const file = skillFile(root, name), p = existsSync(file) ? load(file) : null;
    const desc = p && p.fm ? fullDesc(p.raw) : '';
    if (!desc) continue;
    items.push(skillIndexLine(name, desc, file));
  }
  if (!items.length) return '';
  const head = `# SKILLS: project skills under ${BANK}/${SKILLS_DIR}/${proj} (read the SKILL.md when a trigger matches)`;
  // head + shown (+ overflow line) stay within SKILLS_MAX lines and under OUT_WARN chars, so cap() never cuts a line
  const more = n => `- (+${n} more not listed)`, size = ls => ls.join('\n').length + 1;
  let shown = items.length > SKILLS_MAX - 1 ? items.slice(0, SKILLS_MAX - 2) : items;
  while (shown.length && size([head, ...shown, ...(shown.length < items.length ? [more(items.length - shown.length)] : [])]) >= OUT_WARN) shown = shown.slice(0, -1);
  return [head, ...shown, ...(shown.length < items.length ? [more(items.length - shown.length)] : [])].join('\n') + '\n';
}

// rules and skills switch only the bank inject; what each CLI loads from its own dirs stays on (Claude Code: ~/.claude/rules/bank symlink; all CLIs: their skills dir).
const SWITCH_NOTE = 'note: rules = project rules (opencode: also global rules); skills = project learned skills; global rules on Claude Code (~/.claude/rules/bank) and global, framework and system skills (the CLI skills dir) are not switched';

// `bank context off|on [--subagent] [name...]` and `status`: names are SWITCHABLE entries (SUBAGENT_SWITCHABLE with --subagent); none given means all. Main takes effect at the next SessionStart run (new session, /clear, or /compact); subagent at the next subagent start.
function switchMain(sub, args) {
  if (!existsSync(BANK)) { console.log(NO_BANK); return 0; }
  const subagent = args.includes('--subagent'), names = args.filter(n => n !== '--subagent');
  const all = subagent ? SUBAGENT_SWITCHABLE : SWITCHABLE, group = subagent ? 'subagent' : 'main';
  if (subagent && names.includes('works')) { console.error('bank: works never goes to subagents'); return 0; }
  const bad = names.filter(n => !all.includes(n));
  if (bad.length) { console.error(`bank: unknown context name ${bad.join(', ')}; use ${all.join(' | ')}`); return 0; }
  const line = (label, list, group) => `${label} off: ${list.join(', ') || 'none'}; on: ${group.filter(n => !list.includes(n)).join(', ') || 'none'}`;
  try {
    if (sub === 'status') console.log(`${line('main', [...offSet(BANK)], SWITCHABLE)}\n${line('subagent', [...offSet(BANK, 'subagent')], SUBAGENT_SWITCHABLE)}`);
    else {
      const off = setOff(BANK, names.length ? names : all, sub === 'off', group);
      console.log(subagent ? `${line('subagent', off, all)}; applies at the next subagent start` : `${line('main', off, all)}; applies at the next session start, /clear or /compact`);
    }
    console.log(SWITCH_NOTE);
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
  return 0;
}

// `bank context subagent --cli claude|opencode`: the subagent policy (rules, then skills, minus the parts off in the subagent group). claude: project rules + skills as hookSpecificOutput JSON; opencode: plain text, rules with global. Over OUT_MAX (claude): drop skills, one stderr warning.
function subagentMain(args) {
  const cli = args[args.indexOf('--cli') + 1];
  if (!args.includes('--cli') || !CLIS.includes(cli)) { console.error(`usage: bank context subagent --cli <${CLIS.join('|')}>`); return 0; }
  if (!existsSync(BANK)) return 0;
  try {
    const p = project(), claude = cli === 'claude', off = offSet(BANK, 'subagent');
    const rules = off.has('rules') ? '' : (claude ? rulesOutput(p, false, OUT_MAX) : rulesOutput(p, true)).trim(), skills = off.has('skills') ? '' : skillsOutput(p).trim();
    let text = [rules, skills].filter(Boolean).join('\n\n');
    if (!text) return 0;
    if (claude && text.length >= OUT_MAX) {
      text = rules; // rulesOutput already keeps whole rules under OUT_MAX
      console.error(`bank: subagent context over ${OUT_MAX} chars; dropped skills`);
    }
    process.stdout.write(claude ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: text } }) : text + '\n');
  } catch (e) { (cli === 'claude' ? console.error : console.log)(`bank: context subagent failed: ${clip(e.message)}`); } // claude: stdout must stay empty or JSON
  return 0;
}

// `bank context role [--session <id>]`: resolve the current Orca terminal handle's role (with bounded poll) and mark worker sessions.
async function roleMain(args) {
  const si = args.indexOf('--session'), sid = si >= 0 ? args[si + 1] : '';
  if (!existsSync(BANK)) {
    process.stdout.write(JSON.stringify({ hit: false, role: null, mode: 'main' }) + '\n');
    return 0;
  }
  const r = await resolveHandleRole(orcaTerminalHandle(), { bank: BANK, source: 'opencode' });
  if (r.mode === 'worker' && sid) markWorkerSession(sid, BANK);
  process.stdout.write(JSON.stringify({ hit: r.hit, role: r.role, mode: r.mode }) + '\n');
  return 0;
}

// `bank context <sub>`: the sub-command dispatch. Returns 0 on every failure except `agent <role>`, which exits 1 when its slice cannot be built.
export async function contextMain([sub, ...rest]) {
  if (sub === 'agent') {
    const role = rest[0];
    if (!['extractor', 'writer', 'drafter'].includes(role)) {
      console.error('usage: bank context agent <extractor|writer|drafter>');
      return 0;
    }
    if (!existsSync(BANK)) return 0;
    try {
      const { buildRolePrompt } = await import('./curate/role-prompt.mjs'); // cold flow helper: only the `agent` branch loads it, the hot `context` path imports no cold module
      process.stdout.write(cap(buildRolePrompt(role, ROOT)));
    } catch (e) { console.error(`bank: context agent ${role} failed: ${clip(e.message)}`); return 1; } // the driver fails the step on a non-zero exit, never passes error text as the slice
    return 0;
  }
  if (sub === 'role') return roleMain(rest);
  if (sub === 'off' || sub === 'on' || sub === 'status') return switchMain(sub, rest);
  if (sub === 'subagent') return subagentMain(rest); // own group switch: the main isOff gate below must not apply
  if (![...CONTEXT_LAYERS.map(l => l.context), 'works', 'glossary', 'protocol'].includes(sub)) {
    console.error('usage: bank context <rules [--global] | works | index | skills | glossary | protocol | agent <role> | role [--session <id>] | subagent --cli <claude|opencode> | off|on [--subagent] [name...] | status>');
    return 0;
  }
  if (sub === 'rules' && !existsSync(BANK)) { console.error(NO_BANK); return 0; } // stderr: Claude Code adds hook stdout to the model context, and with no bank nothing should reach the model
  if (!existsSync(BANK)) return 0;
  const roleInfo = await resolveHandleRole(orcaTerminalHandle(), { bank: BANK, source: `context ${sub}` });
  if (roleInfo.mode === 'worker') {
    if (!SUBAGENT_SWITCHABLE.includes(sub) || isOff(BANK, sub, 'subagent')) return 0;
  } else if (isOff(BANK, sub)) {
    return 0; // turned off with `context off`: print nothing (hooks and adapters both go through here)
  }
  try {
    const p = project();
    if (sub === 'rules') {
      process.stdout.write(rest.includes('--global') ? rulesOutput(p, true) : rulesOutput(p, false, OUT_MAX));
    } else if (sub === 'works') process.stdout.write(cap(worksOutput(p)));
    else if (sub === 'glossary') process.stdout.write(cap(glossaryOutput()));
    else if (sub === 'protocol') process.stdout.write(cap(protocolOutput()));
    else if (sub === 'skills') process.stdout.write(cap(skillsOutput(p)));
    else process.stdout.write(cap(indexOutput(p)));
  } catch (e) { console.log(`bank: context ${sub} failed: ${clip(e.message)}`); }
  return 0;
}
