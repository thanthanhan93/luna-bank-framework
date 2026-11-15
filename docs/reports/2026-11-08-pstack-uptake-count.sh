#!/bin/bash
# usage: count.sh ; counts bank logs mentioning each installed pstack skill by slash or Skill-call form
skills="architect arena how reflect teach technical-writing why principle-prove-it-works principle-fix-root-causes principle-guard-the-context-window principle-laziness-protocol principle-redesign-from-first-principles principle-encode-lessons-in-structure"
logs=$(find /Users/than.an/bank/work -path '*/log/*' -type f)
echo "total logs: $(echo "$logs" | wc -l | tr -d ' ')"
for s in $skills; do
  n=$(echo "$logs" | xargs grep -l -E "(^|[ \`(])/$s([ \`).,:]|\$)|Skill\(.*$s|skill[\"': =]+$s([^a-z-]|\$)" 2>/dev/null | wc -l | tr -d ' ')
  echo "$s $n"
done
