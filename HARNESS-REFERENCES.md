# Harness references — GitHub goldmine, patterns only

Studied 2026-12-22. No code copied from any project below; patterns
re-implemented in Starfall's own code. Starfall is MIT, so only
MIT/Apache-2.0/BSD patterns are even candidates, and AGPL projects
are pattern-reference only, never code.

## Verdict by layer

| Layer | Goldmine | License | Verdict for Starfall |
|---|---|---|---|
| Agent harness | LangGraph | MIT | Patterns: checkpoint/resume, interrupt() approval, fan-out. Runtime rejected: graph engine + Node/Python weight cannot live in a 10ms-CPU free Worker. |
| Agent harness | OpenAI Agents SDK | MIT | Patterns: handoffs, guardrails, tracing. Runtime rejected: OpenAI-first, sequential handoffs. |
| Agent harness | Mastra | Apache-2.0 core | Patterns: suspend/resume, memory, evals. Runtime rejected: TS server framework, not per-user edge home. |
| Agent harness | TrueForge | MIT | Patterns adopted: deferred tool loading (already had), large-result handling (adopted as smart compaction), Code Mode (trigger-gated, needs paid Dynamic Workers). Runtime rejected: Node 24 server. |
| Agent harness | Dexto / OpenClaw | MIT | Reference only: MCP-native harness, messaging surfaces. Too heavy/local. |
| Edge runtime | cloudflare/agents | MIT | Closest fit — Durable Object agent, MCP client/server, scheduling, voice. Not adopted as dependency yet: pre-1.0 churn, bundle weight, Starfall already owns these primitives lighter. Revisit if MCP client maintenance grows. |
| Code Mode | @cloudflare/codemode | MIT (Agents SDK) | Best future hands upgrade: model writes one program calling many MCP tools, intermediates stay out of context. Blocked on free plan: Dynamic Workers is Workers Paid. Trigger: paid decision or free availability. |
| Tool routing | Tool-Prune, @stackline/tool-router | OSS | Pattern adopted: confidence-gated direct dispatch bypassing discovery/model. Starfall router already deterministic BM25-style; learned route cache adds the confidence gate from proven success. |
| Tool loop | Vercel AI SDK | Apache-2.0 | Patterns adopted: parallel tool calls in one step, activeTools narrowing (already had), step budgets. Runtime rejected: Node-oriented, duplicate loop. |
| Memory | Mem0 / Graphiti / Cognee / Letta | Apache-2.0 | Patterns already adopted earlier (ADD/UPDATE, temporal validity, core blocks). Runtimes rejected: Python + vector/graph DB cannot fit free per-user home; BM25 in DO SQLite wins at this scale. |
| Memory | Supermemory / Hindsight | MIT | Watch: local-first context engine, consolidation learning. Trigger: BM25 recall benchmark proves semantic gap. |
| Voice | Pipecat (BSD-2) / LiveKit Agents (Apache-2.0) | BSD/Apache | Rejected: Python cascade STT→LLM→TTS adds 300–800ms vs Gemini Live speech-to-speech. Pattern kept: per-hop latency budget. |
| Browser hands | Stagehand / Browser Use | MIT | Patterns: act/extract/observe, deterministic steps + AI only where unpredictable. Runtime rejected: needs local/cloud browser beyond free Browser Run minutes; InstaBox hand covers VM. |
| Browser infra | Steel | Apache-2.0 | Self-host Docker browser API. Rejected for home (no Docker on free Worker); possible InstaBox-side hand later. Skyvern AGPL — pattern only. |
| Decision | smolagents | Apache-2.0 | Code-as-action pattern noted; Python runtime rejected. |

## Adopted this round (fastest hands + decisions)

1. **Learned route cache** (`api/_harness.ts`): a clear route that
   executed successfully is remembered by hashed intent signature
   (no raw words stored, cap 64, 7-day TTL, forgotten on error).
   Repeat commands skip nested Upsy discovery — the slowest decision
   step — while schema/permission/spoken-yes gates still run.
2. **Smart result compaction**: head + salient lines (error/total/
   URL) + tail within budget, omission noted. Blind head-slicing
   lost the error and summary at the end of large tool results.
3. **Parallel fan-out instruction**: independent actions emit every
   propose_action call in the same turn (handler already Promise.all);
   dependent actions stay sequential.

## Already had (goldmine confirms, no rebuild)

Deferred/compact tool schemas, deterministic routing with margin
clarify, warm MCP sessions (one trip), parallel discovery, memory-
first context assembly, checkpointed cloud schedules with retry,
approval gates, generative-UI card catalog, multimodal output.

## Trigger-gated next gold

- Code Mode when Dynamic Workers reaches free or Shifat approves paid.
- cloudflare/agents adoption if MCP client upkeep outgrows own code.
- Semantic memory (Voyage tokens held) only if BM25 benchmarks fail.
- Stagehand-style act/extract on the InstaBox hand if browser tasks grow.
