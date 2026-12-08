import { describe, expect, it, vi } from 'vitest'
import { START_PATH, startInstall } from '../start'

const post = (status: number, data?: unknown) => vi.fn(async () => ({ status, data }))

describe('startInstall (KAN-9228)', () => {
  it('posts to the printer\'s own start route', async () => {
    const p = post(200, { result: 'ok' })
    expect(await startInstall(p)).toEqual({ kind: 'started' })
    expect(p).toHaveBeenCalledWith(START_PATH, {}, expect.any(Object))
  })
  it('a 202 waits for the knob', async () => {
    expect(await startInstall(post(202))).toEqual({ kind: 'knob' })
  })
  it('Moonraker answers a knob request with a 200 and consent_required: not started', async () => {
    expect(await startInstall(post(200, { result: { consent_required: true, challenge_id: 'c1', expires_in: 120 } }))).toEqual({ kind: 'knob' })
    expect(await startInstall(post(200, { result: { challenge_id: 'c1' } }))).toEqual({ kind: 'knob' })
    expect(await startInstall(post(200, { result: { ok: true } }))).toEqual({ kind: 'started' })
  })
  it('a printer without the route falls back to the socket call', async () => {
    expect(await startInstall(post(404))).toEqual({ kind: 'fallback' })
    expect(await startInstall(post(405))).toEqual({ kind: 'fallback' })
  })
  it('a refusal says why and does not start', async () => {
    expect(await startInstall(post(409, { error: { code: 409, message: 'A print is running' } }))).toEqual({ kind: 'refused', message: 'A print is running' })
    expect((await startInstall(post(500))).kind).toBe('refused')
    expect((await startInstall(post(403))).kind).toBe('refused')
  })
  it('a network failure is a refusal, not a silent start', async () => {
    const p = vi.fn(async () => { throw new Error('offline') })
    expect((await startInstall(p)).kind).toBe('refused')
  })
})
