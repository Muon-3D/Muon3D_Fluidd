import { beforeEach, describe, expect, it, vi } from 'vitest'
import { connectPrinter } from '../connect'
import { NoRouteError } from '../index'

const fetched: Array<[string, string]> = []
const state = vi.hoisted(() => ({ cloudState: { ready: true, account: null as unknown, printers: [] as Array<{ id: string, endpoint_id?: string }>, printersAsOf: 1 } }))
vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: state.cloudState,
  cloudPrinterConnection: vi.fn(async (id: string) => ({ fetch: async (path: string) => { fetched.push([id, path]); return new Response('{}') } }))
}))

const P = 'ab'.repeat(32)
const hosted = { hostname: 'control.muon3d.com' }

describe('connecting to the printer the QR names', () => {
  beforeEach(() => {
    fetched.length = 0
    state.cloudState.account = { id: 'acct' }
    state.cloudState.printers = []
  })

  it('on the printer\'s own origin, talks to that origin and never the console', async () => {
    const spy = vi.spyOn(window, 'fetch').mockResolvedValue(new Response('{}'))
    const f = await connectPrinter(P, { hostname: '10.42.0.1' })
    await f('/server/muon/panel/keyboard_text')
    expect(spy).toHaveBeenCalledWith('/server/muon/panel/keyboard_text', undefined)
    expect(fetched).toHaveLength(0)
    spy.mockRestore()
  })

  it('hosted: dials the account printer whose endpoint id is p', async () => {
    state.cloudState.printers = [{ id: 'other' }, { id: P.toUpperCase() }]
    const f = await connectPrinter(P, hosted)
    await f('/server/muon/panel/keyboard_text')
    expect(fetched).toEqual([[P.toUpperCase(), '/server/muon/panel/keyboard_text']])
  })

  it('hosted: no printer in the list with that endpoint is a clear refusal, and nothing is dialled', async () => {
    state.cloudState.printers = [{ id: 'other' }]
    await expect(connectPrinter(P, hosted)).rejects.toMatchObject({ name: 'NoRouteError', why: 'not_in_list' })
    expect(fetched).toHaveLength(0)
  })

  it('hosted: a printer list that never loaded is unreachable, not "not in your account"', async () => {
    state.cloudState.printersAsOf = 0
    await expect(connectPrinter(P, hosted)).rejects.toMatchObject({ why: 'unreachable' })
  })

  it('hosted: signed out is its own refusal', async () => {
    state.cloudState.account = null
    const error = await connectPrinter(P, hosted).catch(e => e)
    expect(error).toBeInstanceOf(NoRouteError)
    expect(error.why).toBe('signed_out')
  })
})
