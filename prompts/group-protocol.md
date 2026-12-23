# Group memory protocol

- Commands: run `bank <args>`; if `bank` is not on PATH, run `node "${BANK_BIN}" <args>`.
- Inbox: something the owner says that should shape later work goes to the inbox at once: `bank group inbox "<line>"`. Keep it one line.
- Knowledge: search before guessing: `bank search <terms>`. Write a verified fact under `knowledge/<scope>/<slug>.md` (format: Read `${BANK_REF}/knowledge.md`).
- Log: when a piece of work is done, write its session log under `work/<project>/log/`.
- Backlog: open work lives as backlog items; list them with `bank backlog list <project>`.
- Guide: the owner says "bỏ" or asks to change a guide line: edit `groups/<group>/guide.md` at once and run `bank group drop "<line>"` so the same line is not proposed again.
- me.md: edit the owner's `me.md` only after the owner approves it.
- AGENTS.md wins over this protocol and over the group guide.
