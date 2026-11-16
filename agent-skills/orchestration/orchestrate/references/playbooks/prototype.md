---
when: A question about the change whose answer you can observe by running something (behaviour, output, timing, layout, whether an option works).
---
# Prototype

The prototype is a throwaway instrument that settles one question; it changes no repo file and needs no go-ahead.

1. Name the question the prototype answers; no question, no prototype.
2. Build in a scratch dir outside the repo (`mktemp -d`): the smallest script that shows the answer; no tests, no production code.
3. When the options are open, build two or three variants and run each the same way.
4. Observe: the printed output, timing or screenshot is the evidence; quote it.
5. Report the variants, the evidence, your pick and the scratch path; the result settles the step 1 question, or goes into the options brief when it leaves a preference call.
