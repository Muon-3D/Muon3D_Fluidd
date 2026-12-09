import { describe, expect, it } from 'vitest'
import { applyChanges, BUSY_MESSAGE, consentOf, expiryMs, isMismatch409, MISMATCH_MESSAGE, pollChallenge, saveNoteFor, type PendingAsk, type Reply } from '../apply'
import type { Change } from '../staging'

const KNOB: Change = { kind: 'knob', id: 'wifi_change', value: 'owner' }
const SWITCH: Change = { kind: 'switch', id: 'hotspot_change_confirm', value: true }
const ASK: Reply = { status: 202, data: { consent_required: true, challenge_id: 'c1', expires_at: 'x', instruction: 'Press the knob' } }

/** Replies in order; the clock moves only when the code sleeps, so waits are instant. */
function run (replies: Reply[], changes: Change[] = [KNOB], extra: { cancelAfter?: number, waitMs?: number, onSlow?: (m: string) => void, onChallenge?: (a: PendingAsk | null) => void } = {}) {
  const sleeps: number[] = []
  const sent: Array<{ path: string, body: Record<string, unknown> }> = []
  let t = 0
  let asked = 0
  const result = applyChanges({
    post: async (path, body) => { sent.push({ path, body }); return replies.shift() ?? { status: 500, data: {} } },
    managed: false,
    changes,
    onAsk: () => { asked++ },
    cancelled: () => extra.cancelAfter !== undefined && sent.length > extra.cancelAfter,
    sleep: async ms => { sleeps.push(ms); t += ms },
    onSlow: extra.onSlow,
    onChallenge: extra.onChallenge,
    now: () => t,
    waitMs: extra.waitMs
  })
  return { result, sent, sleeps, asked: () => asked }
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

  it('429 while waiting is keep waiting, within the cap', async () => {
    const r = run([ASK, { status: 429, data: {} }, { status: 200, data: {} }])
    expect((await r.result).saved).toEqual([KNOB])
    expect(r.sent).toHaveLength(3)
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

  describe('the printer\'s cap and its two 409s (KAN-9435)', () => {
    it('a 429 on the first request says a change is already waiting, and sends nothing more', async () => {
      const r = run([{ status: 429, data: {} }])
      expect(await r.result).toEqual({ saved: [], refused: [BUSY_MESSAGE], expired: false, stopped: false })
      expect(BUSY_MESSAGE).toContain('Press it or wait for it to expire')
      expect(r.sent).toHaveLength(1)
      expect(r.asked()).toBe(0)
    })

    it('a 429 on the first request of a per-change route names the setting and does not try the next change', async () => {
      const r = run([{ status: 404, data: {} }, { status: 429, data: {} }, { status: 200, data: {} }], [KNOB, SWITCH])
      const out = await r.result
      expect(out.refused).toEqual([`wifi_change: ${BUSY_MESSAGE}`])
      expect(out.saved).toEqual([SWITCH]) // the other change is its own request, and the printer said yes
    })

    it('a 429 while polling backs off, says why, and still applies when the knob is pressed', async () => {
      const slow: string[] = []
      const r = run([ASK, { status: 429, data: {} }, { status: 429, data: {} }, { status: 429, data: {} }, { status: 200, data: {} }], [KNOB], { onSlow: m => slow.push(m) })
      expect((await r.result).saved).toEqual([KNOB])
      expect(r.sleeps).toEqual([2000, 4000, 8000, 8000]) // doubles, capped at 8 s
      expect(slow).toHaveLength(3)
      expect(slow[0]).toContain('slow down')
    })

    it('after a 429 the pace goes back to normal on the next answer', async () => {
      const r = run([ASK, { status: 429, data: {} }, { status: 409, data: {} }, { status: 200, data: {} }])
      await r.result
      expect(r.sleeps).toEqual([2000, 4000, 2000])
    })

    it('a 409 that says the body or caller differs ends at once with a correct error, not a 90 s wait', async () => {
      const r = run([ASK, { status: 409, data: { detail: { code: 'confirmation_mismatch', message: 'Try again.' } } }])
      expect(await r.result).toEqual({ saved: [], refused: [MISMATCH_MESSAGE], expired: false, stopped: false, holdUntil: 120000 }) // the printer's prompt is still up
      expect(r.sent).toHaveLength(2)
      expect(MISMATCH_MESSAGE).not.toContain('Nobody confirmed')
    })

    it.each([
      [{ detail: { code: 'confirmation_mismatch', message: 'This confirmation was opened by a different caller.' } }, true],
      [{ detail: { code: 'confirmation_mismatch', message: 'This confirmation was opened for a different change; ask again.' } }, true],
      [{ detail: { code: 'confirmation_mismatch', message: 'anything at all' } }, true],
      [{ detail: { code: 'confirmation_pending', message: 'A different change is waiting on the knob.' } }, false],
      [{ detail: 'The body does not match the challenge.' }, true],
      [{ detail: { message: 'Different caller than the one asked.' } }, true],
      [{ error: { code: 'body_mismatch' } }, true],
      [{ detail: { code: 'confirmation_pending', message: 'The knob has not been pressed yet.' } }, false],
      [{ detail: 'Waiting for the knob.' }, false],
      [{}, false],
      [null, false]
    ])('tells the two 409s apart: %j', (data, mismatch) => {
      expect(isMismatch409(data)).toBe(mismatch)
    })

    it('a plain 409 (not pressed yet) still keeps waiting', async () => {
      const r = run([ASK, { status: 409, data: { detail: 'Waiting for the knob.' } }, { status: 200, data: {} }])
      expect((await r.result).saved).toEqual([KNOB])
    })

    it('stopping or giving up holds Save until the printer\'s prompt has run out; an answer does not', async () => {
      const stopped = await run([ASK, { status: 409, data: {} }], [KNOB], { cancelAfter: 1 }).result
      expect(stopped.stopped).toBe(true)
      expect(stopped.holdUntil).toBe(120000)
      const timedOut = await run([ASK, ...Array.from({ length: 100 }, () => ({ status: 409, data: {} }))], [KNOB], { waitMs: 10000 }).result
      expect(timedOut.expired).toBe(true)
      expect(timedOut.holdUntil).toBe(120000)
      for (const reply of [{ status: 410, data: {} }, { status: 403, data: {} }, { status: 200, data: {} }]) {
        expect((await run([ASK, reply]).result).holdUntil).toBeUndefined()
      }
    })

    it('hands over the printer\'s prompt, and a quiet check applies it after Stop waiting', async () => {
      let ask: PendingAsk | undefined
      const sent: Array<Record<string, unknown>> = []
      const r = run([ASK, { status: 409, data: {} }], [KNOB], { cancelAfter: 1, onChallenge: a => { if (a) ask = a } })
      expect((await r.result).stopped).toBe(true)
      expect(ask).toMatchObject({ path: '/server/aux/permissions/apply', challengeId: 'c1', lives: 120000, covers: [KNOB] })
      const replies: Reply[] = [{ status: 409, data: { detail: { code: 'confirmation_pending' } } }, { status: 200, data: {} }]
      let t = 10000
      const out = await pollChallenge(ask!.path, ask!.body, ask!.challengeId, { post: async (_p, b) => { sent.push(b); return replies.shift()! }, pollMs: 2000, sleep: async ms => { t += ms }, now: () => t }, ask!.lives, ask!.lives)
      expect(out).toEqual({ kind: 'saved' })
      expect(sent[0]).toEqual({ changes: [{ kind: 'knob', id: 'wifi_change', value: 'owner' }], challenge_id: 'c1' })
    })

    it("uses the printer's own expires_at (epoch SECONDS, or an ISO string) when it is plausible, else 120 s", async () => {
      let ask: PendingAsk | undefined
      const lives = async (expires_at: unknown) => {
        await run([{ status: 202, data: { consent_required: true, challenge_id: 'c1', expires_at } }, { status: 409, data: {} }], [KNOB], { cancelAfter: 1, onChallenge: a => { if (a) ask = a } }).result
        return ask?.lives
      }
      expect(await lives(60)).toBe(60000) // 60 s after the epoch the test clock starts at
      expect(await lives(new Date(90000).toISOString())).toBe(90000)
      expect(await lives('60')).toBe(60000)
      expect(await lives(60000000000000)).toBe(120000) // out of range (far future)
      expect(await lives(5)).toBe(120000) // under the floor: about to run out
      for (const bad of [-5, 'not a date', null, undefined, {}]) expect(await lives(bad)).toBe(120000)
      expect(consentOf({ status: 202, data: { consent_required: true, challenge_id: 'c1', expires_at: 60 } })).toEqual({ challengeId: 'c1', expiresAt: 60000 })
      expect(expiryMs(1780000000)).toBe(1780000000000)
      expect(expiryMs(1780000000000)).toBe(1780000000000)
    })

    it('a 404 with a code on the batch route is the printer refusing, not a missing route; a bare 404 or a 405 still falls back', async () => {
      const refused = run([{ status: 404, data: { detail: { code: 'unknown_permission', message: 'No such setting.' } } }, { status: 200, data: {} }])
      const out = await refused.result
      expect(out.refused).toEqual(['No such setting.'])
      expect(refused.sent).toHaveLength(1) // no per-change retry
      for (const status of [404, 405]) {
        const r = run([{ status, data: {} }, { status: 200, data: {} }])
        expect((await r.result).saved).toEqual([KNOB])
        expect(r.sent).toHaveLength(2)
      }
    })

    it('waits as long as the prompt lives, so a press at 100 s is not lost', async () => {
      const polls = Array.from({ length: 49 }, () => ({ status: 409, data: {} }))
      const r = run([ASK, ...polls, { status: 200, data: {} }])
      expect((await r.result).saved).toEqual([KNOB])
    })

    it('gives up when the prompt has run out, with the hold at its end', async () => {
      const r = run([ASK, ...Array.from({ length: 200 }, () => ({ status: 409, data: {} }))])
      const out = await r.result
      expect(out.expired).toBe(true)
      expect(out.holdUntil).toBe(120000)
    })

    it('tells the caller each request starts with no prompt, so a stop between two requests checks nothing stale', async () => {
      const seen: Array<string | null> = []
      const r = run([{ status: 404, data: {} }, ASK, { status: 200, data: {} }, { status: 200, data: {} }], [KNOB, SWITCH], { onChallenge: a => seen.push(a ? a.challengeId : null) })
      await r.result
      expect(seen).toEqual([null, null, 'c1', null]) // batch, then change 1 (asks), then change 2 (no prompt yet)
    })

    it('a stop during the first of two per-change prompts leaves the second unsent, and the note says so', async () => {
      const r = run([{ status: 404, data: {} }, ASK, { status: 409, data: {} }], [KNOB, SWITCH], { cancelAfter: 2 })
      const out = await r.result
      expect(out.stopped).toBe(true)
      expect(out.unsent).toEqual([SWITCH])
      expect(saveNoteFor({ ...out, saved: [KNOB], stopped: false }, { total: 2 })).toBe("1 of 2 saved. The other wasn't sent; Save again to send it.")
    })

    it('a stop between two requests says it stopped before the rest were sent, not that nobody confirmed', async () => {
      const r = run([{ status: 404, data: {} }, { status: 200, data: {} }, { status: 200, data: {} }], [KNOB, SWITCH], { cancelAfter: 1 })
      const out = await r.result
      expect(out.saved).toEqual([KNOB])
      expect(out.unsent).toEqual([SWITCH])
      const note = saveNoteFor(out, { total: 2 })
      expect(note).toBe('1 of 2 saved. Stopped before the rest were sent. Save again to send them.')
      expect(note).not.toContain('Nobody confirmed')
    })

    it('never says applied for a Save that was not all saved', () => {
      const base = { saved: [KNOB], refused: [], expired: false, stopped: false }
      expect(saveNoteFor(base, { total: 1, quiet: true })).toBe('Confirmed on the printer. The change was applied.')
      expect(saveNoteFor({ ...base, unsent: [SWITCH] }, { total: 2, quiet: true })).not.toContain('applied')
      expect(saveNoteFor({ ...base, unsent: [SWITCH, SWITCH] }, { total: 3 })).toBe("1 of 3 saved. The other 2 weren't sent; Save again to send them.")
      expect(saveNoteFor({ ...base, expired: true, unsent: [SWITCH] }, { total: 2 })).toBe("1 of 2 saved. The one waiting wasn't confirmed in time. The other wasn't sent; Save again to send it.")
    })

    it('a quiet check ends as expired when the prompt runs out', async () => {
      let t = 0
      const out = await pollChallenge('/p', { a: 1 }, 'c1', { post: async () => ({ status: 409, data: {} }), pollMs: 2000, sleep: async ms => { t += ms }, now: () => t }, 10000, 10000)
      expect(out).toEqual({ kind: 'expired', holdUntil: 10000 })
    })
  })
})
