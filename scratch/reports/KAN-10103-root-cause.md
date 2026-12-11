# KAN-10103 · LAN discovery and Chromium socket starvation

**Reproduced on loopback.** A discovery worker released its slot when it saw HTTP error headers. It cleared its abort timer and detached the sweep signal while Chromium still held the unread body. A long sequence of slow error pages can therefore fill the shared HTTP pool with only 16 fetch promises pending. The range sweep uses HTTP, with no WebSocket per address. On a successful identity it can also start two concurrent reads per worker. Those reads ignored cancellation when a printer connection superseded the sweep.

## Evidence

Base `0abc9b6a07b5a4980b5070c32dfe0733f1b19289`, Linux, system Chromium 156.0.8078.79. The adjacent script bundles the actual discovery module with an empty store and synthetic gateways. It sends each identity to a distinct hostname resolved to one loopback HTTP/1.1 server. At probe 501 it asks a fresh origin for /app with a 1.2 s diagnostic deadline. The server counts live TCP connections (including idle connections) and unfinished probe responses independently. NetLog counts SOCKET_POOL_STALLED_MAX_SOCKETS events. All rows peaked at 16 pending identity fetches and zero per-group stall events.

| Version and server behavior | Peak TCP | Peak unfinished | Global stalls | /app latency |
| --- | ---: | ---: | ---: | ---: |
| Base, no headers | 32 | 23 | 0 | 7.6 ms |
| Base, complete 404 | 433 | 1 | 0 | 51.5 ms |
| Base, 404 headers then hung body | 330 | 330 | 177 | timed out at 1,200 ms |
| Abort immediately at headers, hung body | 346 | 346 | 33 | timed out at 1,201 ms |
| Fixed, hung body | 27 | 21 | 0 | 48.6 ms |

In both timeout rows the server never saw /app. Total connection counts include reusable sockets, and server close events can lag browser cancellation. The experiment establishes pool stalls directly, without assuming a fixed limit of 256. Timing varies. At 351 probes the base sometimes still had capacity. A server that accepts TCP but sends no headers did not reproduce starvation. Dropped SYNs remain a separate untested case.

## Fix and tests

Discard error chunks under the existing deadline, preserving the HTTP status even on a stalled body. Slow errors now take up to the probe budget instead of returning at headers. Abort the opaque gateway response once it answers, and pass the sweep signal to both follow-ups. Worker counts, timeouts, and existing test behavior stay unchanged.

The Playwright regression uses a real loopback server because route.fulfill bypasses Chromium's connection pool. Six misses at one origin leave a seventh request queued on the base. The unit regression connects while link and health hang. Two requests survived cancellation on the base, zero after the patch.

## What earlier evidence establishes

PR #794 and its follow-up measured request volumes and isolated the fixture. Halving workers slows accumulation, and aborting follow-ups helps on navigation. Neither disposes of an identity error body after the worker has returned. Instant mock refusals also bypass that path. Even immediate abort passed a small local check and failed at scale above.

The traces described in #786 and the current wrong-printer spec show pending requests. They do not identify a socket-pool event or establish streaming errors. GitHub listed no remaining artifacts for runs 48798855960 and 48804968798. The startup JSON wait, Vite helper import, Jobs click race and Node-side proxy resets have separate explanations. This reproduces a product failure mode and cannot attribute every historical CI timeout to it.

## Reproduce from the repository root

Use the installed Playwright browser or set CHROMIUM to a Chromium executable. The diagnostic deletes its temporary NetLog after analysis.

```sh
git show 0abc9b6a:src/services/muon-cloud/discovery.ts > baseline-discovery.ts
for mode in silent complete stream; do
  node scratch/reports/KAN-10103.cjs "$mode" baseline-discovery.ts
done
node scratch/reports/KAN-10103.cjs stream
npm run test:unit -- --run src/services/muon-cloud/__tests__/sweep-bound.spec.ts
npm run test:e2e -- --retries=0 e2e/control/lan-socket-pool.spec.ts
```
