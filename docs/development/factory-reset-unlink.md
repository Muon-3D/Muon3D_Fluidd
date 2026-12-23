# KAN-12448 · Closing an account link after a Fleet reset

**Proposal for review.** MuonOS tries to unlink through the local gateway before
reset. Accounts also forgets a link when the same authenticated endpoint returns
without an authority. MuonOS keeps that endpoint across a normal reset. If only
Fleet reconnects, it can close the old tenure without notifying accounts.

## Signal and identity

At link confirmation, bind the verified Fleet unit and tenure to the Muon Link
EndpointId and a unique accounts link ID. Establish this binding through a
device-authenticated exchange with both services. If needed, MuonOS must supply
the binding before reset. Never infer it from a name, address, serial or reported
previous account.

MuonOS sends a durable factory reset notice and a generation event via fleet-agent.
Only when fleetd applies a confirmed reset and archives the tenure should it
enqueue an event in the same transaction. An isolated hint, a rejected candidate
or a pending staff review cannot end access.

## Proposed delivery

Fleet calls internal `POST /internal/v1/printer-resets` with `reset_id`, `unit_id`,
`closed_tenure_id`, `link_id`, `endpoint_id`, `generation` and `reset_at`.
Require mTLS with a dedicated Fleet service identity and reset-only permission.
Verify the exact binding and generation under the accounts write lock. Record
the existing per-account reset notes and call `forget_printer` atomically with
the event receipt. Audit the decision. Send no device command. Keep manual
unlink restricted to the owner and any existing audited staff route.

Acknowledge with 204 after durable commit. Duplicates, already-ended links and
superseded tenures are safe no-ops, even after relinking to the same account.
Reject mismatched or missing bindings for review. Retry timeouts, 429 and 5xx
with backoff and the same event ID. Alert on permanent failures and queue age.

## Acceptance tests

Cover online and offline resets, changed endpoints, duplicate and delayed events,
relink before delivery, missing bindings, denied callers, and a crash before
acknowledgement. Verify grants and shares end only for the old link, Control
drops its saved record, discovery can offer setup, and the next owner sees no
old name. Verify no files, jobs or settings on the printer change.
