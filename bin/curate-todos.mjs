// curate todos: dedup-todo.json (groups of dedup-in-todo.json ids) -> backlog.
// Open id: append; `new`: backlog add <title> (skipped when the slug item is open), append;
// closed id or `drop`: outcome todo-closed, nothing written.
// Everything is checked before the first write. Rerun appends nothing twice
// (appendTodo skips an existing line, `new` reuses the open item). Writes todos-done.json.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { backlogCmd, slug, okId, doneChecker, isOpen, itemPath } from './backlog.mjs';
import { one, readJson, writeJson } from './util.mjs';
import {
  logOf,
  groupErrors,
  TAG,
  sameText,
} from './curate-lib.mjs';

// Append `line` to the Todo: section of a backlog item (idempotent: exact line already present -> unchanged).
export function appendTodo(content, line) {
  if (content.split('\n').includes(line)) return content;
  const ls = content.split('\n'), i = ls.findIndex(l => /^Todo:\s*$/.test(l));
  if (i < 0) return content.replace(/\n*$/, '\n') + `Todo:\n${line}\n`;
  let j = i + 1; while (j < ls.length && /^(\s*-\s|\s+\S)/.test(ls[j])) j++;
  ls.splice(j, 0, line);
  return ls.join('\n');
}

export function todos(R) {
  const p = R.project,
    fin = join(R.dir, 'dedup-in-todo.json'),
    fout = join(R.dir, 'dedup-todo.json');
  if (!existsSync(fin)) {
    console.error('bank: curate todos: run curate validate first');
    return 1;
  }
  const ins = new Map(readJson(fin).map(x => [x.id, x])),
    isDone = doneChecker(p),
    openFile = id => itemPath(p, id);
  const out = existsSync(fout) ? readJson(fout) : ins.size ? null : [];
  const plan = [],
    bad = out === null ? ['dedup-todo.json missing'] : groupErrors(new Set(ins.keys()), out, (g, e) => {
      const items = g.claims.map(id => ins.get(id)).filter(Boolean),
        title = typeof g.title === 'string' ? one(g.title) : '',
        intent = typeof g.intent === 'string' ? one(g.intent) : '';
      if (g.target === 'drop') return plan.push({ kind: 'closed', g, items });
      if (g.target === 'new') {
        if (!title || !slug(title)) {
          e(`target new needs a title: ${JSON.stringify(g)}`);
        } else if (!intent) {
          e(`target new needs an intent: ${JSON.stringify(g)}`);
        } else if (
          sameText(intent, title) ||
          items.some(x => typeof x?.claim === 'string' && sameText(intent, x.claim))
        ) {
          e(`target new needs an intent that adds more than the title or claim: ${JSON.stringify(g)}`);
        } else {
          plan.push({ kind: 'new', g, items, title, intent, id: slug(title) });
        }
        return;
      }
      if (!okId(g.target)) e(`bad todo target '${g.target}'`);
      else if (isOpen(p, g.target)) plan.push({ kind: 'open', g, items, id: g.target });
      else if (isDone(g.target)) plan.push({ kind: 'closed', g, items });
      else e(`unknown backlog item '${g.target}'`);
    });
  if (bad.length) {
    for (const m of bad) console.log(`dedup-todo: ${m}`);
    return 1;
  }
  const done = [];
  for (const { kind, g, items, title, intent, id } of plan) {
    for (const x of items) {
      const tag = x.tag || x.claim.match(TAG)?.[1] || null,
        claim = one(x.claim.replace(TAG, '')),
        log = logOf(x.id);
      if (kind === 'closed') {
        done.push({ id: x.id, target: tag || g.target, log, claim, outcome: 'todo-closed' });
        continue;
      }
      const closedTag = kind === 'new' && tag && !isOpen(p, tag) && isDone(tag) ? tag : null;
      if (kind === 'new' && !isOpen(p, id)) {
        const o = console.log;
        console.log = () => {};
        let rc;
        try {
          rc = backlogCmd(p, ['add', title, '--id', id, '--source', log, '--intent', intent]);
        } finally {
          console.log = o;
        }
        if (rc) throw new Error(`backlog add ${id} failed (exit ${rc})`);
      }
      const file = openFile(id),
        line = `- [ ] ${claim}${closedTag ? ` (follow-up of ${closedTag})` : ''} (src: ${log})`,
        cur = readFileSync(file, 'utf8'),
        nxt = appendTodo(cur, line);
      if (nxt !== cur) writeFileSync(file, nxt);
      done.push({ id: x.id, target: id, log, claim, outcome: 'todo' });
    }
  }
  writeJson(join(R.dir, 'todos-done.json'), done);
  const lines = done.map(t => `${t.outcome} ${t.target}: ${t.claim} (src: ${t.log})`);
  console.log(lines.length ? lines.join('\n') : '(no todos)');
  console.log(
    `todos: ${done.filter(t => t.outcome === 'todo').length} applied, ` +
    `${done.filter(t => t.outcome === 'todo-closed').length} closed`
  );
  return 0;
}
