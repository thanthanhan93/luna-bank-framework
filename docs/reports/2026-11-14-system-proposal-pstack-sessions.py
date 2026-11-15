"""Summarise main sessions that invoked a pstack skill.

Reads Claude Code transcripts and prints one block per session.
User turns are counted on the active chain only: the script walks parentUuid
back from the last entry, so messages the user rewound and re-sent are not
counted twice. Interrupt markers are not counted. A slash command counts as
one turn. A message sent while a turn was running does not appear as a user
text entry (checked on session 341c91a3: one such message, absent from the
entries), so the figure is a lower bound.

Usage: python3 -I <this file> <projects-dir> <out-file>
"""
import glob
import json
import os
import re
import sys

root, out_path = sys.argv[1], sys.argv[2]
SKIP = ('<local-command', '<system-reminder', 'Caveat:', '[Request interrupted')


def text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return ' '.join(x.get('text', '') for x in content if isinstance(x, dict) and x.get('type') == 'text')
    return ''


rows = []
for f in glob.glob(os.path.join(root, '*', '*.jsonl')):
    try:
        raw = open(f, errors='replace').read()
    except OSError:
        continue
    if '"skill":"pstack:' not in raw and '<command-name>/pstack:' not in raw:
        continue
    entries = {}
    order = []
    for line in raw.splitlines():
        try:
            o = json.loads(line)
        except Exception:
            continue
        if o.get('uuid') and not o.get('isSidechain'):
            entries[o['uuid']] = o
            order.append(o['uuid'])
    chain = []
    seen = set()
    cur = order[-1] if order else None
    while cur and cur in entries and cur not in seen:
        seen.add(cur)
        chain.append(entries[cur])
        cur = entries[cur].get('parentUuid') or entries[cur].get('logicalParentUuid')
    chain.reverse()

    raw_typed = 0
    for u in order:
        o = entries[u]
        if o.get('type') == 'user' and not o.get('isMeta'):
            t = text_of((o.get('message') or {}).get('content'))
            if t.strip() and not t.lstrip().startswith(('<local-command', '<system-reminder', 'Caveat:')):
                raw_typed += 1

    first = last = None
    branches = set()
    turns = 0
    interrupts = 0
    first_txt = None
    skills = {}
    agents = 0
    for o in chain:
        ts = o.get('timestamp')
        if ts:
            first = first or ts
            last = ts
        if o.get('gitBranch'):
            branches.add(o['gitBranch'])
        c = (o.get('message') or {}).get('content')
        if o.get('type') == 'user' and not o.get('isMeta'):
            t = text_of(c)
            if t.lstrip().startswith('[Request interrupted'):
                interrupts += 1
            elif t.strip() and not t.lstrip().startswith(SKIP):
                if re.match(r'\s*<command-name>/clear', t):
                    continue
                turns += 1
                if first_txt is None:
                    first_txt = ' '.join(t.split())[:260]
        if o.get('type') == 'assistant' and isinstance(c, list):
            for x in c:
                if isinstance(x, dict) and x.get('type') == 'tool_use':
                    if x.get('name') == 'Skill':
                        s = (x.get('input') or {}).get('skill')
                        if isinstance(s, str) and re.fullmatch(r'[\w:.-]+', s):
                            skills[s] = skills.get(s, 0) + 1
                    if x.get('name') in ('Agent', 'Task'):
                        agents += 1
    rows.append((first or '', f, last, turns, interrupts, raw_typed, len(chain), len(order), agents, sorted(branches), skills, first_txt))

rows.sort()
with open(out_path, 'w') as w:
    for first, f, last, turns, interrupts, raw_typed, n_chain, n_all, agents, branches, skills, first_txt in rows:
        w.write(f"FILE {os.path.basename(f)}\n")
        w.write(f"  span {first[:16]} to {(last or '')[:16]} UTC\n")
        w.write(f"  user_turns_on_chain={turns} interrupts={interrupts} agent_calls={agents}\n")
        w.write(f"  raw_user_text_entries={raw_typed} chain_entries={n_chain} of {n_all}\n")
        w.write(f"  branches {branches[:5]}\n")
        w.write(f"  skills {sorted(skills.items(), key=lambda kv: -kv[1])[:12]}\n")
        w.write(f"  first {first_txt}\n\n")
print(len(rows), 'sessions written')
