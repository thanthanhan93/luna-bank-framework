// Guard lint: the one owner of the GUARD.md lint messages and of the (moment, effect, CLI) path table (guards.md Moment by effect). Used by: bank check, guard add.
import { basename } from 'node:path';
import { EVENTS, EFFECTS, CLIS, MATCH_KEYS, GUARD_ID_RE, GUARD_ID_MAX } from './guard.mjs';
import { fieldProblems } from './note.mjs';
import { hasMatch } from './guard-match.mjs';
import { DATE_RE } from '../infra/time.mjs';

// Per CLI and moment: space-separated effects with a path; `effect:late` reaches the agent after the action it could have prevented.
// An UNVERIFIED cell stays out until planning verifies it live; claude `rewrite` is not built.
// opencode is limited to what adapters/opencode/bank.js routes: only before-tool, `block` (throw) and `ask` (permission.evaluate); it has no relay channel (reminders are dropped).
// pi routes inject at prompt-submit (the `input` handler transforms the text; interactive/rpc prompts only) and after-tool (`tool_result` appends it as a text block); opencode routes none.
const PATHS = {
  claude: {
    'prompt-submit': 'block inject',
    'before-tool': 'block ask snapshot relay inject:late',
    'after-tool': 'inject replace fix relay block:late',
    'turn-end': 'continue relay',
    'pre-compact': 'block',
  },
  opencode: {
    'before-tool': 'block ask',
  },
  pi: {
    'prompt-submit': 'block inject',
    'before-tool': 'block ask relay',
    'after-tool': 'inject relay',
    'turn-end': 'continue relay',
    'pre-compact': 'block',
  },
};

const parseCell = cell => {
  const m = Object.create(null);
  for (const item of cell.split(' ')) {
    const [effect, late] = item.split(':');
    m[effect] = late ? 'late' : 'ok';
  }
  return m;
};
const PATHS_MAP = Object.create(null);
for (const [cli, moments] of Object.entries(PATHS)) {
  PATHS_MAP[cli] = Object.create(null);
  for (const [event, cell] of Object.entries(moments)) PATHS_MAP[cli][event] = parseCell(cell);
}

export const effectPath = (event, effect, cli) => PATHS_MAP[cli]?.[event]?.[effect] ?? 'none';

const REQUIRED = ['id', 'behaviour', 'fact', 'parent', 'source', 'created', 'event', 'effect'];
const list = v => v == null || v === '' ? [] : [].concat(v).map(String);

// Lint one guard. rel = guards/<scope>/<id>, fm = parsed frontmatter or null, hasCheck = check.mjs exists.
// Every message starts with `${rel}: `; warn strings carry no `warn: ` prefix.
export function guardProblems(rel, fm, body, hasCheck = false) {
  const bad = [], warn = [], P = m => `${rel}: ${m}`;
  if (!fm) return { bad: fieldProblems(rel, fm, REQUIRED), warn };
  bad.push(...fieldProblems(rel, fm, REQUIRED));

  if (fm.id) {
    const id = String(fm.id);
    if (id !== basename(rel)) bad.push(P(`id '${id}' must equal the folder name '${basename(rel)}'`));
    if (!GUARD_ID_RE.test(id)) bad.push(P(`id '${id}' must be a slug (lowercase letters, digits, single hyphens)`));
    if (id.length > GUARD_ID_MAX) bad.push(P(`id is longer than ${GUARD_ID_MAX} characters`));
  }
  if (fm.created && !DATE_RE.test(String(fm.created))) bad.push(P(`created '${fm.created}' must be YYYY-MM-DD`));

  const names = (key, known) => {
    const vs = list(fm[key]);
    if (Array.isArray(fm[key]) && vs.length === 0) bad.push(P(`${key} list is empty`));
    for (const v of vs) if (!known.includes(v)) bad.push(P(`unknown ${key} '${v}'`));
    return vs.filter(v => known.includes(v));
  };
  const events = names('event', EVENTS);
  const effects = names('effect', EFFECTS);
  const cliList = names('cli', CLIS);
  const clis = fm.cli == null || fm.cli === '' ? CLIS : cliList;

  if (effects.includes('fix') && !fm.command) bad.push(P('fix needs a command'));

  for (const k of Object.keys(fm)) if (k.startsWith('match') && !MATCH_KEYS.includes(k)) bad.push(P(`unknown match key '${k}'`));
  for (const k of ['match-command', 'match-content']) {
    for (const v of list(fm[k])) {
      try { new RegExp(v); } catch { bad.push(P(`${k} is not a valid regex`)); break; }
    }
  }
  if (!hasMatch(fm) && !hasCheck) bad.push(P('neither a match key nor check.mjs'));

  for (const event of events) {
    for (const effect of effects) {
      if (!clis.length) continue;
      const paths = clis.map(c => effectPath(event, effect, c));
      if (paths.every(p => p === 'none')) {
        bad.push(P(`${event} ${effect} has no path on any targeted CLI (${clis.join(', ')})`));
        continue;
      }
      clis.forEach((c, i) => {
        if (paths[i] === 'none') warn.push(P(`${event} ${effect} has no path on ${c}; the guard does not run there`));
        if (paths[i] === 'late') warn.push(P(`${event} ${effect} arrives after the action, cannot prevent it (${c})`));
      });
    }
  }

  if (effects.includes('ask')) warn.push(P('ask may not reach a user in headless runs or bypass mode'));
  if ((effects.includes('rewrite') || effects.includes('fix')) && list(fm['match-path']).length === 0) {
    warn.push(P('rewrite or fix without match-path may overlap another rewrite or fix on one file'));
  }

  if (!String(body ?? '').trim()) bad.push(P('message body is empty'));
  return { bad, warn };
}
