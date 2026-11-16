---
extends: shipping
when: Landing a PR of this repository.
---
### This repository

These changes apply on top of the bank playbook (`~/.agents/playbooks/bank.md`).

- **In** "On GitHub, use `gh pr merge <pr> --repo <owner/repo> --squash --match-head-commit <verified-head>`" use `--merge` instead of `--squash`: this repository keeps merge commits. Move a stacked child onto trunk by merging its new base into it, never by rebase and force-push.
- **After** "Land bottom-up, one PR at a time." add: After each merge, run `bank setup` when the PR changed `agents/`.
