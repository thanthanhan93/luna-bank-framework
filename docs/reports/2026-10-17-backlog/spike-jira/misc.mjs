// comment on item 1, Done on one race item, board URL, list, cleanup [race-test]
import { jira, search, adf, done } from './lib.mjs';
const cmd = process.argv[2];
if (cmd === 'comment') { await jira('POST', '/rest/api/3/issue/KAN-5/comment', { body: adf('spike-jira 2026-10-17: comment test. Recommend option B.') }); console.log('commented KAN-5'); }
if (cmd === 'done1') { const d = await done('KAN-22'); console.log('KAN-22 ->', d.name, 'transition id', d.id); }
if (cmd === 'board') { const b = (await jira('GET', '/rest/agile/1.0/board?projectKeyOrId=KAN')).values[0]; console.log(`https://${process.env.JIRA_SITE}/jira/software/projects/KAN/boards/${b.id}`);
  for (const i of await search('project = KAN AND resolution = Unresolved ORDER BY key', 'summary,status,labels')) console.log(i.key, `[${i.fields.status.name}]`, i.fields.summary.slice(0, 50), i.fields.labels.join(',')); }
if (cmd === 'cleanup') for (const i of await search('project = KAN AND summary ~ "race-test" AND resolution = Unresolved')) { await done(i.key); console.log('done', i.key); }
