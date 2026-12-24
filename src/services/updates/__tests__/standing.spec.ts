import { describe, expect, it, vi } from 'vitest'
import { UNSEEN_GRACE_MS, lost, offlineScreen, outcome, remember, type AuxUpdateStatus } from '../model'
import { restartOffered } from '../policy'
import { RESTART_ELSEWHERE, RESTART_PATH, startInstall } from '../start'
import { REASONS, reasonCode } from '../reasons'
import { agoText, checkAnswered, standingOf } from '../standing'
import { NOTHING_NEW, NOT_INSTALLED, WITH_SLOT_RECORDS, turnedDown } from './fixtures/not-installed'

const check = (over: Record<string, unknown>): AuxUpdateStatus => ({ ...NOTHING_NEW, check: { ...NOTHING_NEW.check, ...over } })
const failed = (error: Record<string, unknown>, base = WITH_SLOT_RECORDS): AuxUpdateStatus => ({ ...base, install: { ...base.install, error }, last_error: error } as AuxUpdateStatus)

describe('"Up to date" is said only when the printer knows it', () => {
  it('after a check that worked, with no error and nothing on offer', () => {
    expect(standingOf(NOTHING_NEW)).toMatchObject({ upToDate: true, check: null, install: null, checkedAt: '2026-01-05T10:10:05.000000Z' })
  })

  it.each([
    ['no answer from the printer', null],
    ['an offer it turned down (a "succeeded" check on older printers)', turnedDown('unpromoted')],
    ['the same as a failed check (newer printers)', check({ state: 'failed', last_failure: '2026-01-05T10:10:05Z', error: { kind: 'fleet_refused', message: 'x', reason: 'unpromoted' } })],
    ['a check that failed without saying why', check({ state: 'failed', error: null })],
    ['a check still running', check({ state: 'running' })],
    ['a check that was cut off', check({ state: 'idle' })],
    ['never checked', { ...NOTHING_NEW, last_checked: null, check: { state: 'idle' } }],
    ['firmware that does not report its checks', { ...NOTHING_NEW, check: undefined }],
    ['a version on offer', { ...NOTHING_NEW, update_available: true, target_version: '20260104120000-bbbbbbb' }],
    ['a version it names but does not call available', { ...NOTHING_NEW, target_version: '20260104120000-bbbbbbb' }],
    ['the last install failed', { ...NOT_INSTALLED, update_available: false, target_version: null }]
  ])('not with %s', (_name, status) => {
    expect(standingOf(status as AuxUpdateStatus | null).upToDate).toBe(false)
  })
})

describe('what went wrong with the check', () => {
  it('names it, with the reason, the time and a code for support', () => {
    expect(standingOf(turnedDown('unpromoted')).check).toEqual({
      title: "Couldn't check for updates.",
      reason: REASONS.unpromoted.text,
      code: 'unpromoted',
      at: '2026-01-05T10:10:05.000000Z'
    })
  })

  it('a printer just switched on says it has no answer yet', () => {
    expect(standingOf(turnedDown('not_resolved')).check!.reason).toContain('no answer yet')
  })

  it('a check that did work, but found only an older version, is not called a failed check', () => {
    const p = standingOf(check({ error: { kind: 'downgrade_blocked', message: 'Update refused: older build.' } })).check!
    expect(p.title).toBe('No update to install.')
    expect(p.reason).toContain('older')
  })

  it('a version that failed here before is an update that did not install', () => {
    expect(standingOf(check({ error: { kind: 'version_failed_here', message: 'x' } })).check!.title).toBe("The update didn't install.")
  })

  it('still says so when an earlier offer is kept', () => {
    const kept = { ...check({ state: 'failed', last_failure: '2026-01-05T11:00:00Z', error: { kind: 'update_service_unreachable', message: 'x' } }), update_available: true, target_version: '20260104120000-bbbbbbb' }
    expect(standingOf(kept).check).toMatchObject({ code: 'update_service_unreachable', at: '2026-01-05T11:00:00Z' })
  })

  it('a printer that cannot tell "offline" from "not set up" names both, and does not blame the network', () => {
    const old = 'Unable to reach the update service to check for updates. Check the printer\'s network connection. The last known update status is preserved.'
    const p = standingOf(check({ state: 'failed', error: { kind: 'update_service_unreachable', message: old } })).check!
    expect(p.reason).toContain('may be offline, or not set up for updates yet')
    // The other path of the same printers asks a service on the printer itself: that is not the network either.
    const local = 'Unable to ask the Fleet agent for updates. The last known update status is preserved.'
    expect(standingOf(check({ state: 'failed', error: { kind: 'update_service_unreachable', message: local } })).check!.code).toBe('agent_silent')
    // A printer that does know says which.
    expect(standingOf(check({ state: 'failed', error: { kind: 'update_service_unreachable', message: old, reason: 'not_set_up' } })).check!.reason).toMatch(/^This printer isn't set up for updates yet\./)
    expect(standingOf(check({ state: 'failed', error: { kind: 'update_service_unreachable', message: old, reason: 'fleet_unreachable' } })).check!.reason).toBe("Couldn't reach the update service. Try again.")
  })

  it('no answer during the check is not called a refusal', () => {
    expect(standingOf(turnedDown('io')).check).toMatchObject({ title: "Couldn't check for updates.", reason: "The printer couldn't finish the check. Try again." })
  })

  it('is no problem while running, never checked, or not reported', () => {
    for (const s of [check({ state: 'running' }), { ...NOTHING_NEW, check: { state: 'idle' } }, { ...NOTHING_NEW, check: undefined }]) expect(standingOf(s as AuxUpdateStatus).check).toBeNull()
  })
})

describe('what went wrong with the install', () => {
  it('a printer with no record of its system slots cannot install it by itself', () => {
    expect(standingOf(NOT_INSTALLED).install).toEqual({
      title: "The update didn't install.",
      reason: "This printer can't install the update by itself. Contact support.",
      code: 'no_slot_record',
      at: '2026-01-05T10:20:08.000000Z'
    })
  })

  it('the same refusal from any other printer has many causes, so nothing is claimed', () => {
    const p = standingOf(WITH_SLOT_RECORDS).install!
    expect(p.code).toBe('worker_refused')
    expect(p.reason).not.toContain("can't install the update by itself")
    expect(p.reason).toContain('Try again')
    expect(standingOf({ ...NOT_INSTALLED, system_info: null }).install!.code).toBe('worker_refused')
  })

  it('a printer that sends its own reason is believed over the slots', () => {
    expect(standingOf(failed({ kind: 'install', message: 'x (worker_refused)', reason: 'worker_refused' }, NOT_INSTALLED)).install!.code).toBe('worker_refused')
  })

  it.each([
    [{ kind: 'disk_full', message: 'OTA install failed' }, 'disk_full'],
    [{ kind: 'bundle_refused', message: 'OTA install failed' }, 'bundle_refused'],
    [{ kind: 'target_mismatch', message: 'not the one asked for; nothing was written' }, 'target_mismatch'],
    [{ kind: 'install', message: 'install interrupted by service restart' }, 'interrupted'],
    [{ kind: 'install', message: 'OTA install failed' }, 'unknown'],
    [{ kind: 'unknown', message: 'OTA install failed' }, 'unknown'],
    [{ kind: 'update_service_unreachable', message: 'The Fleet update did not complete: the Fleet agent answered 503 (fleet_unavailable)' }, 'fleet_unavailable']
  ])('%o is %s', (error, code) => {
    expect(standingOf(failed(error)).install!.code).toBe(code)
  })

  it('a failed state without an install record is still said, but a failed confirmation is not called a failed install', () => {
    expect(standingOf({ ...NOTHING_NEW, state: 'failed', error: 'boom', install: undefined }).install!.title).toBe("The update didn't install.")
    const commit = standingOf({ ...NOTHING_NEW, state: 'failed', error: 'x', last_error: { kind: 'commit', message: 'x' } }).install!
    expect(commit.title).toBe("Couldn't confirm the update.")
  })

  it('is over once the printer installs again', () => {
    expect(standingOf({ ...NOT_INSTALLED, state: 'installing', install: { phase: 'installing' } }).install).toBeNull()
  })
})

describe('the words', () => {
  it('never put a code, an internal name or the raw message in front of people', () => {
    for (const [code, { title, text }] of Object.entries(REASONS)) {
      expect(`${title ?? ''} ${text}`, code).not.toMatch(/_|\d{3}|fleet|agent|worker|slot|nexigon|rugix|refuse/i)
      expect(text, code).toMatch(/\.$/)
    }
  })

  it('a reason this version does not know keeps its code for support and says no more than that', () => {
    const p = standingOf(turnedDown('brand_new_reason')).check!
    expect(p).toMatchObject({ reason: REASONS.check_unfinished.text, code: 'brand_new_reason' })
    expect(reasonCode({ kind: 'install', message: 'x', reason: '<b>hi</b>' })).toBe('unknown')
    expect(reasonCode({ kind: 'toString', message: '' })).toBe('unknown')
  })
})

it('says how long ago, or that it is not known', () => {
  const now = Date.parse('2026-01-05T12:00:00Z')
  expect(agoText('2026-01-05T11:59:50Z', now)).toBe('just now')
  expect(agoText('2026-01-05T11:15:00Z', now)).toBe('45 min ago')
  expect(agoText('2026-01-05T09:00:00Z', now)).toBe('3 h ago')
  expect(agoText('2026-01-02T12:00:00Z', now)).toBe('3 days ago')
  expect(agoText(null, now)).toBe('')
  expect(agoText('nonsense', now)).toBe('')
})

it('a check asked for is answered by a newer one that has ended, not by the old answer', () => {
  const before = NOTHING_NEW
  expect(checkAnswered(before, before)).toBe(false)
  expect(checkAnswered(before, check({ state: 'running', last_started: '2026-01-05T12:00:00Z' }))).toBe(false)
  expect(checkAnswered(before, check({ last_started: '2026-01-05T12:00:00Z' }))).toBe(true)
  expect(checkAnswered(null, before)).toBe(true)
  // Firmware that does not report its checks: there is nothing to wait for.
  expect(checkAnswered({ ...before, check: undefined }, { ...before, check: undefined })).toBe(true)
  expect(checkAnswered(before, null)).toBe(false)
})

describe('a restart that finishes an update', () => {
  const T0 = 1_000_000
  const PENDING: AuxUpdateStatus = { ...NOTHING_NEW, state: 'installing', target_version: '20260104120000-bbbbbbb', update_available: true, install: { phase: 'installing', job_id: 'j1', restart_pending: true } }

  it('going quiet is the restart for ten minutes, then "hasn\'t come back yet"', () => {
    const quiet = lost(remember(null, PENDING, T0), T0)
    expect(offlineScreen(quiet, T0 + 9 * 60_000)).toBe('updating')
    expect(offlineScreen(quiet, T0 + 11 * 60_000)).toBe('updating-late')
  })

  it('a printer that stays up because it is in use has not rolled back', () => {
    const r = remember(null, PENDING, T0)
    const stayed = { ...PENDING, state: 'idle', restart_ready: true, install: { phase: 'idle', job_id: 'j1', restart_pending: null } }
    expect(outcome(r, stayed)).toBeNull()
    expect(remember(r, stayed, T0 + UNSEEN_GRACE_MS + 1)).toBeNull()
    expect(restartOffered(stayed)).toBe(true)
  })

  it('is offered only when the printer says so', () => {
    expect(restartOffered({ ...PENDING, restart_ready: true })).toBe(false)
    expect(restartOffered(NOTHING_NEW)).toBe(false)
  })

  it('says how to restart it, not the raw refusal, to somebody who may not', async () => {
    const post = vi.fn().mockResolvedValue({ status: 403, data: { error: { code: 403, message: '{"detail":{"code":"permission_restricted"}}' } } })
    expect(await startInstall(post, undefined, RESTART_PATH)).toEqual({ kind: 'refused', message: RESTART_ELSEWHERE, status: 403 })
    expect(await startInstall(post, 'c1', RESTART_PATH)).toMatchObject({ message: RESTART_ELSEWHERE })
    // A press that was refused at the printer keeps its own words.
    post.mockResolvedValue({ status: 403, data: { detail: 'Refused at the printer.' } })
    expect(await startInstall(post, 'c1', RESTART_PATH)).toMatchObject({ message: 'Refused at the printer.' })
  })

  it('is asked for on its own route, and never falls back to an install', async () => {
    const post = vi.fn().mockResolvedValue({ status: 404 })
    expect(await startInstall(post, undefined, RESTART_PATH)).toMatchObject({ kind: 'refused', status: 404 })
    expect(post).toHaveBeenCalledWith('/server/aux/update/restart', {}, expect.anything())
    expect(await startInstall(post)).toEqual({ kind: 'fallback' })
  })
})
