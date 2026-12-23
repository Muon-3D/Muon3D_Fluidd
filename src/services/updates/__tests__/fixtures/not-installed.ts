/** What an M1 answers at /server/aux/update/status after an update it could not install. The shape is a real one; every value is made up. */
import type { AuxUpdateStatus } from '../../model'

const error = {
  kind: 'install',
  message: 'The Fleet update did not complete: the Fleet agent answered 409 (worker_refused)',
  retryable: true,
  occurred_at: '2026-01-05T10:20:08.000000Z',
  detail: null
}

const slot = (active: boolean, size: number | null = null) => ({ active, size, updatedAt: size ? '2026-01-02T08:00:00Z' : null, hashes: {} })

export const NOT_INSTALLED = {
  state: 'failed',
  error: error.message,
  current_version: '20260101120000-aaaaaaa',
  target_version: '20260104120000-bbbbbbb',
  release_notes: null,
  update_available: true,
  target_stale: false,
  requires_commit: false,
  progress: 0,
  last_checked: '2026-01-05T10:10:00.000000Z',
  check: {
    state: 'succeeded',
    last_started: '2026-01-05T10:10:00.000000Z',
    last_success: '2026-01-05T10:10:05.000000Z',
    last_failure: '2026-01-01T19:49:21.000000Z',
    error: null
  },
  install: {
    phase: 'failed',
    job_id: 'job-made-up',
    started_at: '2026-01-05T10:20:00.000000Z',
    finished_at: '2026-01-05T10:20:08.000000Z',
    progress: 0,
    error
  },
  stage: { state: 'idle', version: null, last_attempt_at: null, finished_at: null, progress: null, slot_fingerprint: {} },
  commit: { state: 'idle', required: false, last_failure: null, error: null },
  system_info: {
    boot: { defaultGroup: 'a', activeGroup: 'a' },
    slots: { 'boot-a': slot(true), 'boot-b': slot(false), 'system-a': slot(true), 'system-b': slot(false) }
  },
  last_error: error
} as AuxUpdateStatus

/** The same printer once one update has gone in: its system slots have records. */
export const WITH_SLOT_RECORDS = {
  ...NOT_INSTALLED,
  system_info: { slots: { 'boot-a': slot(true), 'system-a': slot(true, 100), 'system-b': slot(false, 100) } }
} as AuxUpdateStatus

/** An offer the printer turned down: today that is a "succeeded" check with no update and the reason only in check.error. */
export function turnedDown (reason: string): AuxUpdateStatus {
  return {
    ...NOT_INSTALLED,
    state: 'idle',
    error: null,
    last_error: null,
    target_version: null,
    update_available: false,
    install: { phase: 'idle', job_id: null },
    check: {
      state: 'succeeded',
      last_started: '2026-01-05T10:10:00.000000Z',
      last_success: '2026-01-05T10:10:05.000000Z',
      last_failure: null,
      error: { kind: 'fleet_refused', message: `Fleet did not offer an update: ${reason}`, retryable: false, occurred_at: '2026-01-05T10:10:05.000000Z', detail: null }
    }
  }
}

/** Nothing on offer, and nothing wrong. */
export const NOTHING_NEW: AuxUpdateStatus = { ...turnedDown('x'), check: { ...turnedDown('x').check, error: null } }
