// `bank run start|event|end`: the orchestrate run record flow (audit recorder R2). Program-seen fields (branch, item, kind, platform, model, session, request time, head, PR) come from git, the backlog, the CLI env, the transcript and gh; the agent passes only steps, event reasons and the verified head. Format: bin/entity/run-record.mjs.
import { existsSync } from 'node:fs';
import { git, branch, project } from '../infra/git.mjs';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { prsByHead } from '../infra/gh.mjs';
import { isProjectName } from '../entity/project.mjs';
import { claimedItem, items, KINDS } from '../entity/backlog.mjs';
import { EVENTS, startRun, addEvent, endRun, latestRun } from '../entity/run-record.mjs';
import { sessionFacts } from '../source/claude.mjs';

const USAGE = `usage: bank run start [--kind <${KINDS.join('|')}>] [--steps "<a,b,c>"] | run event <${EVENTS.join('|')}> --reason "<why>" | run end --verified-head <sha>`;

// The CLI running this command, from the env each CLI sets on its shell tool; '' when none is recognised.
const platformOf = env => env.CLAUDECODE === '1' ? 'claude' : env.OPENCODE === '1' ? 'opencode' : '';
const sessionOf = env => env.CLAUDE_CODE_SESSION_ID || env.OPENCODE_SESSION_ID || '';

export function runMain([verb, ...args], env = process.env) {
  if (!existsSync(BANK)) { console.error(NO_BANK); return 2; }
  const flag = k => { const i = args.indexOf(k); return i < 0 ? '' : String(args[i + 1] ?? ''); };
  const proj = project(), b = branch();
  if (!isProjectName(proj) || !b) { console.error('bank: run: needs a git repo on a branch'); return 2; }
  const platform = platformOf(env), session = sessionOf(env);
  const begin = (steps, kindFlag = '') => {
    const item = claimedItem(proj, b)?.id || '';
    const kind = kindFlag || items(proj, { states: false }).find(x => x.id === item)?.kind || '';
    const facts = platform === 'claude' ? sessionFacts(session) : { requested: '', model: '' };
    return startRun(proj, { branch: b, item, kind, model: facts.model, platform, session, requested: facts.requested, steps });
  };
  const ownRun = () => { const r = latestRun(proj, b); return r && (r.session || '') === session ? r : null; };
  try {
    if (verb === 'start') {
      const kind = flag('--kind');
      if (kind && !KINDS.includes(kind)) { console.error(USAGE); return 2; }
      const r = begin(flag('--steps').split(',').map(s => s.trim()).filter(Boolean), kind);
      console.log(`run ${r.run}`);
      return 0;
    }
    if (verb === 'event') {
      const type = args[0], reason = flag('--reason').trim();
      if (!EVENTS.includes(type) || !reason) { console.error(USAGE); return 2; }
      if (!ownRun() || ownRun().ended) begin([]);
      addEvent(proj, b, type, reason);
      return 0;
    }
    if (verb === 'end') {
      const verifiedHead = flag('--verified-head');
      if (!verifiedHead) { console.error(USAGE); return 2; }
      const res = prsByHead(process.cwd(), b), pr = res.prs.find(p => p.state === 'OPEN') || res.prs.find(p => p.state === 'MERGED');
      if (!res.ok) console.error('bank: run end: gh failed, PR not recorded');
      if (!ownRun()) begin([]);
      const r = endRun(proj, b, { verifiedHead, head: git('rev-parse', 'HEAD'), pr: pr?.number ?? null });
      console.log(`run ${r.run} ended${r.pr ? `, PR ${r.pr}` : ''}`);
      return 0;
    }
  } catch (e) { console.error(`bank: run ${verb}: ${e.message}`); return 1; }
  console.error(USAGE);
  return 2;
}
