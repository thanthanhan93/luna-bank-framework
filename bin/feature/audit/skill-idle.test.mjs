import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmp, put, spawnBank } from '../../testkit.mjs';
import { appendRows, readHistory } from '../../entity/audit-history.mjs';
import { dayOf, periodBounds } from '../../entity/period.mjs';
import { idleReport } from './skill-idle.mjs';

/** @param {string} bank @param {string} scope @param {string} name @param {{ created?: string, matchCommand?: string }} [opts] */
function mkSkill(bank, scope, name, { created = '2026-01-01', matchCommand } = {}) {
  const lines = [
    '---',
    `name: ${name}`,
    'description: "test skill"',
    'source: test',
    `created: ${created}`,
  ];
  if (matchCommand) lines.push(`match-command: "${matchCommand}"`);
  lines.push('---', '', `# ${name}`, '');
  put(bank, `skills/${scope}/${name}/SKILL.md`, lines.join('\n'));
}

/** @param {string} bank @param {string} week @param {string} scope @param {string} skill @param {{ loads?: number, subLoads?: number, sessions?: number | null, misses?: number | null }} [opts] */
function addSkillUse(bank, week, scope, skill, { loads = 0, subLoads = 0, sessions = null, misses = null } = {}) {
  appendRows(bank, [{ kind: 'skill-use', week, scope, skill, loads, subLoads, sessions, misses }]);
}

/** @param {string} bank @param {string} week @param {string} session @param {{ platform?: string, project?: string | null, parent?: string | null, agent?: string | null }} [opts] */
function addSession(bank, week, session, { platform = 'claude-code', project = 'proj-a', parent = null, agent = 'main' } = {}) {
  appendRows(bank, [{
    kind: 'session-cost',
    week,
    day: dayOf(/** @type {{ startMs: number }} */ (periodBounds(week)).startMs),
    platform,
    session,
    parent,
    agent,
    model: 'sonnet',
    project,
    directory: '/tmp/repo',
    cost: 0.1,
    tokens: { in: 10, out: 5, cacheRead: 0, cacheWrite: 0 },
    unmatched: 0,
  }]);
}

test('idleReport: idle skills get status idle and label by match-command and misses', () => {
  const bank = tmp('skill-idle-');
  mkSkill(bank, 'global', 'idle-remove', { created: '2026-09-01', matchCommand: '^foo' });
  mkSkill(bank, 'global', 'idle-fix', { created: '2026-09-01', matchCommand: '^bar' });
  mkSkill(bank, 'global', 'idle-add-mc', { created: '2026-09-01' });

  for (const w of ['2026-W40', '2026-W41', '2026-W42', '2026-W43']) {
    addSession(bank, w, `s-${w}`);
    addSkillUse(bank, w, 'global', 'idle-remove', { loads: 0, subLoads: 0, sessions: 1, misses: 0 });
    addSkillUse(bank, w, 'global', 'idle-fix', { loads: 0, subLoads: 0, sessions: 1, misses: w === '2026-W41' ? 2 : 0 });
    addSkillUse(bank, w, 'global', 'idle-add-mc', { loads: 0, subLoads: 0, sessions: null, misses: null });
  }

  assert.equal(readHistory(bank, { check: true }).length, 16);

  const rows = idleReport({ bank, weeks: 4 });
  const byName = Object.fromEntries(rows.map(r => [r.skill, r]));

  assert.deepEqual(byName['idle-remove'], {
    scope: 'global',
    skill: 'idle-remove',
    created: '2026-09-01',
    hasMatchCommand: true,
    weeks: 4,
    sessionWeeks: 4,
    idleWeeks: 4,
    loads: 0,
    misses: 0,
    status: 'idle',
    label: 'remove',
  });
  assert.equal(byName['idle-fix'].status, 'idle');
  assert.equal(byName['idle-fix'].label, 'description fix');
  assert.equal(byName['idle-fix'].misses, 2);
  assert.equal(byName['idle-fix'].idleWeeks, 4);

  assert.equal(byName['idle-add-mc'].status, 'idle');
  assert.equal(byName['idle-add-mc'].label, 'add match-command');
  assert.equal(byName['idle-add-mc'].hasMatchCommand, false);
  assert.equal(byName['idle-add-mc'].misses, null);
  assert.equal(byName['idle-add-mc'].idleWeeks, 4);
});

test('idleReport: missed, too-new, no-session, and no-match-command ok statuses', () => {
  const bank = tmp('skill-idle-status-');
  mkSkill(bank, 'global', 'missed-skill', { created: '2026-09-01', matchCommand: '^baz' });
  mkSkill(bank, 'global', 'new-skill', { created: '2026-10-15', matchCommand: '^new' });
  mkSkill(bank, 'proj-a', 'no-ses-skill', { created: '2026-09-01' });
  mkSkill(bank, 'global', 'ok-no-mc', { created: '2026-09-01' });

  for (const w of ['2026-W40', '2026-W41', '2026-W42', '2026-W43']) {
    addSession(bank, w, `s-${w}`, { project: 'other-proj' });
    addSkillUse(bank, w, 'global', 'missed-skill', { loads: w === '2026-W43' ? 1 : 0, subLoads: 0, sessions: 1, misses: w === '2026-W41' ? 1 : 0 });
    addSkillUse(bank, w, 'proj-a', 'no-ses-skill', { loads: 0, subLoads: 0 });
    addSkillUse(bank, w, 'global', 'ok-no-mc', { loads: w === '2026-W43' ? 1 : 0, subLoads: 0 });
  }
  for (const w of ['2026-W42', '2026-W43']) {
    addSkillUse(bank, w, 'global', 'new-skill', { loads: 0, subLoads: 0, sessions: 1, misses: 0 });
  }

  const byName = Object.fromEntries(idleReport({ bank, weeks: 4 }).map(r => [r.skill, r]));

  assert.equal(byName['missed-skill'].status, 'missed');
  assert.equal(byName['missed-skill'].label, 'description fix');
  assert.equal(byName['missed-skill'].idleWeeks, 0);
  assert.equal(byName['missed-skill'].misses, 1);

  assert.equal(byName['new-skill'].status, 'too-new');
  assert.equal(byName['new-skill'].label, null);
  assert.equal(byName['new-skill'].weeks, 2);

  assert.equal(byName['no-ses-skill'].status, 'no-session');
  assert.equal(byName['no-ses-skill'].label, null);
  assert.equal(byName['no-ses-skill'].sessionWeeks, 0);
  assert.equal(byName['no-ses-skill'].idleWeeks, 0);

  assert.equal(byName['ok-no-mc'].status, 'ok');
  assert.equal(byName['ok-no-mc'].label, null);
  assert.equal(byName['ok-no-mc'].hasMatchCommand, false);
  assert.equal(byName['ok-no-mc'].misses, null);
});

test('idleReport: project-scope vs global-scope sessions and root-only filtering', () => {
  const bank = tmp('skill-idle-scope-');
  mkSkill(bank, 'proj-a', 'proj-skill', { created: '2026-09-01' });
  mkSkill(bank, 'global', 'global-skill', { created: '2026-09-01' });

  for (const w of ['2026-W40', '2026-W41', '2026-W42', '2026-W43']) {
    addSession(bank, w, `b-${w}`, { project: 'proj-b' });
    addSession(bank, w, `sub-${w}`, { project: 'proj-a', parent: `b-${w}`, agent: 'subagent' });
    addSession(bank, w, `sub2-${w}`, { project: 'proj-a', parent: null, agent: 'reviewer' });
    addSkillUse(bank, w, 'proj-a', 'proj-skill', { loads: 0, subLoads: 0 });
    addSkillUse(bank, w, 'global', 'global-skill', { loads: 0, subLoads: 0 });
  }

  const byName = Object.fromEntries(idleReport({ bank, weeks: 4 }).map(r => [r.skill, r]));

  assert.equal(byName['proj-skill'].sessionWeeks, 0);
  assert.equal(byName['proj-skill'].status, 'no-session');
  assert.equal(byName['global-skill'].sessionWeeks, 4);
  assert.equal(byName['global-skill'].idleWeeks, 4);
  assert.equal(byName['global-skill'].status, 'idle');
  assert.equal(byName['global-skill'].label, 'add match-command');
});

test('idleReport: load resets idle run, sessionless week neither counts nor breaks run', () => {
  const bank = tmp('skill-idle-run-');
  mkSkill(bank, 'global', 'reset-by-load', { created: '2026-09-01' });
  mkSkill(bank, 'global', 'skip-no-session', { created: '2026-09-01', matchCommand: '^x' });

  for (const w of ['2026-W38', '2026-W39', '2026-W40', '2026-W41', '2026-W42', '2026-W43']) {
    if (w !== '2026-W41') addSession(bank, w, `s-${w}`);
    addSkillUse(bank, w, 'global', 'reset-by-load', { loads: w === '2026-W40' ? 1 : 0, subLoads: w === '2026-W40' ? 1 : 0 });
    addSkillUse(bank, w, 'global', 'skip-no-session', { loads: 0, subLoads: 0, sessions: 1, misses: 0 });
  }

  const byName = Object.fromEntries(idleReport({ bank, weeks: 4 }).map(r => [r.skill, r]));

  assert.equal(byName['reset-by-load'].idleWeeks, 2);
  assert.equal(byName['reset-by-load'].loads, 1);
  assert.equal(byName['reset-by-load'].status, 'ok');
  assert.equal(byName['reset-by-load'].label, null);

  assert.equal(byName['skip-no-session'].weeks, 6);
  assert.equal(byName['skip-no-session'].sessionWeeks, 5);
  assert.equal(byName['skip-no-session'].idleWeeks, 5);
  assert.equal(byName['skip-no-session'].status, 'idle');
  assert.equal(byName['skip-no-session'].label, 'remove');
});

test('CLI: bank audit skill-idle supports --bank and --weeks override', () => {
  const bank = tmp('skill-idle-cli-');
  mkSkill(bank, 'global', 'cli-skill', { created: '2026-09-01' });
  for (const w of ['2026-W42', '2026-W43']) {
    addSession(bank, w, `s-${w}`);
    addSkillUse(bank, w, 'global', 'cli-skill', { loads: 0, subLoads: 0 });
  }

  const rDefault = spawnBank(['audit', 'skill-idle', '--bank', bank]);
  assert.equal(rDefault.status, 0, rDefault.stderr);
  const outDefault = JSON.parse(rDefault.stdout);
  assert.equal(outDefault[0].status, 'too-new');

  const rOverride = spawnBank(['audit', 'skill-idle', '--bank', bank, '--weeks', '2']);
  assert.equal(rOverride.status, 0, rOverride.stderr);
  const outOverride = JSON.parse(rOverride.stdout);
  assert.equal(outOverride[0].status, 'idle');
  assert.equal(outOverride[0].label, 'add match-command');
});

test('idleReport: opencode root with agent build counts, opencode child does not, claude-code main vs other', () => {
  const bank = tmp('skill-idle-platform-');
  mkSkill(bank, 'proj-opencode-root', 'oc-root-skill', { created: '2026-09-01' });
  mkSkill(bank, 'proj-opencode-child', 'oc-child-skill', { created: '2026-09-01' });
  mkSkill(bank, 'proj-cc-main', 'cc-main-skill', { created: '2026-09-01' });
  mkSkill(bank, 'proj-cc-other', 'cc-other-skill', { created: '2026-09-01' });

  for (const w of ['2026-W40', '2026-W41', '2026-W42', '2026-W43']) {
    addSession(bank, w, `oc-r-${w}`, { platform: 'opencode', project: 'proj-opencode-root', parent: null, agent: 'build' });
    addSession(bank, w, `oc-c-${w}`, { platform: 'opencode', project: 'proj-opencode-child', parent: `oc-r-${w}`, agent: 'build' });
    addSession(bank, w, `cc-m-${w}`, { platform: 'claude-code', project: 'proj-cc-main', parent: null, agent: 'main' });
    addSession(bank, w, `cc-o-${w}`, { platform: 'claude-code', project: 'proj-cc-other', parent: null, agent: 'reviewer' });
    addSkillUse(bank, w, 'proj-opencode-root', 'oc-root-skill', { loads: 0, subLoads: 0 });
    addSkillUse(bank, w, 'proj-opencode-child', 'oc-child-skill', { loads: 0, subLoads: 0 });
    addSkillUse(bank, w, 'proj-cc-main', 'cc-main-skill', { loads: 0, subLoads: 0 });
    addSkillUse(bank, w, 'proj-cc-other', 'cc-other-skill', { loads: 0, subLoads: 0 });
  }

  const byName = Object.fromEntries(idleReport({ bank, weeks: 4 }).map(r => [r.skill, r]));

  assert.equal(byName['oc-root-skill'].sessionWeeks, 4);
  assert.equal(byName['oc-child-skill'].sessionWeeks, 0);
  assert.equal(byName['cc-main-skill'].sessionWeeks, 4);
  assert.equal(byName['cc-other-skill'].sessionWeeks, 0);
});

test('idleReport: too-new skill with match-command and misses > 0 is missed with label description fix', () => {
  const bank = tmp('skill-idle-too-new-missed-');
  mkSkill(bank, 'global', 'new-missed', { created: '2026-10-15', matchCommand: '^nm' });

  for (const w of ['2026-W42', '2026-W43']) {
    addSession(bank, w, `s-${w}`);
    addSkillUse(bank, w, 'global', 'new-missed', { loads: 0, subLoads: 0, sessions: 1, misses: w === '2026-W43' ? 2 : 0 });
  }

  const [row] = idleReport({ bank, weeks: 4 });
  assert.equal(row.status, 'missed');
  assert.equal(row.label, 'description fix');
  assert.equal(row.misses, 2);
});

test('idleReport: idle skill with match-command and all misses null gets misses null and label null; measured 0 gets remove', () => {
  const bank = tmp('skill-idle-null-misses-');
  mkSkill(bank, 'global', 'idle-mc-null', { created: '2026-09-01', matchCommand: '^null' });
  mkSkill(bank, 'global', 'idle-mc-zero', { created: '2026-09-01', matchCommand: '^zero' });

  for (const w of ['2026-W40', '2026-W41', '2026-W42', '2026-W43']) {
    addSession(bank, w, `s-${w}`);
    addSkillUse(bank, w, 'global', 'idle-mc-null', { loads: 0, subLoads: 0, sessions: null, misses: null });
    addSkillUse(bank, w, 'global', 'idle-mc-zero', { loads: 0, subLoads: 0, sessions: 1, misses: 0 });
  }

  const byName = Object.fromEntries(idleReport({ bank, weeks: 4 }).map(r => [r.skill, r]));

  assert.equal(byName['idle-mc-null'].status, 'idle');
  assert.equal(byName['idle-mc-null'].misses, null);
  assert.equal(byName['idle-mc-null'].label, null);

  assert.equal(byName['idle-mc-zero'].status, 'idle');
  assert.equal(byName['idle-mc-zero'].misses, 0);
  assert.equal(byName['idle-mc-zero'].label, 'remove');
});

test('idleReport: agy root session row does not count as an in-scope session', () => {
  const bank = tmp('skill-idle-agy-');
  mkSkill(bank, 'proj-agy', 'agy-proj-skill', { created: '2026-09-01' });
  mkSkill(bank, 'global', 'agy-global-skill', { created: '2026-09-01' });

  for (const w of ['2026-W40', '2026-W41', '2026-W42', '2026-W43']) {
    addSession(bank, w, `agy-${w}`, { platform: 'agy', project: 'proj-agy', parent: null, agent: null });
    addSkillUse(bank, w, 'proj-agy', 'agy-proj-skill', { loads: 0, subLoads: 0 });
    addSkillUse(bank, w, 'global', 'agy-global-skill', { loads: 0, subLoads: 0 });
  }

  const byName = Object.fromEntries(idleReport({ bank, weeks: 4 }).map(r => [r.skill, r]));

  assert.equal(byName['agy-proj-skill'].sessionWeeks, 0);
  assert.equal(byName['agy-proj-skill'].status, 'no-session');
  assert.equal(byName['agy-global-skill'].sessionWeeks, 0);
  assert.equal(byName['agy-global-skill'].status, 'no-session');
});
