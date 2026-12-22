# Memoh context, memory, caching, retrieval — Starfall blueprint

Date: 2026-12-22. Study only; no code changed. Memoh is AGPL-3.0:
learn patterns, never copy code or prompts into MIT Starfall.

Sources: https://github.com/felinics/Memoh ·
https://docs.memoh.ai/guides/memory.html ·
https://docs.memoh.ai/guides/compaction.html ·
https://docs.memoh.ai/guides/sessions.html ·
https://docs.memoh.ai/integrations/providers/memory/builtin.html ·
https://deepwiki.com/felinics/Memoh/3.4-context-history-and-compaction ·
https://deepwiki.com/felinics/Memoh/3.6-memory-subsystem

## What Memoh does

### Long context
- Separates long-term memory from one-session context compaction.
- Typed context fragments carry slot, trust, conflict group, retention and
  budget metadata. A selector applies trust gates, conflict resolution,
  per-fragment/system/history budgets, and tool-exchange policy.
- Tool call + result stay atomic; summaries are protected, then shrunk if
  they alone exceed the history budget.
- History loading is byte/token budgeted newest-first; pinned compaction
  summaries merge with raw recent turns.
- Automatic compaction: soft trigger about 50% of model window in the
  background, hard backstop about 75% before reply, target about 40%.
  Bounded backlog passes (max 3). Empty/truncated/not-smaller summaries are
  discarded. Images/files become markers in summaries.

### Memory
- Provider hooks retrieve before chat and form memory after chat in the
  background.
- Formation is Extract -> gather candidate memories -> Decide
  ADD/UPDATE/DELETE -> Apply, with source-message provenance and caps
  (10 extracted facts, 20 decisions in inspected code).
- Built-in memory can use structured recall only, or optional embeddings for
  semantic search. Current architecture also has pgvector, graph/wiki nodes,
  lexical segmentation, and Markdown memory files in the workspace.
- Memory compaction merges duplicates/stale entries with ratio + decay days;
  rebuild re-indexes after embedding-model change.
- Memory is inspectable/editable/deletable; secrets are kept out.

### Caching and token control
- Stable-prefix placement + provider payload hashing for prompt-cache reuse.
- Provider prompt-cache TTL is passed through memory/compaction model calls.
- Session status exposes context usage, cache hit rate, cache read/write
  tokens and 7-day usage.
- Slash commands are intercepted before the LLM, so parsing them costs no
  model tokens.
- Context assembly budgets fragments before dispatch instead of dumping
  history, memory, tools and attachments into one prompt.

## Starfall today

Already strong:
- Live declarations: propose_action + execute_chosen + at most 12 compact
  core schemas; estimated 591 vs 11,400 tokens for all 96 schemas.
- Cloud/local tool index: compact cards, lexical/synonym retrieval, Decision
  shortlist only; estimated 207 vs 1,167 tokens for all cards. Obvious safe
  calls skip Decision.
- Memory: max 500 records, 500 chars each, secret refusal, tombstones,
  account-encrypted Blob sync, keyword recall, Live summary hard-capped at
  1,200 chars (~300 tokens).
- Thread: max 200 messages, 4,000 chars/message, 120,000 chars total,
  per-account encrypted sync, tombstones/clear marker, attachment meta only.
- Tool results compacted to 1,200 chars before returning to Live.

Gaps:
- No session compaction artifact/frontier; old thread messages simply fall
  out of caps, losing continuity.
- No typed fragment budget/trust/conflict selector for system, memory,
  thread, tool schema, tool result and current request.
- Memory summary is mostly static profile/preference order, not retrieved
  for the current intent; keyword recall is simple overlap, no BM25,
  recency/confidence/kind weighting, dedupe beyond exact text, decay, or
  provenance-aware update/delete.
- Decision context repeats up to 1,200 chars; tool index rebuilds cards on
  retrieval; no content-hash/version invalidation for memory summary, tool
  cards, declarations or retrieval results.
- No cache-hit/token budget telemetry by lane (Live, Decision, memory,
  compaction, tool result).

## Adopt / adapt / reject

Adopt:
1. Fragment budget envelope, simplified: system, memory, summary, recent
   thread, chosen tool schema, tool result, current user. Each fragment has
   slot, trust, token cap, retention, conflict key and source id.
2. Stable prefix first, dynamic content last. Hash the stable prefix and
   record cache metrics where the provider exposes them.
3. Session compaction frontier separate from persistent thread/memory.
   Keep raw thread; inject summary + recent turns only.
4. Atomic tool call/result retention; attachment markers; discard summaries
   that are empty, truncated or not smaller.
5. Memory provenance, candidate-based dedupe/update/delete, decay and
   inspect/edit/delete.
6. Deterministic pre-LLM routing for obvious commands/tools; Decision only
   for ambiguity/risk.

Adapt:
- Memoh 50/75/40 percentages -> Starfall token budgets, not huge model
  windows. Voice should stay lite: soft compact in background, hard compact
  before reconnect/reply only when needed, target well below trigger for
  hysteresis.
- Extract-Decide-Apply -> deterministic first. Explicit remember/preference
  and exact/near-duplicate checks cost zero model tokens. Batch ambiguous
  extraction/update decisions in background only when enough new material
  exists; never one LLM call per turn.
- Hybrid retrieval -> BM25-like lexical + kind/recency/confidence first.
  Embeddings optional later only if recall tests fail at real scale.
- Markdown memory -> export/view in Starfall Computer workspace, not a
  second source of truth. Encrypted account vault remains canonical.

Reject for now:
- pgvector/Qdrant, graph/wiki memory, provider sprawl, Mem0/OpenViking,
  always-on containers, multi-bot/channel memory scopes. Too much infra,
  cost and privacy surface for current scale.
- Copying Memoh code/prompts (AGPL), LLM reranking, embedding every message,
  semantic response caching for tool actions.

## Ultra-cost-efficient build order

1. **Context assembler + telemetry (zero model tokens)**
   - Pure `context-budget` module: fragment types, token estimate, caps,
     trust/conflict rules, stable-prefix hash, drop reasons.
   - Budgets (starting point, test-tuned): stable system+declarations fixed;
     memory 120 tokens typical / 300 max; session summary 250; recent thread
     500; chosen schema 150; tool result 300; Decision context 150.
   - Log estimated/actual tokens and latency per lane; no content/secrets.

2. **Cache keys + invalidation**
   - `prefixHash = hash(model + instructionVersion + declarationHash)`.
   - `memoryHash = hash(memoryVersion + retrievedIds)`;
     `toolIndexVersion = hash(serverId + tool + schemaHash + destructive)`.
   - Cache compiled cards/declarations/summary by content hash; invalidate
     only on connector/schema/memory/settings/model change.
   - Short-TTL retrieval cache keyed by normalized intent + index version.
     Never cache side-effecting tool results or secrets.

3. **Session compaction frontier**
   - Store `{summary, coveredThroughMessageId, sourceHash, tokenEstimate,
     createdAt}` in account vault; raw thread remains.
   - Deterministic pre-compaction first: drop tool dumps, attachment markers,
     duplicate status lines. LLM summary only in background when frontier is
     stale and budget pressure is real; validate smaller + preserve decisions,
     open tasks, names, dates, tool outcomes and spoken-yes state.
   - Reconnect/new Live session injects summary + recent turns, not 200 msgs.

4. **Memory retrieval v2 (local/server, zero model tokens)**
   - BM25-like scoring over kind/text + synonyms, recency decay, confidence,
     profile/preference boost, correction supersession, diversity cap.
   - Retrieve for current intent; inject top 3-6 within budget instead of a
     static 300-token summary every session.
   - Near-duplicate detection by normalized text + token overlap; update
     existing record with provenance instead of adding another.

5. **Background memory formation, batched**
   - Queue candidate facts from explicit statements and completed tasks.
   - Deterministic ADD/UPDATE/DELETE for clear cases; one batched cheap-model
     decision only for ambiguous conflicts, with strict caps and secret gate.
   - Periodic decay/compaction: merge duplicates, stale episodes become
     shorter summaries, corrections win, tombstones always win.

6. **Embeddings only on evidence**
   - Add only if recall benchmark misses semantic cases BM25 cannot fix.
   - Embed memory records/tool cards once, cache by text+model hash, quantize
     vectors, store in existing encrypted vault/Blob; no new vector DB.
   - Query embedding only for ambiguous/long-tail retrieval, never obvious
     safe tool calls.

## Expected benefit (estimates, not measurements)

- Memory injection: ~300 -> 80-150 tokens typical (**estimate: 50-70% less**).
- Decision context: up to ~300 -> 75-150 tokens (**estimate: 50-75% less**).
- Long-session history at Memoh-style trigger: 50% -> 40% window is **20%
  relative reduction**; hard 75% -> 40% is **about 47%**. Starfall caps are
  smaller, so absolute savings depend on session length.
- Retrieval latency: local BM25 over <=500 memories / <=~200 tools should be
  **<5 ms estimate**; embedding network calls would add roughly **50-300 ms
  estimate**, so they must stay off the obvious path.
- Prompt-cache savings are provider/model dependent; do not claim them for
  Gemini Live until usage metadata proves cache reads.

## Risks

- Summary loss or hallucinated continuity; mitigate with source frontier,
  validation, raw-thread retention and open-task checklist.
- Stale/conflicting memory; corrections and tombstones must outrank older
  facts, with provenance shown in Memory UI.
- Cache staleness after connector/schema changes; content-hash invalidation
  and executor schema validation remain mandatory.
- Privacy: embeddings/summaries are derived personal data; keep encrypted,
  per-account, secret-gated and deletable with account data.
- Over-engineering: graph/vector infra now would raise cost and failure
  modes faster than recall quality.
