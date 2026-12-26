import { describe, it, expect, vi } from 'vitest'
import { ASK_TIMEOUT_MS, NOT_BACK_AFTER_S, NOT_NOW, RESTART_WORDS, askForRestart, askForShutdown, hostWay, namedOwner, restartOutcome, restartPath, startedSince } from '../printer-restart'

const COOLING = 'Still cooling, try again in a few minutes.'

describe('restarting the whole printer', () => {
  it('asks a printer that can say no; an older one is told at home or by its owner, and not by anybody else from away', () => {
    for (const viaLink of [true, false]) for (const owner of [true, false]) expect(hostWay(true, viaLink, owner)).toBe('ask')
    expect(hostWay(false, false, false)).toBe('tell')
    expect(hostWay(false, true, true)).toBe('tell')
    expect(hostWay(false, true, false)).toBe('not-here')
    expect(restartPath(false)).toBe('/machine/reboot')
    expect(restartPath(true)).toBe('/muon-link/restart')
  })

  it('says before it is confirmed how long it takes and what to do if it does not come back', () => {
    expect(RESTART_WORDS.confirm).toContain('1 to 2 minutes')
    for (const words of [RESTART_WORDS.confirm, RESTART_WORDS.notBackLine]) {
      expect(words).toContain(`${NOT_BACK_AFTER_S / 60} minutes`)
      expect(words).toContain('switch it off and on at the printer')
    }
  })

  it('takes any success as a yes', () => {
    expect(restartOutcome(200, { result: 'ok' })).toEqual({ kind: 'restarting' })
    expect(restartOutcome(202, { restarting: true, starts_in_s: 2 })).toEqual({ kind: 'restarting' })
  })

  it("shows the printer's own sentence, in both shapes it comes in", () => {
    const refused = { kind: 'refused', reason: 'cooling', message: COOLING }
    expect(restartOutcome(409, { error: { code: 409, message: COOLING }, reason: 'cooling', message: COOLING })).toEqual(refused)
    expect(restartOutcome(409, { detail: { code: 'cooling', message: COOLING } })).toEqual(refused)
  })

  it('has a sentence for every answer that brings none', () => {
    expect(restartOutcome(403, { error: 'password_required', detail: { code: 'password_required' } })).toMatchObject({ reason: 'password_required', message: "Enter the printer's connection password first." })
    expect(restartOutcome(403, { detail: { code: 'viewer_read_only', message: 'this session can watch the printer, not change it' } })).toMatchObject({ message: 'You can only watch this printer.' })
    expect(restartOutcome(403, { error: 'forbidden', message: 'muon-link policy refused this request: not on the remote allowlist' })).toMatchObject({ message: "Only the printer's owner can do this from here." })
    for (const data of [undefined, null, '', 'Bad Gateway', [], { detail: 'Not Found' }, { error: { message: 'x' } }]) {
      expect(restartOutcome(502, data)).toEqual({ kind: 'refused', reason: 'unknown', message: NOT_NOW })
    }
  })

  it("takes only the printer's own word for its owner", async () => {
    const answers = (status: number) => ({ get: vi.fn().mockResolvedValue({ status, data: { entry: 'open', role: 'owner' } }) })
    expect(await namedOwner(answers(200))).toBe(true)
    for (const status of [401, 403, 404, 500, 503]) expect(await namedOwner(answers(status)), String(status)).toBe(false)
    expect(await namedOwner({ get: vi.fn().mockRejectedValue(new Error('Network Error')) })).toBe(false)
    const { get } = answers(200)
    await namedOwner({ get })
    expect(get.mock.calls[0][0]).toBe('/muon-link/pairing')
  })

  it("tells a restart from a connection that dropped by the printer's own uptime", async () => {
    const http = (status: number, data: unknown) => ({ get: vi.fn().mockResolvedValue({ status, data }) })
    const since = (uptime: unknown, status = 200) => startedSince(1_000_000, http(status, { result: { system_uptime: uptime } }), () => 1_090_000)
    expect(await since(60)).toBe(true)
    expect(await since(89.9)).toBe(true)
    expect(await since(90)).toBe(false)
    expect(await since(86_400)).toBe(false)
    for (const unknown of [undefined, null, '60', 0, -1, NaN]) expect(await since(unknown), String(unknown)).toBeNull()
    expect(await since(60, 403)).toBeNull()
    expect(await startedSince(1, http(200, null))).toBeNull()
    expect(await startedSince(1, { get: vi.fn().mockRejectedValue(new Error('Network Error')) })).toBeNull()
  })

  it('sends one request without a body, waits for the slow look, and never repeats it', async () => {
    const post = vi.fn().mockResolvedValue({ status: 503, data: {} })
    expect(await askForRestart(true, { post })).toMatchObject({ kind: 'refused' })
    expect(post).toHaveBeenCalledTimes(1)
    const [url, body, config] = post.mock.calls[0]
    expect([url, body, config.timeout]).toEqual(['/muon-link/restart', undefined, ASK_TIMEOUT_MS])
    expect(config.validateStatus(409)).toBe(true)

    await askForShutdown({ post })
    expect(post.mock.calls[1][0]).toBe('/machine/shutdown')

    const cut = vi.fn().mockRejectedValue(new Error('Network Error'))
    expect(await askForRestart(false, { post: cut })).toEqual({ kind: 'silent' })
    expect(cut).toHaveBeenCalledTimes(1)
  })
})
