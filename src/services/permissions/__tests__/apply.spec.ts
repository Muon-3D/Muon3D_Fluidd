import { describe, expect, it, vi } from 'vitest'
import { applyChanges, consentOf, saveNoteFor, type Reply } from '../apply'
import type { Change } from '../staging'

const KNOB: Change = { kind: 'knob', id: 'wifi_change', value: 'owner' }
const SWITCH: Change = { kind: 'switch', id: 'hotspot_change_confirm', value: true }
const ASK: Reply = { status: 202, data: { consent_required: true, challenge_id: 'c1', expires_at: 'x', instruction: 'Press the knob' } }

/** Replies in order; the clock moves only when the code sleeps, so waits are instant. */
function run (replies: Reply[], changes: Change[] = [KNOB], extra: { cancelAfter?: number, waitMs?: number } = {}) {
  const sent: Array<{ path: string, body: Record<string, unknown> }> = []
  let t = 0
  let asked = 0
  const result = applyChanges({
    post: async (path, body) => { sent.push({ path, body }); return replies.shift() ?? { status: 500, data: {} } },
    managed: false,
    changes,
    onAsk: () => { asked++ },
    cancelled: () => extra.cancelAfter !== undefined && sent.length > extra.cancelAfter,
    sleep: async ms => { t += ms },
    now: () => t,
    waitMs: extra.waitMs
  })
  return { result, sent, elapsed: () => t, asked: () => asked }
}

describe('applyChanges (KAN-9231, the KAN-9311 contract)', () => {
  it('sends one batch, and a plain 200 with no consent fields is saved at once', async () => {
    const r = run([{ status: 200, data: { applied: true } }], [KNOB, SWITCH])
    expect(await r.result).toEqual({ saved: [KNOB, SWITCH], refused: [], expired: false, stopped: false })
    expect(r.sent).toEqual([{ path: '/server/aux/permissions/apply', body: { changes: [{ kind: 'knob', id: 'wifi_change', value: 'owner' }, { kind: 'switch', id: 'hotspot_change_confirm', value: true }] } }])
    expect(r.asked()).toBe(0)
  })

  it('202 asks on the panel; 409 keeps waiting; 200 is applied; each re-send carries the challenge', async () => {
    const r = run([ASK, { status: 409, data: {} }, { status: 409, data: {} }, { status: 200, data: {} }])
    expect((await r.result).saved).toEqual([KNOB])
    expect(r.asked()).toBe(1)
    expect(r.sent.map(s => s.body.challenge_id)).toEqual([undefined, 'c1', 'c1', 'c1'])
    expect(r.sent.every(s => s.path === '/server/aux/permissions/apply')).toBe(true)
  })

  it.each([new Date(120000).toISOString(), 120])('can redeem at 110 seconds with expiry %s', async (expiresAt) => {
    const pending = { status: 409, data: { detail: { code: 'confirmation_pending' } } }
    const r = run([
      { status: 202, data: { ...ASK.data as object, expires_at: expiresAt } },
      ...Array.from({ length: 54 }, () => pending),
      { status: 200, data: {} }
    ])
    expect(await r.result).toMatchObject({ saved: [KNOB], expired: false })
    expect(r.sent).toHaveLength(56)
  })

  it('can redeem at 60 seconds when the printer expiry is ten minutes in the past', async () => {
    const pending = { status: 409, data: { detail: { code: 'confirmation_pending' } } }
    const r = run([
      { status: 202, data: { ...ASK.data as object, expires_at: new Date(-600000).toISOString() } },
      ...Array.from({ length: 29 }, () => pending),
      { status: 200, data: {} }
    ])
    expect(await r.result).toEqual({ saved: [KNOB], refused: [], expired: false, stopped: false })
    expect(r.sent).toHaveLength(31)
  })

  it.each([
    [9, 125000],
    [10, 15000],
    [120, 125000],
    [180, 180000],
    [600, 125000],
    ['invalid', 125000]
  ])('reports the instruction and effective deadline for expiry %s', async (expiresAt, deadline) => {
    const onAsk = vi.fn()
    const replies = [
      { status: 200, data: { result: { ...ASK.data as object, expires_at: expiresAt } } },
      { status: 200, data: {} }
    ]
    await applyChanges({
      post: async () => replies.shift()!,
      managed: false,
      changes: [KNOB],
      onAsk,
      sleep: async () => {},
      now: () => 0
    })
    expect(onAsk.mock.calls).toEqual([[{ instruction: 'Press the knob', deadline, index: 1, total: 1 }]])
  })

  it('stops on a conflict when the proxy retained only the mismatch text', async () => {
    const r = run([ASK, { status: 409, data: { detail: 'A different caller opened this confirmation.' } }])
    expect((await r.result).refused[0]).toContain('different change')
    expect(r.sent).toHaveLength(2)
  })

  it('never splits a rejected batch into separate writes', async () => {
    const r = run([{ status: 404, data: { detail: { code: 'unknown_permission', message: 'Unknown setting' } } }], [KNOB, SWITCH])
    expect((await r.result).refused).toEqual(['Unknown setting'])
    expect(r.sent).toHaveLength(1)
  })

  it('stops on a confirmation mismatch and passes through the printer message', async () => {
    const message = 'This confirmation is for a different change. Please ask again.'
    const r = run([ASK, { status: 409, data: { detail: { code: 'confirmation_mismatch', message } } }])
    expect(await r.result).toEqual({ saved: [], refused: [message], expired: false, stopped: false })
    expect(r.sent).toHaveLength(2)
  })

  it.each([
    [429, 'confirmations_waiting', "Another confirmation is already waiting on the printer's screen. Answer it there, then Save again."],
    [503, 'confirmation_unavailable', "The printer can't ask for a confirmation right now. Try again in a moment."]
  ])('explains a first-POST %i with code %s', async (status, code, note) => {
    const r = run([{ status, data: { detail: { code, message: 'Printer response' } } }])
    const result = await r.result
    expect(saveNoteFor(result)).toBe(note)
    expect(result.saved).toEqual([])
    expect(r.sent).toHaveLength(1)
  })

  it('Moonraker answers the ask as a 200 with the consent fields in result', async () => {
    const r = run([{ status: 200, data: { result: { consent_required: true, challenge_id: 'c9' } } }, { status: 200, data: { result: { applied: true } } }])
    expect((await r.result).saved).toEqual([KNOB])
    expect(r.asked()).toBe(1)
    expect(r.sent[1].body.challenge_id).toBe('c9')
  })

  it('a 200 that still says consent_required keeps waiting', async () => {
    const r = run([ASK, { status: 200, data: { consent_required: true, challenge_id: 'c1' } }, { status: 200, data: {} }])
    expect((await r.result).saved).toEqual([KNOB])
    expect(r.sent).toHaveLength(3)
  })

  it('403 at the panel is a refusal in the printer\'s words and nothing is saved', async () => {
    const r = run([ASK, { status: 403, data: { detail: { code: 'refused', message: 'Refused on the printer.' } } }])
    expect(await r.result).toEqual({ saved: [], refused: ['Refused on the printer.'], expired: false, stopped: false })
  })

  it.each([410, 404])('%i while waiting means the request ran out', async (status) => {
    const r = run([ASK, { status, data: {} }])
    expect(await r.result).toEqual({ saved: [], refused: [], expired: true, stopped: false })
  })

  it('stops asking when nobody answers within the wait', async () => {
    const r = run([ASK, ...Array.from({ length: 100 }, () => ({ status: 409, data: {} }))], [KNOB], { waitMs: 10000 })
    expect((await r.result).expired).toBe(true)
    expect(r.sent.length).toBeLessThan(10)
  })

  it('a person who stops waiting ends the loop', async () => {
    const r = run([ASK, ...Array.from({ length: 10 }, () => ({ status: 409, data: {} }))], [KNOB], { cancelAfter: 2 })
    expect((await r.result).stopped).toBe(true)
  })

  it('404 on /apply falls back to the per-change routes, each asking on its own', async () => {
    const r = run([{ status: 404, data: {} }, { status: 200, data: {} }, ASK, { status: 200, data: {} }], [KNOB, SWITCH])
    expect(await r.result).toEqual({ saved: [KNOB, SWITCH], refused: [], expired: false, stopped: false })
    expect(r.sent.map(s => s.path)).toEqual(['/server/aux/permissions/apply', '/server/aux/permissions', '/server/aux/permissions/switch', '/server/aux/permissions/switch'])
    expect(r.sent[1].body).toEqual({ id: 'wifi_change', value: 'owner' })
    expect(r.sent[3].body).toEqual({ id: 'hotspot_change_confirm', value: true, challenge_id: 'c1' })
  })

  it('in the fallback a refusal names the setting and the others still go', async () => {
    const r = run([{ status: 404, data: {} }, { status: 403, data: { detail: { message: 'Owner only.' } } }, { status: 200, data: {} }], [KNOB, SWITCH])
    const out = await r.result
    expect(out.saved).toEqual([SWITCH])
    expect(out.refused).toEqual(['wifi_change: Owner only.'])
  })

  it('a managed session uses /muon-link', async () => {
    const sent: string[] = []
    await applyChanges({ post: async p => { sent.push(p); return { status: 200, data: {} } }, managed: true, changes: [KNOB] })
    expect(sent).toEqual(['/muon-link/permissions/apply'])
  })

  it('consentOf reads a 202 and a body that says so, and nothing else', () => {
    expect(consentOf(ASK)).toEqual({ challengeId: 'c1' })
    expect(consentOf({ status: 200, data: { result: { consent_required: true, challenge_id: 'z' } } })).toEqual({ challengeId: 'z' })
    expect(consentOf({ status: 200, data: { applied: true } })).toBeNull()
  })

  it('a full panel queue stops a legacy batch before another prompt', async () => {
    const r = run([{ status: 404, data: {} }, { status: 429, data: {} }], [KNOB, SWITCH])
    expect(saveNoteFor(await r.result)).toContain('already waiting')
    expect(r.sent).toHaveLength(2)
  })

  it('429 while waiting is keep waiting, within the cap', async () => {
    const r = run([ASK, { status: 429, data: {} }, { status: 200, data: {} }])
    expect((await r.result).saved).toEqual([KNOB])
    expect(r.sent).toHaveLength(3)
    expect(r.elapsed()).toBe(6000)
  })

  it('a 202 without a challenge_id is an error, never re-sent with an empty one', async () => {
    const r = run([{ status: 202, data: { consent_required: true } }])
    const out = await r.result
    expect(out.saved).toEqual([])
    expect(out.refused[0]).toMatch(/did not say how/)
    expect(r.sent).toHaveLength(1)
  })

  it.each([404, 405])('%i on /apply falls back to the per-change routes', async (status) => {
    const r = run([{ status, data: {} }, { status: 200, data: {} }])
    expect((await r.result).saved).toEqual([KNOB])
    expect(r.sent[1].path).toBe('/server/aux/permissions')
  })

  it('a 404 on a per-change route is a refusal naming the setting; the next change still goes', async () => {
    const r = run([{ status: 404, data: {} }, { status: 404, data: {} }, { status: 200, data: {} }], [KNOB, SWITCH])
    const out = await r.result
    expect(out.refused).toEqual(["wifi_change: The printer didn't take that change."])
    expect(out.saved).toEqual([SWITCH])
  })

  it('stops between changes in the fallback when the person stops waiting', async () => {
    const r = run([{ status: 404, data: {} }, { status: 200, data: {} }, { status: 200, data: {} }], [KNOB, SWITCH], { cancelAfter: 1 })
    const out = await r.result
    expect(out.saved).toEqual([KNOB])
    expect(out.stopped).toBe(true)
    expect(r.sent).toHaveLength(2)
  })

  it('200 on the first change, then 202 and 410 on the second: one saved, the rest ran out', async () => {
    const r = run([{ status: 404, data: {} }, { status: 200, data: {} }, ASK, { status: 410, data: {} }], [KNOB, SWITCH])
    const out = await r.result
    expect(out).toEqual({ saved: [KNOB], refused: [], expired: true, stopped: false })
    expect(saveNoteFor(out)).toBe("1 saved. The rest weren't confirmed in time; nothing else changed.")
  })

  it('says what a Save did', () => {
    expect(saveNoteFor({ saved: [KNOB], refused: [], expired: false, stopped: false })).toBe('Saved.')
    expect(saveNoteFor({ saved: [], refused: [], expired: false, stopped: false })).toBe('Saved.')
    expect(saveNoteFor({ saved: [KNOB, SWITCH], refused: ['Wi-Fi: Owner only.'], expired: true, stopped: false })).toBe("2 saved. Wi-Fi: Owner only. The rest weren't confirmed in time; nothing else changed.")
    expect(saveNoteFor({ saved: [], refused: [], expired: true, stopped: false })).toBe("Nobody confirmed on the printer's screen in time. Nothing changed.")
  })
})
