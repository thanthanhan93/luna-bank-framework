#!/bin/zsh
# median of 5 (ms). Run with env loaded: set -a; . .env; set +a
med(){ for i in 1 2 3 4 5; do s=$(node -e 'console.log(Date.now())'); "$@" >/dev/null 2>&1; e=$(node -e 'console.log(Date.now())'); echo $((e-s)); done | sort -n | sed -n 3p; }
echo "context with:    $(med node bin/bank.mjs context rules --no-mirror)"
echo "context without: $(BANK_NO_BACKLOG=1 med node bin/bank.mjs context rules --no-mirror)"
q(){ node -e 'const e=process.env;fetch(`https://${e.JIRA_SITE}/rest/api/3/search/jql?jql=${encodeURIComponent("project = KAN AND labels = \"project-luna-bank-framework\" AND resolution = Unresolved")}&fields=labels`,{headers:{authorization:"Basic "+Buffer.from(e.JIRA_EMAIL+":"+e.JIRA_API_TOKEN).toString("base64")}}).then(r=>r.text())'; }
echo "rest query alone: $(med q)"
echo "acli query:      $(med acli jira workitem search --jql 'project = KAN AND labels = "project-luna-bank-framework" AND resolution = Unresolved' --count)"
echo "offline(proxy):  $(HTTPS_PROXY=http://127.0.0.1:9 JIRA_SITE=127.0.0.1:9 med node bin/bank.mjs context rules --no-mirror)"
JIRA_SITE=10.255.255.1 node bin/bank.mjs context rules --no-mirror | tail -1; echo "exit ${pipestatus[1]}"
