# Orchestrate non-default models

Bands (S/M, L, XL) live in SKILL.md; this file is for picking a non-default model. User-curated: add or move models freely.

## 9router combos (opencode wires only these from the 9router provider)

- Verified limits: tier-1 = 1M ctx, 128k out, claude-style thinking; tier-2 = 1M ctx, 65k out, gemini-level thinking; tier-3 = 200k ctx, 64k out, gemini-level thinking.
- Claude Code launched via the `claude-9r` wrapper maps opus -> tier-1, sonnet -> tier-2, haiku -> tier-3, so tier-3 = S, tier-2 = M, tier-1 = L. Which concrete model each combo routes to is unverified.
- A plain `claude` (no wrapper) sends haiku/sonnet/opus straight to Anthropic.
- Router-only ids (ag/, xai/, mmg/, cc/, Lumen/) are not in opencode's 9router provider; add them to opencode.json first to use them there.

## Facts

- Verified 2026-10-27 (opencode models lookup): S/M band = `glm-5p3-flash`, `claude-haiku-5-5`, `gpt-5.6-luna` (both prefixes); L band = `glm-5p3` (both prefixes), `gpt-5.6-terra` (jet-planner only); XL band = `claude-opus-5-5`, `gpt-5.6-sol` (jet-planner only). XL only on explicit user request. Prefix is budget-bound, not role-bound.
- Lumen-backed models (jet-planner, jet-executor, jet-playground, Lumen/*) require a Jira work context (source: bank note knowledge/global/lumen-gateway-9router.md); prefer them for CDS-ticketed work (user policy).
- Agent names differ: Claude Code `Explore`/`general-purpose` = opencode `explore`/`general`; `reviewer`, `thinker`, `implementer` and `researcher` exist in both (`critic` preserved for backward-compatibility). opencode pins `explore` to glm-5p3-flash - set `model` explicitly to override.
- Anything not listed above is unclassified; pick a tier when you first use it.
