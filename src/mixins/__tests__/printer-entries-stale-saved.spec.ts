/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9478: a saved printer's stale http address yields to the secure name the service gives for the same
 * EndpointId, and Remove always works, connected or not.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { localSession } from '@/services/muon-cloud/local-session'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { InstanceConfig } from '@/store/config/types'

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

const NEWT = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'
const staleInstance: InstanceConfig = { name: 'Newt ead9', apiUrl: 'http://10.9.9.9', socketUrl: 'ws://10.9.9.9/websocket', active: true, endpointId: NEWT }
const beside = { printerId: NEWT, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName: NAME }

const entry = (extra: Partial<DirectoryEntry> = {}) => ({
  key: 'local:http://10.9.9.9',
  section: 'local',
  name: 'Newt ead9',
  endpointId: NEWT,
  health: 'offline',
  detail: '',
  host: null,
  active: 'local',
  linkedTo: 'none',
  saved: [staleInstance],
  ...extra
}) as unknown as DirectoryEntry

function component () {
  const dispatch = vi.fn().mockResolvedValue(undefined)
  const push = vi.fn(() => Promise.resolve())
  return { dispatch, push, c: { $store: { dispatch, state: { config: { apiUrl: 'http://10.9.9.9' } } }, $router: { push } } }
}

beforeEach(() => { discoveryState.cloud = []; discoveryState.cloudChecked = true })

describe('a saved printer with a stale address', () => {
  it('connects locally over the nearby secure name, from the entry the directory merged', () => {
    const e = entry({ beside })
    expect((methods.localRouteFor as Fn).call({}, e)).toEqual({ kind: 'secure', name: NAME })
  })

  it('leaves the saved printer and its session alone when removal is cancelled', async () => {
    const remove = vi.fn()
    const confirm = vi.fn().mockResolvedValue(false)
    await methods.onAction.call({ remove, $confirm: confirm }, entry(), 'remove')
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(staleInstance.name), expect.objectContaining({ danger: true }))
    expect(remove).not.toHaveBeenCalled()
  })

  it('Remove is never disabled, even for the active printer', () => {
    const actions = (methods.localActions as Fn).call({ askAction: () => null }, entry()) as Array<{ id: string, disabled?: boolean, hint?: string }>
    const remove = actions.find(a => a.id === 'remove')
    expect(remove?.disabled).toBeFalsy()
    expect(remove?.hint).toBeUndefined()
  })

  it('removing the active saved printer drops its session, removes it and leaves no active printer', async () => {
    const { c, dispatch, push } = component()
    localSession.instance = { ...staleInstance }
    await (methods.remove as Fn).call(c, entry())
    expect(localSession.instance).toBeNull()
    expect(dispatch).toHaveBeenCalledWith('config/onInitApiConfig', expect.objectContaining({ apiUrl: '' }))
    expect(dispatch).toHaveBeenCalledWith('config/removeInstance', staleInstance)
    expect(dispatch.mock.calls.findIndex(a => a[0] === 'config/onInitApiConfig')).toBeLessThan(dispatch.mock.calls.findIndex(a => a[0] === 'config/removeInstance'))
    expect(push).toHaveBeenCalledWith('/')
  })

  it('removing a saved printer that is not active just removes it', async () => {
    const { c, dispatch, push } = component()
    const idle = { ...staleInstance, active: false, apiUrl: 'http://10.8.8.8' }
    await (methods.remove as Fn).call(c, entry({ active: null, saved: [idle] }))
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
  })
})
