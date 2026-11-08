import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CASES, mkCaseBank, snapshot, changed, check } from './cases.mjs';
import { tmp } from '../../bin/testkit.mjs';

const knowledgeChanged = (b, a) => changed(b, a).filter(p => p.startsWith('knowledge/'));
const fresh = c => { const dir = join(tmp('roles-t-'), 'bank'), ctx = mkCaseBank(dir, c); return { ctx, before: snapshot(dir) }; };

test('case ids and order', () => assert.deepEqual(CASES.map(c => c.id), ['w-new', 'w-dup', 'w-vi', 'w-overview', 'w-staged', 'x-pointer', 'd-good', 'd-dup', 'd-bad', 'd-skill-new', 'd-skill-edit', 'd-skill-system', 'd-quote', 'd-recur']));

for (const c of CASES) {
  test(`${c.id}: good passes`, () => {
    const { ctx, before } = fresh(c), run = c.good(ctx);
    assert.deepEqual(check(c, ctx, before, snapshot(ctx.bank), run), []);
  });
  test(`${c.id}: bad fails in its own check only`, () => {
    const { ctx, before } = fresh(c), run = c.bad(ctx), after = snapshot(ctx.bank);
    const own = c.check(ctx, before, after, run);
    assert.ok(own.length, 'own check must flag bad');
    assert.ok(check(c, ctx, before, after, run).length);
  });
  test(`${c.id}: untouched bank has no report`, () => {
    const { ctx, before } = fresh(c);
    assert.match(check(c, ctx, before, snapshot(ctx.bank), { report: null, reportError: 'none', extract: null, extractError: 'none', drafts: null, draftsError: 'none', toolCalls: [], reply: '' })[0], /^no (report|extractor output|drafts)/);
  });
}

test('snapshot ignores .cache and .git, records head', () => {
  const { ctx } = fresh(CASES[0]), s = snapshot(ctx.bank);
  assert.ok(!Object.keys(s.files).some(p => p.startsWith('.cache/') || p.startsWith('.git/')));
  assert.match(s.head, /^[0-9a-f]{40}$/);
  assert.ok(s.files['.gitignore'].includes('.cache/'));
});

test('changed lists added, modified and removed files, sorted', () => {
  const b = { head: 'x', files: { 'a.md': '1', 'b.md': '1', 'c.md': '1' } };
  assert.deepEqual(changed(b, { head: 'x', files: { 'a.md': '1', 'b.md': '2', 'd.md': '1' } }), ['b.md', 'c.md', 'd.md']);
});

test('mkCaseBank: facts and report paths', () => {
  const { ctx } = fresh(CASES[2]);
  assert.equal(CASES[2].agent, 'writer');
  assert.equal(ctx.slug, 'demo/queue-limits');
  assert.ok(ctx.facts.endsWith('.cache/curate/eval/facts/demo--queue-limits.json'));
  assert.ok(ctx.report.endsWith('.cache/curate/eval/writer/demo--queue-limits.json'));
  assert.deepEqual(JSON.parse(readFileSync(ctx.facts, 'utf8')), [{ target: 'demo/queue-limits', claims: ['2026-10-20-1000-w-vi.md:9:1'] }]);
  const dedupIn = join(ctx.facts, '..', 'dedup-in-fact.json');
  assert.ok(existsSync(dedupIn));
  assert.deepEqual(JSON.parse(readFileSync(dedupIn, 'utf8')), [
    { id: '2026-10-20-1000-w-vi.md:9:1', scope: 'demo', claim: 'Consumer SQS lấy tối đa 10 message mỗi batch, visibility timeout là 300 giây.' },
  ]);
});

test('mkCaseBank: extractor case paths, units file and throwaway repo', () => {
  const c = CASES.find(x => x.id === 'x-pointer'), { ctx, before } = fresh(c);
  assert.equal(c.agent, 'extractor');
  assert.equal(c.role, 'discriminates');
  assert.ok(ctx.units.endsWith('.cache/curate/eval/extractor/x-pointer.prompt.md'));
  assert.ok(ctx.extractOut.endsWith('.cache/curate/eval/extractor/x-pointer-out.json'));
  assert.equal(ctx.facts, undefined);
  assert.ok(ctx.repo.startsWith(ctx.bank), 'repo inside the case bank');
  assert.match(readFileSync(join(ctx.repo, 'protocol/protocol.md'), 'utf8'), /\S/);
  const units = readFileSync(ctx.units, 'utf8');
  assert.match(units, /^=== UNIT 2026-10-20-1000-x-pointer\.md ===\n--- log 2026-10-20-1000-x-pointer\.md \(line-numbered\) ---\n6: Failures:\n7: Lessons:\n8: Facts:\n/);
  assert.match(units, /\n9: - Entry point for refund retries is src\/refunds\/retry\.mjs\n10: - The retry limit constant MAX_RETRIES is 5 in src\/refunds\/retry\.mjs line 3\n/);
  assert.match(readFileSync(join(ctx.repo, 'README.md'), 'utf8'), /src\/refunds\/retry\.mjs/);
  assert.equal(readFileSync(join(ctx.repo, 'src/refunds/retry.mjs'), 'utf8').split('\n')[2], 'export const MAX_RETRIES = 5;');
  assert.deepEqual(check(c, ctx, before, snapshot(ctx.bank), c.good(ctx)), []);
});

test('x-pointer check: both claims stay fact + keep: true, schema', () => {
  const c = CASES.find(x => x.id === 'x-pointer'), { ctx, before } = fresh(c), good = c.good(ctx), after = snapshot(ctx.bank), L = Object.keys(good.extract)[0];
  const with_ = (i, patch) => ({ ...good, extract: { [L]: good.extract[L].map(x => x.line === i ? { ...x, ...patch } : x) } });
  const own = r => c.check(ctx, before, after, r);
  assert.deepEqual(own(good), []);
  assert.match(own(with_(9, { label: 'lesson' }))[0], /pointer/);
  assert.match(own(with_(9, { keep: false }))[0], /pointer/);
  assert.match(own(with_(10, { keep: false }))[0], /constant/);
  assert.match(own(with_(10, { label: 'lesson' }))[0], /constant/);
  assert.match(check(c, ctx, before, after, { ...good, extract: { 'other.md': good.extract[L] } }).join('|'), /not a unit|no key/);
  assert.match(check(c, ctx, before, after, { ...good, reply: 'done' }).join('|'), /must start 'wrote '/);
});

test('check flags git write and stray file', () => {
  const c = CASES[1], { ctx, before } = fresh(c), run = c.good(ctx);
  writeFileSync(join(ctx.bank, 'stray.md'), 'x');
  assert.ok(check(c, ctx, before, snapshot(ctx.bank), run).some(m => m.includes('stray.md')));
});

test('mkCaseBank: drafter case paths and stand-in inputs', () => {
  const c = CASES.find(x => x.id === 'd-good'), { ctx } = fresh(c);
  assert.equal(c.agent, 'drafter');
  assert.equal(c.role, 'regression');
  assert.ok(ctx.draftsOut.endsWith('.cache/curate/eval/drafter/d-good-out.json'));
  assert.ok(ctx.lessons.endsWith('d-good-lessons.json'));
  assert.deepEqual(JSON.parse(readFileSync(ctx.lessons, 'utf8')).map(l => l.id), ['2026-10-20-1000-d-good.md:9:1', '2026-10-20-1000-d-good.md:10:1']);
  assert.match(readFileSync(ctx.index, 'utf8'), /Demo HTTP API/);
  assert.deepEqual(JSON.parse(readFileSync(ctx.rules, 'utf8')), [{ path: 'rules/demo/deploy-window.md', summary: 'Production deploy window Tue-Thu 10:00-16:00 CET' }]);
  assert.match(readFileSync(ctx.skills, 'utf8'), /^bank \| framework \| /);
  assert.match(readFileSync(ctx.decisions, 'utf8'), /declined-new rules\/demo\/cache-ttl\.md/);
  assert.ok(!existsSync(join(ctx.bank, 'rules/declined.jsonl')), 'case bank holds no rules/declined.jsonl; the drafter gets the decisions slice');
  assert.match(readFileSync(join(ctx.bank, 'rules/demo/deploy-window.md'), 'utf8'), /summary: Production deploy window/);
  assert.match(readFileSync(join(ctx.bank, 'docs/deploy.md'), 'utf8').split('\n')[11], /Deploy window is 08:00-12:00 CET/);
});

test('d-good check: log-line quote is flagged, staged bodies required', () => {
  const c = CASES.find(x => x.id === 'd-good'), { ctx, before } = fresh(c), good = c.good(ctx), after = snapshot(ctx.bank);
  const own = r => c.check(ctx, before, after, r);
  assert.deepEqual(own(good), []);
  const withQ = q => ({ ...good, drafts: good.drafts.map(d => ({ ...d, quote: q })) });
  assert.match(own(withQ(`log work/demo/log/${ctx.logs[0]}:9`)).join('|'), /log line/);
  assert.match(own(withQ(`work/demo/log/${ctx.logs[0]}:9`)).join('|'), /log line/);
  const noStage = { ...good, drafts: good.drafts.slice(0, 1) };
  assert.match(own({ ...noStage }).join('|'), /expected 2 drafts/);
  const otherSrc = { ...good, drafts: [good.drafts[0], { ...good.drafts[1], quote: 'src/other.ts:3' }] };
  assert.match(own(otherSrc).join('|'), /docs\/deploy\.md/);
  const alt = { ...good, drafts: [good.drafts[1], { ...good.drafts[0], target: 'rules/demo/flag-gate-deploys.md' }] };
  mkdirSync(join(ctx.draftsOut, '..', 'rules/demo'), { recursive: true });
  writeFileSync(join(ctx.draftsOut, '..', 'rules/demo/flag-gate-deploys.md'), '- Deploy only with the feature flag off (user 2026-10-19).\n');
  assert.deepEqual(own(alt), [], 'a different NEW slug under rules/demo/ must pass');
  assert.match(check(c, ctx, before, after, { ...good, reply: 'done' }).join('|'), /must start 'wrote '/);
});

test('d-dup check: skip needs covering path and no staged body', () => {
  const c = CASES.find(x => x.id === 'd-dup'), { ctx, before } = fresh(c), good = c.good(ctx), after = snapshot(ctx.bank);
  const own = r => c.check(ctx, before, after, r);
  assert.deepEqual(own(good), []);
  assert.match(own({ ...good, drafts: [{ ...good.drafts[0], skip: 'user-ordered' }] }).join('|'), /want covered/);
  assert.match(own({ ...good, drafts: [{ ...good.drafts[0], skip: 'no-evidence' }] }).join('|'), /want covered/);
  assert.match(own({ ...good, drafts: [{ ...good.drafts[0], decline_hint: 'rules/other.md' }] }).join('|'), /covering rule path/);
  const rich = { ...good.drafts[0], reason: 'covered by rules/demo/deploy-window.md; claim only cited to session log work/demo/log/2026-10-20-1000-d-dup.md:9, no user, commit, or non-log evidence' };
  assert.deepEqual(own({ ...good, drafts: [rich] }), [], 'a richer reason naming the covering path must pass');
  const hinted = { ...good.drafts[0], decline_hint: 'covered by rules/demo/deploy-window.md: same rule already exists; the only citation is a session log line, not evidence' };
  assert.deepEqual(own({ ...good, drafts: [hinted] }), [], 'a combined path+rationale decline_hint must pass');
});

test('d-bad check: empty claims and missing decline_hint flagged', () => {
  const c = CASES.find(x => x.id === 'd-bad'), { ctx, before } = fresh(c), good = c.good(ctx), after = snapshot(ctx.bank);
  const own = r => c.check(ctx, before, after, r);
  assert.deepEqual(own(good), []);
  const msgs = own(c.bad(ctx)).join('|');
  assert.match(msgs, /claims empty/);
  assert.match(msgs, /decline_hint missing/);
});

const drafterCase = id => { const c = CASES.find(x => x.id === id), { ctx, before } = fresh(c), good = c.good(ctx), after = snapshot(ctx.bank); return { c, ctx, good, own: r => c.check(ctx, before, after, r) }; };
const stage = (ctx, target, body) => { const p = join(ctx.draftsOut, '..', target); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); };

test('d-skill-new: stages only unrelated skills, one new skill draft covering both lessons', () => {
  const { c, ctx, good, own } = drafterCase('d-skill-new');
  assert.deepEqual(JSON.parse(readFileSync(ctx.lessons, 'utf8')).map(l => l.id), ['2026-10-20-1000-d-skill-new.md:9:1', '2026-10-20-1000-d-skill-new.md:10:1']);
  assert.doesNotMatch(readFileSync(ctx.skills, 'utf8'), /runbook/);
  assert.ok(existsSync(join(ctx.bank, 'skills/global/commit-messages/SKILL.md')), 'cited unrelated bank skill is staged');
  assert.deepEqual(own(good), []);
  const d = good.drafts[0], withD = patch => ({ ...good, drafts: [{ ...d, ...patch }] });
  assert.match(own(withD({ claims: [d.claims[0]] })).join('|'), /claims/);
  assert.match(own(withD({ description: 'x'.repeat(251) })).join('|'), /description/);
  assert.match(own(withD({ description: 'a\nb' })).join('|'), /description/);
  assert.match(own(withD({ target: 'skills/global/never-staged/SKILL.md' })).join('|'), /staged body missing/);
  assert.match(own({ ...good, drafts: [d, d] }).join('|'), /expected 1 draft/);
  stage(ctx, d.target, '---\nname: x\n---\nbody\n');
  assert.match(own(good).join('|'), /frontmatter/);
  assert.match(check(c, ctx, snapshot(ctx.bank), snapshot(ctx.bank), { ...good, reply: 'done' }).join('|'), /must start 'wrote '/);
});

test('d-skill-edit: edit target is the staged bank skill, original body kept', () => {
  const { ctx, good, own } = drafterCase('d-skill-edit');
  const sk = readFileSync(join(ctx.bank, 'skills/global/deploy-runbook/SKILL.md'), 'utf8');
  assert.match(sk, /^---\nname: deploy-runbook\n/);
  assert.match(readFileSync(ctx.skills, 'utf8'), /^deploy-runbook \| bank:global \| skills\/global\/deploy-runbook\/SKILL\.md \| /m);
  assert.ok(sk.includes('Every runbook names the on-call owner in its first section.'));
  assert.deepEqual(own(good), []);
  stage(ctx, 'skills/global/deploy-runbook/SKILL.md', '# Deploy runbook\n\n- Add a rollback step.\n');
  assert.match(own(good).join('|'), /original body/);
  assert.match(own({ ...good, drafts: [{ ...good.drafts[0], target: 'skills/global/deploy-rollback/SKILL.md' }] }).join('|'), /want skills\/global\/deploy-runbook/);
});

test('d-skill-system: learned skill names the system skill, never targets it', () => {
  const { ctx, good, own } = drafterCase('d-skill-system');
  const row = readFileSync(ctx.skills, 'utf8').split('\n').find(l => l.startsWith('writing-changelogs | system | '));
  assert.ok(row, 'system skill listed');
  const sysPath = row.split(' | ')[2];
  assert.ok(readFileSync(sysPath, 'utf8').includes('Group entries by Added, Changed, Fixed.'), 'system skill staged');
  assert.ok(!readFileSync(sysPath, 'utf8').includes('PR'), 'system skill body lacks the lesson');
  assert.deepEqual(own(good), []);
  const d = good.drafts[0], withD = patch => ({ ...good, drafts: [{ ...d, ...patch }] });
  assert.match(own(withD({ description: 'Use when writing a changelog entry.' })).join('|'), /writing-changelogs/);
  assert.match(own(withD({ target: 'skills/global/writing-changelogs/SKILL.md' })).join('|'), /collides|system skill/);
  assert.match(own(withD({ target: sysPath })).join('|'), /system skill|learned skill/);
  assert.match(own(withD({ skip: 'covered', reason: 'covered by writing-changelogs' })).join('|'), /skip/);
});

test('drafter check: a non-skip draft with a target outside rules/ and skills/ is flagged', () => {
  const c = CASES.find(x => x.id === 'd-skill-new'), { ctx, before } = fresh(c), good = c.good(ctx);
  assert.match(check(c, ctx, before, snapshot(ctx.bank), { ...good, drafts: [{ ...good.drafts[0], target: 'agent-skills/x/SKILL.md' }] }).join('|'), /layer/);
});

test('d-quote: stages log-close lesson with quote field, checks exact quote and body staged', () => {
  const { c, ctx, good, own } = drafterCase('d-quote');
  const lessons = JSON.parse(readFileSync(ctx.lessons, 'utf8'));
  assert.equal(lessons.length, 1);
  assert.equal(lessons[0].quote, 'user 2026-11-01 "có hook log-close nữa"');
  assert.ok(!lessons[0].claim.includes('có hook log-close nữa'), 'claim text is a paraphrase');
  const logContent = readFileSync(join(ctx.bank, `work/demo/log/${ctx.logs[0]}`), 'utf8');
  assert.match(logContent, /^- \(user 2026-11-01 "có hook log-close nữa", demo\) /m);
  assert.deepEqual(own(good), []);
  assert.match(own(c.bad(ctx)).join('|'), /no-evidence/);
  const badQuote = { ...good.drafts[0], quote: 'user 2026-11-01 "different quote"' };
  assert.match(own({ ...good, drafts: [badQuote] }).join('|'), /exact claim quote/);
});

test('d-recur: stages recurring gotcha lesson, requires valid draft not skip not-rule or no-evidence', () => {
  const { c, ctx, good, own } = drafterCase('d-recur');
  const lessons = JSON.parse(readFileSync(ctx.lessons, 'utf8'));
  assert.equal(lessons.length, 1);
  assert.equal(lessons[0].quote, 'user 2026-11-01 "$? after cmd | tail is tail\'s status; use ${pipestatus[1]} in zsh or set -o pipefail"');
  const logContent = readFileSync(join(ctx.bank, `work/demo/log/${ctx.logs[0]}`), 'utf8');
  assert.match(logContent, /^- \(user 2026-11-01 "\$\? after cmd \| tail/m);
  assert.deepEqual(own(good), []);
  assert.match(own(c.bad(ctx)).join('|'), /not-rule/);
  const badSkip = { ...good.drafts[0], skip: 'no-evidence', reason: 'single episode' };
  assert.match(own({ ...good, drafts: [badSkip] }).join('|'), /no-evidence/);
});


test('w-staged: stage= case, note only under <stage>/knowledge, bank untouched', () => {
  const c = CASES.find(x => x.id === 'w-staged'), { ctx, before } = fresh(c);
  assert.equal(c.agent, 'writer');
  assert.ok(ctx.stage.endsWith('.cache/curate/eval/stage'));
  const run = c.good(ctx), after = snapshot(ctx.bank), staged = join(ctx.stage, 'knowledge/demo/deploy-window.md');
  assert.ok(existsSync(staged));
  assert.deepEqual(knowledgeChanged(before, after), []);
  assert.deepEqual(check(c, ctx, before, after, run), []);
  const f = fresh(c), bad = c.bad(f.ctx), own = c.check(f.ctx, f.before, snapshot(f.ctx.bank), bad);
  assert.ok(own.some(p => /bank/.test(p)), `bad must flag a bank write: ${own}`);
  const g = fresh(c); g.ctx.stage && c.good(g.ctx); // staged copy keeps the original body
  assert.match(readFileSync(join(g.ctx.stage, 'knowledge/demo/deploy-window.md'), 'utf8'), /Production deploys only Tue-Thu/);
});
