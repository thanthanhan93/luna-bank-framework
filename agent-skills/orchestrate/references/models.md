# Orchestrate non-default models

Defaults (S/M/L) live in SKILL.md; this file is for picking a non-default model. User-curated: add or move models freely.

## Alternates (opencode only; Claude Code is limited to aliases unless you remap ANTHROPIC_DEFAULT_*_MODEL)

- S: 9router/tier-3, jet-planner/claude-haiku-5-5, jet-executor/claude-haiku-5-5, jet-planner/glm-5p3-flash, jet-planner/deepseek-v4p1-flash, jet-planner/deepseek-flash-default, jet-executor/gpt-oss-120b, mmg/MiniMax-M3.1-Flash-Preview (router), ag/gemini-3.8-flash-low (router), xai/grok-code-fast-1 (router)
- M: 9router/tier-2, jet-planner/gpt-5.6-luna, jet-planner/glm-5p3, jet-planner/kimi-k3, jet-planner/qwen3p8-max, jet-planner/minimax-m3, jet-executor/claude-sonnet-5-5, mmg/MiniMax-M3 (router), ag/claude-sonnet-4-6 (router)
- L: 9router/tier-1, jet-planner/claude-opus-5-5, jet-planner/gpt-5.6-sol, ag/claude-opus-4-6-thinking (router), xai/grok-4.6 (router)

## 9router combos (opencode wires only these from the 9router provider)

- Verified limits: tier-1 = 1M ctx, 128k out, claude-style thinking; tier-2 = 1M ctx, 65k out, gemini-level thinking; tier-3 = 200k ctx, 64k out, gemini-level thinking.
- Claude Code launched via the `claude-9r` wrapper maps opus -> tier-1, sonnet -> tier-2, haiku -> tier-3, so tier-3 = S, tier-2 = M, tier-1 = L. Which concrete model each combo routes to is unverified.
- A plain `claude` (no wrapper) sends haiku/sonnet/opus straight to Anthropic.
- Router-only ids (ag/, xai/, mmg/, cc/, Lumen/) are not in opencode's 9router provider; add them to opencode.json first to use them there.

## Facts

- Lumen-backed models (jet-planner, jet-executor, jet-playground, Lumen/*) require a Jira work context (source: bank note knowledge/global/lumen-gateway-9router.md); prefer them for CDS-ticketed work (user policy).
- Agent names differ: Claude Code `Explore`/`general-purpose` = opencode `explore`/`general`; `critic` exists in both. opencode pins `explore` to glm-5p3-flash - set `model` explicitly to override.
- Anything not listed above is unclassified; pick a tier when you first use it.
