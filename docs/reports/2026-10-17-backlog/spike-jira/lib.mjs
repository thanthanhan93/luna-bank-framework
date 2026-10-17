// Spike helper: Jira REST with env creds (JIRA_SITE/EMAIL/API_TOKEN), never printed.
const e = process.env, auth = 'Basic ' + Buffer.from(`${e.JIRA_EMAIL}:${e.JIRA_API_TOKEN}`).toString('base64');
export const jira = async (method, path, body) => {
  const r = await fetch(`https://${e.JIRA_SITE}${path}`, { method, headers: { authorization: auth, 'content-type': 'application/json', accept: 'application/json' }, body: body && JSON.stringify(body) });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : {};
};
export const search = (jql, fields = 'summary,labels') => jira('GET', `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${fields}&maxResults=100`).then(r => r.issues);
export const adf = t => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
export const create = (title, body, labels) => jira('POST', '/rest/api/3/issue', { fields: { project: { key: 'KAN' }, issuetype: { name: 'Task' }, summary: title, description: adf(body), labels } });
export const done = async key => { const { transitions: t } = await jira('GET', `/rest/api/3/issue/${key}/transitions`); const d = t.find(x => x.to.statusCategory.key === 'done'); await jira('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: d.id } }); return d; };
