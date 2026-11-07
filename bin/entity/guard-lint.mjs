// Guard lint: the one owner of the GUARD.md lint messages. Forwards effectPath from guard-effects.mjs (the one owner of the effect delivery table) - the named forwarding point guard-view.mjs imports through. Used by: bank check, guard add.
import { basename } from 'node:path';
import { EVENTS, EFFECTS, CLIS, MATCH_KEYS, GUARD_ID_RE, GUARD_ID_MAX } from './guard.mjs';
import { fieldProblems } from './note.mjs';
import { hasMatch } from './guard-match.mjs';
import { effectPath, DISABLED_EFFECTS } from './guard-effects.mjs';
import { DATE_RE } from '../infra/time.mjs';

export { effectPath };

const REQUIRED = ['id', 'behaviour', 'fact', 'parent', 'source', 'created', 'event', 'effect'];
const list = v => v == null || v === '' ? [] : [].concat(v).map(String);

function checkWitnessLine(line) {
  const s = String(line ?? '').trim();
  if (!s) return 'empty';
  if (/CORRECTS/.test(s)) return 'corrects';
  if (/^user order\b/i.test(s)) return 'ok';
  if (/^(Lessons|Failures):/.test(s) && /["“]/.test(s)) return 'ok';
  return 'not-witness';
}

// '' = ok, else the problem text. source is a string or a list of lines.
export function witnessProblem(source) {
  if (Array.isArray(source)) {
    if (!source.length) return 'source is empty';
    const joined = source.map(x => String(x ?? '')).join(' ').trim();
    if (!joined) return 'source is empty';
    const verdicts = source.map(checkWitnessLine);
    if (verdicts.includes('corrects')) return 'a CORRECTS line is not a witness';
    if (verdicts.includes('ok')) return '';
    return witnessProblem(joined);
  }
  const s = String(source ?? '').trim();
  if (!s) return 'source is empty';
  if (/^user order\b/i.test(s)) return '';
  if (/CORRECTS/.test(s)) return 'a CORRECTS line is not a witness';
  if (/^(Lessons|Failures):/.test(s) && /["“]/.test(s)) return '';
  return 'source must be a user order or a Lessons:/Failures: line with a user quote';
}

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

  const raw = list(fm.effect);
  for (const e of raw) if (DISABLED_EFFECTS.includes(e)) bad.push(P(`effect '${e}' is disabled; kept effects: block, inject`));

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

  for (const k of Object.keys(fm)) if (k.startsWith('match') && !MATCH_KEYS.includes(k)) bad.push(P(`unknown match key '${k}'`));
  for (const k of ['match-command', 'match-content']) {
    for (const v of list(fm[k])) {
      try { new RegExp(v); } catch { bad.push(P(`${k} is not a valid regex`)); break; }
    }
  }
  if (!hasMatch(fm) && !hasCheck) bad.push(P('neither a match key nor check.mjs'));

  for (const event of events) {
    for (const effect of effects) {
      if (DISABLED_EFFECTS.includes(effect)) continue;
      if (!clis.length) continue;
      // inject on a CLI with a prompt-submit route queues there instead of having no path.
      const queues = c => effect === 'inject' && effectPath('prompt-submit', 'inject', c) !== 'none';
      const paths = clis.map(c => (effectPath(event, effect, c) === 'none' && queues(c)) ? 'queued' : effectPath(event, effect, c));
      if (paths.every(p => p === 'none')) {
        bad.push(P(`${event} ${effect} has no path on any targeted CLI (${clis.join(', ')})`));
        continue;
      }
      clis.forEach((c, i) => {
        if (paths[i] === 'none') warn.push(P(`${event} ${effect} has no path on ${c}; the guard does not run there`));
        if (paths[i] === 'queued') warn.push(P(`inject is queued on ${c}, delivered at the next prompt-submit`));
        if (paths[i] === 'late') warn.push(P(`${event} ${effect} arrives after the action, cannot prevent it (${c})`));
      });
    }
  }

  if (!String(body ?? '').trim()) bad.push(P('message body is empty'));
  return { bad, warn };
}
