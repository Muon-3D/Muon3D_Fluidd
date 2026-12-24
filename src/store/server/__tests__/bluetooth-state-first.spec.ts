/**
 * KAN-13765: over Bluetooth the printer's state goes ahead of everything else the page asks as it opens. With all of it
 * asked at once the state came last, 8.6 s after the printer was chosen (measured, 24 Dec 2026).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const carrying = vi.hoisted(() => ({ value: true }))
vi.mock('@/services/muon-ble/link', () => ({ bluetoothCarrying: () => carrying.value, overTheRadio: () => carrying.value }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: 'printer-a' } }))
const socket = vi.hoisted(() => new Proxy({} as Record<string, () => void>, {
  get: (all, name: string) => (all[name] ??= () => { sent.push(name) })
}))
const sent = vi.hoisted(() => [] as string[])
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))

const { actions } = await import('../actions')
/** The answer to the first small question. */
const first = { answer: Promise.resolve() as Promise<void> }

const PAYLOAD = { klippy_state: 'ready', registered_directories: ['config'], components: ['muon_protection', 'history', 'update_manager', 'webcam'] }
const inits = { protection: 'protection/init', history: 'history/init', updates: 'version/init', webcams: 'webcams/init' }

/** The actions with a dispatch that runs this module's own and notes the others. */
function server () {
  const context: any = { commit: vi.fn(), state: { klippy_retries: 0, info: {} }, rootState: { config: { apiUrl: 'https://muon-cloud.invalid' } } }
  context.dispatch = vi.fn((name: string, payload?: unknown) => {
    const own = (actions as Record<string, unknown>)[name]
    if (own) return (own as (c: unknown, p?: unknown) => unknown)(context, payload)
    sent.push(name)
    if (name === 'printer/onFirstState') return first.answer
  })
  return (name: string, payload?: unknown) => context.dispatch(name, payload)
}

beforeEach(() => {
  carrying.value = true
  first.answer = Promise.resolve()
  sent.splice(0)
  vi.useFakeTimers()
  return () => { vi.useRealTimers() }
})

describe('what the page asks as it opens a printer over Bluetooth', () => {
  it('first its state, what it has, and what this person may do; the rest once the state is on the page', async () => {
    const dispatch = server()
    await dispatch('onServerInfo', PAYLOAD)
    expect(sent).toEqual(['printer/onFirstState', inits.protection, 'printerObjectsList'])
    await dispatch('onStateShown')
    expect(sent.slice(3)).toEqual(expect.arrayContaining(['printerInfo', 'serverConfig', 'machineProcStats', 'machineSystemInfo', 'serverFilesListRoot', inits.history, inits.updates, inits.webcams]))
    expect(sent.filter(s => s === inits.protection)).toHaveLength(1)
    const all = sent.length
    await dispatch('onStateShown')
    expect(sent).toHaveLength(all)
  })

  // On Jack's laptop the small question stood behind 382 kB for 7 s (24 Dec 2026).
  it('nothing large goes out before the small question has its answer, or 1.5 s have gone', async () => {
    first.answer = new Promise(() => {})
    const asked = server()('onServerInfo', PAYLOAD)
    await vi.advanceTimersByTimeAsync(1_400)
    expect(sent).toEqual(['printer/onFirstState'])
    await vi.advanceTimersByTimeAsync(200)
    await asked
    expect(sent).toContain('printerObjectsList')
  })

  it('a connection that ended meanwhile asks nothing on the next one', async () => {
    let answer: () => void = () => {}
    first.answer = new Promise(resolve => { answer = resolve })
    const dispatch = server()
    const asked = dispatch('onServerInfo', PAYLOAD)
    await dispatch('reset')
    answer()
    await asked
    expect(sent).toEqual(['printer/onFirstState'])
  })

  it('a state that never comes holds the rest up for 15 s, not for ever', async () => {
    await server()('onServerInfo', PAYLOAD)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(sent).toContain(inits.history)
  })

  it('a connection that has gone asks nothing more', async () => {
    const dispatch = server()
    await dispatch('onServerInfo', PAYLOAD)
    await dispatch('reset')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(sent).not.toContain(inits.history)
  })

  it('on any other connection all of it at once, as before', async () => {
    carrying.value = false
    await server()('onServerInfo', PAYLOAD)
    expect(sent[0]).toBe('printerInfo')
    expect(sent).toEqual(expect.arrayContaining([inits.history, inits.protection, 'printerObjectsList']))
    expect(sent).not.toContain('printer/onFirstState')
  })
})
