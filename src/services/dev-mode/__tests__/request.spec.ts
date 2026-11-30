import Vue from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  askToChange,
  requestChange,
  completeChange,
  readAnswer,
  refusalOf,
  whoMayAsk,
  whyNot,
  DevModeRefused,
  DevModeRequestUnavailable,
  DEV_MODE_REQUEST_PATH
} from '../request'
import { CHALLENGE, FakePrinter, OWNER, WAIVER, moonrakerError } from './fakePrinter'

const http = vi.hoisted(() => ({ serverMuonDevModeGet: vi.fn() }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: http }))

let printer: FakePrinter

beforeEach(() => {
  vi.clearAllMocks()
  printer = new FakePrinter()
  ;(Vue as unknown as { $httpClient: unknown }).$httpClient = printer
})

describe('a developer-mode request, through Moonraker\'s one route for it (KAN-547)', () => {
  it('asks who may ask without putting anything on the printer\'s screen', async () => {
    expect(await whoMayAsk()).toEqual({
      asOwner: true,
      owner: { linked: true, account: OWNER },
      mayAsk: true,
      waiver: WAIVER
    })
    expect(printer.get).toHaveBeenCalledWith(DEV_MODE_REQUEST_PATH, { params: undefined })
    expect(printer.post).not.toHaveBeenCalled()
    expect(printer.opened).toEqual([])
  })

  it('on a linked printer, says only the owner may ask, and names them', async () => {
    printer.asOwner = false
    const asking = await whoMayAsk()
    expect(asking.mayAsk).toBe(false)
    expect(whyNot(asking)).toBe(`Only ${OWNER} can change developer mode on this printer, from one of their own devices. The first time it is turned on, the printer's screen confirms it.`)

    printer.linked = null
    expect(whyNot(await whoMayAsk())).toMatch(/can't tell yet whether an account owns it/)

    printer.linked = false
    const open = await whoMayAsk()
    expect(open.mayAsk).toBe(true)
    expect(whyNot(open)).toBeNull()
  })

  it('opens, follows and completes the first release, each through the same route', async () => {
    const challenge = await askToChange(true)
    expect(printer.post).toHaveBeenLastCalledWith(DEV_MODE_REQUEST_PATH, { enabled: true })
    expect(challenge).toMatchObject({ challengeId: CHALLENGE, enabled: true, expiresInSeconds: 120 })

    expect(await readAnswer(CHALLENGE)).toEqual({ confirmed: false, refused: false })
    expect(printer.get).toHaveBeenLastCalledWith(DEV_MODE_REQUEST_PATH, { params: { challenge_id: CHALLENGE } })

    printer.confirm()
    expect(await readAnswer(CHALLENGE)).toEqual({ confirmed: true, refused: false })
    expect(await completeChange({ enabled: true, challengeId: CHALLENGE, waiverVersion: WAIVER.version })).toEqual({ enabled: true })
    expect(printer.devMode).toBe(true)
  })

  it('after the first release every switch is taken at once, on and off, with no challenge (#502)', async () => {
    printer.everEnabled = true
    expect(await requestChange(true)).toEqual({ kind: 'applied', enabled: true })
    expect(await requestChange(false)).toEqual({ kind: 'applied', enabled: false })
    expect(printer.polled).toEqual([])
    // Off is direct even on a printer that has not recorded a release, and an admin build is always direct.
    printer.devMode = true
    expect(await requestChange(false)).toEqual({ kind: 'applied', enabled: false })
    const admin = new FakePrinter()
    admin.adminBuild = true
    ;(Vue as unknown as { $httpClient: unknown }).$httpClient = admin
    expect(await requestChange(true)).toEqual({ kind: 'applied', enabled: true })
    expect(admin.completed).toEqual([])
  })

  it('turning off takes no waiver (DEV-5)', async () => {
    printer.devMode = true
    printer.confirm()
    await completeChange({ enabled: false, challengeId: CHALLENGE })
    expect(printer.completed).toEqual([{ enabled: false, challenge_id: CHALLENGE }])
    expect(printer.devMode).toBe(false)
  })

  it('turning on acknowledges the waiver shown', async () => {
    printer.confirm()
    await completeChange({ enabled: true, challengeId: CHALLENGE, waiverVersion: WAIVER.version })
    expect(printer.completed).toEqual([{
      enabled: true, challenge_id: CHALLENGE, waiver_acknowledged: true, waiver_version: WAIVER.version
    }])
  })

  it('reads the printer\'s refusal code and keeps its words', async () => {
    printer.asOwner = false
    const error = await askToChange(true).catch(e => e)
    expect(error).toBeInstanceOf(DevModeRefused)
    expect(error.code).toBe('owner_required')
    expect(error.status).toBe(403)
    expect(error.message).toMatch(new RegExp(`^Only ${OWNER} can change developer mode`))

    printer.asOwner = true
    const early = await completeChange({ enabled: true, challengeId: CHALLENGE, waiverVersion: 'w-1' }).catch(e => e)
    expect(early).toMatchObject({ code: 'confirmation_required', status: 428 })
  })

  it('tells a printer without the route from a refusal', async () => {
    printer.routeMissing = true
    expect(await whoMayAsk().catch(e => e)).toBeInstanceOf(DevModeRequestUnavailable)
    // A 404 the route itself explains is not a missing route.
    expect(refusalOf(moonrakerError(404, 'dev-mode:challenge_not_found: No such challenge.')))
      .toMatchObject({ code: 'challenge_not_found' })
    // A refusal with no code (muon-link's own 403 for a Viewer, say) keeps its text.
    expect(refusalOf({ response: { status: 403, data: 'muon-link refused this request' } }))
      .toMatchObject({ code: 'refused', message: 'muon-link refused this request' })
    const network = new Error('Network Error')
    expect(refusalOf(network)).toBe(network)
  })

  it('on a POST-only printer (train 17), a refused GET is not a no: the printer decides when asked (KAN-4351)', async () => {
    for (const [status, data] of [[405, '<html>405: Method Not Allowed</html>'], [403, { error: { code: 403, message: 'Forbidden' } }]] as const) {
      printer.get.mockRejectedValueOnce(Object.assign(new Error(`status ${status}`), { response: { status, data } }))
      expect(await whoMayAsk()).toMatchObject({ mayAsk: true, owner: { linked: null, account: null }, waiver: null })
    }
    // A refusal the printer explained is still its answer.
    printer.get.mockRejectedValueOnce(moonrakerError(403, 'dev-mode:owner_required: Only the owner.'))
    expect(await whoMayAsk().catch(e => e)).toMatchObject({ code: 'owner_required' })
  })

  it('on a POST-only printer, an id with no wait time or words still waits and says what to do', async () => {
    printer.post.mockResolvedValueOnce({ data: { result: { challenge_id: CHALLENGE } } } as never)
    const challenge = await askToChange(true)
    expect(challenge.expiresInSeconds).toBeGreaterThan(0)
    expect(challenge.instruction).not.toBe('')
  })

  it('an answer with no challenge_id is done (admin build): no wait; an id is a wait (customer build)', async () => {
    printer.post.mockResolvedValueOnce({ data: { result: { enabled: true } } } as never)
    expect(await requestChange(true)).toEqual({ kind: 'applied', enabled: true })
    printer.post.mockResolvedValueOnce({ data: { result: { enabled: false } } } as never)
    expect(await requestChange(false)).toEqual({ kind: 'applied', enabled: false })
    printer.post.mockResolvedValueOnce({ data: { result: { challenge_id: CHALLENGE } } } as never)
    expect(await requestChange(true)).toMatchObject({ kind: 'challenge', challenge: { challengeId: CHALLENGE } })
  })

  it('never sends an id that could name another route', async () => {
    for (const bad of ['../dev_mode', 'a/b', 'a%2Fb', '', 'x?y=1', 'short']) {
      await expect(readAnswer(bad)).rejects.toThrow('not a challenge id')
      await expect(completeChange({ enabled: false, challengeId: bad })).rejects.toThrow('not a challenge id')
    }
    expect(printer.get).not.toHaveBeenCalled()
    expect(printer.post).not.toHaveBeenCalled()
  })

  it('a POST-only printer: the answer read falls back to the state, which is the change done only when it reads as asked', async () => {
    http.serverMuonDevModeGet.mockResolvedValue({ data: { result: { enabled: false } } })
    printer.get.mockRejectedValueOnce(Object.assign(new Error('405'), { response: { status: 405, data: '<html>405</html>' } }))
    expect(await readAnswer(CHALLENGE, true)).toEqual({ confirmed: false, refused: false, applied: false })

    printer.get.mockRejectedValueOnce(Object.assign(new Error('403'), { response: { status: 403, data: { error: { code: 403, message: 'Forbidden' } } } }))
    http.serverMuonDevModeGet.mockResolvedValue({ data: { result: { enabled: true } } })
    expect(await readAnswer(CHALLENGE, true)).toEqual({ confirmed: true, refused: false, applied: true })

    // The state can't be read either: nothing is said to be done.
    http.serverMuonDevModeGet.mockResolvedValue({ data: { result: {} } })
    printer.get.mockRejectedValueOnce(Object.assign(new Error('405'), { response: { status: 405, data: '' } }))
    expect(await readAnswer(CHALLENGE, true)).toMatchObject({ confirmed: false, applied: false })
  })

  it('with no state to compare to, or for any other failure, the answer read does not fall back', async () => {
    printer.get.mockRejectedValueOnce(Object.assign(new Error('405'), { response: { status: 405, data: '' } }))
    await expect(readAnswer(CHALLENGE)).rejects.toMatchObject({ status: 405 })
    expect(http.serverMuonDevModeGet).not.toHaveBeenCalled()
    printer.get.mockRejectedValueOnce(moonrakerError(500, 'boom'))
    await expect(readAnswer(CHALLENGE, true)).rejects.toMatchObject({ status: 500 })
    printer.get.mockRejectedValueOnce(moonrakerError(403, 'dev-mode:owner_required: Only the owner.'))
    await expect(readAnswer(CHALLENGE, true)).rejects.toMatchObject({ code: 'owner_required' })
    expect(http.serverMuonDevModeGet).not.toHaveBeenCalled()
  })

  it('a 500 or 401 on the who-may-ask GET is not treated as allowed', async () => {
    for (const status of [500, 401]) {
      printer.get.mockRejectedValueOnce(Object.assign(new Error(`status ${status}`), { response: { status, data: { error: { code: status, message: 'nope' } } } }))
      const error = await whoMayAsk().catch(e => e)
      expect(error).toBeInstanceOf(DevModeRefused)
      expect(error).toMatchObject({ status, code: 'refused' })
    }
    printer.get.mockRejectedValueOnce(new Error('Network Error'))
    await expect(whoMayAsk()).rejects.toThrow('Network Error')
  })

  it("a GET 405 on who-may-ask, then the printer's own 403 on the POST, shows the printer's refusal", async () => {
    printer.asOwner = false
    printer.get.mockRejectedValueOnce(Object.assign(new Error('405'), { response: { status: 405, data: '<html>405</html>' } }))
    expect((await whoMayAsk()).mayAsk).toBe(true)
    const error = await requestChange(true).catch(e => e)
    expect(error).toBeInstanceOf(DevModeRefused)
    expect(error).toMatchObject({ code: 'owner_required', status: 403 })
    expect(error.message).toMatch(new RegExp(`^Only ${OWNER} can change developer mode`))
  })
})
