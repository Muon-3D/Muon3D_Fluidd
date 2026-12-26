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
    expect(await startInstall(post(202, { consent_required: true, challenge_id: 'c9' }))).toEqual({ kind: 'knob', challengeId: 'c9', expiresAt: null })
  })
  it('Moonraker answers a knob request with a 200 and consent_required: not started', async () => {
    expect(await startInstall(post(200, { result: { consent_required: true, challenge_id: 'c1', expires_in: 120 } }))).toEqual({ kind: 'knob', challengeId: 'c1', expiresAt: null })
    expect(await startInstall(post(200, { result: { challenge_id: 'c1' } }))).toEqual({ kind: 'knob', challengeId: 'c1', expiresAt: null })
    expect(await startInstall(post(200, { result: { ok: true } }))).toEqual({ kind: 'started' })
  })
  it('reads expires_at from the consent answer', async () => {
    const r = await startInstall(post(200, { result: { consent_required: true, challenge_id: 'c1', expires_at: 1800000000 } }))
    expect(r).toEqual({ kind: 'knob', challengeId: 'c1', expiresAt: 1800000000000 })
  })
  it('after the press the challenge_id is sent back, and that is the install', async () => {
    const p = post(200, { result: { state: 'installing' } })
    expect(await startInstall(p, 'c1')).toEqual({ kind: 'started' })
    expect(p).toHaveBeenCalledWith(START_PATH, { challenge_id: 'c1' }, expect.any(Object))
    expect((await startInstall(post(409, { error: { message: 'The confirmation has not been given' } }), 'c1')).kind).toBe('refused')
  })
  it('does not treat an explicit failure wrapped in HTTP 200 as a start', async () => {
    expect(await startInstall(post(200, { result: { state: 'failed', error: 'No update available' } })))
      .toEqual({ kind: 'refused', message: 'No update available', status: 200 })
    expect((await startInstall(post(200, { error: { message: 'Busy' } }))).kind).toBe('refused')
    expect((await startInstall(post(200, { result: { ok: false } }))).kind).toBe('refused')
  })
  it('refuses an idle response with a failed install phase', async () => {
    const result = { state: 'idle', install: { phase: 'failed' }, error: 'No update available' }
    expect(await startInstall(post(200, { result }))).toEqual({ kind: 'refused', message: result.error, status: 200 })
  })
  it('a printer without the route falls back to the socket call', async () => {
    expect(await startInstall(post(404))).toEqual({ kind: 'fallback' })
    expect(await startInstall(post(405))).toEqual({ kind: 'fallback' })
  })
  it('a refusal says why and does not start', async () => {
    expect(await startInstall(post(409, { error: { code: 409, message: 'A print is running' } }))).toEqual({ kind: 'refused', message: 'A print is running', status: 409 })
    expect((await startInstall(post(500))).kind).toBe('refused')
    expect((await startInstall(post(403))).kind).toBe('refused')
  })
  it('a network failure is a refusal, not a silent start', async () => {
    const p = vi.fn(async () => { throw new Error('offline') })
    expect((await startInstall(p)).kind).toBe('refused')
  })
  it('a printer version or way with no install route says so, and never falls back to the socket', async () => {
    const p = vi.fn(async () => ({ status: 404, data: {}, notOffered: { line: 'Installing from here needs a newer version on Hazel.' } }))
    expect(await startInstall(p)).toEqual({ kind: 'refused', message: 'Installing from here needs a newer version on Hazel.', status: 404 })
  })
  it('never shows a raw code: each known one is a sentence, an unknown one a general sentence', async () => {
    const forms = (code: string) => [
      { error: code }, { error: { code } }, { error: { code, message: code } }, { detail: { code } }, { error: { message: code } }
    ]
    const GENERAL = "The printer couldn't start the update. Nothing was changed. Try again."
    for (const code of ['aux_unavailable', 'aux_timeout', 'password_required', 'forbidden', 'viewer_read_only', 'path_disabled', 'reauth_required', 'some_new_code']) {
      for (const body of forms(code)) {
        for (const status of [200, 403, 500]) {
          const r = await startInstall(post(status, status === 200 ? { result: { state: 'failed', ...body } } : body))
          expect(r.kind).toBe('refused')
          const message = (r as { message: string }).message
          expect(message, `${code} ${JSON.stringify(body)} ${status}`).not.toMatch(/[a-z]+_[a-z]+/)
          expect(message).toMatch(/[ ]/)
          if (code === 'some_new_code') expect(message).toBe(GENERAL)
        }
      }
    }
    expect((await startInstall(post(500, { error: 'aux_timeout' }))).kind).toBe('refused')
    expect(await startInstall(post(500, { error: 'aux_timeout' }))).toMatchObject({ message: 'The printer took too long to answer. Nothing was changed. Try again.' })
    expect(await startInstall(post(503, { error: 'aux_unavailable' }))).toMatchObject({ message: "The printer's update service isn't available just now. Nothing was changed. Try again in a minute." })
    expect(await startInstall(post(403, { error: 'password_required' }))).toMatchObject({ message: 'The printer asks for its connection password first. Enter it, then try again.' })
  })
  it('a message that is already a sentence is kept', async () => {
    expect(await startInstall(post(409, { error: { message: 'The confirmation has not been given' } }))).toMatchObject({ message: 'The confirmation has not been given' })
  })
})
