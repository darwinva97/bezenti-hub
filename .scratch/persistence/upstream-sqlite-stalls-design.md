# Upstream SQLite stall fixes (branch fix/upstream-sqlite-stalls)

## Why

The production Hub froze three times (4, 10 and 16 minutes) while its disk was slow. The pod stayed
up, but the server's main thread sat waiting on SQLite reads and writes, logged `event loop
stalled`, and stopped answering HTTP until the disk caught up. SQLite writes ran on the main thread.

## What changes

- The read-write SQLite connection runs in a worker thread (upstream #35728 and follow-ups). A slow
  write delays later writes; HTTP, WebSocket and reads keep answering.
- The checkpoint worker flushes the WAL less often: at 4,000 new frames or every 30 s while frames
  are pending, not 100 ms after each quiet moment (#56063, #58958).
- Reads whose caller gave up stop before they block the next read (#54244).
- Space reclamation frees pages in batches of 4 with short pauses, not 1,024 one-page statements
  (#54684).
- New event IDs are `event:<UUIDv7>` (#52984). Old events keep their IDs.
- Migration 183 drops two node indexes no query uses (part of #54682). The turn-items index that
  upstream also drops stays, because our fork lacks the index upstream uses instead.

No new doors, permissions or Space data. Nothing a user sees changes, except that the Hub keeps
answering while the disk is slow.

## Durability

`synchronous = NORMAL` is unchanged. An app crash loses nothing. A power loss or kernel panic can roll
back commits since the last checkpoint, now up to about 30 s instead of up to 5 s. The database is not
corrupted either way.

## Undo

Revert the branch's commits. Migration 183 is the only schema change; to undo it, recreate the two
indexes with their definitions from `055_OrchestrationV2.ts`. Event IDs already written as UUIDv7
stay valid under the old allocator.
