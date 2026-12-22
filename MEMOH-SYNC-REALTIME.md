# Memoh sync & realtime — Starfall patterns

Date: 2026-12-23. Patterns only; Memoh is AGPL-3.0, no code copied
into MIT Starfall.

Sources: https://deepwiki.com/felinics/Memoh/3.7-chat-timeline-and-message-model
· https://docs.memoh.ai/guides/sessions.html · MEMOH-CONTEXT-MEMORY.md

## What Memoh does

- Durable history and realtime are separate lanes. Live token
  generation becomes durable only at a step-commit barrier, inside
  runtime-fenced transactions, in tracked step order.
- Realtime UI is a projection: `runtime_snapshot` + `runtime_delta`
  reduced by one runtime-projection reducer; one transcript
  controller is the single gate reconciling fetched history with the
  active runtime slice.
- Session-activity sync broadcasts lightweight metadata only (no
  message bodies) over SSE to drive sidebar sorting.
- Subscriptions detect buffer overflow and emit `dropped` frames;
  clients invalidate caches and recover via REST instead of applying
  partial/stale state.
- Queue coordination (steering/follow-ups) is decoupled from durable
  transaction history; ephemeral runtime queues live in Redis/memory.
- Background work (memory formation, soft compaction ~50%) never
  blocks the reply lane; hard backstop only when needed.

## Starfall mapping

Already had: realtime lane priority (sync defers during Live, one
drain after talk), conditional `?since=` meta pull (lightweight
metadata before whole vault), hash-unchanged = no PUT, persisted
coalesced job queue decoupled from data, cross-tab leader lock,
remerge-latest for records/schedules, thread signature gate.

Adopted now (2026-12-23, `src/sync-realtime.ts`):

1. **Runtime fence.** Every local mutation (`queueCloudSync`) bumps a
   generation. A sync round captures it; if it moved mid-round, the
   snapshot is stale — dropped, re-merged from latest local on the
   rerun. Prefs/connectors/thread never apply over newer realtime
   state. This is Memoh's fence + dropped-frame recovery, adapted to
   whole-vault sync.
2. **Projection gate.** `projectionChanged(sig)` — identical prefs
   projection is not re-applied, so no re-render/reconnect churn for
   an unchanged snapshot. Same idea as Memoh's single transcript
   gate, applied per projection.

Rejected for now:

- SSE/WebSocket activity push: an always-on socket on a weak phone
  fights Live audio and Cloudflare Free limits; conditional meta
  polling (`?since=`, 60s visible-only) already gives the metadata
  benefit at near-zero cost. Revisit only if multi-device latency
  becomes a measured complaint.
- Redis/ephemeral queue service, container runtime, pgvector:
  infra Starfall's DO SQLite + persisted job queue already covers.
- Delta sync of message bodies: vault is small (caps enforced);
  whole-vault merge with hash skip is simpler and reliable. Revisit
  if vault size/CPU measurements say otherwise (SCALABILITY.md).

## Rule

Realtime owns the device; sync is eventually-consistent background
work. Stale snapshots are dropped and re-merged, never applied.
Unchanged projections are not re-applied.
